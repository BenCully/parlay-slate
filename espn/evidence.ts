import { assertNetworkAllowed, OfflineError } from '../core/network.js';
import { linkedTimeout, rethrowIfStopped } from '../core/progress.js';
import type { ListedInjury } from '../shared/injuries.js';
import { aliasForKey, aliasTarget, canonName, clubKey, matchKey, nameKey } from '../shared/names.js';
import { readEspnCache, writeEspnCache } from './cache.js';
import { registerEvidenceReset } from './runtime.js';

export { aliasTarget, clubKey, matchKey, nameKey };

// Team form and injuries from ESPN's public site API. No key.
// A sport calls createEvidence with its site API base and an EvidenceStyle.
// NFL_EVIDENCE, NCAA_EVIDENCE, SOCCER_EVIDENCE, HOCKEY_EVIDENCE, COLLEGE_HOCKEY_EVIDENCE,
// BASKETBALL_EVIDENCE, COLLEGE_BASKETBALL_EVIDENCE, and BASEBALL_EVIDENCE are the styles in use.
// The league news feed is unused.

const NFL_BASE = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl';

export type EvidenceLeg = {
  team: string;
  opponent: string;
  home: boolean;
  commence: string;
  /** Formula 1 sets this to the bet, for example "to finish on the podium". */
  phrase?: string;
};

type EspnTeam = { name: string; abbr: string; id: string; short: string; logo: string | null };

/** ESPN payload fields the loaders read. Values stay unknown until the
 *  loaders convert them; the loaders keep their runtime shape checks. */
type EspnTeamShape = {
  displayName?: unknown;
  abbreviation?: unknown;
  id?: unknown;
  shortDisplayName?: unknown;
  name?: unknown;
  logos?: unknown;
};
type EspnTeamsBody = { sports?: { leagues?: { teams?: (EspnTeamShape & { team?: EspnTeamShape })[] }[] }[] };
type EspnInjuryRaw = {
  status?: unknown;
  shortComment?: unknown;
  details?: { type?: unknown; side?: unknown } | null;
  athlete?: { displayName?: unknown; position?: { abbreviation?: unknown } | null } | null;
};
type EspnInjuriesBody = { injuries?: { displayName?: unknown; injuries?: EspnInjuryRaw[] | null }[] | null };
type EspnScore = number | string | { value?: unknown; displayValue?: unknown } | null | undefined;
type EspnCompetitor = {
  team?: { abbreviation?: unknown; id?: unknown } | null;
  score?: EspnScore;
  winner?: unknown;
  homeAway?: unknown;
};
type EspnScheduleBody = {
  events?: {
    date?: unknown;
    seasonType?: { type?: unknown } | null;
    competitions?:
      | {
          status?: { type?: { completed?: unknown } | null } | null;
          competitors?: EspnCompetitor[];
        }[]
      | null;
  }[];
};

type TeamMark = { espnId: string; abbr: string; logo: string | null };

/** One injury lookup. `notListed` means a successful report really did not list
 *  the player. `unavailable` means the report could not be read and
 *  `unmatched` means it could not be tied to the team; neither may read as a
 *  clean bill of health (R02). */
export type InjuryReading = {
  state: 'ok' | 'unavailable' | 'unmatched' | 'notListed';
  /** The player's status when the report listed them. Null otherwise. */
  text: string | null;
  reason: string | null;
};

/** The league-wide injury read behind a brief. */
type InjuryReport = {
  state: 'ok' | 'unavailable';
  reason: string | null;
  map: Map<string, Injury[]>;
};
type Played = {
  date: number;
  win: boolean;
  tie: boolean;
  pointsFor: number;
  pointsAgainst: number;
  opp: string;
  home: boolean;
};
type Season = { name: string; abbr: string; games: Played[] };
type Injury = { player: string; pos: string; status: string; detail: string; comment: string | null };

export type EvidenceStyle = {
  teamLimit: number;
  /** last-word uses the final word of the ESPN display name. espn-short uses shortDisplayName. */
  short: 'last-word' | 'espn-short';
  /** football is an exact normalized display name. club folds club tokens, then aliases, then one unique contains-match. */
  match: 'football' | 'club';
  /** nfl-abbr uses the team abbreviation and keeps season types 2 and 3. id uses the numeric team id and keeps every completed game. */
  schedule: 'nfl-abbr' | 'id';
  longRest: 'off a bye' | 'off a break';
  noun: 'points' | 'goals' | 'runs';
};

export const NFL_EVIDENCE: EvidenceStyle = {
  teamLimit: 32,
  short: 'last-word',
  match: 'football',
  schedule: 'nfl-abbr',
  longRest: 'off a bye',
  noun: 'points',
};

/** College football. The directory is every division, so the limit has to cover the whole list. Short names keep Tigers and Bulldogs apart. */
export const NCAA_EVIDENCE: EvidenceStyle = {
  teamLimit: 1000,
  short: 'espn-short',
  match: 'football',
  schedule: 'nfl-abbr',
  longRest: 'off a bye',
  noun: 'points',
};

const SOCCER_EVIDENCE: EvidenceStyle = {
  teamLimit: 200,
  short: 'espn-short',
  match: 'club',
  schedule: 'id',
  longRest: 'off a break',
  noun: 'goals',
};

/** NHL. Last words are unique. Odds API spells Montréal with the accent; ESPN does not. */
export const HOCKEY_EVIDENCE: EvidenceStyle = {
  teamLimit: 40,
  short: 'last-word',
  match: 'football',
  schedule: 'nfl-abbr',
  longRest: 'off a break',
  noun: 'goals',
};

/** College hockey. The directory covers every division. Short names keep the Eagles apart. */
export const COLLEGE_HOCKEY_EVIDENCE: EvidenceStyle = {
  teamLimit: 1000,
  short: 'espn-short',
  match: 'football',
  schedule: 'nfl-abbr',
  longRest: 'off a break',
  noun: 'goals',
};

/** NBA. Last words are unique. Odds API says Los Angeles Clippers; ESPN says LA Clippers. */
export const BASKETBALL_EVIDENCE: EvidenceStyle = {
  teamLimit: 40,
  short: 'last-word',
  match: 'football',
  schedule: 'nfl-abbr',
  longRest: 'off a break',
  noun: 'points',
};

/** College basketball. The directory covers every division. Short names keep the Wildcats apart. */
export const COLLEGE_BASKETBALL_EVIDENCE: EvidenceStyle = {
  teamLimit: 1000,
  short: 'espn-short',
  match: 'football',
  schedule: 'nfl-abbr',
  longRest: 'off a break',
  noun: 'points',
};

/** MLB. Red Sox and White Sox share a last word, so slips use the ESPN short name. */
export const BASEBALL_EVIDENCE: EvidenceStyle = {
  teamLimit: 40,
  short: 'espn-short',
  match: 'football',
  schedule: 'nfl-abbr',
  longRest: 'off a break',
  noun: 'runs',
};

function norm(name: string) {
  return matchKey(name);
}

function canon(name: string) {
  return canonName(name);
}

function logoHref(logos: unknown): string | null {
  if (!Array.isArray(logos)) return null;
  const hrefs = logos
    .map((item) => (item && typeof item === 'object' && 'href' in item ? String(item.href) : ''))
    .filter((href) => href.startsWith('https://a.espncdn.com/i/teamlogos/'));
  return (
    hrefs.find((href) => href.includes('/500/') && !href.includes('500-dark') && !href.includes('/scoreboard/')) ??
    hrefs[0] ??
    null
  );
}

const ESPN_TIMEOUT_MS = 10_000;

function espnFailure(error: unknown, path: string) {
  if (error instanceof OfflineError) return error.message;
  const name = error instanceof Error ? error.name : '';
  if (name === 'TimeoutError' || name === 'AbortError') return `ESPN ${path} timed out.`;
  if (error instanceof Error && error.message.startsWith('ESPN ')) return error.message;
  return `ESPN ${path} did not answer.`;
}

function buildClient(base: string, style: EvidenceStyle) {
  let teamsPromise: Promise<Map<string, EspnTeam>> | undefined;
  let injuriesPromise: Promise<InjuryReport> | undefined;
  const seasons = new Map<string, Promise<Season | null>>();

  // Run-scoped memoization (R04): clear the in-flight and finished promises so
  // the next run rechecks the disk cache, the Eastern-day rollover, and prior
  // failures instead of holding this run's results for the process life.
  function reset() {
    teamsPromise = undefined;
    injuriesPromise = undefined;
    seasons.clear();
  }
  registerEvidenceReset(reset);

  async function espn<T>(path: string): Promise<T> {
    const url = `${base}${path}`;
    const kind = path.startsWith('/injuries') ? 'injury' : 'day';
    const cached = await readEspnCache(url, kind);
    if (cached !== undefined) return cached as T;
    let res: Response;
    try {
      assertNetworkAllowed('espn');
      res = await fetch(url, { signal: linkedTimeout(ESPN_TIMEOUT_MS) });
    } catch (error) {
      rethrowIfStopped(error);
      if (error instanceof OfflineError) throw error;
      throw new Error(espnFailure(error, path));
    }
    if (!res.ok) throw new Error(`ESPN ${path} returned ${res.status}`);
    const body: unknown = await res.json();
    await writeEspnCache(url, body);
    return body as T;
  }

  function loadTeams() {
    teamsPromise ??= (async () => {
      let body: EspnTeamsBody;
      try {
        body = await espn<EspnTeamsBody>(`/teams?limit=${style.teamLimit}`);
      } catch (error) {
        console.error(espnFailure(error, '/teams'));
        return new Map<string, EspnTeam>();
      }
      const rows = body.sports?.[0]?.leagues?.[0]?.teams ?? [];
      const map = new Map<string, EspnTeam>();
      for (const row of rows) {
        const team = row.team ?? row;
        const entry = {
          name: String(team.displayName),
          abbr: String(team.abbreviation),
          id: String(team.id),
          short:
            style.short === 'espn-short'
              ? String(team.shortDisplayName || team.displayName)
              : (String(team.displayName).split(' ').at(-1) ?? String(team.displayName)),
          logo: logoHref(team.logos),
        };
        if (style.match === 'football') {
          map.set(norm(entry.name), entry);
          continue;
        }
        const keys = [canon(entry.name), canon(String(team.shortDisplayName ?? '')), canon(String(team.name ?? ''))];
        for (const key of keys) {
          if (key && !map.has(key)) map.set(key, entry);
        }
      }
      return map;
    })();
    return teamsPromise;
  }

  function findTeam(teams: Map<string, EspnTeam>, name: string) {
    if (style.match === 'football') {
      const key = norm(name);
      return teams.get(key) ?? teams.get(aliasForKey(key) ?? '');
    }
    const key = canon(name);
    const direct = teams.get(key) ?? teams.get(aliasForKey(key) ?? '');
    if (direct) return direct;
    if (key.length < 4) return undefined;
    const hits = new Map<string, EspnTeam>();
    for (const [teamKey, team] of teams) {
      if (teamKey.length < 4) continue;
      if (teamKey.includes(key) || key.includes(teamKey)) hits.set(team.id, team);
    }
    return hits.size === 1 ? [...hits.values()][0] : undefined;
  }

  function injuryRank(injury: Injury) {
    const quarterback = injury.pos === 'QB' ? 0 : 5;
    const status =
      injury.status === 'Out'
        ? 0
        : injury.status === 'Doubtful'
          ? 1
          : injury.status === 'Questionable'
            ? 2
            : injury.status === 'Injured Reserve'
              ? 3
              : 4;
    return quarterback + status;
  }

  // NFL reports list a lot of healthy scratches as Out, Coach's Decision.
  // Those are not injuries. Keep real designations and injured reserve.
  function isScratch(raw: EspnInjuryRaw) {
    const type = String(raw.details?.type ?? '');
    return /coach'?s decision|not injury related|^rest$/i.test(type);
  }

  function injuryDetail(raw: EspnInjuryRaw): string {
    const side = raw.details?.side;
    const type = raw.details?.type;
    const bits = [side, type].filter((part): part is string => Boolean(part) && part !== 'Not Specified');
    let text = bits.join(' ');
    const notable =
      raw.status === 'Out' || raw.status === 'Injured Reserve' || raw.athlete?.position?.abbreviation === 'QB';
    const comment = String(raw.shortComment ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    if (notable && comment) {
      const clip = comment.length > 140 ? `${comment.slice(0, 137)}...` : comment;
      text = text ? `${text}. ${clip}` : clip;
    }
    return text;
  }

  function shortInjuryComment(raw: EspnInjuryRaw): string | null {
    const comment = String(raw.shortComment ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!comment) return null;
    return comment.length > 80 ? `${comment.slice(0, 77)}...` : comment;
  }

  function loadInjuries() {
    injuriesPromise ??= (async (): Promise<InjuryReport> => {
      let body: EspnInjuriesBody;
      try {
        body = await espn<EspnInjuriesBody>('/injuries');
      } catch (error) {
        const reason = espnFailure(error, '/injuries');
        console.error(reason);
        // A failed report is unavailable, not clean (R02).
        return { state: 'unavailable', reason, map: new Map<string, Injury[]>() };
      }
      // A non-array report is a shape change, not a clean bill of health:
      // it reads as unavailable like a failed read, never as empty (E12).
      const groups = body?.injuries;
      if (!Array.isArray(groups)) {
        const reason = 'ESPN /injuries returned a malformed report: injuries is not an array';
        console.error(reason);
        return { state: 'unavailable' as const, reason, map: new Map<string, Injury[]>() };
      }
      const map = new Map<string, Injury[]>();
      for (const group of groups) {
        const rawList = group?.injuries;
        if (rawList != null && !Array.isArray(rawList)) {
          const reason = 'ESPN /injuries returned a malformed report: a team injuries list is not an array';
          console.error(reason);
          return { state: 'unavailable' as const, reason, map: new Map<string, Injury[]>() };
        }
        const list: Injury[] = [];
        for (const raw of rawList ?? []) {
          const status = String(raw?.status ?? '');
          if (!status || status === 'Active') continue;
          if (status === 'Out' && isScratch(raw)) continue;
          list.push({
            player: String(raw.athlete?.displayName ?? 'Unknown'),
            pos: String(raw.athlete?.position?.abbreviation ?? ''),
            status,
            detail: injuryDetail(raw),
            comment: shortInjuryComment(raw),
          });
        }
        list.sort((a, b) => injuryRank(a) - injuryRank(b));
        const label = String(group?.displayName ?? '');
        map.set(style.match === 'football' ? norm(label) : canon(label), list);
      }
      return { state: 'ok' as const, reason: null, map };
    })();
    return injuriesPromise;
  }

  function points(score: EspnScore): number {
    if (typeof score === 'number') return score;
    if (typeof score === 'string') return Number(score);
    return Number(score?.value ?? score?.displayValue ?? NaN);
  }

  function loadSeason(team: EspnTeam) {
    const cached = seasons.get(team.id);
    if (cached) return cached;
    const pending = (async (): Promise<Season | null> => {
      const route = style.schedule === 'nfl-abbr' ? team.abbr.toLowerCase() : team.id;
      const path = `/teams/${route}/schedule`;
      let body: EspnScheduleBody;
      try {
        body = await espn<EspnScheduleBody>(path);
      } catch (error) {
        console.error(`${team.name}: ${espnFailure(error, path)}`);
        return null;
      }
      const games: Played[] = [];
      for (const event of body.events ?? []) {
        if (style.schedule === 'nfl-abbr') {
          const seasonType = event.seasonType?.type;
          if (seasonType !== 2 && seasonType !== 3) continue;
        }
        const comp = event.competitions?.[0];
        if (!comp?.status?.type?.completed) continue;
        const sides = comp.competitors ?? [];
        const us = sides.find(
          (side: EspnCompetitor) => side.team?.abbreviation === team.abbr || String(side.team?.id ?? '') === team.id,
        );
        const them = sides.find((side: EspnCompetitor) => side !== us);
        if (!us || !them) continue;
        const pointsFor = points(us.score);
        const pointsAgainst = points(them.score);
        const tie = pointsFor === pointsAgainst;
        games.push({
          date: Date.parse(String(event.date ?? '')),
          win: us.winner === true || (!tie && pointsFor > pointsAgainst),
          tie,
          pointsFor,
          pointsAgainst,
          opp: String(them.team?.abbreviation ?? 'OPP'),
          home: us.homeAway === 'home',
        });
      }
      games.sort((a, b) => a.date - b.date);
      return { name: team.name, abbr: team.abbr, games };
    })();
    seasons.set(team.id, pending);
    return pending;
  }

  function recordOf(games: Played[]) {
    let wins = 0,
      losses = 0,
      ties = 0;
    for (const game of games) {
      if (game.tie) ties += 1;
      else if (game.win) wins += 1;
      else losses += 1;
    }
    // The label keeps a tied record from being read as the W-D-L order the
    // FotMob table uses (R23).
    return ties ? `${wins}-${losses}-${ties} (W-L-T)` : `${wins}-${losses}`;
  }

  function lastFive(games: Played[]) {
    const recent = games.slice(-5).reverse();
    if (!recent.length) return 'no completed games';
    return recent
      .map((game) => {
        const mark = game.tie ? 'T' : game.win ? 'W' : 'L';
        const where = game.home ? 'vs' : 'at';
        return `${mark} ${game.pointsFor}-${game.pointsAgainst} ${where} ${game.opp}`;
      })
      .join(', ');
  }

  function restLabel(games: Played[], commence: number) {
    const previous = [...games].reverse().find((game) => game.date < commence);
    if (!previous) return 'season opener';
    const days = Math.round((commence - previous.date) / 86_400_000);
    if (days >= 12) {
      const gap = style.longRest;
      return `${gap}, ${days} days rest`;
    }
    return `${days} days rest`;
  }

  function recentForm(games: Played[]) {
    const recent = games.slice(-5);
    if (!recent.length) return { margin: null, scored: null, allowed: null, sentence: '' };
    const margin = recent.reduce((sum, game) => sum + game.pointsFor - game.pointsAgainst, 0) / recent.length;
    const scored = recent.reduce((sum, game) => sum + game.pointsFor, 0) / recent.length;
    const allowed = recent.reduce((sum, game) => sum + game.pointsAgainst, 0) / recent.length;
    const sign = margin > 0 ? '+' : '';
    const noun = style.noun;
    const sentence = `Last ${recent.length} games: average margin ${sign}${margin.toFixed(1)}, ${scored.toFixed(1)} ${noun} scored, ${allowed.toFixed(1)} allowed.`;
    return { margin, scored, allowed, sentence };
  }

  function listedFrom(list: Injury[]): ListedInjury[] {
    const rows: ListedInjury[] = [];
    for (const injury of list) {
      if (injury.status !== 'Out' && injury.status !== 'Doubtful' && injury.status !== 'Questionable') continue;
      const name = injury.player.trim();
      if (!name || name === 'Unknown') continue;
      rows.push({ name, status: injury.status, comment: injury.comment });
    }
    return rows;
  }

  function shortInjury(list: Injury[]) {
    if (!list.length) return 'no significant injuries listed';
    const injury = list[0];
    if (!injury) return 'no significant injuries listed';
    const who = injury.pos ? `${injury.player} (${injury.pos})` : injury.player;
    const status = injury.status === 'Injured Reserve' ? 'IR' : injury.status.toLowerCase();
    const type = injury.detail.split('.')[0]?.trim() ?? '';
    const body = type.length > 48 ? `${type.slice(0, 45)}...` : type;
    return body ? `${who} ${status} (${body})` : `${who} ${status}`;
  }

  function injuryText(name: string, list: Injury[]) {
    if (!list.length) return `${name} injury report: nobody listed Out, Doubtful, Questionable, or on injured reserve.`;
    const lines = list.slice(0, 6).map((injury) => {
      const who = injury.pos ? `${injury.player} (${injury.pos})` : injury.player;
      const detail = injury.detail.replace(/\.+$/, '');
      return detail ? `${who} ${injury.status}, ${detail}` : `${who} ${injury.status}`;
    });
    const extra = list.length - lines.length;
    const more = extra > 0 ? `, and ${extra} other${extra === 1 ? '' : 's'} on the report` : '';
    return `${name} injury report: ${lines.join('; ')}${more}.`;
  }

  function markOf(team: EspnTeam): TeamMark {
    return { espnId: team.id, abbr: team.abbr, logo: team.logo };
  }

  async function teamBrief(
    name: string,
    commence: number,
    teams: Map<string, EspnTeam>,
    injuries: InjuryReport,
  ): Promise<{ prose: string; side: SideBrief }> {
    const team = findTeam(teams, name);
    if (!team) {
      // Without a team match the report cannot be checked at all, so it must
      // not read as a clean bill of health (R02).
      const injury = 'injury report unavailable (no ESPN team match)';
      return {
        prose: `${name}: no ESPN team match. No recent games. The injury report could not be matched to ${name}, so injury status is unknown.`,
        side: {
          name,
          short: name,
          record: 'record unavailable',
          rest: 'rest unavailable',
          injury,
          listedInjuries: null,
          margin: null,
          scored: null,
          allowed: null,
        },
      };
    }
    const season = await loadSeason(team);
    // The cutoff is the kickoff: a record, a margin, or a rest count is built
    // from games strictly before it, so a replayed event never sees a result
    // from after its own kickoff, including the target game itself (R03).
    const played = season ? season.games.filter((game) => game.date < commence) : [];
    const reportKey = style.match === 'football' ? norm(team.name) : canon(team.name);
    const report = injuries.state === 'ok' ? (injuries.map.get(reportKey) ?? []) : [];
    // A report read now cannot establish who was out at a kickoff already in
    // the past, so that evidence says it was not captured (R03).
    const historical = commence <= Date.now();
    // A report that was not read stays null. An empty list means it was read
    // and nobody Out, Doubtful, or Questionable was on it.
    const listedInjuries = historical || injuries.state !== 'ok' ? null : listedFrom(report);
    const injury = historical
      ? 'historical injury report unavailable'
      : injuries.state === 'unavailable'
        ? `injury report unavailable (${injuries.reason})`
        : shortInjury(report);
    const current =
      injuries.state === 'unavailable'
        ? `the current report is unavailable (${injuries.reason})`
        : injuryText(team.name, report);
    const injuryProse = historical
      ? `Historical injury evidence was not captured; the current report (not as of kickoff) says ${current}`
      : injuries.state === 'unavailable'
        ? `The injury report is unavailable (${injuries.reason}).`
        : injuryText(team.name, report);
    if (!season) {
      return {
        prose: `${team.name}: schedule unavailable. No recent games. ${injuryProse}`,
        side: {
          name: team.name,
          short: team.short,
          record: 'record unavailable',
          rest: 'rest unavailable',
          injury,
          listedInjuries,
          margin: null,
          scored: null,
          allowed: null,
          mark: markOf(team),
        },
      };
    }
    const record = recordOf(played);
    const rest = restLabel(played, commence);
    const form = recentForm(played);
    return {
      prose: `${team.name} are ${record}, last 5: ${lastFive(played)}, ${rest}. ${form.sentence} ${injuryProse}`,
      side: {
        name: team.name,
        short: team.short,
        record,
        rest,
        injury,
        listedInjuries,
        margin: form.margin,
        scored: form.scored,
        allowed: form.allowed,
        mark: markOf(team),
      },
    };
  }

  async function getBrief(leg: EvidenceLeg): Promise<GameBrief> {
    const [teams, injuries] = await Promise.all([loadTeams(), loadInjuries()]);
    const commence = Date.parse(leg.commence);
    const kick = new Date(commence).toLocaleString('en-US', {
      timeZone: 'America/New_York',
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
    });
    // The evidence is factual only: the claim already asserts the outcome, and
    // this text must not supply the support for it (R01).
    const site = leg.home ? `${leg.team} hosting ${leg.opponent}` : `${leg.team} playing at ${leg.opponent}`;
    const [ours, theirs] = await Promise.all([
      teamBrief(leg.team, commence, teams, injuries),
      teamBrief(leg.opponent, commence, teams, injuries),
    ]);
    return {
      text: `${site}. Kickoff ${kick}. ${ours.prose} ${theirs.prose}`,
      pick: ours.side,
      opponent: theirs.side,
    };
  }

  async function getEvidence(leg: EvidenceLeg): Promise<string> {
    return (await getBrief(leg)).text;
  }

  async function teamAbbr(name: string): Promise<string | null> {
    const teams = await loadTeams();
    return findTeam(teams, name)?.abbr ?? null;
  }

  async function teamShort(name: string): Promise<string | null> {
    const teams = await loadTeams();
    return findTeam(teams, name)?.short ?? null;
  }

  async function teamMark(name: string): Promise<TeamMark | null> {
    const teams = await loadTeams();
    const team = findTeam(teams, name);
    return team ? markOf(team) : null;
  }

  async function teamPath(name: string): Promise<string | null> {
    const teams = await loadTeams();
    const team = findTeam(teams, name);
    if (!team) return null;
    return style.schedule === 'nfl-abbr' ? team.abbr.toLowerCase() : team.id;
  }

  async function injuryFor(teamName: string, playerName: string, kickoffMs?: number): Promise<InjuryReading> {
    // A kickoff already in the past has no captured report: the current one
    // cannot establish who was out that day, so it is not read as one (R03).
    if (kickoffMs != null && kickoffMs <= Date.now()) {
      return {
        state: 'unavailable',
        text: null,
        reason: 'the historical report was not captured and the current report is not as of kickoff',
      };
    }
    const [teams, injuries] = await Promise.all([loadTeams(), loadInjuries()]);
    if (injuries.state === 'unavailable') return { state: 'unavailable', text: null, reason: injuries.reason };
    const team = findTeam(teams, teamName);
    if (!team) return { state: 'unmatched', text: null, reason: 'no ESPN team match' };
    const reportKey = style.match === 'football' ? norm(team.name) : canon(team.name);
    const list = injuries.map.get(reportKey) ?? [];
    const key = nameKey(playerName);
    const hit = list.find((injury) => nameKey(injury.player) === key);
    if (!hit) return { state: 'notListed', text: null, reason: null };
    const status = hit.status === 'Injured Reserve' ? 'IR' : hit.status;
    const detail = hit.detail.split('.')[0]?.trim();
    return { state: 'ok', text: detail ? `${status} (${detail})` : status, reason: null };
  }

  return { getBrief, getEvidence, teamAbbr, teamMark, teamPath, teamShort, injuryFor };
}

export type SideBrief = {
  name: string;
  short: string;
  record: string;
  rest: string;
  injury: string;
  /** Out, Doubtful, and Questionable players when this side's report was read. Null when it was not. */
  listedInjuries?: ListedInjury[] | null;
  margin: number | null;
  scored: number | null;
  allowed: number | null;
  /** League table line. Soccer fills this from FotMob. Other sports leave it unset. */
  table?: string;
  /** ESPN id, abbreviation, and logo href when the team list matched. Absent when it did not. */
  mark?: TeamMark;
};

export type GameBrief = {
  text: string;
  pick: SideBrief;
  opponent: SideBrief;
};

const clients = new Map<string, ReturnType<typeof buildClient>>();

export function createEvidence(base: string, style: EvidenceStyle) {
  // The style rides in the identity: two styles over one base must not share
  // a client (R04). The style is fully serializable config, so its values are
  // a stable key.
  const key = `${base}|${Object.values(style).join('|')}`;
  const cached = clients.get(key);
  if (cached) return cached;
  const client = buildClient(base, style);
  clients.set(key, client);
  return client;
}

const nfl = createEvidence(NFL_BASE, NFL_EVIDENCE);

export const getBrief = nfl.getBrief;
export const teamAbbr = nfl.teamAbbr;
export const teamMark = nfl.teamMark;
export const injuryFor = nfl.injuryFor;

export function evidenceFor(espnSlug: string) {
  return createEvidence(`https://site.api.espn.com/apis/site/v2/sports/soccer/${espnSlug}`, SOCCER_EVIDENCE);
}
