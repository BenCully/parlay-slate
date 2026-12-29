// Closing line value (R25): the newest saved odds-cache record before
// kickoff for the same sport family and source, same book, same market and
// side. The move is closing implied minus pick implied. When no such record
// exists the answer is "no closing line" - another book's price is never
// substituted, and a partial record missing the pick's book falls back the
// same way.
import { bookLabel } from '../odds/books.js';
import { oddsSlateFamily, readCatalog } from '../odds/cache.js';
import { eventKeyOf } from '../odds/direct.js';
import { implied } from '../shared/parlay-math.js';
import { easternDay } from '../slate/window.js';
import { f1MarketKey, type SettleDecision } from './settlement.js';

export type OddsCacheRecordLike = {
  savedAt: string;
  request: string;
  source?: string;
  body: unknown;
};

export type ClvDecision = SettleDecision & {
  book?: string | null;
  americanPrice?: number | null;
  implied?: number | null;
  kickoff: string;
  player?: string | null;
};

export type ClosingLine =
  | {
      status: 'ok';
      book: string;
      americanPrice: number;
      closingImplied: number;
      pickImplied: number | null;
      move: number | null;
      savedAt: string;
      family: string;
    }
  | {
      status: 'no closing line';
      book: string | null;
      americanPrice: null;
      closingImplied: null;
      pickImplied: number | null;
      move: null;
      savedAt: null;
      family: string | null;
    };

const MARKET_KEYS: Record<string, string> = {
  moneyline: 'h2h',
  spread: 'spreads',
  total: 'totals',
};

function normBook(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function sameBook(book: { key?: string; title?: string }, wanted: string): boolean {
  const label = bookLabel(book);
  return normBook(label) === normBook(wanted) || normBook(book.key ?? '') === normBook(wanted);
}

type CachedEvent = {
  id?: unknown;
  commence_time?: unknown;
  home_team?: unknown;
  away_team?: unknown;
  bookmakers?: unknown;
};

function eventsOf(body: unknown): CachedEvent[] {
  if (Array.isArray(body)) return body.filter((row) => row && typeof row === 'object') as CachedEvent[];
  if (body && typeof body === 'object') return [body as CachedEvent];
  return [];
}

/** FanDuel phrase on an outright (`to win the race`, top 2, podium), not a game side. */
function outrightPhrase(decision: ClvDecision): string | null {
  for (const candidate of [decision.phrase, decision.side]) {
    const text = candidate?.trim() ?? '';
    if (!text) continue;
    const key = f1MarketKey({
      market: decision.market,
      team: decision.team,
      opponent: decision.opponent,
      side: text,
    });
    if (key) return text;
  }
  return null;
}

/** Canonical event identity for a cached odds event vs a pick (eventKeyOf rules). */
function sameEvent(event: CachedEvent, decision: ClvDecision, oddsKey: string): boolean {
  const eventId = typeof event.id === 'string' ? event.id : '';
  const wantedId = (decision as { eventId?: string }).eventId ?? '';
  // Another outright in the same race has its own id. Do not use the name key
  // for that id. A game market with no outright phrase still matches on names.
  if (f1MarketKey(decision) != null && eventId && eventId !== wantedId) return false;
  if (eventId && wantedId && eventId === wantedId) return true;
  const home = typeof event.home_team === 'string' ? event.home_team : '';
  const away = typeof event.away_team === 'string' ? event.away_team : '';
  const kickoff = typeof event.commence_time === 'string' ? event.commence_time : '';
  if (!home || !away || !kickoff) return false;
  const cachedKey = eventKeyOf(oddsKey, { home_team: home, away_team: away, commence_time: kickoff });
  const pickKey = eventKeyOf(oddsKey, {
    home_team: decision.team,
    away_team: decision.opponent,
    commence_time: decision.kickoff,
  });
  if (cachedKey === pickKey) return true;
  // Eastern day plus both names, order-free, when the pick's day is known.
  return (
    easternDay(kickoff) === easternDay(decision.kickoff) &&
    cachedKey.split('|').slice(2, 4).sort().join('|') === pickKey.split('|').slice(2, 4).sort().join('|')
  );
}

function sportKeyOf(request: string): string {
  return /\/sports\/([^/]+)/.exec(request.split('?')[0] ?? '')?.[1] ?? '';
}

/** The American price one cached record posts for this pick, if it posts it at this book. */
function priceInRecord(
  record: OddsCacheRecordLike,
  decision: ClvDecision,
  oddsKey: string,
): { americanPrice: number; book: string } | null {
  if (!decision.book) return null;
  const outright = f1MarketKey(decision) != null;
  const marketKey = outright
    ? null
    : decision.market === 'prop'
      ? (decision.marketKey ?? null)
      : MARKET_KEYS[decision.market];
  if (!outright && !marketKey) return null;
  for (const event of eventsOf(record.body)) {
    if (!sameEvent(event, decision, oddsKey)) continue;
    const books = Array.isArray(event.bookmakers) ? (event.bookmakers as Record<string, unknown>[]) : [];
    for (const book of books) {
      const key = typeof book.key === 'string' ? book.key : undefined;
      const title = typeof book.title === 'string' ? book.title : undefined;
      if (!sameBook({ key, title }, decision.book)) continue;
      const markets = Array.isArray(book.markets) ? (book.markets as Record<string, unknown>[]) : [];
      const wanted = outright ? markets : markets.filter((market) => market.key === marketKey);
      for (const market of wanted) {
        const outcomes = Array.isArray(market.outcomes) ? (market.outcomes as Record<string, unknown>[]) : [];
        for (const outcome of outcomes) {
          if (typeof outcome.price !== 'number' || !Number.isFinite(outcome.price)) continue;
          const name = typeof outcome.name === 'string' ? outcome.name : '';
          const description = typeof outcome.description === 'string' ? outcome.description : '';
          const point = typeof outcome.point === 'number' ? outcome.point : null;
          if (decision.market === 'prop') {
            if (decision.player && description && description !== decision.player) continue;
            if (decision.side && name !== decision.side) continue;
            if (decision.point != null && point != null && point !== decision.point) continue;
          } else if (outright) {
            if (name !== decision.team) continue;
            const phrase = outrightPhrase(decision);
            if (phrase && description.trim() !== phrase) continue;
          } else if (decision.market === 'moneyline') {
            if (name !== (decision.side ?? decision.team)) continue;
          } else {
            if (decision.side && name !== decision.side) continue;
            if (decision.point != null && point != null && point !== decision.point) continue;
            if (decision.market === 'spread' && !decision.side && name !== decision.team) continue;
          }
          return { americanPrice: outcome.price, book: decision.book };
        }
      }
    }
  }
  return null;
}

/**
 * The closing line for one pick: newest record saved before kickoff, same
 * source and sport family, that posts the same book/market/side. Records are
 * searched newest first; a record missing the pick's book is skipped for an
 * older same-book record, never replaced by a different book.
 */
export function findClosingLine(
  decision: ClvDecision & { eventId?: string },
  records: OddsCacheRecordLike[],
  options: { source?: string | null; oddsKey?: string | null } = {},
): ClosingLine {
  const pickImplied = decision.implied ?? (decision.americanPrice != null ? implied(decision.americanPrice) : null);
  const kickoffMs = Date.parse(decision.kickoff);
  const candidates = records
    .filter((record) => {
      const saved = Date.parse(record.savedAt);
      if (!Number.isFinite(saved) || !Number.isFinite(kickoffMs) || saved >= kickoffMs) return false;
      const source = record.source ?? 'the-odds-api';
      if (options.source && source !== options.source) return false;
      if (options.oddsKey && sportKeyOf(record.request) !== options.oddsKey) return false;
      return true;
    })
    .sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt));

  for (const record of candidates) {
    const oddsKey = options.oddsKey ?? sportKeyOf(record.request);
    const found = priceInRecord(record, decision, oddsKey);
    if (!found) continue;
    const closingImplied = implied(found.americanPrice);
    return {
      status: 'ok',
      book: found.book,
      americanPrice: found.americanPrice,
      closingImplied: closingImplied ?? NaN,
      pickImplied,
      move: closingImplied != null && pickImplied != null ? closingImplied - pickImplied : null,
      savedAt: record.savedAt,
      family: oddsSlateFamily(record.request),
    };
  }
  return {
    status: 'no closing line',
    book: decision.book ?? null,
    americanPrice: null,
    closingImplied: null,
    pickImplied,
    move: null,
    savedAt: null,
    family: null,
  };
}

export type StoredClv = {
  /** Closing implied minus pick implied, in percentage points. Null when no close was found. */
  clvPct: number | null;
  /** 1 when that move is positive, 0 when a close exists and it is not, null when there is no close. */
  beatClose: 0 | 1 | null;
};

/** The two review columns for one closing line. No close, or a close with no move, stores nulls. */
export function storedClv(line: ClosingLine): StoredClv {
  if (line.status !== 'ok' || line.move == null || !Number.isFinite(line.move)) {
    return { clvPct: null, beatClose: null };
  }
  const clvPct = line.move * 100;
  return { clvPct, beatClose: clvPct > 0 ? 1 : 0 };
}

export type ClvSummaryEntry = { slip: string; model: string; closing: ClosingLine };

function avgMove(entries: ClvSummaryEntry[]): string {
  const moves = entries.map((entry) => entry.closing.move).filter((move): move is number => move != null);
  if (!moves.length) return 'n/a';
  const avg = moves.reduce((sum, move) => sum + move, 0) / moves.length;
  return `${avg >= 0 ? '+' : ''}${avg.toFixed(4)} on ${moves.length}`;
}

/** Average closing-line move overall and by slip/model, for a grade summary. */
export function summarizeClosingLines(entries: ClvSummaryEntry[]): string[] {
  const withLine = entries.filter((entry) => entry.closing.status === 'ok');
  const lines = [
    `Closing line value: ${withLine.length} with a closing line, ${entries.length - withLine.length} no closing line | avg move ${avgMove(entries)}`,
  ];
  for (const label of ['Take', 'Lean', 'Pass']) {
    const group = entries.filter((entry) => entry.slip.trim().toLowerCase().startsWith(label.toLowerCase()));
    if (group.length)
      lines.push(
        `  CLV ${label}: avg move ${avgMove(group)} (${group.filter((e) => e.closing.status === 'ok').length}/${group.length} priced)`,
      );
  }
  const models = [...new Set(entries.map((entry) => entry.model))];
  for (const model of models) {
    const group = entries.filter((entry) => entry.model === model);
    lines.push(`  CLV ${model}: avg move ${avgMove(group)}`);
  }
  return lines;
}

/** Closing lines for many picks from one catalog read (or a supplied catalog). */
export async function closingLinesFor(
  decisions: (ClvDecision & { eventId?: string })[],
  options: {
    source?: string | null;
    oddsKeyOf?: (decision: ClvDecision) => string | null;
    records?: OddsCacheRecordLike[];
  } = {},
): Promise<Map<string, ClosingLine>> {
  const records = options.records ?? ((await readCatalog()) as OddsCacheRecordLike[]);
  const out = new Map<string, ClosingLine>();
  for (const decision of decisions) {
    const key = (decision as { id?: string }).id ?? `${decision.eventId ?? ''}:${decision.team}:${decision.market}`;
    out.set(
      key,
      findClosingLine(decision, records, {
        source: options.source ?? undefined,
        oddsKey: options.oddsKeyOf?.(decision) ?? undefined,
      }),
    );
  }
  return out;
}
