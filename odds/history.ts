// Append-only price log. A live store writes rows here. A cache hit and a replay do not.
// The odds file a run reads is still the last store. This log is display-only.
import { appendFile, mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { envRaw } from '../core/env.js';
import { aliasTarget, matchKey } from '../shared/names.js';
import type { SavedDecision } from '../shared/saved-slate.js';
import { addDays, easternDay } from '../slate/window.js';
import { bookLabel } from './books.js';
import { oddsCacheDir } from './dir.js';

const DEFAULT_DAYS = 14;
const HISTORY_CAP = 20;

export type PriceHistoryPoint = {
  at: string;
  americanPrice: number;
  point: number | null;
};

export type FirstSeenPrice = {
  americanPrice: number;
  point: number | null;
  at: string;
};

type HistoryRow = {
  savedAt: string;
  event: string;
  book: string;
  market: string;
  side: string;
  point: number | null;
  price: number;
};

type StoredRecord = {
  savedAt: string;
  body: unknown;
  request: string;
};

/** Days of history to keep. A bad value keeps the default. */
export function historyRetainDays() {
  const raw = envRaw('ODDS_HISTORY_DAYS');
  if (raw == null || raw.trim() === '') return DEFAULT_DAYS;
  const days = Number(raw);
  if (!Number.isFinite(days) || days < 0) return DEFAULT_DAYS;
  return Math.floor(days);
}

/** Hours after which a quote is called old. A bad value keeps the default. */
export function staleHours() {
  const raw = envRaw('STALE_HOURS');
  if (raw == null || raw.trim() === '') return 3;
  const hours = Number(raw);
  if (!Number.isFinite(hours) || hours < 0) return 3;
  return hours;
}

function historyDir() {
  return join(oddsCacheDir(), 'history');
}

function participantKey(name: string) {
  return aliasTarget(name) ?? matchKey(name);
}

/** Same identity odds/direct.ts uses, so a later read of the game lands on the same row. */
export function priceEventKey(sport: string, home: string, away: string, commence: string) {
  const day = easternDay(commence);
  const names = [participantKey(home), participantKey(away)].sort();
  return `${sport}|${day}|${names[0] ?? ''}|${names[1] ?? ''}|${commence}`;
}

function sportOf(request: string) {
  const sport = /\/sports\/([^/?]+)/.exec(request)?.[1] ?? '';
  return /^[a-z0-9_]+$/.test(sport) ? sport : '';
}

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function finite(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function outcomeSide(name: string, description: string) {
  return description ? `${description}|${name}` : name;
}

function rowsFrom(record: StoredRecord): Map<string, HistoryRow[]> {
  const byDay = new Map<string, HistoryRow[]>();
  const sport = sportOf(record.request);
  const savedAt = record.savedAt;
  if (!sport || !Number.isFinite(Date.parse(savedAt))) return byDay;
  const events = Array.isArray(record.body) ? record.body : record.body ? [record.body] : [];
  for (const item of events) {
    if (!item || typeof item !== 'object') continue;
    const event = item as Record<string, unknown>;
    const home = text(event.home_team);
    const away = text(event.away_team);
    const commence = text(event.commence_time);
    if (!home || !away || !Number.isFinite(Date.parse(commence))) continue;
    const day = easternDay(commence) || easternDay(savedAt);
    if (!day) continue;
    const eventKey = priceEventKey(sport, home, away, commence);
    const books = Array.isArray(event.bookmakers) ? event.bookmakers : [];
    const lines = byDay.get(day) ?? [];
    for (const bookItem of books) {
      if (!bookItem || typeof bookItem !== 'object') continue;
      const book = bookItem as { key?: string; title?: string; markets?: unknown };
      const label = bookLabel(book);
      const markets = Array.isArray(book.markets) ? book.markets : [];
      for (const marketItem of markets) {
        if (!marketItem || typeof marketItem !== 'object') continue;
        const market = marketItem as { key?: unknown; outcomes?: unknown };
        const marketKey = text(market.key);
        if (!marketKey) continue;
        const outcomes = Array.isArray(market.outcomes) ? market.outcomes : [];
        for (const outcomeItem of outcomes) {
          if (!outcomeItem || typeof outcomeItem !== 'object') continue;
          const outcome = outcomeItem as { name?: unknown; price?: unknown; point?: unknown; description?: unknown };
          const name = text(outcome.name);
          const price = finite(outcome.price);
          if (!name || price == null) continue;
          const point = finite(outcome.point);
          lines.push({
            savedAt,
            event: eventKey,
            book: label,
            market: marketKey,
            side: outcomeSide(name, text(outcome.description)),
            point,
            price,
          });
        }
      }
    }
    if (lines.length) byDay.set(day, lines);
  }
  return byDay;
}

/** Drop day files strictly older than the retention window. Today counts as day 0. */
export async function prunePriceHistory(now = new Date()) {
  const today = easternDay(now);
  if (!today) return;
  const cutoff = addDays(today, -historyRetainDays());
  let names: string[] = [];
  try {
    names = await readdir(historyDir());
  } catch {
    return;
  }
  await Promise.all(
    names.map(async (name) => {
      const day = /^[a-z0-9_]+-(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(name)?.[1];
      if (!day || day >= cutoff) return;
      await rm(join(historyDir(), name), { force: true });
    }),
  );
}

async function writeHistory(record: StoredRecord) {
  const grouped = rowsFrom(record);
  if (grouped.size) {
    await mkdir(historyDir(), { recursive: true });
    for (const [day, lines] of grouped) {
      const sport = sportOf(record.request);
      const file = join(historyDir(), `${sport}-${day}.jsonl`);
      const text = `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`;
      await appendFile(file, text);
    }
  }
  await prunePriceHistory(new Date(record.savedAt));
}

let chain: Promise<void> = Promise.resolve();

/** Append one live store, then prune. Callers catch: a failure must not change the odds read. */
export function appendLiveHistory(record: StoredRecord) {
  const run = chain.then(() => writeHistory(record));
  chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function parseRow(line: string): HistoryRow | null {
  if (!line.trim()) return null;
  let value: unknown;
  try {
    value = JSON.parse(line) as unknown;
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  const row = value as Partial<HistoryRow>;
  const price = finite(row.price);
  if (!row.savedAt || !row.event || !row.book || !row.market || !row.side || price == null) return null;
  if (!Number.isFinite(Date.parse(row.savedAt))) return null;
  return {
    savedAt: row.savedAt,
    event: row.event,
    book: row.book,
    market: row.market,
    side: row.side,
    point: finite(row.point),
    price,
  };
}

async function readDay(sport: string, day: string): Promise<HistoryRow[]> {
  if (!/^[a-z0-9_]+$/.test(sport) || !day) return [];
  let text = '';
  try {
    text = await readFile(join(historyDir(), `${sport}-${day}.jsonl`), 'utf8');
  } catch {
    return [];
  }
  const rows: HistoryRow[] = [];
  for (const line of text.split('\n')) {
    const row = parseRow(line);
    if (row) rows.push(row);
  }
  return rows;
}

function sameToken(left: string, right: string) {
  return left === right || participantKey(left) === participantKey(right);
}

function sameSide(saved: string, want: string) {
  const savedCut = saved.indexOf('|');
  const wantCut = want.indexOf('|');
  if (savedCut >= 0 || wantCut >= 0) {
    if (savedCut < 0 || wantCut < 0) return false;
    const samePlayer = sameToken(saved.slice(0, savedCut), want.slice(0, wantCut));
    return samePlayer && saved.slice(savedCut + 1) === want.slice(wantCut + 1);
  }
  return sameToken(saved, want);
}

function decisionMarket(decision: SavedDecision) {
  if (decision.market === 'moneyline') return 'h2h';
  if (decision.market === 'spread') return 'spreads';
  if (decision.market === 'total') return 'totals';
  if (decision.market === 'prop') return decision.marketKey || null;
  return null;
}

function decisionSide(decision: SavedDecision) {
  if (decision.market === 'prop') {
    if (!decision.player || !decision.side) return null;
    return `${decision.player}|${decision.side}`;
  }
  if (decision.market === 'total') return decision.side;
  if (decision.market === 'moneyline' || decision.market === 'spread') return decision.team || null;
  return null;
}

function capPoints(rows: HistoryRow[]): PriceHistoryPoint[] {
  const points = rows.map((row) => ({ at: row.savedAt, americanPrice: row.price, point: row.point }));
  const first = points[0];
  if (!first || points.length <= HISTORY_CAP) return points;
  return [first, ...points.slice(-(HISTORY_CAP - 1))];
}

export type SelectionQuery = {
  sport: string;
  home: string;
  away: string;
  commence: string;
  book: string;
  market: string;
  side: string;
};

/** Earliest saved price for one selection, and up to 20 points with the first kept. */
export async function lookupSelection(query: SelectionQuery): Promise<{
  firstSeen: FirstSeenPrice;
  priceHistory: PriceHistoryPoint[];
} | null> {
  const day = easternDay(query.commence);
  const event = priceEventKey(query.sport, query.home, query.away, query.commence);
  const rows = (await readDay(query.sport, day))
    .filter(
      (row) =>
        row.event === event && row.book === query.book && row.market === query.market && sameSide(row.side, query.side),
    )
    .sort((left, right) => {
      const byTime = Date.parse(left.savedAt) - Date.parse(right.savedAt);
      return byTime || left.savedAt.localeCompare(right.savedAt);
    });
  const first = rows[0];
  if (!first) return null;
  return {
    firstSeen: { americanPrice: first.price, point: first.point, at: first.savedAt },
    priceHistory: capPoints(rows),
  };
}

type NamePair = { home: string; away: string };

/**
 * Attach firstSeen and priceHistory when this sport's day log has the selection.
 * No match leaves the decision object as it was. A read failure leaves the list as it was.
 */
export async function stampDecisions(
  decisions: SavedDecision[],
  sport: string,
  names?: Array<NamePair | undefined>,
): Promise<SavedDecision[]> {
  try {
    const days = new Set<string>();
    for (const decision of decisions) {
      const day = easternDay(decision.kickoff);
      if (day) days.add(day);
    }
    if (!days.size || !/^[a-z0-9_]+$/.test(sport)) return decisions;
    const rows = (await Promise.all([...days].map((day) => readDay(sport, day)))).flat();
    if (!rows.length) return decisions;
    return decisions.map((decision, index) => {
      const market = decisionMarket(decision);
      const side = decisionSide(decision);
      const pair = names?.[index];
      const home = pair?.home || decision.team;
      const away = pair?.away || decision.opponent;
      if (!market || !side || !decision.book || decision.americanPrice == null || !home || !away) return decision;
      const event = priceEventKey(sport, home, away, decision.kickoff);
      const matched = rows
        .filter(
          (row) =>
            row.event === event && row.book === decision.book && row.market === market && sameSide(row.side, side),
        )
        .sort((left, right) => Date.parse(left.savedAt) - Date.parse(right.savedAt));
      const first = matched[0];
      if (!first) return decision;
      return {
        ...decision,
        firstSeen: { americanPrice: first.price, point: first.point, at: first.savedAt },
        priceHistory: capPoints(matched),
      };
    });
  } catch {
    return decisions;
  }
}
