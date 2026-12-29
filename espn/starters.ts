// NHL starting goalies from the ESPN scoreboard, and MLB probable pitchers from
// that scoreboard when it lists them. Otherwise one cached MLB StatsAPI schedule
// read for the run (personal non-commercial use). Season stats are taken only
// from the payload already in hand. A miss records unavailable and does not throw.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { envValue } from '../core/env.js';
import { assertNetworkAllowed, OfflineError } from '../core/network.js';
import { matchKey, nameKey } from '../shared/names.js';
import type { SavedStarter, SavedStartersGame } from '../shared/saved-slate.js';
import { starterSentence, unavailableStarterSentence } from '../shared/starters.js';
import { easternDay } from '../slate/window.js';
import { type EspnCacheKind, espnCacheFresh } from './cache.js';
import { registerEvidenceReset } from './runtime.js';

const KICKOFF_TOLERANCE_MS = 3 * 60 * 60 * 1000;
const HOSTS = new Set(['site.api.espn.com', 'site.web.api.espn.com', 'statsapi.mlb.com']);
const CACHE_KIND: EspnCacheKind = 'day';

export type StarterGameRef = {
  eventId: string;
  home: string;
  away: string;
  commence: string;
};

type CollectStartersInput = {
  oddsKey: string;
  league: string;
  scoreboard?: string;
  day?: string;
  games: StarterGameRef[];
  /** Append the evidence sentence. Display rows are saved either way. */
  evidence: boolean;
};

type Kind = 'goalie' | 'pitcher';

type SidePick = {
  side: 'home' | 'away';
  name: string;
  starterStatus: SavedStarter['status'];
  era: number | null;
  savePct: number | null;
  goalsAgainstAvg: number | null;
  wins: number | null;
  losses: number | null;
  label: string;
};

type ParsedEvent = {
  when: number;
  homeNames: string[];
  awayNames: string[];
  starters: SidePick[];
};

const scheduleMemo = new Map<string, Promise<unknown>>();
registerEvidenceReset(() => {
  scheduleMemo.clear();
});

/** Unset or any value other than 0 keeps the free reads on. */
function startersDisplayEnabled() {
  return envValue('PARLAY_STARTERS') !== '0';
}

function starterKind(oddsKey: string): Kind | null {
  if (oddsKey === 'icehockey_nhl') return 'goalie';
  if (oddsKey === 'baseball_mlb') return 'pitcher';
  return null;
}

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function num(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = Number(value.replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function foldStat(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9%]+/g, '');
}

function statFrom(node: unknown, keys: string[]): number | null {
  const record = asRecord(node);
  if (!record) return null;
  for (const key of keys) {
    if (key in record) {
      const value = num(record[key]);
      if (value != null) return value;
    }
  }
  const lists = [record.statistics, record.stats];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const row = asRecord(item);
      if (!row) continue;
      const labels = [foldStat(text(row.name)), foldStat(text(row.abbreviation))].filter(Boolean);
      if (labels.some((label) => keys.some((key) => label === foldStat(key)))) {
        const value = num(row.value) ?? num(row.displayValue);
        if (value != null) return value;
      }
      const nested = statFrom(row.stats, keys);
      if (nested != null) return nested;
    }
  }
  return null;
}

function asSavePct(value: number | null) {
  if (value == null) return null;
  if (value > 1 && value <= 100) return value / 100;
  return value;
}

function readStatus(value: unknown): SavedStarter['status'] {
  const record = asRecord(value);
  const raw = (record ? text(record.type) || text(record.name) : text(value)).toLowerCase();
  if (raw === 'confirmed' || raw === 'expected' || raw === 'probable') return raw;
  if (raw.includes('confirm')) return 'confirmed';
  if (raw.includes('expect')) return 'expected';
  if (raw.includes('probab')) return 'probable';
  return 'unknown';
}

function athleteName(row: Record<string, unknown>) {
  const athlete = asRecord(row.athlete);
  return (
    text(athlete?.displayName) ||
    text(athlete?.fullName) ||
    text(row.displayName) ||
    text(row.fullName) ||
    text(row.shortDisplayName)
  );
}

function goalieLabel(team: Record<string, unknown>) {
  return text(team.shortDisplayName) || text(team.displayName) || text(team.location) || text(team.name);
}

function article(value: string) {
  return /^the\s/i.test(value) ? value : `the ${value}`;
}

function pitcherLabel(team: Record<string, unknown>) {
  const nick = text(team.teamName);
  if (nick) return article(nick);
  const name = text(team.name);
  const location = text(team.location);
  // `name` is the ESPN nickname or the StatsAPI club. Do not keep only its last word.
  if (name && name !== location) return article(name);
  const display = text(team.displayName) || name;
  const last = display.split(/\s+/).at(-1) ?? '';
  return last ? article(last) : '';
}

function teamNames(team: Record<string, unknown> | null) {
  if (!team) return [];
  const location = text(team.location);
  const name = text(team.name);
  const joined = [location, name].filter(Boolean).join(' ');
  return [text(team.displayName), text(team.shortDisplayName), text(team.teamName), joined, name].filter(Boolean);
}

function sameName(left: string, right: string) {
  if (!left || !right) return false;
  return matchKey(left) === matchKey(right) || nameKey(left) === nameKey(right);
}

function namesHit(wanted: string, candidates: string[]) {
  return candidates.some((candidate) => sameName(wanted, candidate));
}

function stored(pick: SidePick): SavedStarter {
  return {
    side: pick.side,
    name: pick.name,
    status: pick.starterStatus,
    era: pick.era,
    savePct: pick.savePct,
    goalsAgainstAvg: pick.goalsAgainstAvg,
    wins: pick.wins,
    losses: pick.losses,
  };
}

function fromProbable(row: unknown, side: 'home' | 'away', team: Record<string, unknown>, kind: Kind): SidePick | null {
  const record = asRecord(row);
  if (!record) return null;
  const role = text(record.name);
  const wanted = kind === 'goalie' ? 'probableStartingGoalie' : 'probableStartingPitcher';
  if (role !== wanted) return null;
  const name = athleteName(record);
  if (!name) return null;
  return {
    side,
    name,
    starterStatus: readStatus(record.status),
    era: statFrom(record, ['era', 'earnedRunAverage']),
    savePct: asSavePct(statFrom(record, ['savePct', 'savePercentage', 'sv%'])),
    goalsAgainstAvg: statFrom(record, ['goalsAgainstAverage', 'goalsAgainstAvg', 'gaa']),
    wins: statFrom(record, ['wins', 'win']),
    losses: statFrom(record, ['losses', 'loss']),
    label: kind === 'goalie' ? goalieLabel(team) : pitcherLabel(team),
  };
}

function eventsOf(body: unknown): Record<string, unknown>[] {
  const record = asRecord(body);
  const events = record?.events;
  if (!Array.isArray(events)) return [];
  return events.flatMap((event) => {
    const row = asRecord(event);
    return row ? [row] : [];
  });
}

function parseEspn(body: unknown, kind: Kind): ParsedEvent[] {
  const parsed: ParsedEvent[] = [];
  for (const event of eventsOf(body)) {
    const competition = asRecord(Array.isArray(event.competitions) ? event.competitions[0] : null);
    const competitors = Array.isArray(competition?.competitors) ? competition.competitors : [];
    const home = asRecord(competitors.find((row) => asRecord(row)?.homeAway === 'home') ?? competitors[0]);
    const away = asRecord(competitors.find((row) => asRecord(row)?.homeAway === 'away') ?? competitors[1]);
    const starters: SidePick[] = [];
    for (const side of ['away', 'home'] as const) {
      const competitor = side === 'home' ? home : away;
      const team = asRecord(competitor?.team) ?? {};
      const probables = Array.isArray(competitor?.probables) ? competitor.probables : [];
      for (const probable of probables) {
        const pick = fromProbable(probable, side, team, kind);
        if (!pick) continue;
        starters.push(pick);
        break;
      }
    }
    parsed.push({
      when: Date.parse(text(event.date)),
      homeNames: teamNames(asRecord(home?.team)),
      awayNames: teamNames(asRecord(away?.team)),
      starters,
    });
  }
  return parsed;
}

function payloadHasPitchers(body: unknown) {
  return parseEspn(body, 'pitcher').some((event) => event.starters.length > 0);
}

function parseStatsApi(body: unknown): ParsedEvent[] {
  const record = asRecord(body);
  const dates = Array.isArray(record?.dates) ? record.dates : [];
  const parsed: ParsedEvent[] = [];
  for (const date of dates) {
    const games = asRecord(date)?.games;
    if (!Array.isArray(games)) continue;
    for (const game of games) {
      const row = asRecord(game);
      const teams = asRecord(row?.teams);
      const homeTeam = asRecord(asRecord(teams?.home)?.team) ?? {};
      const awayTeam = asRecord(asRecord(teams?.away)?.team) ?? {};
      const starters: SidePick[] = [];
      for (const side of ['away', 'home'] as const) {
        const sideRow = asRecord(teams?.[side]);
        const team = side === 'home' ? homeTeam : awayTeam;
        const pitcher = asRecord(sideRow?.probablePitcher);
        const name = text(pitcher?.fullName) || text(pitcher?.displayName);
        if (!pitcher || !name) continue;
        starters.push({
          side,
          name,
          starterStatus: 'probable',
          era: statFrom(pitcher, ['era', 'earnedRunAverage']),
          savePct: null,
          goalsAgainstAvg: null,
          wins: statFrom(pitcher, ['wins', 'win']),
          losses: statFrom(pitcher, ['losses', 'loss']),
          label: pitcherLabel(team),
        });
      }
      parsed.push({
        when: Date.parse(text(row?.gameDate)),
        homeNames: teamNames(homeTeam),
        awayNames: teamNames(awayTeam),
        starters,
      });
    }
  }
  return parsed;
}

type EventMatch = {
  event: ParsedEvent;
  /** True only when the clubs matched with home and away reversed. */
  swapped: boolean;
};

function matchEvent(events: ParsedEvent[], game: StarterGameRef): EventMatch | undefined {
  const kickoff = Date.parse(game.commence);
  let best: { event: ParsedEvent; delta: number; swapped: boolean } | undefined;
  for (const event of events) {
    if (!Number.isFinite(kickoff) || !Number.isFinite(event.when)) continue;
    const delta = Math.abs(event.when - kickoff);
    if (delta > KICKOFF_TOLERANCE_MS) continue;
    const direct = namesHit(game.home, event.homeNames) && namesHit(game.away, event.awayNames);
    const swapped = namesHit(game.home, event.awayNames) && namesHit(game.away, event.homeNames);
    if (!direct && !swapped) continue;
    if (!best || delta < best.delta) best = { event, delta, swapped: swapped && !direct };
  }
  return best ? { event: best.event, swapped: best.swapped } : undefined;
}

function alignToOdds(event: ParsedEvent): ParsedEvent {
  return {
    ...event,
    starters: event.starters.map((starter) => ({
      ...starter,
      side: starter.side === 'home' ? 'away' : 'home',
    })),
  };
}

function labelsOf(event: ParsedEvent | undefined) {
  return {
    home: event?.starters.find((starter) => starter.side === 'home')?.label ?? '',
    away: event?.starters.find((starter) => starter.side === 'away')?.label ?? '',
  };
}

function usedGame(
  game: StarterGameRef,
  match: EventMatch | undefined,
  input: CollectStartersInput,
  kind: Kind,
): SavedStartersGame {
  // Keep the game. A feed that lists the clubs backwards still belongs on this odds matchup.
  const event = match ? (match.swapped ? alignToOdds(match.event) : match.event) : undefined;
  const starters = (event?.starters ?? []).map(stored);
  const sentence = input.evidence ? starterSentence(starters, labelsOf(event), kind) : null;
  return { eventId: game.eventId, league: input.league, status: 'used', starters, sentence };
}

function missedGame(
  game: StarterGameRef,
  input: CollectStartersInput,
  kind: Kind,
  reason: NonNullable<SavedStartersGame['reason']>,
): SavedStartersGame {
  return {
    eventId: game.eventId,
    league: input.league,
    status: 'unavailable',
    reason,
    sentence: input.evidence ? unavailableStarterSentence(kind) : null,
  };
}

function cacheDir() {
  const cachedDir = envValue('ESPN_CACHE_DIR');
  if (cachedDir) return cachedDir;
  const root = envValue('PARLAY_DATA_ROOT');
  if (root) return `${root.replace(/\/$/, '')}/espn-cache`;
  return fileURLToPath(new URL('../espn-cache/', import.meta.url));
}

function cacheFile(url: string) {
  const hash = createHash('sha256').update(url).digest('hex').slice(0, 20);
  return `${cacheDir()}/${hash}.json`;
}

async function readStarterCache(url: string): Promise<unknown | undefined> {
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    return undefined;
  }
  if (!HOSTS.has(host)) return undefined;
  try {
    const record = JSON.parse(await readFile(cacheFile(url), 'utf8')) as { savedAt?: string; body?: unknown };
    if (!record?.savedAt || !espnCacheFresh(record.savedAt, CACHE_KIND)) return undefined;
    return record.body;
  } catch {
    return undefined;
  }
}

async function writeStarterCache(url: string, body: unknown) {
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    return;
  }
  if (!HOSTS.has(host) || body == null) return;
  const file = cacheFile(url);
  try {
    await mkdir(cacheDir(), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    await writeFile(temp, `${JSON.stringify({ savedAt: new Date().toISOString(), body })}\n`);
    await rename(temp, file);
  } catch {
    console.error('Starter cache was not written.');
  }
}

async function cachedGet(url: string): Promise<unknown> {
  assertNetworkAllowed('espn');
  const cached = await readStarterCache(url);
  if (cached !== undefined) return cached;
  const response = await fetch(url, {
    signal: AbortSignal.timeout(8_000),
    headers: { accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`Starter read returned ${response.status}.`);
  const body = (await response.json()) as unknown;
  await writeStarterCache(url, body);
  return body;
}

function scoreboardUrl(base: string, day?: string) {
  const url = new URL(base);
  if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) url.searchParams.set('dates', day.replaceAll('-', ''));
  return url.toString();
}

function scheduleDay(day: string | undefined, games: StarterGameRef[]) {
  if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) return day;
  for (const game of games) {
    const parsed = Date.parse(game.commence);
    if (Number.isFinite(parsed)) {
      const stamp = easternDay(parsed);
      if (stamp) return stamp;
    }
  }
  return easternDay(Date.now());
}

function scheduleOnce(date: string) {
  const url = `https://statsapi.mlb.com/api/v1/schedule?sportId=1&date=${date}&hydrate=probablePitcher`;
  const existing = scheduleMemo.get(url);
  if (existing) return existing;
  const pending = cachedGet(url).catch((error: unknown) => {
    scheduleMemo.delete(url);
    throw error;
  });
  scheduleMemo.set(url, pending);
  return pending;
}

async function loadEvents(input: CollectStartersInput, kind: Kind): Promise<ParsedEvent[]> {
  let espn: unknown = null;
  if (input.scoreboard) espn = await cachedGet(scoreboardUrl(input.scoreboard, input.day));
  if (kind === 'goalie') return parseEspn(espn, 'goalie');
  if (espn && payloadHasPitchers(espn)) return parseEspn(espn, 'pitcher');
  const day = scheduleDay(input.day, input.games);
  if (!day) return [];
  return parseStatsApi(await scheduleOnce(day));
}

/** NHL and MLB games, or undefined when the sport is neither or the reads are off. */
export async function collectStarters(input: CollectStartersInput): Promise<SavedStartersGame[] | undefined> {
  const kind = starterKind(input.oddsKey);
  if (!kind || !startersDisplayEnabled()) return undefined;
  if (kind === 'goalie' && !input.scoreboard) {
    return input.games.map((game) => missedGame(game, input, kind, 'no-scoreboard'));
  }
  try {
    const events = await loadEvents(input, kind);
    return input.games.map((game) => usedGame(game, matchEvent(events, game), input, kind));
  } catch (error) {
    const reason = error instanceof OfflineError ? 'offline' : 'fetch-failed';
    return input.games.map((game) => missedGame(game, input, kind, reason));
  }
}
