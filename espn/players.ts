// Player names and recent stat lines from ESPN's public site API. No key.
// A sport calls createPlayers with that competition's roster and gamelog bases.
import { assertNetworkAllowed } from '../core/network.js';
import { linkedTimeout, rethrowIfStopped } from '../core/progress.js';
import { atVsOf, hitRates, opponentFields, type PropContext, parseMinutes } from '../shared/prop-context.js';
import { readEspnCache, writeEspnCache } from './cache.js';
import { nameKey } from './evidence.js';
import { registerEvidenceReset } from './runtime.js';

/** ESPN payload fields the roster and gamelog reads use; values stay unknown
 *  until the readers convert them. */
type RosterAthlete = {
  displayName?: unknown;
  id?: unknown;
  position?: { abbreviation?: unknown } | null;
  items?: RosterAthlete[];
};
type RosterBody = { athletes?: RosterAthlete[] };
type GamelogBody = {
  names?: unknown[];
  seasonTypes?: { displayName?: unknown; categories?: { events?: { eventId?: unknown; stats?: unknown[] }[] }[] }[];
  events?: Record<string, { gameDate?: unknown; atVs?: unknown; opponent?: unknown }>;
};

export type PlayerRef = {
  id: string;
  name: string;
  pos: string;
  team: string;
};

/** One recent-stat sentence and how many logged games it used. `games` is null when ESPN had no log. */
type RecentLine = {
  text: string;
  games: number | null;
  /** Splits from the same rows. Null when the log had no games. The L5 sentence does not include this. */
  context: PropContext | null;
};

type LogRow = {
  date: number;
  stats: string[];
  opponentAbbr: string | null;
  opponentName: string | null;
  atVs: '@' | 'vs' | null;
};

type Log = {
  names: string[];
  rows: LogRow[];
  /** Season display name from the payload, or the configured label when absent (R23). */
  season: string;
};

export type Players = {
  loadRosters: (teamNames: string[]) => Promise<{
    match: (team: string, player: string) => PlayerRef | null;
    failed: string[];
  }>;
  recentStat: (
    player: PlayerRef,
    stat: string | 'touchdowns' | 'cards',
    phrase: string,
    /** Kickoff instant. Log rows at or after it are excluded, so a replayed
     *  event never counts a result from its own kickoff or later (R03). */
    cutoff?: number,
    /** Current opponent, for the vs-opponent split. Omitted leaves that split empty. */
    opponent?: string,
  ) => Promise<(side: 'over' | 'under' | 'yes', point: number | null) => RecentLine>;
};

export function createPlayers(options: {
  rosterBase: string;
  gamelogBase: string;
  teamPath: (name: string) => Promise<string | null>;
  seasonLabel: string;
}): Players {
  const rosters = new Map<string, Promise<PlayerRef[]>>();
  const logs = new Map<string, Promise<Log | null>>();

  // Run-scoped memoization (R04): a new run rechecks the disk cache and prior
  // failures instead of holding these promises for the process life.
  registerEvidenceReset(() => {
    rosters.clear();
    logs.clear();
  });

  async function readJson<T>(url: string): Promise<T | null> {
    const cached = await readEspnCache(url, 'day');
    if (cached !== undefined) return cached as T;
    try {
      assertNetworkAllowed('espn');
      const res = await fetch(url, { signal: linkedTimeout(10_000) });
      if (!res.ok) return null;
      const body: unknown = await res.json();
      await writeEspnCache(url, body);
      return body as T;
    } catch (error) {
      rethrowIfStopped(error);
      return null;
    }
  }

  function rosterFor(teamName: string) {
    const pending = rosters.get(teamName);
    if (pending) return pending;
    const next = (async () => {
      const path = await options.teamPath(teamName);
      if (!path) return [];
      const body = await readJson<RosterBody>(`${options.rosterBase}/teams/${path}/roster`);
      const players: PlayerRef[] = [];
      for (const group of body?.athletes ?? []) {
        const list = Array.isArray(group?.items) ? group.items : group?.displayName ? [group] : [];
        for (const athlete of list) {
          const name = String(athlete.displayName ?? '').trim();
          const id = String(athlete.id ?? '');
          if (!name || !id) continue;
          players.push({
            id,
            name,
            pos: String(athlete.position?.abbreviation ?? ''),
            team: teamName,
          });
        }
      }
      return players;
    })();
    rosters.set(teamName, next);
    return next;
  }

  async function loadRosters(teamNames: string[]) {
    const lists = await Promise.all(teamNames.map((team) => rosterFor(team)));
    const byTeam = new Map<string, PlayerRef[]>();
    teamNames.forEach((team, index) => {
      byTeam.set(team, lists[index] ?? []);
    });

    const match = (team: string, playerName: string): PlayerRef | null => {
      const players = byTeam.get(team) ?? [];
      const key = nameKey(playerName);
      const exact = players.find((player) => nameKey(player.name) === key);
      if (exact) return exact;
      const last = nameKey(playerName.split(' ').at(-1) ?? '');
      if (!last) return null;
      const byLast = players.filter((player) => nameKey(player.name.split(' ').at(-1) ?? '') === last);
      return byLast.length === 1 ? (byLast[0] ?? null) : null;
    };

    return { match, failed: teamNames.filter((_team, index) => (lists[index] ?? []).length === 0) };
  }

  function statNumber(raw: string | undefined): number | null {
    if (raw == null) return null;
    const cleaned = raw.replace(/,/g, '').trim();
    if (!cleaned || cleaned === '-') return null;
    const made = /^(\d+(?:\.\d+)?)-\d/.exec(cleaned);
    if (made) return Number(made[1]);
    const value = Number(cleaned);
    return Number.isFinite(value) ? value : null;
  }

  function gamelog(id: string) {
    const pending = logs.get(id);
    if (pending) return pending;
    const next = (async (): Promise<Log | null> => {
      const body = await readJson<GamelogBody>(`${options.gamelogBase}/${id}/gamelog`);
      if (!body) return null;
      const names = (body.names ?? []).map((name: unknown) => String(name));
      const seasons = (body.seasonTypes ?? []).filter((season) =>
        /regular season/i.test(String(season.displayName ?? '')),
      );
      const season = seasons[0] ?? body.seasonTypes?.[0];
      // The season label comes from the payload, not a hardcoded year (R23).
      const label = String(season?.displayName ?? '').trim() || options.seasonLabel;
      const categories = season?.categories ?? [];
      const meta = body.events ?? {};
      // One row per game, combined across the season's categories by event id
      // (R23). A row whose stat count matches the header wins the event;
      // otherwise the first row seen is kept. Game dates stay on every row.
      const seen = new Map<string, LogRow & { full: boolean }>();
      for (const category of categories) {
        for (const event of category?.events ?? []) {
          const id = String(event?.eventId ?? '');
          if (!id || seen.has(id)) {
            // A duplicate event keeps its first full row; a later category can
            // still supply the full stat count the first row missed.
            const existing = seen.get(id);
            const stats = (event?.stats ?? []).map((stat: unknown) => String(stat));
            if (existing && !existing.full && stats.length === names.length) {
              seen.set(id, { ...existing, stats, full: true });
            }
            continue;
          }
          const info = meta[id] ?? {};
          const opponent = opponentFields(info.opponent);
          const stats = (event.stats ?? []).map((stat: unknown) => String(stat));
          seen.set(id, {
            date: Date.parse(String(info.gameDate ?? '')) || 0,
            stats,
            opponentAbbr: opponent.abbr,
            opponentName: opponent.name,
            atVs: atVsOf(info.atVs),
            full: stats.length === names.length,
          });
        }
      }
      // Opponent, site, and minutes stay on the row. The last-5 sentence still reads only the stat.
      const rows = [...seen.values()].map((row) => ({
        date: row.date,
        stats: row.stats,
        opponentAbbr: row.opponentAbbr,
        opponentName: row.opponentName,
        atVs: row.atVs,
      }));
      rows.sort((a, b) => a.date - b.date);
      return { names, rows, season: label };
    })();
    logs.set(id, next);
    return next;
  }

  function formatStat(value: number) {
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
  }

  function rowValue(row: LogRow, names: string[], stat: string | 'touchdowns' | 'cards'): number | null {
    if (row.stats.length !== names.length) return null;
    if (stat === 'touchdowns') {
      const rush = statNumber(row.stats[names.indexOf('rushingTouchdowns')]);
      const rec = statNumber(row.stats[names.indexOf('receivingTouchdowns')]);
      if (rush == null && rec == null) return null;
      return (rush ?? 0) + (rec ?? 0);
    }
    if (stat === 'cards') {
      const yellow = statNumber(row.stats[names.indexOf('yellowCards')]);
      const red = statNumber(row.stats[names.indexOf('redCards')]);
      if (yellow == null && red == null) return null;
      return (yellow ?? 0) + (red ?? 0);
    }
    if (stat === 'powerPlayPoints') {
      const goals = statNumber(row.stats[names.indexOf('powerPlayGoals')]);
      const assists = statNumber(row.stats[names.indexOf('powerPlayAssists')]);
      if (goals == null && assists == null) return null;
      return (goals ?? 0) + (assists ?? 0);
    }
    if (stat === 'totalBases') {
      const hits = statNumber(row.stats[names.indexOf('hits')]);
      const doubles = statNumber(row.stats[names.indexOf('doubles')]);
      const triples = statNumber(row.stats[names.indexOf('triples')]);
      const homeRuns = statNumber(row.stats[names.indexOf('homeRuns')]);
      if (hits == null || doubles == null || homeRuns == null) return null;
      return hits + doubles + 2 * (triples ?? 0) + 3 * homeRuns;
    }
    const index = names.indexOf(stat);
    if (index < 0) return null;
    return statNumber(row.stats[index]);
  }

  async function recentStat(
    player: PlayerRef,
    stat: string | 'touchdowns' | 'cards',
    phrase: string,
    cutoff?: number,
    opponent?: string,
  ): Promise<(side: 'over' | 'under' | 'yes', point: number | null) => RecentLine> {
    const log = await gamelog(player.id);
    // The season is the payload's own label, so a rollover or postseason read
    // never claims the wrong year (R23).
    const empty = (): RecentLine => ({
      text: `ESPN has no ${log?.season ?? options.seasonLabel} ${phrase} for ${player.name}.`,
      games: null,
      context: null,
    });
    if (!log) return empty;

    const minutesIndex = log.names.findIndex((name) => name.toLowerCase() === 'minutes');
    const played: {
      value: number;
      opponentAbbr: string | null;
      opponentName: string | null;
      atVs: '@' | 'vs' | null;
      minutes: number | null;
    }[] = [];
    for (const row of log.rows) {
      // The cutoff is the kickoff: a game at or after it is not history for
      // this event (R03).
      if (cutoff != null && !(row.date < cutoff)) continue;
      const value = rowValue(row, log.names, stat);
      if (value == null) continue;
      played.push({
        value,
        opponentAbbr: row.opponentAbbr,
        opponentName: row.opponentName,
        atVs: row.atVs,
        minutes: minutesIndex >= 0 ? parseMinutes(row.stats[minutesIndex]) : null,
      });
    }
    const values = played.map((game) => game.value);
    if (!values.length) return empty;

    return (side, point) => {
      const shown = values.slice(-5);
      const average = shown.reduce((sum, value) => sum + value, 0) / shown.length;
      const hits =
        side === 'yes'
          ? shown.filter((value) => value >= 1).length
          : side === 'over'
            ? shown.filter((value) => point != null && value > point).length
            : shown.filter((value) => point != null && value < point).length;
      const hitWord = stat === 'cards' ? 'with a card' : 'with a score';
      const comparison =
        side === 'yes'
          ? `${hits} of ${shown.length} ${hitWord}`
          : point == null
            ? `${shown.length} games`
            : `${hits} of ${shown.length} ${side} ${point}`;
      return {
        text: `Last ${shown.length} ${log.season} games, oldest first: ${shown.map(formatStat).join(', ')} ${phrase} (average ${average.toFixed(1)}, ${comparison}).`,
        games: shown.length,
        context: hitRates(played, side, point, opponent ?? ''),
      };
    };
  }

  return { loadRosters, recentStat };
}
