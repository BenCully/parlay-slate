// Capture sanitized book fixtures from live book responses (R26).
// Manual step for Ben only: this reads the books directly (no odds cache,
// nothing stored there). It is never run by agents, CI, or `npm run check`.
// Raw bodies land in a temp CAPTURE_DIR via the odds/http.ts hook (and the
// BetMGM curl path), get sanitized here, and only the sanitized shape is
// written under test/fixtures/books/. Read every file before committing it:
// a raw response is the most likely place for a token to end up in git.
//
// run: npm run capture -- <book> <sport>
//   book: fanduel | draftkings | betmgm | caesars
//   sport: an odds key such as soccer_epl or americanfootball_nfl
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { envValue } from '../core/env.js';
import { betmgmFetch } from '../odds/betmgm.js';
import { caesarsFetch } from '../odds/caesars.js';
import { draftkingsFetch } from '../odds/draftkings.js';
import { fanduelFetch } from '../odds/fanduel/index.js';
import { setCaptureDir } from '../odds/http.js';
import { isDirectRun } from './entry.js';
import { scrubText } from './scrub.js';

export const CAPTURE_BOOKS = ['fanduel', 'draftkings', 'betmgm', 'caesars'] as const;
export type CaptureBook = (typeof CAPTURE_BOOKS)[number];

const READERS: Record<CaptureBook, (url: string) => Promise<unknown>> = {
  fanduel: fanduelFetch,
  draftkings: draftkingsFetch,
  betmgm: betmgmFetch,
  caesars: caesarsFetch,
};

const PROPS_MARKETS =
  'player_anytime_td,player_pass_yds,player_rush_yds,player_reception_yds,player_points,player_rebounds,player_assists,player_goal_scorer_anytime,player_shots,player_shots_on_goal';

export function parseCaptureArgs(argv: string[]): { book: CaptureBook; sport: string } {
  const [bookRaw, sport] = argv;
  const book = bookRaw as CaptureBook;
  if (!CAPTURE_BOOKS.includes(book) || !sport || /[/\s]/.test(sport)) {
    throw new Error('Usage: npm run capture -- <fanduel|draftkings|betmgm|caesars> <sport>.');
  }
  return { book, sport };
}

// Keys that never survive sanitizing: credentials, session material, account
// identity, and request headers. Matching is on the folded key name, so
// `publicAccessId`, `x-bwin-accessid`, `accountId`, and `Set-Cookie` all drop.
const DROP_KEY = /token|access|session|cookie|authorization|secret|password|apikey|account|header/i;
const MAX_EVENTS = 3;

function isUrlText(value: string) {
  return /^(?:https?:)?\/\//i.test(value.trim());
}

function scrubString(value: string): string {
  let next = value
    .replace(/(api[-_]?key|accessid|access[-_]?id|token|client_secret|sessionid)=[^&\s]+/gi, '$1=***')
    .replace(/Bearer\s+\S+/gi, 'Bearer ***');
  next = scrubText(next);
  return next;
}

/**
 * Pure sanitizer for a raw book body. Drops credential/session/account and
 * header fields, drops URL-valued fields entirely (a URL can carry a query
 * key), scrubs `key=value` secrets left in other strings, and trims event
 * collections to the first 3 events. Numbers, booleans, and null pass.
 */
export function sanitizeCapture(value: unknown): unknown {
  return sanitizeValue(value, null);
}

function sanitizeValue(value: unknown, key: string | null): unknown {
  if (key !== null && (key === 'events' || key === 'fixtures')) {
    if (Array.isArray(value)) return value.slice(0, MAX_EVENTS).map((item) => sanitizeValue(item, null));
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
          .slice(0, MAX_EVENTS)
          .map(([name, item]) => [name, sanitizeValue(item, null)]),
      );
    }
  }
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const item of value) {
      if (typeof item === 'string' && isUrlText(item)) continue;
      out.push(sanitizeValue(item, null));
    }
    // A top-level array is the event list itself.
    return key === null ? trimArray(out) : out;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [name, item] of Object.entries(value as Record<string, unknown>)) {
      if (DROP_KEY.test(name)) continue;
      if (typeof item === 'string' && isUrlText(item)) continue;
      out[name] = sanitizeValue(item, name);
    }
    return out;
  }
  if (typeof value === 'string') return scrubString(value);
  return value;
}

function trimArray(items: unknown[]): unknown[] {
  // Only trim when the array looks like events, so a short id list survives.
  const looksLikeEvents = items.every((item) => item && typeof item === 'object' && !Array.isArray(item));
  return looksLikeEvents ? items.slice(0, MAX_EVENTS) : items;
}

/** Every object key name anywhere in a value, as a set. */
export function captureKeys(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) captureKeys(item, into);
  } else if (value && typeof value === 'object') {
    for (const [name, item] of Object.entries(value as Record<string, unknown>)) {
      into.add(name);
      captureKeys(item, into);
    }
  }
  return into;
}

/** Added/removed key names between an existing fixture and a fresh capture. */
export function keyDiff(existing: unknown, next: unknown): { added: string[]; removed: string[] } {
  const before = captureKeys(existing);
  const after = captureKeys(next);
  return {
    added: [...after].filter((key) => !before.has(key)).sort(),
    removed: [...before].filter((key) => !after.has(key)).sort(),
  };
}

// The host is a routing shape only: each book client parses the sport and
// event id from the pathname and fetches its own book host (gated in
// odds/http.ts / the BetMGM curl path). No request goes to this host.
const ROUTE_BASE = 'https://odds.invalid/v4/sports';

function slateUrl(sport: string) {
  const from = new Date().toISOString();
  const to = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  return `${ROUTE_BASE}/${sport}/odds?regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=${from}&commenceTimeTo=${to}`;
}

function propsUrl(sport: string, eventId: string) {
  return `${ROUTE_BASE}/${sport}/events/${encodeURIComponent(eventId)}/odds?regions=us&markets=${PROPS_MARKETS}&oddsFormat=american`;
}

function firstEventId(body: unknown): string {
  if (!Array.isArray(body) || !body.length) return '';
  const first = body[0] as { id?: unknown } | null;
  return first && typeof first.id === 'string' ? first.id : '';
}

type CapturedFile = { name: string; text: string };

async function readCaptures(dir: string): Promise<CapturedFile[]> {
  const files: CapturedFile[] = [];
  for (const name of (await readdir(dir)).sort()) {
    if (!name.endsWith('.json')) continue;
    files.push({ name, text: await readFile(join(dir, name), 'utf8') });
  }
  return files;
}

function kindOf(name: string) {
  return name.includes('-props-') ? 'props' : 'slate';
}

/** One slate read and one props read through the book client, cache bypassed. */
export async function captureBook(book: CaptureBook, sport: string): Promise<CapturedFile[]> {
  const dir = await mkdtemp(join(tmpdir(), 'parlay-capture-'));
  setCaptureDir(dir);
  try {
    const read = READERS[book];
    const slate = await read(slateUrl(sport));
    const eventId = firstEventId(slate);
    if (eventId) await read(propsUrl(sport, eventId)).catch(() => null);
    return await readCaptures(dir);
  } finally {
    setCaptureDir(null);
    await rm(dir, { recursive: true, force: true });
  }
}

const fixturesDir = fileURLToPath(new URL('../test/fixtures/books/', import.meta.url));

async function writeFixtures(book: CaptureBook, sport: string, files: CapturedFile[]) {
  const byKind = new Map<string, CapturedFile[]>();
  for (const file of files) {
    const kind = kindOf(file.name);
    byKind.set(kind, [...(byKind.get(kind) ?? []), file]);
  }
  for (const [kind, group] of byKind) {
    for (const file of group) {
      let raw: unknown;
      try {
        raw = JSON.parse(file.text) as unknown;
      } catch {
        console.log(`skip ${file.name}: not JSON`);
        continue;
      }
      const clean = sanitizeCapture(raw);
      // Multiple raw calls can share a kind (FanDuel layout + prices), so
      // only a lone capture takes the plain fixture name.
      const suffix = group.length === 1 ? '' : file.name.replace(/\.json$/, '');
      const outName = suffix ? `${book}-${sport}-${kind}-${suffix}.json` : `${book}-${sport}-${kind}.json`;
      const outPath = join(fixturesDir, outName);
      let existing: unknown = null;
      try {
        existing = JSON.parse(await readFile(outPath, 'utf8')) as unknown;
      } catch {
        existing = null;
      }
      await writeFile(outPath, `${JSON.stringify(clean, null, 2)}\n`);
      if (existing === null) {
        console.log(`wrote test/fixtures/books/${outName} (new fixture; read it before committing)`);
      } else {
        const diff = keyDiff(existing, clean);
        console.log(`wrote test/fixtures/books/${outName}`);
        console.log(
          `  keys added: ${diff.added.length ? diff.added.join(', ') : '(none)'}; removed: ${diff.removed.length ? diff.removed.join(', ') : '(none)'}`,
        );
      }
    }
  }
}

if (isDirectRun(import.meta.url)) {
  try {
    if (envValue('PARLAY_OFFLINE') === '1') {
      throw new Error('PARLAY_OFFLINE=1 blocks book reads. Capture is a manual live step; unset it to run.');
    }
    const { book, sport } = parseCaptureArgs(process.argv.slice(2));
    const files = await captureBook(book, sport);
    if (!files.length) throw new Error('The book answered without a capturable body.');
    await writeFixtures(book, sport, files);
  } catch (error) {
    console.error(error instanceof Error ? scrubText(error.message) : 'Capture failed.');
    process.exit(1);
  }
}
