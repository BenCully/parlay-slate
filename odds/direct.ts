// Merged read of FanDuel, DraftKings, BetMGM, and Caesars.
// Games match on the two team names and the America/New_York date. A book that throws is left off.

import { scrubText } from '../scripts/scrub.js';
import { aliasTarget, matchKey as foldedName } from '../shared/names.js';
import { easternDay } from '../slate/window.js';
import { betMgmCacheSize, betmgmFetch, hardEmptyBetMgm, resetBetMgm } from './betmgm.js';
import { type BookRead, type OddsEvent, parseOddsBody, resetMergedBooks } from './cache.js';
import { caesarsFetch, hardEmptyCaesars, resetCaesars } from './caesars.js';
import { draftKingsCacheSize, draftkingsFetch, hardEmptyDraftKings, resetDraftKings } from './draftkings.js';
import { fanduelFetch, hardEmptyFanDuel } from './fanduel/index.js';
import { bookEvent } from './shape.js';

export type BookId = 'fd' | 'dk' | 'mgm' | 'czr';

const READERS = [
  { id: 'fanduel' as const, label: 'FanDuel', run: fanduelFetch },
  { id: 'draftkings' as const, label: 'DraftKings', run: draftkingsFetch },
  { id: 'betmgm' as const, label: 'BetMGM', run: betmgmFetch },
  { id: 'caesars' as const, label: 'Caesars', run: caesarsFetch },
];

const BOOK_ORDER = ['fanduel', 'draftkings', 'betmgm', 'williamhill_us'];

const BOOK_KEY: Record<(typeof READERS)[number]['id'], string> = {
  fanduel: 'fanduel',
  draftkings: 'draftkings',
  betmgm: 'betmgm',
  caesars: 'williamhill_us',
};

const ID_SLOT: Record<string, BookId> = {
  fanduel: 'fd',
  draftkings: 'dk',
  betmgm: 'mgm',
  williamhill_us: 'czr',
};

/** `fd=,dk=,mgm=6:44037,czr=`. The comma is the separator because a BetMGM id contains a colon. */
export function splitBookId(id: string): Record<BookId, string> | null {
  if (!id.includes('fd=') || !id.includes('dk=') || !id.includes('mgm=') || !id.includes('czr=')) return null;
  const out: Record<BookId, string> = { fd: '', dk: '', mgm: '', czr: '' };
  for (const part of id.split(',')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index);
    if (key === 'fd' || key === 'dk' || key === 'mgm' || key === 'czr') out[key] = part.slice(index + 1);
  }
  return out;
}

export function compositeId(ids: Partial<Record<BookId, string>>) {
  return `fd=${ids.fd ?? ''},dk=${ids.dk ?? ''},mgm=${ids.mgm ?? ''},czr=${ids.czr ?? ''}`;
}

export function decodedEventId(raw: string) {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** One book's event id from a merged prop id. A plain id is returned unchanged. An empty part stays empty. */
export function bookEventId(raw: string, book: BookId): string {
  const parts = splitBookId(decodedEventId(raw));
  if (!parts) return raw;
  return parts[book];
}

/** A props row with no prices. Every book uses this instead of building its own. */
export function placeholderEvent(id: string, bookKey: string, commence?: string) {
  return bookEvent(id, commence ?? new Date().toISOString(), 'Home', 'Away', bookKey, []);
}

function eventsOf(body: unknown): OddsEvent[] {
  const parsed = parseOddsBody(body);
  return Array.isArray(parsed) ? parsed : [parsed];
}

/** One participant folded to its canonical key: accents and punctuation fold,
 *  a trailing women's mark drops, and the alias table applies, so the book
 *  spellings of one club land on one key (R07). */
function participantKey(name: string) {
  return aliasTarget(name) ?? foldedName(name);
}

/** The canonical event identity (R07): sport, the two participants in an
 *  order-independent form, the Eastern day, and the commence time. A
 *  doubleheader shares names and day but kicks off at different times, so
 *  ticket pairing and the game count keep the two games apart. */
export function eventKeyOf(sport: string, event: { home_team: string; away_team: string; commence_time: string }) {
  const day = easternDay(event.commence_time);
  const names = [participantKey(event.home_team), participantKey(event.away_team)].sort();
  return `${sport}|${day}|${names[0] ?? ''}|${names[1] ?? ''}|${event.commence_time}`;
}

/** Book merge buckets match on names and Eastern day only (DIRECT-BOOKS);
 *  duplicate listings in one bucket are split later by kickoff clusters. */
function mergeMatchKey(event: OddsEvent) {
  const day = easternDay(event.commence_time);
  const names = [participantKey(event.home_team), participantKey(event.away_team)].sort();
  return `merged|${day}|${names[0] ?? ''}|${names[1] ?? ''}`;
}

function matchKey(event: OddsEvent) {
  return mergeMatchKey(event);
}

function hasPrices(event: OddsEvent) {
  return (event.bookmakers ?? []).some((book) =>
    (book.markets ?? []).some((market) => (market.outcomes ?? []).length > 0),
  );
}

function booksInOrder(rows: { source: string; event: OddsEvent }[]) {
  const books = new Map<string, OddsEvent['bookmakers'][number]>();
  const ranked = [...rows].sort((a, b) => BOOK_ORDER.indexOf(a.source) - BOOK_ORDER.indexOf(b.source));
  for (const row of ranked) {
    for (const book of row.event.bookmakers ?? []) {
      if (book?.key && !books.has(book.key)) books.set(book.key, book);
    }
  }
  return {
    ranked,
    bookmakers: BOOK_ORDER.flatMap((key) => {
      const book = books.get(key);
      return book ? [book] : [];
    }),
  };
}

/**
 * One props event. The combined id already says these rows are the same game, so team-name
 * differences stay in one list. A row with no priced market is a placeholder and is left out.
 */
export function mergePropEvent(requestId: string, rows: { source: string; events: OddsEvent[] }[]): OddsEvent {
  const priced = rows.flatMap((row) => row.events.filter(hasPrices).map((event) => ({ source: row.source, event })));
  const { ranked, bookmakers } = booksInOrder(priced);
  const first = ranked[0]?.event;
  if (!first) {
    return {
      id: requestId,
      commence_time: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      home_team: 'Home',
      away_team: 'Away',
      bookmakers: [],
    };
  }
  return {
    id: requestId,
    commence_time: first.commence_time,
    home_team: first.home_team,
    away_team: first.away_team,
    bookmakers,
  };
}

const CLUSTER_MS = 2 * 60 * 60 * 1000;

/** Split a same-day matchup when one book lists it twice and the kickoffs are more than two hours apart. */
function clustersOf(list: { source: string; event: OddsEvent }[]) {
  const counts = new Map<string, number>();
  for (const row of list) counts.set(row.source, (counts.get(row.source) ?? 0) + 1);
  const doubled = [...counts.values()].some((count) => count >= 2);
  if (!doubled) return [list];
  const sorted = [...list].sort((a, b) => Date.parse(a.event.commence_time) - Date.parse(b.event.commence_time));
  const clusters: { source: string; event: OddsEvent }[][] = [];
  for (const row of sorted) {
    const time = Date.parse(row.event.commence_time);
    const current = clusters.at(-1);
    const first = current?.[0] ? Date.parse(current[0].event.commence_time) : Number.NaN;
    if (!current || !Number.isFinite(time) || time - first > CLUSTER_MS) clusters.push([row]);
    else current.push(row);
  }
  return clusters;
}

/** One row per book. A second listing in the same cluster keeps the time closest to FanDuel. */
function onePerBook(rows: { source: string; event: OddsEvent }[]) {
  const fanduel = rows.find((row) => row.source === 'fanduel');
  const anchorRow = fanduel ?? rows[0];
  if (!anchorRow) return [];
  const anchor = Date.parse(anchorRow.event.commence_time);
  const bySource = new Map<string, { source: string; event: OddsEvent }>();
  for (const row of rows) {
    const held = bySource.get(row.source);
    if (!held) {
      bySource.set(row.source, row);
      continue;
    }
    const heldGap = Math.abs(Date.parse(held.event.commence_time) - anchor);
    const gap = Math.abs(Date.parse(row.event.commence_time) - anchor);
    if (gap < heldGap) bySource.set(row.source, row);
  }
  return [...bySource.values()];
}

function mergedEvent(rows: { source: string; event: OddsEvent }[]): OddsEvent | null {
  const ranked = [...rows].sort((a, b) => BOOK_ORDER.indexOf(a.source) - BOOK_ORDER.indexOf(b.source));
  const first = ranked[0]?.event;
  if (!first) return null;
  const ids: Partial<Record<BookId, string>> = {};
  for (const row of ranked) {
    const slot = ID_SLOT[row.source];
    if (slot && !ids[slot]) ids[slot] = row.event.id;
  }
  return {
    id: compositeId(ids),
    commence_time: first.commence_time,
    home_team: first.home_team,
    away_team: first.away_team,
    bookmakers: booksInOrder(ranked).bookmakers,
  };
}

/** One event per game. Each book keeps its own bookmaker. The id carries every book's event id. */
export function mergeBookEvents(groups: { source: string; events: OddsEvent[] }[]): OddsEvent[] {
  const buckets = new Map<string, { source: string; event: OddsEvent }[]>();
  for (const group of groups) {
    for (const event of group.events) {
      if (!event?.id || !event.home_team || !event.away_team || !event.commence_time) continue;
      const key = matchKey(event);
      const list = buckets.get(key) ?? [];
      list.push({ source: group.source, event });
      buckets.set(key, list);
    }
  }
  const merged: OddsEvent[] = [];
  for (const list of buckets.values()) {
    for (const cluster of clustersOf(list)) {
      const event = mergedEvent(onePerBook(cluster));
      if (event) merged.push(event);
    }
  }
  return merged;
}

export type MergedRead = {
  body: OddsEvent[] | OddsEvent;
  omitted: string[];
  failed: string[];
  /** How each book answered, for the saved coverage (R15/R22). */
  reads: BookRead[];
};

/** The Odds API sport key in a request path, for example icehockey_wncaah. */
export function sportKeyOf(url: string) {
  return /\/sports\/([^/]+)/.exec(new URL(url).pathname)?.[1] ?? '';
}

const HARD_EMPTY: Record<string, (sportKey: string) => boolean> = {
  fanduel: hardEmptyFanDuel,
  draftkings: hardEmptyDraftKings,
  betmgm: hardEmptyBetMgm,
  caesars: hardEmptyCaesars,
};

/** In-memory DraftKings and BetMGM reads. FanDuel and Caesars do not keep a price cache. */
export function bookCacheSize() {
  return draftKingsCacheSize() + betMgmCacheSize();
}

/** Drop book reads kept in this process, including the merged-book header flags. */
export function resetBookReads() {
  resetDraftKings();
  resetBetMgm();
  resetCaesars();
  resetMergedBooks();
}

/** FanDuel, DraftKings, BetMGM, and Caesars for one Odds API URL. A thrown book is named and skipped. */
export async function booksFetch(url: string): Promise<MergedRead> {
  const sportKey = sportKeyOf(url);
  const settled = await Promise.all(
    READERS.map(async (reader) => {
      try {
        const body = await reader.run(url);
        try {
          const events = eventsOf(body);
          const hardEmpty = HARD_EMPTY[reader.id]?.(sportKey) ?? false;
          return { source: BOOK_KEY[reader.id], label: reader.label, events, hardEmpty, error: '' };
        } catch {
          return {
            source: BOOK_KEY[reader.id],
            label: reader.label,
            events: [] as OddsEvent[],
            hardEmpty: false,
            error: `${reader.label} returned an unexpected payload.`,
          };
        }
      } catch (error) {
        const message = scrubText(error instanceof Error ? error.message : `${reader.label} did not answer.`);
        return {
          source: BOOK_KEY[reader.id],
          label: reader.label,
          events: [] as OddsEvent[],
          hardEmpty: false,
          error: message,
        };
      }
    }),
  );
  const omitted = settled
    .filter((row) => row.error)
    .map((row) => `${row.label} did not post this league (${row.error}).`);
  const failed = settled.filter((row) => row.error).map((row) => row.label);
  const reads: BookRead[] = settled.map((row) => {
    if (row.error)
      return {
        book: row.label,
        state: 'failed' as const,
        reason: `${row.label} did not post this league (${row.error}).`,
      };
    if (row.hardEmpty)
      return {
        book: row.label,
        state: 'unsupported' as const,
        reason: `${row.label} is not posting this league.`,
      };
    if (!row.events.length) return { book: row.label, state: 'empty' as const, reason: null };
    return { book: row.label, state: 'answered' as const, reason: null };
  });
  const rows = settled.filter((row) => !row.error).map((row) => ({ source: row.source, events: row.events }));
  const parsed = new URL(url);
  if (parsed.pathname.includes('/events/')) {
    const requestId = decodedEventId(/\/events\/([^/]+)/.exec(parsed.pathname)?.[1] ?? '');
    return { body: mergePropEvent(requestId, rows), omitted, failed, reads };
  }
  return { body: mergeBookEvents(rows), omitted, failed, reads };
}
