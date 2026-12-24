import { readdir, readFile } from 'node:fs/promises';
import { type OddsEvent, parseOddsBody } from '../odds/cache.js';
import { matchKey } from '../shared/names.js';
import type { BookQuote, DraftLeg } from './resolvers/shape.js';

const BOOK_NAMES: Record<string, string> = {
  fanduel: 'FanDuel',
  draftkings: 'DraftKings',
  betmgm: 'BetMGM',
  williamhill_us: 'Caesars',
  caesars: 'Caesars',
};

/** Saved events from the odds cache. Capped so one slip does not read the whole directory. No network. */
export async function loadSavedEvents(dir: string, limit = 40): Promise<OddsEvent[]> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return [];
  }
  const events: OddsEvent[] = [];
  for (const name of names) {
    if (!name.endsWith('.json') || events.length >= limit) continue;
    try {
      const record = JSON.parse(await readFile(`${dir}/${name}`, 'utf8')) as { body?: unknown };
      const body = parseOddsBody(record.body);
      events.push(...(Array.isArray(body) ? body : [body]));
    } catch {
      // A cache file that is not an odds slate is skipped.
    }
  }
  return events;
}

/** A cached event only counts when it is this game: the kickoff matches. */
const FIVE_MINUTES_MS = 5 * 60 * 1000;

export function savedQuotesFor(leg: DraftLeg, events: OddsEvent[]): BookQuote[] {
  if (!leg.homeTeam || !leg.awayTeam || !leg.kickoff) return [];
  const kick = new Date(leg.kickoff).getTime();
  if (!Number.isFinite(kick)) return [];
  const home = matchKey(leg.homeTeam);
  const away = matchKey(leg.awayTeam);
  if (!home || !away) return [];
  const quotes: BookQuote[] = [];
  for (const event of events) {
    // The same clubs play again another day, so the kickoff has to match too.
    const start = new Date(event.commence_time).getTime();
    if (!Number.isFinite(start) || Math.abs(start - kick) > FIVE_MINUTES_MS) continue;
    if (matchKey(event.home_team) !== home || matchKey(event.away_team) !== away) continue;
    quotes.push(...quotesFromEvent(event, leg));
  }
  return quotes;
}

function quotesFromEvent(event: OddsEvent, leg: DraftLeg): BookQuote[] {
  const marketKey =
    leg.market === 'moneyline'
      ? 'h2h'
      : leg.market === 'spread'
        ? 'spreads'
        : leg.market === 'total'
          ? 'totals'
          : (leg.statKey ?? '');
  if (!marketKey) return [];
  const player = matchKey(leg.player ?? '');
  const want = matchKey(leg.side ?? leg.team ?? '');
  const rows: BookQuote[] = [];
  for (const book of event.bookmakers) {
    const market = book.markets.find((item) => item.key === marketKey);
    if (!market) continue;
    for (const outcome of market.outcomes) {
      const name = matchKey(`${outcome.name} ${outcome.description ?? ''}`);
      // A missing point is not a match: Chiefs -3 is not Chiefs.
      const pointOk =
        (leg.point == null && outcome.point == null) ||
        (leg.point != null && outcome.point != null && Math.abs(outcome.point - leg.point) < 0.01);
      const sideOk = !want || name === want || name.includes(want) || want.includes(name);
      const playerOk = !player || name.includes(player);
      if (!pointOk || !sideOk || !playerOk) continue;
      rows.push({ book: BOOK_NAMES[book.key] ?? book.title ?? book.key, american: outcome.price });
    }
  }
  return rows;
}
