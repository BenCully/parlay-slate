// Disk cache for odds responses. The key is the request path with apiKey removed.
// Old Odds API files keep that hash as the file name. Any other source adds its id as a prefix.
// A hit does not call the network. The live Odds API is not called.
// A slate whose kickoff window moved still counts when that save covers the new window, for the games inside it.
// An empty slate loses that lookup while a non-empty sibling is still fresh.
// The empty file is used when it is the only fresh one. An exact request hash still wins.
// odds=YYYY-MM-DD reads that Eastern day's saves even after the lifetime, and does not fetch.
// ODDS_CACHE_HOURS, ODDS_CACHE, and ODDS_CACHE_DIR come from .env.settings.
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { inWindow } from './http.js';
import { appendQuota, quotaEntry } from './quota.js';
import { easternDay } from '../slate/window.js';
import { bookLabel } from './books.js';
import { betmgmFetch, hardEmptyBetMgm } from './betmgm.js';
import { caesarsFetch, hardEmptyCaesars } from './caesars.js';
import { booksFetch, sportKeyOf } from './direct.js';
import { draftkingsFetch, hardEmptyDraftKings } from './draftkings.js';
import { fanduelFetch, hardEmptyFanDuel } from './fanduel.js';
import type { SourceCoverage } from '../shared/saved-slate.js';
import { envIs, envRaw, envValue } from '../core/env.js';

const DEFAULT_HOURS = 24 * 7;

/** The quote lifetime in hours: 168 unless ODDS_CACHE_HOURS is set. Replay
 *  retention is separate and stays as it is (R15). */
export function oddsLifetimeHours() {
  return maxAgeMs() / 3_600_000;
}

/**
 * One book's outcome for one read (R15/R22). The reason is a sanitized
 * sentence: no request URL and no key. A 403, a real empty board, an
 * unsupported sport, and a changed payload keep distinct reasons.
 */
export type BookRead = {
  /** Canonical book label, such as FanDuel or Caesars. */
  book: string;
  state: 'answered' | 'empty' | 'unsupported' | 'failed';
  reason: string | null;
};

/** Group one request's book reads into the saved coverage shape. */
export function buildCoverage(input: {
  configured: string;
  used: string | null;
  reads: BookRead[];
  at: string;
}): SourceCoverage {
  const attempted: string[] = [];
  const answered: string[] = [];
  const empty: string[] = [];
  const unsupported: string[] = [];
  const failed: string[] = [];
  for (const read of input.reads) {
    if (!attempted.includes(read.book)) attempted.push(read.book);
    if (read.state === 'answered' && !answered.includes(read.book)) answered.push(read.book);
    else if (read.state === 'empty' && !empty.includes(read.book)) empty.push(read.book);
    else if (read.state === 'unsupported' && !unsupported.includes(read.book)) unsupported.push(read.book);
    else if (read.state === 'failed' && !failed.includes(read.book)) failed.push(read.book);
  }
  const first =
    input.reads.find((read) => read.state === 'failed' && read.reason) ??
    input.reads.find((read) => read.state === 'unsupported' && read.reason) ??
    input.reads.find((read) => read.state === 'empty' && read.reason);
  return {
    configured: input.configured,
    used: input.used,
    attempted,
    answered,
    empty,
    unsupported,
    failed,
    reason: first?.reason ?? null,
    at: input.at,
  };
}

const DIRECT_SOURCES = new Set(['fanduel', 'draftkings', 'betmgm', 'caesars', 'books']);

const MERGED_LABELS = [
  ['fanduel', 'FanDuel'],
  ['draftkings', 'DraftKings'],
  ['betmgm', 'BetMGM'],
  ['caesars', 'Caesars'],
] as const;

const mergedHealth = new Map<string, 'ok' | 'failed'>();

/** A merged read names a book that threw. A later success in this process puts it back on the header. */
export function recordMergedBook(id: (typeof MERGED_LABELS)[number][0], ok: boolean) {
  if (ok) mergedHealth.set(id, 'ok');
  else if (mergedHealth.get(id) !== 'ok') mergedHealth.set(id, 'failed');
}

export function resetMergedBooks() {
  mergedHealth.clear();
}

/** Which price source fills a live run. Unset is the four books. `the-odds-api` only reads old saves. */
export function oddsSource() {
  const value = envValue('ODDS_SOURCE') ?? '';
  if (!value) return 'books';
  if (DIRECT_SOURCES.has(value) || value === 'the-odds-api') return value;
  throw new Error(`Unknown ODDS_SOURCE "${value}". Use books, fanduel, draftkings, betmgm, or caesars.`);
}

export function isDirectOddsSource(source = oddsSource()) {
  return source !== 'the-odds-api';
}

/** Formula 1 is posted on FanDuel only. That sport keeps FanDuel prices for every source, including an old Odds API replay. */
export function oddsRequestSource(url: string) {
  let sport = '';
  try {
    sport = /\/sports\/([^/]+)/.exec(new URL(url, 'https://api.the-odds-api.com').pathname)?.[1] ?? '';
  } catch {
    sport = '';
  }
  if (sport === 'motorsport_f1') return 'fanduel';
  return oddsSource();
}

/** Screen and error name for a stored source id. An unknown id stays blank. */
export function oddsSourceLabel(source: string | undefined) {
  if (source === 'fanduel') return 'FanDuel';
  if (source === 'draftkings') return 'DraftKings';
  if (source === 'betmgm') return 'BetMGM';
  if (source === 'caesars') return 'Caesars';
  if (source === 'books') {
    const names = MERGED_LABELS.filter(([id]) => mergedHealth.get(id) !== 'failed').map(([, label]) => label);
    return names.join(' · ');
  }
  if (source === 'the-odds-api') return 'The Odds API';
  return '';
}

/** Replay command for one saved day. A shell prefix overrides a different ODDS_SOURCE in .env. */
export function oddsReplayCommand(day: string, savedSource: string, model: string) {
  const prefix = savedSource === oddsSource() ? '' : `ODDS_SOURCE=${savedSource} `;
  return `${prefix}npm start -- odds=${day} model=${model}`;
}

type CacheRecord = {
  savedAt: string;
  remaining: number | null;
  body: unknown;
  request: string;
  source?: string;
  omitted?: string[];
  /** A merged read where at least one book failed. Fresh for 30 minutes, not the full lifetime. */
  partial?: boolean;
};

export type OddsOutcome = {
  name: string;
  price: number;
  point?: number;
  description?: string;
};

export type OddsMarket = {
  key: string;
  outcomes: OddsOutcome[];
};

export type OddsBook = {
  key: string;
  title?: string;
  markets: OddsMarket[];
};

/** One Odds API event. A slate response is an array of these. A prop response is one of them. */
export type OddsEvent = {
  id: string;
  commence_time: string;
  home_team: string;
  away_team: string;
  bookmakers: OddsBook[];
};

export type OddsResponse = {
  body: OddsEvent[] | OddsEvent | null;
  remaining: number | null;
  cached: boolean;
  savedAt: string;
  /** True when a cacheOnly read found no saved file. */
  skipped?: boolean;
  /** Books left off a merged read. Each sentence names the book. */
  omitted?: string[];
  /** How each book answered this one request (R15). Absent when no read was attempted. */
  reads?: BookRead[];
};

const unexpected = 'Odds API returned an unexpected payload.';

function textOf(value: unknown) {
  return typeof value === 'string' && value.trim() !== '' ? value : '';
}

function parseOutcome(value: unknown): OddsOutcome {
  if (!value || typeof value !== 'object') throw new Error(unexpected);
  const row = value as Record<string, unknown>;
  const name = textOf(row.name);
  // American odds are never below 100 in magnitude: a 0 or +/-1 price would
  // read as a near-certain win, so it is corrupt (R08).
  if (!name || typeof row.price !== 'number' || !Number.isFinite(row.price) || Math.abs(row.price) < 100) {
    throw new Error(unexpected);
  }
  const outcome: OddsOutcome = { name, price: row.price };
  if (row.point != null) {
    if (typeof row.point !== 'number' || !Number.isFinite(row.point)) throw new Error(unexpected);
    outcome.point = row.point;
  }
  if (row.description != null) {
    if (typeof row.description !== 'string') throw new Error(unexpected);
    outcome.description = row.description;
  }
  return outcome;
}

function parseBook(value: unknown): OddsBook {
  if (!value || typeof value !== 'object') throw new Error(unexpected);
  const row = value as Record<string, unknown>;
  const key = textOf(row.key);
  if (!key) throw new Error(unexpected);
  if (row.markets != null && !Array.isArray(row.markets)) throw new Error(unexpected);
  const markets = (Array.isArray(row.markets) ? row.markets : []).map((market) => {
    if (!market || typeof market !== 'object') throw new Error(unexpected);
    const item = market as Record<string, unknown>;
    const marketKey = textOf(item.key);
    if (!marketKey || !Array.isArray(item.outcomes)) throw new Error(unexpected);
    const outcomes = item.outcomes.map(parseOutcome);
    // One market row carries each side once: a duplicated home outcome or a
    // spread paired with itself is corrupt (R08). Alternate lines arrive as
    // separate market rows, so this does not touch them.
    const names = outcomes.map((outcome) => `${outcome.name}:${outcome.description ?? ''}`);
    if (new Set(names).size !== names.length) throw new Error(unexpected);
    return { key: marketKey, outcomes };
  });
  const title = textOf(row.title);
  return { key, ...(title ? { title } : {}), markets };
}

function parseEvent(value: unknown): OddsEvent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(unexpected);
  const row = value as Record<string, unknown>;
  const id = textOf(row.id);
  const commence_time = textOf(row.commence_time);
  const home_team = textOf(row.home_team);
  const away_team = textOf(row.away_team);
  if (!id || !commence_time || !home_team || !away_team) throw new Error(unexpected);
  // A kickoff that is not a real instant would poison every window check (R08).
  if (!Number.isFinite(Date.parse(commence_time))) throw new Error(unexpected);
  if (row.bookmakers != null && !Array.isArray(row.bookmakers)) throw new Error(unexpected);
  const bookmakers = Array.isArray(row.bookmakers) ? row.bookmakers.map(parseBook) : [];
  return { id, commence_time, home_team, away_team, bookmakers };
}

/** A slate is an array of events. A prop response is one event. Anything else throws. */
export function parseOddsBody(body: unknown): OddsEvent[] | OddsEvent {
  if (Array.isArray(body)) return body.map(parseEvent);
  return parseEvent(body);
}

export type SavedOddsSlate = {
  sport: string;
  games: number;
  savedAt: string;
  from: string;
  to: string;
};

export type SavedOddsDay = {
  day: string;
  source: string;
  slates: SavedOddsSlate[];
  props: number;
};

let replayDay: string | null = null;
let oddsFresh = false;

/** Use odds saved on this America/New_York day. A miss throws instead of calling the network. */
export function setOddsReplay(day: string | null) {
  replayDay = day;
}

export function oddsReplayDay() {
  return replayDay;
}

/** Ignore odds-cache until this is set back to false. A direct `--fresh` argument and `ODDS_CACHE=0` still bypass on their own. */
export function setOddsFresh(fresh: boolean) {
  oddsFresh = fresh;
}

function cacheDir() {
  const cachedDir = envValue('ODDS_CACHE_DIR');
  if (cachedDir) return cachedDir;
  const root = envValue('PARLAY_DATA_ROOT');
  if (root) return `${root.replace(/\/$/, '')}/odds-cache`;
  return fileURLToPath(new URL('../odds-cache/', import.meta.url));
}

export function cacheBypass() {
  return oddsFresh || process.argv.includes('--fresh') || envIs('ODDS_CACHE', '0');
}

function maxAgeMs() {
  const raw = envRaw('ODDS_CACHE_HOURS');
  if (raw == null || raw === '') return DEFAULT_HOURS * 3_600_000;
  const hours = Number(raw);
  if (!Number.isFinite(hours) || hours < 0) return DEFAULT_HOURS * 3_600_000;
  return hours * 3_600_000;
}

const PARTIAL_MS = 30 * 60_000;

function recordFresh(record: CacheRecord, saved: number) {
  const age = Date.now() - saved;
  if (record.partial) return age <= PARTIAL_MS;
  return age <= maxAgeMs();
}

export function ageLabel(iso: string) {
  const ms = Date.now() - Date.parse(iso);
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 90) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export function oddsRequestKey(url: string) {
  const parsed = new URL(url);
  for (const name of [...parsed.searchParams.keys()]) {
    if (/api.?key/i.test(name)) parsed.searchParams.delete(name);
  }
  parsed.searchParams.sort();
  const request = `${parsed.pathname}?${parsed.searchParams.toString()}`;
  const hash = createHash('sha256').update(request).digest('hex').slice(0, 20);
  return { request, hash };
}

/** Odds API files keep the legacy hash. Any other source is prefixed so the two do not share a file. */
export function oddsCacheName(hash: string, source = oddsSource()) {
  return source === 'the-odds-api' ? `${hash}.json` : `${source}-${hash}.json`;
}

/** Same sport and markets, ignoring the kickoff window. That window shifts every run. */
export function oddsSlateFamily(request: string) {
  const parsed = new URL(request, 'https://api.the-odds-api.com');
  parsed.searchParams.delete('commenceTimeFrom');
  parsed.searchParams.delete('commenceTimeTo');
  parsed.searchParams.sort();
  return `${parsed.pathname}?${parsed.searchParams.toString()}`;
}

async function readHit(file: string, source: string): Promise<CacheRecord | null> {
  let raw: string;
  try {
    raw = await readFile(file, 'utf8');
  } catch {
    return null;
  }
  let record: CacheRecord;
  try {
    record = JSON.parse(raw) as CacheRecord;
  } catch {
    return null;
  }
  const saved = Date.parse(record?.savedAt ?? '');
  if (!Number.isFinite(saved) || !recordFresh(record, saved)) return null;
  if (record.body == null) return null;
  if (recordedSource(record) !== source) return null;
  return record;
}

/** Saves written before the source field are Odds API responses. */
function recordedSource(record: CacheRecord) {
  return record.source ?? 'the-odds-api';
}

function sportOf(request: string) {
  return /\/sports\/([^/]+)/.exec(request.split('?')[0] ?? '')?.[1] ?? 'that request';
}

function requestLabel(request: string) {
  return request.includes('/events/') ? `${sportOf(request)} props` : sportOf(request);
}

function sameSavedRequest(saved: string, want: string) {
  if (saved.includes('/events/') || want.includes('/events/')) return saved === want;
  return oddsSlateFamily(saved) === oddsSlateFamily(want);
}

/** One read of the cache directory per call. The API process never writes these
 *  files, so a memoized copy would hide days a worker saved after it started. */
async function readCatalog(): Promise<CacheRecord[]> {
  return readAll();
}

async function readAll(): Promise<CacheRecord[]> {
  let names: string[];
  try {
    names = await readdir(cacheDir());
  } catch {
    return [];
  }
  const records: CacheRecord[] = [];
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    let record: CacheRecord;
    try {
      record = JSON.parse(await readFile(`${cacheDir()}/${name}`, 'utf8')) as CacheRecord;
    } catch {
      continue;
    }
    // A null body stays in the catalog on purpose: dropping it here made a
    // corrupt save indistinguishable from a missing one on replay. Readers
    // that count games already treat a non-array body as zero.
    if (!record?.request || !Number.isFinite(Date.parse(record.savedAt ?? ''))) continue;
    records.push(record);
  }
  return records;
}

async function readReplay(request: string, source: string): Promise<CacheRecord | null> {
  if (!replayDay) return null;
  const candidates: CacheRecord[] = [];
  let newest: CacheRecord | null = null;
  let newestSaved = -Infinity;
  for (const record of await readCatalog()) {
    if (easternDay(record.savedAt) !== replayDay) continue;
    if (recordedSource(record) !== source) continue;
    if (!sameSavedRequest(record.request, request)) continue;
    candidates.push(record);
    const saved = Date.parse(record.savedAt);
    if (saved > newestSaved) {
      newest = record;
      newestSaved = saved;
    }
  }
  if (!candidates.length) return null;
  const narrowed: CacheRecord[] = [];
  for (const record of candidates) {
    const body = familyBody(record.body, request);
    if (body === null) continue;
    narrowed.push({ ...record, body });
  }
  const chosen = preferFreshRecord(narrowed);
  if (chosen) return chosen;
  if (!newest || !Array.isArray(newest.body)) {
    // A non-array body with no readable kickoff never reached the window
    // check, so it stays for the corrupt-cache error. That includes null and
    // other scalar bodies, which familyBody cannot window-filter either. A
    // valid prop event filtered out by a window is a miss instead: props
    // carry no window params, so only a readable kickoff proves the save was
    // well-formed.
    if (!newest) return null;
    if (newest.body == null || typeof newest.body !== 'object') return newest;
    const kickoff = (newest.body as { commence_time?: unknown }).commence_time;
    if (typeof kickoff !== 'string' || !Number.isFinite(Date.parse(kickoff))) return newest;
    return null;
  }
  return { ...newest, body: [] };
}

function windowOf(request: string) {
  const parsed = new URL(request, 'https://api.the-odds-api.com');
  return {
    from: parsed.searchParams.get('commenceTimeFrom') ?? '',
    to: parsed.searchParams.get('commenceTimeTo') ?? '',
  };
}

/** Eastern days that have saved odds, newest day first. One entry per source. Does not call the network. */
export async function listSavedOdds(): Promise<SavedOddsDay[]> {
  const byDay = new Map<string, { slates: Map<string, SavedOddsSlate>; props: Set<string> }>();
  for (const record of await readCatalog()) {
    const day = easternDay(record.savedAt);
    if (!day) continue;
    const source = recordedSource(record);
    const bucketKey = `${day}\n${source}`;
    const bucket = byDay.get(bucketKey) ?? { slates: new Map(), props: new Set() };
    if (record.request.includes('/events/')) {
      bucket.props.add(record.request.split('?')[0] ?? record.request);
    } else {
      const family = oddsSlateFamily(record.request);
      const current = bucket.slates.get(family);
      if (!current || Date.parse(record.savedAt) > Date.parse(current.savedAt)) {
        const window = windowOf(record.request);
        bucket.slates.set(family, {
          sport: sportOf(record.request),
          games: Array.isArray(record.body) ? record.body.length : 0,
          savedAt: record.savedAt,
          from: window.from,
          to: window.to,
        });
      }
    }
    byDay.set(bucketKey, bucket);
  }
  return [...byDay.entries()]
    .sort((a, b) => {
      const [dayA, sourceA] = a[0].split('\n');
      const [dayB, sourceB] = b[0].split('\n');
      const byDayOrder = (dayB ?? '').localeCompare(dayA ?? '');
      if (byDayOrder !== 0) return byDayOrder;
      if (sourceA === sourceB) return 0;
      if (sourceA === 'the-odds-api') return -1;
      if (sourceB === 'the-odds-api') return 1;
      return (sourceA ?? '').localeCompare(sourceB ?? '');
    })
    .map(([key, bucket]) => {
      const [day, source] = key.split('\n');
      return {
        day: day ?? '',
        source: source ?? 'the-odds-api',
        slates: [...bucket.slates.values()].sort((a, b) => a.sport.localeCompare(b.sport)),
        props: bucket.props.size,
      };
    });
}

function bodyHasGames(body: unknown) {
  if (Array.isArray(body)) return body.length > 0;
  return body != null;
}

/**
 * Newest record, except an empty slate loses to a sibling that still has games.
 * Callers pass records that are already inside the cache lifetime.
 */
export function preferFreshRecord<T extends { savedAt: string; body: unknown }>(records: T[]): T | null {
  let best: T | null = null;
  let bestSaved = -Infinity;
  let bestHasGames = false;
  for (const record of records) {
    const saved = Date.parse(record.savedAt);
    if (!Number.isFinite(saved)) continue;
    const hasGames = bodyHasGames(record.body);
    const newer = saved > bestSaved;
    const better = best == null || (hasGames && !bestHasGames) || (hasGames === bestHasGames && newer);
    if (!better) continue;
    best = record;
    bestSaved = saved;
    bestHasGames = hasGames;
  }
  return best;
}

async function readFamily(request: string, source: string): Promise<CacheRecord | null> {
  const want = oddsSlateFamily(request);
  let names: string[];
  try {
    names = await readdir(cacheDir());
  } catch {
    return null;
  }
  const hits: CacheRecord[] = [];
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const hit = await readHit(`${cacheDir()}/${name}`, source);
    if (!hit?.request || oddsSlateFamily(hit.request) !== want) continue;
    if (!windowCovers(hit.request, request)) continue;
    hits.push(hit);
  }
  return preferFreshRecord(hits);
}

async function store(file: string, record: CacheRecord) {
  await mkdir(cacheDir(), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify(record)}\n`);
  await rename(temp, file);
}

function sourceName(source: string) {
  return oddsSourceLabel(source) || 'The Odds API';
}

async function replayMissError(request: string, source: string) {
  const others: string[] = [];
  for (const record of await readCatalog()) {
    if (!replayDay || easternDay(record.savedAt) !== replayDay) continue;
    const saved = recordedSource(record);
    if (saved === source || others.includes(saved)) continue;
    if (!sameSavedRequest(record.request, request)) continue;
    others.push(saved);
  }
  const missed = `No ${sourceName(source)} odds saved on ${replayDay} for ${requestLabel(request)}.`;
  if (!others.length) return `${missed} Nothing was fetched.`;
  const named = others.map((item) => sourceName(item));
  const list = named.length === 1 ? named[0] : `${named.slice(0, -1).join(', ')} and ${named.at(-1)}`;
  const replay =
    others.length === 1
      ? `Replay with ODDS_SOURCE=${others[0]}.`
      : `Replay with ${others.map((item) => `ODDS_SOURCE=${item}`).join(' or ')}.`;
  return `${missed} That day was saved by ${list}. ${replay} Nothing was fetched.`;
}

const READER_COUNT = 4;

async function readDirect(source: string, url: string) {
  const sportKey = sportKeyOf(url);
  if (source === 'fanduel') {
    const body = (await fanduelFetch(url)) as unknown;
    return {
      body,
      omitted: [] as string[],
      failed: [] as string[],
      reads: singleReads(source, body, sportKey),
    };
  }
  if (source === 'draftkings') {
    const body = await draftkingsFetch(url);
    return {
      body,
      omitted: [] as string[],
      failed: [] as string[],
      reads: singleReads(source, body, sportKey),
    };
  }
  if (source === 'betmgm') {
    const body = await betmgmFetch(url);
    return {
      body,
      omitted: [] as string[],
      failed: [] as string[],
      reads: singleReads(source, body, sportKey),
    };
  }
  if (source === 'caesars') {
    const body = await caesarsFetch(url);
    return {
      body,
      omitted: [] as string[],
      failed: [] as string[],
      reads: singleReads(source, body, sportKey),
    };
  }
  const merged = await booksFetch(url);
  const failed = new Set(merged.failed);
  recordMergedBook('fanduel', !failed.has('FanDuel'));
  recordMergedBook('draftkings', !failed.has('DraftKings'));
  recordMergedBook('betmgm', !failed.has('BetMGM'));
  recordMergedBook('caesars', !failed.has('Caesars'));
  if (merged.failed.length === READER_COUNT) throw new Error(`${merged.omitted.join(' ')} Nothing was fetched.`);
  return { body: merged.body, omitted: merged.omitted, failed: merged.failed, reads: merged.reads };
}

const HARD_EMPTY: Record<string, (sportKey: string) => boolean> = {
  fanduel: hardEmptyFanDuel,
  draftkings: hardEmptyDraftKings,
  betmgm: hardEmptyBetMgm,
  caesars: hardEmptyCaesars,
};

/** One book label per bookmaker in the saved body, in first-seen order. */
function answeredReads(body: unknown, source: string): BookRead[] {
  const events = Array.isArray(body) ? body : body ? [body] : [];
  const reads: BookRead[] = [];
  for (const event of events) {
    for (const book of (event as OddsEvent)?.bookmakers ?? []) {
      const label = bookLabel(book);
      if (label && !reads.some((read) => read.book === label))
        reads.push({ book: label, state: 'answered', reason: null });
    }
  }
  if (!reads.length) return [{ book: oddsSourceLabel(source) || source, state: 'empty', reason: null }];
  return reads;
}

/** A saved merged read also names the books that were left out when it was saved. */
function omittedReads(omitted: string[] | undefined): BookRead[] {
  const reads: BookRead[] = [];
  for (const sentence of omitted ?? []) {
    const label = sentence.split(' did not post this league')[0]?.trim() ?? '';
    if (label && !reads.some((read) => read.book === label))
      reads.push({ book: label, state: 'failed', reason: sentence });
  }
  return reads;
}

function singleReads(source: string, body: unknown, sportKey: string): BookRead[] {
  const label = oddsSourceLabel(source) || source;
  if (HARD_EMPTY[source]?.(sportKey)) {
    return [{ book: label, state: 'unsupported', reason: `${label} is not posting this league.` }];
  }
  const emptyBody = Array.isArray(body) ? body.length === 0 : body == null;
  return [{ book: label, state: emptyBody ? 'empty' : 'answered', reason: null }];
}

/** The Odds API sport key in a saved request path. */
function sportKeyFromRequest(request: string) {
  return /\/sports\/([^/]+)/.exec(request.split('?')[0] ?? '')?.[1] ?? '';
}

/**
 * Rebuild each book's outcome from a saved record. The saved body has no
 * `reads` array, so the hard-empty leagues are recovered the way the live read
 * named them: a single source reruns its own hard-empty check, and the merged
 * read names every book that is absent from the body `unsupported` when that
 * book does not post the league, `failed` when the saved `omitted` sentences
 * name it, and `empty` otherwise. A cache hit and an `odds=` replay therefore
 * show the same provider health as the live read (R15/R22), and nothing is
 * fetched and no URL or key is printed.
 */
function savedReads(record: CacheRecord, source: string): BookRead[] {
  if (source === 'the-odds-api') return [...answeredReads(record.body, source), ...omittedReads(record.omitted)];
  const sportKey = sportKeyFromRequest(record.request);
  if (source === 'books') return mergedSavedReads(record, sportKey);
  return singleReads(source, record.body, sportKey);
}

/** One read per book in BOOKS order, rebuilt from a saved merged body. */
function mergedSavedReads(record: CacheRecord, sportKey: string): BookRead[] {
  const events = Array.isArray(record.body) ? record.body : record.body ? [record.body] : [];
  const present = new Set<string>();
  for (const event of events) {
    for (const book of (event as OddsEvent)?.bookmakers ?? []) {
      if (book?.key) present.add(book.key);
    }
  }
  const omitted = omittedReads(record.omitted);
  return MERGED_LABELS.map(([id, label]) => {
    const key = id === 'caesars' ? 'williamhill_us' : id;
    if (present.has(key)) return { book: label, state: 'answered' as const, reason: null };
    const failed = omitted.find((read) => read.book === label);
    if (failed) return failed;
    if (HARD_EMPTY[id]?.(sportKey))
      return {
        book: label,
        state: 'unsupported' as const,
        reason: `${label} is not posting this league.`,
      };
    return { book: label, state: 'empty' as const, reason: null };
  });
}
function requestWindow(request: string) {
  const parsed = new URL(request, 'https://api.the-odds-api.com');
  return {
    from: parsed.searchParams.get('commenceTimeFrom') ?? '',
    to: parsed.searchParams.get('commenceTimeTo') ?? '',
  };
}

/** A missing bound is unbounded. The saved window has to contain the whole request. */
function windowCovers(savedRequest: string, wantRequest: string) {
  const saved = requestWindow(savedRequest);
  const want = requestWindow(wantRequest);
  const covers = (savedBound: string, wantBound: string, end: boolean) => {
    if (!wantBound) return !savedBound;
    if (!savedBound) return true;
    const savedMs = Date.parse(savedBound);
    const wantMs = Date.parse(wantBound);
    if (!Number.isFinite(savedMs) || !Number.isFinite(wantMs)) return false;
    return end ? savedMs >= wantMs : savedMs <= wantMs;
  };
  return covers(saved.from, want.from, false) && covers(saved.to, want.to, true);
}

function eventInRequest(event: unknown, from: string, to: string) {
  if (!event || typeof event !== 'object') return false;
  const time = (event as { commence_time?: unknown }).commence_time;
  return typeof time === 'string' && inWindow(time, from, to);
}

/** Family hits keep the games inside the new window. Null means the save had games and none remain. */
function familyBody(body: unknown, request: string): unknown | null {
  const { from, to } = requestWindow(request);
  if (Array.isArray(body)) {
    const kept = body.filter((event) => eventInRequest(event, from, to));
    if (!kept.length && body.length > 0) return null;
    return kept;
  }
  if (body && typeof body === 'object') return eventInRequest(body, from, to) ? body : null;
  return body;
}

/** A saved body that no longer parses is a corrupt cache, not a network
 *  problem: the message names the cache and there is still no fetch (R08). */
function parseSavedBody(body: unknown): OddsEvent[] | OddsEvent {
  try {
    return parseOddsBody(body);
  } catch {
    throw new Error(
      'The saved odds cache is corrupt: Odds API returned an unexpected payload. Re-run with --fresh or delete the saved file.',
    );
  }
}

export async function oddsGet(
  url: string,
  _init?: RequestInit,
  options?: { cacheOnly?: boolean },
): Promise<OddsResponse> {
  const source = oddsRequestSource(url);
  const identity = oddsRequestKey(url);
  if (replayDay) {
    const hit = await readReplay(identity.request, source);
    if (!hit) throw new Error(await replayMissError(identity.request, source));
    await appendQuota(quotaEntry(identity.request, 'cached', null));
    return {
      body: parseSavedBody(hit.body),
      remaining: null,
      cached: true,
      savedAt: hit.savedAt,
      omitted: hit.omitted,
      reads: savedReads(hit, source),
    };
  }
  const file = `${cacheDir()}/${oddsCacheName(identity.hash, source)}`;
  if (!cacheBypass()) {
    const exact = await readHit(file, source);
    const family = exact ? null : await readFamily(identity.request, source);
    const narrowed = family ? familyBody(family.body, identity.request) : undefined;
    const hit = exact ?? (narrowed == null ? null : { ...family!, body: narrowed });
    if (hit) {
      await appendQuota(quotaEntry(identity.request, 'cached', null));
      return {
        body: parseSavedBody(hit.body),
        remaining: null,
        cached: true,
        savedAt: hit.savedAt,
        omitted: hit.omitted,
        reads: savedReads(hit, source),
      };
    }
  }
  if (options?.cacheOnly) return { body: null, remaining: null, cached: false, savedAt: '', skipped: true };
  // No gate here: a cache miss on a hard-empty league fetches nothing by
  // design. The live fetch points gate instead (odds/http.ts fetchJson,
  // odds/draftkings.ts comments), so offline never reaches the network.
  if (source !== 'the-odds-api') {
    const fetched = await readDirect(source, url);
    let body: OddsEvent[] | OddsEvent;
    try {
      body = parseOddsBody(fetched.body);
    } catch {
      const label = oddsSourceLabel(source) || 'The sportsbook';
      throw new Error(`${label} returned an unexpected payload.`);
    }
    const savedAt = new Date().toISOString();
    const partial = fetched.failed.length > 0;
    const emptySlate = Array.isArray(fetched.body) && fetched.body.length === 0;
    await appendQuota(quotaEntry(identity.request, 'live', null));
    if (!(partial && emptySlate)) {
      await store(file, {
        savedAt,
        remaining: null,
        body: fetched.body,
        request: identity.request,
        source,
        ...(partial ? { partial: true } : {}),
        ...(fetched.omitted.length ? { omitted: fetched.omitted } : {}),
      });
    }
    return {
      body,
      remaining: null,
      cached: false,
      savedAt,
      ...(fetched.omitted.length ? { omitted: fetched.omitted } : {}),
      reads: fetched.reads,
    };
  }
  throw new Error(
    'The Odds API is no longer called. Leave ODDS_SOURCE unset to read the books, or replay a saved day with ODDS_SOURCE=the-odds-api npm start -- odds=YYYY-MM-DD.',
  );
}
