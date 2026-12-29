import { type InjuryReading, nameKey } from '../espn/evidence.js';
import type { PlayerRef } from '../espn/players.js';
import { BOOKS, bookLabel } from '../odds/books.js';
import type { OddsBook, OddsOutcome } from '../odds/cache.js';
import { implied } from '../shared/parlay-math.js';
import type { SavedQuoteAlt } from '../shared/saved-slate.js';
import type { Built, Posted, PropProfile, TeamMarket } from './types.js';

// The gates live in shared/risk.ts. Do not copy a number here.

export function injurySentence(playerName: string, team: string, reading: InjuryReading) {
  if (reading.state === 'ok' && reading.text) return `${playerName} is ${reading.text} on the injury report.`;
  if (reading.state === 'notListed') return `${playerName} is not listed Out, Doubtful, Questionable, or on IR.`;
  if (reading.state === 'unmatched') {
    return `The injury report could not be matched to ${team}, so ${playerName}'s status is unknown.`;
  }
  return `The injury report is unavailable${reading.reason ? ` (${reading.reason})` : ''}, so ${playerName}'s status is unknown.`;
}

/** Short warning label for a saved decision whose injury lookup failed. */
export function injuryWarningOf(reading: InjuryReading) {
  if (reading.state === 'unavailable')
    return `Injury report unavailable${reading.reason ? ` (${reading.reason})` : ''}`;
  if (reading.state === 'unmatched') return 'Injury report unavailable (no team match)';
  return null;
}

/** When the prices behind one prop event were read. */

export function priceText(price: number) {
  return `${price > 0 ? '+' : ''}${price}`;
}

export function points(value: number) {
  return value.toFixed(1);
}

export function nick(name: string) {
  return name.split(' ').at(-1) ?? name;
}

export function namedTeam(name: string, label: (name: string) => string, profile: PropProfile) {
  const who = label(name);
  return profile.teamShort ? who : `the ${who}`;
}

export function kickoffLabel(iso: string) {
  return new Date(iso).toLocaleDateString('en-US', {
    timeZone: 'America/New_York',
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

function postedLines(outcomes: OddsOutcome[], book: string): Posted[] {
  const groups = new Map<string, Posted>();
  for (const outcome of outcomes) {
    const rawName = String(outcome.name ?? '');
    const playerName = String(
      outcome.description || (!['Over', 'Under', 'Yes', 'No'].includes(rawName) ? rawName : ''),
    ).trim();
    if (!playerName) continue;
    const point = outcome.point == null ? null : Number(outcome.point);
    const key = `${nameKey(playerName)}|${point ?? 'yes'}`;
    const row = groups.get(key) ?? {
      playerName,
      point,
      overPrice: null,
      underPrice: null,
      yesPrice: null,
      book,
    };
    const price = Number(outcome.price);
    if (!Number.isFinite(price)) continue;
    if (rawName === 'Over') row.overPrice = price;
    else if (rawName === 'Under') row.underPrice = price;
    else if (rawName === 'Yes' || rawName === playerName) row.yesPrice = price;
    groups.set(key, row);
  }
  const byPlayer = new Map<string, Posted[]>();
  for (const row of groups.values()) {
    const list = byPlayer.get(nameKey(row.playerName)) ?? [];
    list.push(row);
    byPlayer.set(nameKey(row.playerName), list);
  }
  const main: Posted[] = [];
  for (const lines of byPlayer.values()) {
    const ranked = lines.slice().sort((a, b) => {
      const aPrice = a.overPrice ?? a.yesPrice ?? a.underPrice ?? 0;
      const bPrice = b.overPrice ?? b.yesPrice ?? b.underPrice ?? 0;
      return Math.abs((implied(aPrice) ?? 0) - 0.5) - Math.abs((implied(bPrice) ?? 0) - 0.5);
    });
    if (ranked[0]) main.push(ranked[0]);
  }
  return main;
}

function booksInOrder(books: OddsBook[]) {
  const ordered: OddsBook[] = [];
  for (const key of BOOKS) {
    const book = books.find((item) => item.key === key);
    if (book) ordered.push(book);
  }
  ordered.push(...books.filter((book) => !ordered.includes(book)));
  return ordered;
}

const QUOTE_LIMIT = 12;

/**
 * Keep at most `limit` quotes in their existing order. The best American price
 * stays in the slice when it would otherwise sit past the cap.
 */
export function capQuoteList(quotes: SavedQuoteAlt[], limit = QUOTE_LIMIT): SavedQuoteAlt[] {
  if (quotes.length <= limit) return quotes;
  let bestAt = 0;
  for (let index = 1; index < quotes.length; index += 1) {
    const quote = quotes[index];
    const best = quotes[bestAt];
    if (quote && best && quote.americanPrice > best.americanPrice) bestAt = index;
  }
  const keep = new Set(Array.from({ length: limit }, (_, index) => index));
  if (!keep.has(bestAt)) {
    keep.delete(limit - 1);
    keep.add(bestAt);
  }
  return quotes.filter((_, index) => keep.has(index));
}

/** Unders must not fill the cap and push out a later book's Over. */
function capBySide(quotes: SavedQuoteAlt[]): SavedQuoteAlt[] {
  const bySide = new Map<string, SavedQuoteAlt[]>();
  for (const quote of quotes) {
    const list = bySide.get(quote.side) ?? [];
    list.push(quote);
    bySide.set(quote.side, list);
  }
  const kept = new Map<string, SavedQuoteAlt[]>();
  for (const [side, list] of bySide) kept.set(side, capQuoteList(list));
  const used = new Map<string, number>();
  const out: SavedQuoteAlt[] = [];
  for (const quote of quotes) {
    const list = kept.get(quote.side) ?? [];
    const index = used.get(quote.side) ?? 0;
    if (list[index] === quote) {
      out.push(quote);
      used.set(quote.side, index + 1);
    }
  }
  return out;
}

/**
 * A null point is the yes line: an unpointed Yes or Over 0.5. A one-sided Over
 * at any other number matches only that number, not a null quote.
 */
function pointMatches(wanted: number | null, actual: number | null, yesLine: boolean) {
  if ((yesLine || wanted == null) && (wanted == null || wanted === 0.5)) return actual == null || actual === 0.5;
  return wanted === actual;
}

/** The point the yes row actually priced, when that price was a one-sided Over. */
function oneSidedOverPoint(books: OddsBook[], market: string, playerName: string, winningBook: string) {
  const book = booksInOrder(books).find((item) => bookLabel(item) === winningBook);
  if (!book) return null;
  // The board still prices the first row. Later rows are alternates, not the taken line.
  const outcomes = book.markets.find((item) => item.key === market)?.outcomes ?? [];
  const line = postedLines(outcomes, winningBook).find((row) => nameKey(row.playerName) === nameKey(playerName));
  if (!line || line.point == null || line.yesPrice != null) return null;
  if (line.overPrice == null || line.underPrice != null) return null;
  return line.point;
}

function outcomeSide(rawName: string, who: string) {
  if (rawName === 'Over') return 'Over';
  if (rawName === 'Under') return 'Under';
  if (rawName === 'Yes' || rawName === who) return 'Yes';
  return null;
}

/** Other books' quotes for one player, market, and point. The book that won the row is left out. */
export function otherPropQuotes(
  books: OddsBook[],
  market: string,
  playerName: string,
  point: number | null,
  winningBook: string,
  shop?: { yesLine?: boolean },
): SavedQuoteAlt[] {
  const player = nameKey(playerName);
  const yesLine = shop?.yesLine === true;
  const quotes: SavedQuoteAlt[] = [];
  for (const book of booksInOrder(books)) {
    const label = bookLabel(book);
    if (label === winningBook) continue;
    for (const item of book.markets) {
      if (item.key !== market) continue;
      for (const outcome of item.outcomes) {
        const rawName = String(outcome.name ?? '');
        const who = String(
          outcome.description || (!['Over', 'Under', 'Yes', 'No'].includes(rawName) ? rawName : ''),
        ).trim();
        if (!who || nameKey(who) !== player) continue;
        const outcomePoint = typeof outcome.point === 'number' ? outcome.point : null;
        if (!pointMatches(point, outcomePoint, yesLine)) continue;
        const price = Number(outcome.price);
        if (!Number.isFinite(price) || price === 0) continue;
        const side = outcomeSide(rawName, who);
        if (!side) continue;
        quotes.push({ market: 'prop', side, book: label, americanPrice: price, point: outcomePoint });
      }
    }
  }
  return capBySide(quotes);
}

/** A one-sided Over at the yes line is that Yes bet. The other side is not. */
function asYesQuotes(quotes: SavedQuoteAlt[]): SavedQuoteAlt[] {
  return quotes.flatMap((quote) => {
    if (quote.side === 'Under') return [];
    if (quote.side === 'Over') return [{ ...quote, side: 'Yes' }];
    return [quote];
  });
}

/** Attach other books' quotes. The winning book's line is unchanged. */
export function withPropQuotes(row: Built, books: OddsBook[]): Built {
  if (row.kind === 'missing') return row;
  const yes = row.kind === 'single' && row.side === 'Yes';
  const point = yes ? oneSidedOverPoint(books, row.info.market, row.player.name, row.book) : row.point;
  const raw = otherPropQuotes(books, row.info.market, row.player.name, point, row.book, { yesLine: yes });
  const quotes = yes ? capQuoteList(asYesQuotes(raw)) : raw;
  return quotes.length ? { ...row, quotes } : row;
}

/** The first book in BOOKS order whose posted lines match a player on this
 *  team, falling back through the other books (R06). A book that posted the
 *  market but matched nobody is skipped for a book that did. */
export function teamMarketLines(
  books: OddsBook[],
  market: string,
  team: string,
  match: (team: string, player: string) => PlayerRef | null,
): TeamMarket {
  const ordered = booksInOrder(books);
  let posted = false;
  for (const book of ordered) {
    const outcomes = book.markets.find((item) => item.key === market)?.outcomes;
    if (!outcomes?.length) continue;
    posted = true;
    const lines = postedLines(outcomes, bookLabel(book)).filter((line) => match(team, line.playerName));
    if (lines.length) return { lines, posted };
  }
  return { lines: [], posted };
}

function mix(text: string) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return hash >>> 0;
}

function pickExtra<T extends { implied: number; market: string; player: string }>(
  team: string,
  options: T[],
): T | null {
  if (!options.length) return null;
  // Fixed prop pick floor stays 0.60. Props are not ticket legs, so this is not a risk knob.
  const likely = options
    .filter((option) => option.implied >= 0.6)
    .sort((a, b) => b.implied - a.implied || a.market.localeCompare(b.market) || a.player.localeCompare(b.player));
  const best = options.slice().sort((a, b) => b.implied - a.implied || a.player.localeCompare(b.player))[0];
  const pool = likely.length ? likely.slice(0, 4) : best ? [best] : [];
  if (!pool.length) return null;
  return pool[mix(team) % pool.length] ?? null;
}

export function pickLayeredExtra<T extends { implied: number; market: string; player: string }>(
  team: string,
  tiers: T[][],
): T | null {
  for (let index = 0; index < tiers.length; index++) {
    const tier = tiers[index];
    if (!tier?.length) continue;
    // Fixed prop pick floor stays 0.60. Props are not ticket legs, so this is not a risk knob.
    const likely = tier.filter((option) => option.implied >= 0.6);
    if (likely.length) return pickExtra(team, likely);
    if (index === tiers.length - 1) return pickExtra(team, tier);
  }
  return null;
}
