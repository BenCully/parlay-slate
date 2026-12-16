// ESPN schedule reader for NFL quarter pace. Returns plain game rows. No verdicts.
// Past seasons live in gitignored runs/nfl-pace-seasons.json, because the ESPN
// file cache drops a page from a previous Eastern day and a finished season
// never changes. The current season goes through the same ESPN page cache the
// briefs use. One request per team per season, at most four at a time.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { envValue } from '../core/env.js';
import { assertNetworkAllowed, OfflineError } from '../core/network.js';
import { resolveDataPaths } from '../core/paths.js';
import { linkedTimeout, rethrowIfStopped } from '../core/progress.js';
import { mapPool } from '../slate/pool.js';
import { easternDay } from '../slate/window.js';
import type { PaceGameRow, PaceGameState, PaceTable } from '../sports/football/pace.js';
import { readEspnCache, writeEspnCache } from './cache.js';
import { registerEvidenceReset } from './runtime.js';

const NFL_BASE = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl';
const TEAM_LIMIT = 32;
const FETCH_LIMIT = 4;
const ESPN_TIMEOUT_MS = 10_000;
/** Regular season only: type 1 is preseason and type 3 is the playoffs. */
const REGULAR_SEASON_TYPE = 2;

function paceCacheFile() {
  const root = envValue('PARLAY_DATA_ROOT');
  if (root) return join(root.replace(/\/$/, ''), 'runs', 'nfl-pace-seasons.json');
  return join(resolveDataPaths().runs, 'nfl-pace-seasons.json');
}

type SeasonCache = { seasons: Record<string, PaceGameRow[]> };

async function readSeasonCache(): Promise<SeasonCache> {
  try {
    const body = JSON.parse(await readFile(paceCacheFile(), 'utf8')) as SeasonCache;
    if (body && typeof body === 'object' && body.seasons && typeof body.seasons === 'object') {
      return { seasons: body.seasons };
    }
  } catch {
    // A missing or broken file starts an empty cache.
  }
  return { seasons: {} };
}

async function writeSeasonCache(cache: SeasonCache) {
  try {
    await mkdir(paceCacheFile().replace(/[/\\][^/\\]*$/, ''), { recursive: true });
    const temp = `${paceCacheFile()}.${process.pid}.tmp`;
    await writeFile(temp, `${JSON.stringify({ seasons: cache.seasons, savedAt: new Date().toISOString() })}\n`);
    await rename(temp, paceCacheFile());
  } catch {
    console.error('The NFL pace season cache was not written.');
  }
}

/** The memoized table for one season year. Past seasons come from the file;
 *  the current season comes from the ESPN page cache and is re-read each
 *  Eastern day. A missing table, or one with a hole, is not kept: the entry
 *  is dropped so the next call reads again, and the map clears with the other
 *  evidence caches between runs. */
const tableMemo = new Map<string, Promise<PaceTable | null>>();

registerEvidenceReset(() => {
  tableMemo.clear();
});

export function loadNflPaceTable(seasonYear: number): Promise<PaceTable | null> {
  const key = `${seasonYear}|${easternDay()}`;
  const existing = tableMemo.get(key);
  if (existing) return existing;
  const pending = buildNflPaceTable(seasonYear)
    .then((built) => {
      // A hole would otherwise stick for the rest of this Eastern day, including
      // in the API process, which does not reset the evidence caches per slip.
      if (!built.table || !built.complete) tableMemo.delete(key);
      return built.table;
    })
    .catch((error) => {
      console.error(`NFL pace table unavailable: ${error instanceof Error ? error.message : 'read failed.'}`);
      tableMemo.delete(key);
      return null;
    });
  tableMemo.set(key, pending);
  if (tableMemo.size > 4) {
    for (const stale of tableMemo.keys()) {
      if (stale !== key) tableMemo.delete(stale);
    }
  }
  return pending;
}

async function espnJson(path: string): Promise<unknown> {
  const url = `${NFL_BASE}${path}`;
  const cached = await readEspnCache(url, 'day');
  if (cached !== undefined) return cached;
  let res: Response;
  try {
    assertNetworkAllowed('espn');
    res = await fetch(url, { signal: linkedTimeout(ESPN_TIMEOUT_MS) });
  } catch (error) {
    rethrowIfStopped(error);
    if (error instanceof OfflineError) throw error;
    throw new Error(`ESPN ${path} did not answer.`);
  }
  if (!res.ok) throw new Error(`ESPN ${path} returned ${res.status}`);
  const body = await res.json();
  await writeEspnCache(url, body);
  return body;
}

async function teamAbbreviations(): Promise<string[]> {
  const body = (await espnJson(`/teams?limit=${TEAM_LIMIT}`)) as {
    sports?: { leagues?: { teams?: { team?: { abbreviation?: unknown } }[] }[] }[];
  };
  const rows = body.sports?.[0]?.leagues?.[0]?.teams ?? [];
  const abbrs = rows
    .map((row) => String(row.team?.abbreviation ?? '').toUpperCase())
    .filter((abbr) => /^[A-Z][A-Z0-9]*$/.test(abbr));
  return [...new Set(abbrs)];
}

async function buildNflPaceTable(seasonYear: number): Promise<{ table: PaceTable | null; complete: boolean }> {
  const abbrs = await teamAbbreviations();
  if (!abbrs.length) return { table: null, complete: false };
  const historySeasons = [seasonYear - 4, seasonYear - 3, seasonYear - 2, seasonYear - 1];
  const cache = await readSeasonCache();
  let dirty = false;
  let complete = true;
  const games: PaceGameRow[] = [];
  for (const season of historySeasons) {
    const saved = cache.seasons[String(season)];
    if (saved?.length) {
      games.push(...saved);
      continue;
    }
    // A past season is frozen only when every finished game has four quarters.
    // A failed team, a failed scoreboard, or a game still missing quarters
    // stays out of the file so the next load can fill the hole.
    const read = await teamRows(abbrs, season);
    if (!read.complete) complete = false;
    if (read.merged.length && read.complete) {
      cache.seasons[String(season)] = read.merged;
      dirty = true;
    }
    games.push(...read.merged);
  }
  if (dirty) await writeSeasonCache(cache);
  // The current season may still be moving: the ESPN page cache keeps it fresh
  // for the day, and it is never written into the season file.
  const current = await teamRows(abbrs, seasonYear);
  if (!current.complete) complete = false;
  games.push(...current.merged);
  if (!games.length) return { table: null, complete: false };
  return { table: { seasonYear, games }, complete };
}

/** One season's rows across every team. A team whose schedule read fails is
 *  missing from the merge instead of ending the table. `complete` is false
 *  when any team failed or any finished game is still missing its quarters. */
async function teamRows(abbrs: string[], season: number): Promise<{ merged: PaceGameRow[]; complete: boolean }> {
  let complete = true;
  const rows = await mapPool(abbrs, FETCH_LIMIT, async (abbr) => {
    try {
      const read = await seasonRows(abbr, season);
      if (!read.complete) complete = false;
      return read.rows;
    } catch (error) {
      rethrowIfStopped(error);
      complete = false;
      console.error(
        `The ${abbr} ${season} schedule was skipped: ${error instanceof Error ? error.message : 'read failed.'}`,
      );
      return [] as PaceGameRow[];
    }
  });
  return { merged: dedupeRows(rows.flat()), complete };
}

function dedupeRows(rows: PaceGameRow[]): PaceGameRow[] {
  const seen = new Set<string>();
  const out: PaceGameRow[] = [];
  for (const row of rows) {
    const key = `${row.season}|${row.date}|${row.home}|${row.away}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out.sort((left, right) => left.date - right.date);
}

// ---------- Schedule parsing ----------

type ScheduleCompetitor = {
  homeAway?: string;
  team?: { abbreviation?: unknown };
  score?: unknown;
  linescores?: unknown;
};

type ScheduleEvent = {
  date?: string;
  seasonType?: { type?: unknown } | number;
  competitions?: {
    status?: { type?: { completed?: unknown } };
    competitors?: ScheduleCompetitor[];
  }[];
};

type PendingGame = {
  date: number;
  home: string;
  away: string;
  homePoints: number;
  awayPoints: number;
};

export type ParsedSchedule = { rows: PaceGameRow[]; pending: PendingGame[] };

/**
 * Parse one team-season schedule payload into plain game rows. Season type 1
 * (preseason) and type 3 (playoffs) are dropped: only the regular season is
 * the rate. A completed game without four numeric quarter values is skipped,
 * or held for the scoreboard fallback.
 */
export function parseScheduleRows(season: number, body: unknown): ParsedSchedule {
  const rows: PaceGameRow[] = [];
  const pending: PendingGame[] = [];
  const events = (body as { events?: unknown[] })?.events;
  if (!Array.isArray(events)) return { rows, pending };
  for (const event of events as ScheduleEvent[]) {
    const seasonType =
      typeof event.seasonType === 'number'
        ? event.seasonType
        : typeof event.seasonType?.type === 'number'
          ? event.seasonType.type
          : null;
    if (seasonType !== REGULAR_SEASON_TYPE) continue;
    const competition = event.competitions?.[0];
    if (!competition?.status?.type?.completed) continue;
    const date = Date.parse(event.date ?? '');
    if (!Number.isFinite(date)) continue;
    const sides = competition.competitors ?? [];
    const home = sides.find((side) => side.homeAway === 'home') ?? null;
    const away = sides.find((side) => side !== home) ?? null;
    if (!home?.team?.abbreviation || !away?.team?.abbreviation) continue;
    const homePoints = numericOf(home.score);
    const awayPoints = numericOf(away.score);
    if (homePoints == null || awayPoints == null) continue;
    const homeAbbr = String(home.team.abbreviation).toUpperCase();
    const awayAbbr = String(away.team.abbreviation).toUpperCase();
    const homeQuarters = quarterValues(home);
    const awayQuarters = quarterValues(away);
    if (!homeQuarters || !awayQuarters) {
      pending.push({ date, home: homeAbbr, away: awayAbbr, homePoints, awayPoints });
      continue;
    }
    rows.push({
      season,
      date,
      home: homeAbbr,
      away: awayAbbr,
      homePoints,
      awayPoints,
      homeQuarters,
      awayQuarters,
    });
  }
  return { rows, pending };
}

function numericOf(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'string') {
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  }
  if (raw && typeof raw === 'object') {
    const holder = raw as { value?: unknown; displayValue?: unknown };
    return numericOf(holder.value ?? holder.displayValue);
  }
  return null;
}

/** The first four numeric linescore values in order: the regulation quarters.
 *  Overtime stays out, and anything else skips the game. */
function quarterValues(side: { linescores?: unknown }): [number, number, number, number] | null {
  const list = side.linescores;
  if (!Array.isArray(list) || list.length < 4) return null;
  const values: number[] = [];
  for (const line of list.slice(0, 4)) {
    const value = numericOf(line);
    if (value == null) return null;
    values.push(value);
  }
  const [first, second, third, fourth] = values;
  if (first === undefined || second === undefined || third === undefined || fourth === undefined) return null;
  return [first, second, third, fourth];
}

/** Eastern YYYYMMDD, the stamp the scoreboard `dates=` parameter takes. */
export function easternStamp(when: number | string | Date) {
  const date = when instanceof Date ? when : new Date(when);
  return date.toLocaleDateString('en-CA', { timeZone: 'America/New_York' }).replaceAll('-', '');
}

async function seasonRows(abbr: string, season: number): Promise<{ rows: PaceGameRow[]; complete: boolean }> {
  const route = abbr.toLowerCase();
  const body = await espnJson(`/teams/${route}/schedule?season=${season}`);
  const parsed = parseScheduleRows(season, body);
  if (!parsed.pending.length) return { rows: parsed.rows, complete: true };
  // The schedule payload carries no linescores: read the scoreboard for those
  // dates instead. A game both reads miss stays out of the table, and the
  // season stays unfrozen so the next load can try the missing dates again.
  const linescores = new Map<string, [number, number, number, number]>();
  const stamps = [...new Set(parsed.pending.map((game) => easternStamp(game.date)))];
  let scoreboardMissed = false;
  const boards = await mapPool(stamps, FETCH_LIMIT, async (stamp) => {
    try {
      return await espnJson(`/scoreboard?dates=${stamp}`);
    } catch (error) {
      rethrowIfStopped(error);
      scoreboardMissed = true;
      return null;
    }
  });
  for (const board of boards) {
    if (board) collectLinescores(board, linescores);
  }
  const rows = parsed.rows;
  let dropped = 0;
  for (const game of parsed.pending) {
    const homeQuarters = linescores.get(`${game.date}|${game.home}`);
    const awayQuarters = linescores.get(`${game.date}|${game.away}`);
    if (!homeQuarters || !awayQuarters) {
      dropped += 1;
      continue;
    }
    rows.push({
      season,
      date: game.date,
      home: game.home,
      away: game.away,
      homePoints: game.homePoints,
      awayPoints: game.awayPoints,
      homeQuarters,
      awayQuarters,
    });
  }
  return { rows, complete: !scoreboardMissed && dropped === 0 };
}

/** Scoreboard competitors' quarter values, keyed by date and abbreviation. */
export function collectLinescores(board: unknown, into: Map<string, [number, number, number, number]>) {
  const events = (board as { events?: ScheduleEvent[] })?.events;
  if (!Array.isArray(events)) return;
  for (const event of events) {
    const date = Date.parse(event.date ?? '');
    if (!Number.isFinite(date)) continue;
    const sides = event.competitions?.[0]?.competitors ?? [];
    for (const side of sides) {
      const abbr = String(side.team?.abbreviation ?? '').toUpperCase();
      if (!abbr) continue;
      const quarters = quarterValues(side);
      if (quarters) into.set(`${date}|${abbr}`, quarters);
    }
  }
}

// ---------- Live scoreboard state (pasted slips only) ----------

export type NflScoreboardGame = {
  /** The scoreboard season type; 3 marks a playoff game. */
  seasonType: number | null;
  /** True when the scoreboard says the game is in progress, even when a full
   *  state could not be read (overtime, a missing clock, a missing score). */
  inProgress: boolean;
  /** Live quarter and score, only when the game is in progress and readable. */
  state: PaceGameState | null;
};

function seasonTypeOf(holder: unknown): number | null {
  const season = (holder as { season?: { type?: unknown } })?.season;
  const type = season as { type?: unknown };
  if (typeof season === 'number') return season;
  if (typeof type?.type === 'number') return type.type;
  return null;
}

/**
 * The scoreboard game matching two abbreviations on the kickoff's Eastern day.
 * Null on any failure: a missing state leaves the pregame band in place. A
 * live state needs quarter 1 through 4, a readable clock, and both scores;
 * overtime, a missing clock, or a missing score returns no state at all while
 * `inProgress` still says the game has started.
 */
export async function nflScoreboardGame(
  homeAbbr: string,
  awayAbbr: string,
  kickoff: string,
): Promise<NflScoreboardGame | null> {
  try {
    const body = await espnJson(`/scoreboard?dates=${easternStamp(kickoff)}`);
    return readScoreboardGame(homeAbbr, awayAbbr, body);
  } catch {
    return null;
  }
}

export function readScoreboardGame(homeAbbr: string, awayAbbr: string, body: unknown): NflScoreboardGame | null {
  const events = (body as { events?: ScheduleEvent[] })?.events;
  if (!Array.isArray(events)) return null;
  const home = homeAbbr.toUpperCase();
  const away = awayAbbr.toUpperCase();
  for (const event of events) {
    const sides = event.competitions?.[0]?.competitors ?? [];
    const homeSide = sides.find((side) => String(side.team?.abbreviation ?? '').toUpperCase() === home);
    const awaySide = sides.find((side) => String(side.team?.abbreviation ?? '').toUpperCase() === away);
    if (!homeSide || !awaySide) continue;
    const seasonType = seasonTypeOf(event) ?? seasonTypeOf(body);
    const status = (
      event as {
        status?: {
          type?: { state?: unknown };
          state?: unknown;
          period?: unknown;
          displayClock?: unknown;
        };
      }
    ).status;
    const inProgress = readStateLabel(status) === 'in';
    const state = inProgress ? readGameState(homeSide, awaySide, status) : null;
    return { seasonType, inProgress, state };
  }
  return null;
}

/** The public scoreboard carries the phase on `status.type.state`; older shapes
 *  put it beside `period` on `status.state`. */
function readStateLabel(status: { type?: { state?: unknown }; state?: unknown } | undefined): string {
  const label = status?.type?.state ?? status?.state;
  return typeof label === 'string' ? label : '';
}

function readGameState(
  homeSide: ScheduleCompetitor,
  awaySide: ScheduleCompetitor,
  status: { period?: unknown; displayClock?: unknown } | undefined,
): PaceGameState | null {
  if (!status) return null;
  const quarter = typeof status.period === 'number' ? status.period : Number(status.period);
  if (!Number.isInteger(quarter) || quarter < 1 || quarter > 4) return null;
  const secondsLeft = clockSeconds(String(status.displayClock ?? ''));
  if (secondsLeft == null) return null;
  const homePoints = numericOf(homeSide.score);
  const awayPoints = numericOf(awaySide.score);
  if (homePoints == null || awayPoints == null) return null;
  return { quarter, secondsLeft, homePoints, awayPoints };
}

function clockSeconds(clock: string): number | null {
  const match = /^(\d+):(\d{1,2})/.exec(clock.trim());
  if (!match) return null;
  const minutes = Number(match[1]);
  const seconds = Number(match[2]);
  if (seconds >= 60) return null;
  return minutes * 60 + seconds;
}
