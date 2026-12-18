// League table, expected goals, and unavailable players from FotMob's public web routes.
// No key. A miss leaves the ESPN brief unchanged. The previous match lineup is not a projection.
import { assertNetworkAllowed } from '../../core/network.js';
import { linkedTimeout, rethrowIfStopped } from '../../core/progress.js';
import { clubKey, type EvidenceLeg, type GameBrief } from '../../espn/evidence.js';
import { registerEvidenceReset } from '../../espn/runtime.js';

const EMPTY_INJURY = 'no significant injuries listed';
const NOBODY_LISTED = 'injury report: nobody listed Out, Doubtful, Questionable, or on injured reserve.';
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const LIMIT = 4;

type Split = { place: number; wins: number; draws: number; losses: number };
type Team = {
  id: string;
  name: string;
  shortName: string;
  place: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  gd: number;
  xg: number | null;
  xga: number | null;
  home: Split | null;
  away: Split | null;
};
type Fixture = { id: string; homeId: string; awayId: string; utcTime: string };

/** FotMob payload fields the parsers read. Values stay unknown until the
 *  parsers convert them; the E12 shape checks stay in place. */
type FotmobTableRow = {
  id?: unknown;
  teamId?: unknown;
  name?: unknown;
  shortName?: unknown;
  idx?: unknown;
  wins?: unknown;
  draws?: unknown;
  losses?: unknown;
  played?: unknown;
  goalConDiff?: unknown;
  xg?: unknown;
  xgConceded?: unknown;
};
type FotmobTable = {
  all?: FotmobTableRow[];
  home?: FotmobTableRow[];
  away?: FotmobTableRow[];
  xg?: FotmobTableRow[];
};
type FotmobLeagueBlock = { data?: { table?: FotmobTable; tables?: { table?: FotmobTable }[] } | null };
type FotmobLeagueBody = {
  table?: FotmobLeagueBlock[];
  fixtures?: {
    allMatches?: {
      id?: unknown;
      home?: { id?: unknown } | null;
      away?: { id?: unknown } | null;
      status?: { utcTime?: unknown } | null;
    }[];
  };
};
type FotmobAbsencePlayer = {
  name?: unknown;
  unavailability?: { type?: unknown; expectedReturnDate?: unknown; expectedReturn?: unknown } | null;
};
type FotmobMatchBody = {
  content?: {
    lineup?: {
      homeTeam?: { id?: unknown; unavailable?: unknown } | null;
      awayTeam?: { id?: unknown; unavailable?: unknown } | null;
    } | null;
  } | null;
};
type Absence = { name: string; kind: string; back: string; until: number | null };
type MatchAbsences = { homeId: string; awayId: string; home: Absence[]; away: Absence[] };

export type FotmobLeague = { teams: Team[]; fixtures: Fixture[] };

let active = 0;
const waiters: Array<() => void> = [];

function gate() {
  if (active < LIMIT) {
    active += 1;
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    waiters.push(() => {
      active += 1;
      resolve();
    });
  });
}

function release() {
  active -= 1;
  waiters.shift()?.();
}

function fotmobUrl(path: string, query: Record<string, string>) {
  const url = new URL(path, 'https://www.fotmob.com');
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  if (url.protocol !== 'https:' || url.hostname !== 'www.fotmob.com') return null;
  return url;
}

async function fotmobGet<T>(url: URL, label: string): Promise<T | null> {
  await gate();
  try {
    assertNetworkAllowed('espn');
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      redirect: 'manual',
      signal: linkedTimeout(10_000),
    });
    if (res.status >= 300 && res.status < 400) {
      console.error(`FotMob ${label} redirected.`);
      return null;
    }
    if (!res.ok) {
      console.error(`FotMob ${label} returned ${res.status}.`);
      return null;
    }
    return (await res.json()) as T;
  } catch (error) {
    rethrowIfStopped(error);
    const name = error instanceof Error ? error.name : '';
    console.error(
      name === 'TimeoutError' || name === 'AbortError'
        ? `FotMob ${label} timed out.`
        : `FotMob ${label} did not answer.`,
    );
    return null;
  } finally {
    release();
  }
}

function num(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function text(value: unknown) {
  return String(value ?? '').trim();
}

function splitOf(row: FotmobTableRow | null | undefined): Split | null {
  const place = num(row?.idx);
  const wins = num(row?.wins);
  const draws = num(row?.draws);
  const losses = num(row?.losses);
  if (place == null || wins == null || draws == null || losses == null) return null;
  return { place, wins, draws, losses };
}

function byId(rows: FotmobTableRow[] | null | undefined) {
  const map = new Map<string, FotmobTableRow>();
  if (!Array.isArray(rows)) return map;
  for (const row of rows) {
    const id = text(row?.id ?? row?.teamId);
    if (id && !map.has(id)) map.set(id, row);
  }
  return map;
}

/** One standings block. A split league posts conference tables beside a larger overall table. */
function standings(block: FotmobLeagueBlock | null | undefined): FotmobTable | undefined {
  const data = block?.data;
  if (Array.isArray(data?.table?.all) && data.table.all.length) return data.table;
  let best: FotmobTable | null = null;
  let bestCount = 0;
  const tables = Array.isArray(data?.tables) ? data.tables : [];
  for (const entry of tables) {
    const count = Array.isArray(entry?.table?.all) ? entry.table.all.length : 0;
    if (count > bestCount && entry.table) {
      best = entry.table;
      bestCount = count;
    }
  }
  return best ?? data?.table;
}

export function parseLeague(body: unknown): FotmobLeague | null {
  const payload = body as FotmobLeagueBody | null;
  const blocks = payload?.table;
  // A present-but-non-array field is a shape change, not an empty list. Drop
  // the whole league so the caller falls back to the ESPN brief (E12). A
  // missing field keeps the older degradation below: no rows for that part.
  if (blocks != null && !Array.isArray(blocks)) return null;
  const teams: Team[] = [];
  const seen = new Set<string>();
  for (const block of blocks ?? []) {
    const table = standings(block);
    const all = table?.all;
    if (all != null && !Array.isArray(all)) return null;
    if (
      (table?.home != null && !Array.isArray(table.home)) ||
      (table?.away != null && !Array.isArray(table.away)) ||
      (table?.xg != null && !Array.isArray(table.xg))
    )
      return null;
    const home = byId(table?.home);
    const away = byId(table?.away);
    const xg = byId(table?.xg);
    for (const row of all ?? []) {
      const id = text(row?.id);
      const name = text(row?.name);
      const record = splitOf(row);
      const gd = num(row?.goalConDiff);
      if (!id || !name || !record || gd == null || seen.has(id)) continue;
      seen.add(id);
      const expected = xg.get(id);
      teams.push({
        id,
        name,
        shortName: text(row?.shortName) || name,
        place: record.place,
        played: num(row?.played) ?? 0,
        wins: record.wins,
        draws: record.draws,
        losses: record.losses,
        gd,
        xg: num(expected?.xg),
        xga: num(expected?.xgConceded),
        home: splitOf(home.get(id)),
        away: splitOf(away.get(id)),
      });
    }
  }
  if (!teams.length) return null;
  const allMatches = payload?.fixtures?.allMatches;
  if (allMatches != null && !Array.isArray(allMatches)) return null;
  const fixtures: Fixture[] = [];
  for (const match of allMatches ?? []) {
    const id = text(match?.id);
    const homeId = text(match?.home?.id);
    const awayId = text(match?.away?.id);
    const utcTime = text(match?.status?.utcTime);
    if (!id || !homeId || !awayId || !utcTime) continue;
    fixtures.push({ id, homeId, awayId, utcTime });
  }
  return { teams, fixtures };
}

export function matchClub<T extends { name: string; shortName?: string; id?: string | number }>(
  rows: T[],
  name: string,
): T | undefined {
  const key = clubKey(name);
  if (!key) return undefined;
  const keysOf = (row: T) => [clubKey(row.name), row.shortName ? clubKey(row.shortName) : ''].filter(Boolean);
  const unique = (hits: T[]) => {
    const map = new Map<string, T>();
    hits.forEach((row, index) => {
      map.set(text(row.id) || String(index), row);
    });
    return [...map.values()];
  };
  const direct = unique(rows.filter((row) => keysOf(row).includes(key)));
  if (direct.length === 1) return direct[0];
  if (key.length < 4) return undefined;
  const hits = unique(
    rows.filter((row) =>
      keysOf(row).some((teamKey) => teamKey.length >= 4 && (teamKey.includes(key) || key.includes(teamKey))),
    ),
  );
  return hits.length === 1 ? hits[0] : undefined;
}

function ordinal(place: number) {
  const mod100 = place % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${place}th`;
  if (place % 10 === 1) return `${place}st`;
  if (place % 10 === 2) return `${place}nd`;
  if (place % 10 === 3) return `${place}rd`;
  return `${place}th`;
}

function signed(value: number) {
  return value > 0 ? `+${value}` : String(value);
}

function tableLine(team: Team, atHome: boolean, count: number) {
  // W-D-L is named so the order is not misread against ESPN's W-L-T (R23).
  const parts = [
    `${ordinal(team.place)} of ${count}, ${team.wins}-${team.draws}-${team.losses} W-D-L, ${signed(team.gd)} GD`,
  ];
  if (team.xg != null && team.xga != null && team.played > 0) {
    parts.push(`${(team.xg / team.played).toFixed(1)} xG and ${(team.xga / team.played).toFixed(1)} xGA per game`);
  }
  const split = atHome ? team.home : team.away;
  if (split)
    parts.push(
      `${ordinal(split.place)} ${atHome ? 'at home' : 'away'} (${split.wins}-${split.draws}-${split.losses} W-D-L)`,
    );
  return parts.join(', ');
}

export function pickFixture(league: FotmobLeague, team: string, opponent: string, commence: string) {
  const ours = matchClub(league.teams, team);
  const theirs = matchClub(league.teams, opponent);
  if (!ours || !theirs) return undefined;
  const kick = Date.parse(commence);
  let best: Fixture | undefined;
  let bestGap = Infinity;
  for (const fixture of league.fixtures) {
    const ids = [fixture.homeId, fixture.awayId];
    if (!ids.includes(ours.id) || !ids.includes(theirs.id)) continue;
    const gap = Math.abs(Date.parse(fixture.utcTime) - kick);
    if (gap < bestGap) {
      best = fixture;
      bestGap = gap;
    }
  }
  if (!best || bestGap > 36 * 60 * 60 * 1000) return undefined;
  return best;
}

function parseAbsences(list: unknown): Absence[] {
  if (!Array.isArray(list)) return [];
  const players = list as FotmobAbsencePlayer[];
  const absences: Absence[] = [];
  for (const player of players) {
    const name = text(player?.name);
    if (!name) continue;
    const info = player?.unavailability ?? {};
    const raw = text(info.type);
    const kind = raw === 'suspension' ? 'suspended' : raw === 'injury' ? 'injured' : raw || 'unavailable';
    const until = Date.parse(text(info.expectedReturnDate));
    absences.push({
      name,
      kind,
      back: text(info.expectedReturn),
      until: Number.isFinite(until) ? until : null,
    });
  }
  return absences;
}

export function openAbsences(list: Absence[], kickoff: number) {
  return list.filter((player) => player.until == null || player.until > kickoff);
}

export function absenceText(list: Absence[]) {
  const shown = list
    .slice(0, 2)
    .map((player) =>
      player.back ? `${player.name} ${player.kind}, back ${player.back}` : `${player.name} ${player.kind}`,
    );
  const extra = list.length - shown.length;
  const more = extra > 0 ? `, and ${extra} other${extra === 1 ? '' : 's'}` : '';
  return `${shown.join('; ')}${more}`;
}

function parseMatch(body: unknown): MatchAbsences | null {
  const payload = body as FotmobMatchBody | null;
  const lineup = payload?.content?.lineup;
  const homeTeam = lineup?.homeTeam;
  const awayTeam = lineup?.awayTeam;
  const homeId = text(homeTeam?.id);
  const awayId = text(awayTeam?.id);
  if (!homeId || !awayId) return null;
  return {
    homeId,
    awayId,
    home: parseAbsences(homeTeam?.unavailable),
    away: parseAbsences(awayTeam?.unavailable),
  };
}

export function applyFotmob(
  brief: GameBrief,
  leg: EvidenceLeg,
  league: FotmobLeague,
  absences: MatchAbsences | null,
): GameBrief {
  const pick = matchClub(league.teams, leg.team);
  const opponent = matchClub(league.teams, leg.opponent);
  const count = league.teams.length;
  // A kickoff already in the past has no captured table. The live table is
  // labeled as current instead of passing as kickoff-day evidence (R03).
  const historical = Date.parse(leg.commence) <= Date.now();
  const lineOf = (line: string) => (historical ? `${line} (current table, not as of kickoff)` : line);
  const pickLine = pick ? lineOf(tableLine(pick, leg.home, count)) : '';
  const opponentLine = opponent ? lineOf(tableLine(opponent, !leg.home, count)) : '';
  const kick = Date.parse(leg.commence);
  const forSide = (team: Team | undefined) => {
    if (!absences || !team) return [];
    const list = team.id === absences.homeId ? absences.home : team.id === absences.awayId ? absences.away : [];
    return openAbsences(list, kick);
  };
  const pickOut = forSide(pick);
  const opponentOut = forSide(opponent);
  if (!pickLine && !opponentLine && !pickOut.length && !opponentOut.length) return brief;

  const nextPick = { ...brief.pick };
  const nextOpponent = { ...brief.opponent };
  if (pickLine) nextPick.table = pickLine;
  if (opponentLine) nextOpponent.table = opponentLine;
  let text = brief.text;
  const bits = [
    pickLine ? `${brief.pick.name} ${pickLine}` : '',
    opponentLine ? `${brief.opponent.name} ${opponentLine}` : '',
  ].filter(Boolean);
  if (bits.length) text += ` FotMob table: ${bits.join('. ')}.`;

  const writeAbsence = (side: GameBrief['pick'], list: Absence[]) => {
    if (!list.length) return;
    const sentence = absenceText(list);
    side.injury = side.injury === EMPTY_INJURY ? sentence : `${side.injury}; ${sentence}`;
    const espn = `${side.name} ${NOBODY_LISTED}`;
    const replacement = `${side.name} unavailable: ${sentence}.`;
    text = text.includes(espn) ? text.replace(espn, replacement) : `${text} ${replacement}`;
  };
  writeAbsence(nextPick, pickOut);
  writeAbsence(nextOpponent, opponentOut);
  return { ...brief, text, pick: nextPick, opponent: nextOpponent };
}

export function createFotmob(leagueId: number) {
  let leaguePromise: Promise<FotmobLeague | null> | undefined;
  const matches = new Map<string, Promise<MatchAbsences | null>>();

  // Run-scoped memoization (R04): the next run rechecks the disk cache and
  // prior failures instead of holding this run's reads for the process life.
  registerEvidenceReset(() => {
    leaguePromise = undefined;
    matches.clear();
  });

  function loadLeague() {
    leaguePromise ??= (async () => {
      try {
        const leagueUrl = fotmobUrl('/api/data/leagues', { id: String(leagueId) });
        const body = leagueUrl && Number.isInteger(leagueId) ? await fotmobGet(leagueUrl, `league ${leagueId}`) : null;
        if (!body) return null;
        const league = parseLeague(body);
        if (!league) console.error(`FotMob league ${leagueId} had no table.`);
        return league;
      } catch (error) {
        rethrowIfStopped(error);
        console.error(`FotMob league ${leagueId} could not be read.`);
        return null;
      }
    })();
    return leaguePromise;
  }

  function loadMatch(id: string) {
    const pending = matches.get(id);
    if (pending) return pending;
    const next = (async () => {
      try {
        if (!/^\d+$/.test(id)) return null;
        const matchUrl = fotmobUrl('/api/data/matchDetails', { matchId: id });
        const body = matchUrl ? await fotmobGet(matchUrl, `match ${id}`) : null;
        return body ? parseMatch(body) : null;
      } catch (error) {
        rethrowIfStopped(error);
        console.error(`FotMob match ${id} could not be read.`);
        return null;
      }
    })();
    matches.set(id, next);
    return next;
  }

  async function enrich(leg: EvidenceLeg, getBrief: (leg: EvidenceLeg) => Promise<GameBrief>): Promise<GameBrief> {
    const [briefResult, leagueResult] = await Promise.allSettled([getBrief(leg), loadLeague()]);
    // An ESPN failure still propagates; only the FotMob side falls back to
    // the plain ESPN brief, so a FotMob shape change cannot kill the league (E12).
    if (briefResult.status === 'rejected') throw briefResult.reason;
    const brief = briefResult.value;
    if (leagueResult.status === 'rejected') {
      rethrowIfStopped(leagueResult.reason);
      console.error('FotMob enrichment failed; using the ESPN brief.');
      return brief;
    }
    const league = leagueResult.value;
    if (!league) return brief;
    try {
      const fixture = pickFixture(league, leg.team, leg.opponent, leg.commence);
      const absences = fixture ? await loadMatch(fixture.id) : null;
      return applyFotmob(brief, leg, league, absences);
    } catch (error) {
      rethrowIfStopped(error);
      console.error('FotMob enrichment failed; using the ESPN brief.');
      return brief;
    }
  }

  return { enrich };
}
