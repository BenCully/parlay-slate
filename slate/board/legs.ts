// One Games board and its Props board. The sport module supplies the odds key, the window, and the brief.
import { info, isCancelled, problem as reportProblem, rethrowIfStopped, throwIfStopped } from '../../core/progress.js';
import {
  DECISION_PROMPT_VERSION,
  type DecisionModel,
  type DecisionUsage,
  decisionBreakerOpen,
  decisionBreakerProblem,
  decisionModel,
  rerank,
  verify,
} from '../../decisions/judge.js';
import type { GameBrief } from '../../espn/evidence.js';
import { BOOKS, bookLabel, postedMarket } from '../../odds/books.js';
import {
  ageLabel,
  type BookRead,
  buildCoverage,
  isDirectOddsSource,
  type OddsOutcome,
  oddsGet,
  oddsReplayDay,
  oddsRequestSource,
  oddsSource,
  oddsSourceLabel,
} from '../../odds/cache.js';
import { eventKeyOf } from '../../odds/direct.js';
import { loadPropBoard, type SlateGame } from '../../props/board.js';
import { scrubText } from '../../scripts/scrub.js';
import { implied } from '../../shared/parlay-math.js';
import { assertPolicyWithinBounds, type GatePolicy, LEGACY_POLICY } from '../../shared/risk.js';
import type {
  SavedBoard,
  SavedDecision,
  SavedProps,
  SavedQuoteAlt,
  SavedTicket,
  SourceCoverage,
} from '../../shared/saved-slate.js';
import {
  type PaceMoneylineCall,
  type PaceTable,
  paceMoneylineCall,
  paceTotalCall,
  seasonYearOf,
  slatePaceCost,
} from '../../sports/football/pace.js';
import {
  PACE_TICKET_ASSUMPTION,
  paceMoneylineSentence,
  paceTicketSentence,
  paceTotalSentence,
} from '../../sports/football/pace-copy.js';
import { f1MarketKey } from '../../sports/formula1/market.js';
import type { BoardSource } from '../../sports/types.js';
import { formatAtGate, formatGate, formatPercent } from '../gate-copy.js';
import { mapPool } from '../pool.js';
import { actionFromVerdict, decisionRecord, ticketRecord } from '../records.js';
import { kickoffCell } from '../window.js';

// The gates live in shared/risk.ts. Do not copy a number here.

type Quote = { point: number; price: number };

/** Another book's quote for the same selection. The chosen book keeps its own fields. */
type AltQuote = {
  market: 'moneyline' | 'spread' | 'total';
  side: string;
  book: string;
  americanPrice: number;
  point: number | null;
};

export type Leg = {
  id: string;
  eventId: string;
  /** Canonical event identity (R07). Normal games share one key per game, so
   *  a ticket can never pair two legs of the same game. Formula 1 keeps one
   *  key per driver selection, so same-race tickets stay allowed. */
  eventKey: string;
  game: string;
  pick: string;
  team: string;
  opponent: string;
  home: boolean;
  price: number;
  implied: number;
  commence: string;
  book: string;
  phrase?: string;
  spread: Quote | null;
  spreadBook: string | null;
  total: { point: number; overPrice: number; underPrice: number } | null;
  totalBook: string | null;
  /** Other books' quotes for the moneyline, the spread, and both total sides (R13). */
  alternatives: AltQuote[];
  /** The opponent's spread quote in the same posted spread market. */
  oppositeSpread: Quote | null;
};

export function toDecimal(american: number) {
  return american < 0 ? 1 + 100 / -american : 1 + american / 100;
}

export function priceText(price: number) {
  return `${price > 0 ? '+' : ''}${price}`;
}

export function atBook(detail: string, book: string | null) {
  return book ? `${detail} at ${book}.` : `${detail}.`;
}

export function cacheSentence(cachedAt: string | null, fanduelBoard: boolean) {
  if (!cachedAt) return '';
  // Absolute Eastern time only. The live age is computed when the slate is read (R15).
  const stamp = new Date(cachedAt).toLocaleString('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hourCycle: 'h12',
  });
  // The relative age used to be frozen here. The header computes it when the slate is read.
  const when = `Game prices are from the odds cache, saved ${stamp} Eastern.`;
  const replay = oddsReplayDay();
  // The replay freezes prices only: evidence is read now, not as of that day (R03).
  if (replay)
    return `${when} Odds-only replay of prices saved on ${replay}: the prices are frozen, and the evidence is read now, not as of that day. Games that have since kicked off stay in this slate. No Odds API request was made.`;
  if (isDirectOddsSource()) {
    const label = oddsSourceLabel(oddsSource()) || 'the sportsbook';
    return `${when} npm start -- --fresh reads ${label} again.`;
  }
  if (fanduelBoard) return `${when} npm start -- --fresh reads FanDuel again.`;
  return `${when} These lines were saved from The Odds API. A run without that source reads the books.`;
}

/** One sentence for the books that did not price this league (R15/R22). A 403,
 *  a genuine empty board, an unsupported league, and a changed payload stay
 *  distinct: failed books are already named in the omitted sentences. */
function coverageSentence(coverage: SourceCoverage) {
  const parts: string[] = [];
  if (coverage.unsupported.length) {
    parts.push(
      `${listNames(coverage.unsupported)} ${coverage.unsupported.length === 1 ? 'is' : 'are'} not posting this league.`,
    );
  }
  if (coverage.empty.length) {
    parts.push(`${listNames(coverage.empty)} answered with no games posted.`);
  }
  if (coverage.failed.length && !coverage.unsupported.length && !coverage.empty.length) {
    parts.push(`${listNames(coverage.failed)} did not answer.`);
  }
  return parts.join(' ');
}

export function withCache(
  note: string | undefined,
  cachedAt: string | null,
  fanduelNote: string | undefined,
  coverage: SourceCoverage,
) {
  const parts = [note];
  if (fanduelNote && oddsSource() !== 'fanduel') parts.push(fanduelNote);
  parts.push(cacheSentence(cachedAt, Boolean(fanduelNote)));
  parts.push(coverageSentence(coverage));
  const text = parts.filter(Boolean).join(' ');
  return text || undefined;
}

export async function getLegs(
  oddsKey: string,
  from: string,
  to: string,
  threeWay: boolean,
  outright: boolean,
): Promise<{
  legs: Leg[];
  cachedAt: string | null;
  oddsAt: string;
  omitted: string[];
  reads: BookRead[];
  used: string;
}> {
  const url =
    `https://api.the-odds-api.com/v4/sports/${oddsKey}/odds` +
    `?regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=${from}&commenceTimeTo=${to}`;
  const result = await oddsGet(url);
  const body = result.body;
  if (!Array.isArray(body)) throw new Error('Odds API returned an unexpected payload.');
  const label = oddsSourceLabel(oddsRequestSource(url));
  if (result.cached) info(`Odds cache hit for ${oddsKey} (${ageLabel(result.savedAt)}).`, { stage: 'odds' });
  else info(`Fetched ${oddsKey} odds from ${label}.`, { stage: 'odds' });
  const legs = body.flatMap((game) => {
    if (!oddsReplayDay() && Date.parse(game.commence_time) <= Date.now()) return [];
    const books = game.bookmakers;
    const moneyMarket = postedMarket(books, 'h2h', { threeWay, outright });
    const spreadMarket = postedMarket(books, 'spreads');
    const totalMarket = postedMarket(books, 'totals');
    const moneylines = moneyMarket?.outcomes ?? [];
    const spreads = spreadMarket?.outcomes ?? [];
    const totals = totalMarket?.outcomes ?? [];
    const over = totals.find((outcome) => outcome.name === 'Over');
    const under = totals.find((outcome) => outcome.name === 'Under');
    // Both sides must carry the same line: mismatched points are not a total (R08).
    const total =
      over && under && typeof over.point === 'number' && typeof under.point === 'number' && over.point === under.point
        ? { point: over.point, overPrice: over.price, underPrice: under.price }
        : null;
    // Book order (FanDuel, DraftKings, BetMGM, Caesars), then any other book
    // in payload order. One entry per book key.
    const orderedBooks: typeof books = [];
    const seenBooks = new Set<string>();
    for (const key of BOOKS) {
      const book = books.find((item) => item.key === key);
      if (book && !seenBooks.has(book.key)) {
        seenBooks.add(book.key);
        orderedBooks.push(book);
      }
    }
    for (const book of books) {
      if (!seenBooks.has(book.key)) {
        seenBooks.add(book.key);
        orderedBooks.push(book);
      }
    }
    /** Every book's quote for one selection, in book order. The winning book is left in. */
    const altsOf = (market: AltQuote['market'], match: (outcome: OddsOutcome) => string | null): AltQuote[] => {
      const rawKey = market === 'moneyline' ? 'h2h' : market === 'spread' ? 'spreads' : 'totals';
      const alts: AltQuote[] = [];
      for (const book of orderedBooks) {
        const bookMarket = (book.markets ?? []).find((item) => item.key === rawKey);
        if (!bookMarket) continue;
        for (const outcome of bookMarket.outcomes ?? []) {
          const side = match(outcome);
          if (side == null) continue;
          alts.push({
            market,
            side,
            book: bookLabel(book),
            americanPrice: outcome.price,
            point: typeof outcome.point === 'number' ? outcome.point : null,
          });
          break;
        }
      }
      return alts;
    };
    return moneylines.flatMap((outcome) => {
      if (threeWay && /^(draw|tie)$/i.test(String(outcome.name))) return [];
      if (outright && outcome.name !== game.home_team) return [];
      const opponentName = outcome.name === game.home_team ? game.away_team : game.home_team;
      const spreadOutcome = spreads.find((quote) => quote.name === outcome.name);
      const spread =
        !outright && spreadOutcome && typeof spreadOutcome.point === 'number'
          ? { point: spreadOutcome.point, price: spreadOutcome.price }
          : null;
      const oppositeSpreadOutcome = !outright ? spreads.find((quote) => quote.name === opponentName) : undefined;
      const oppositeSpread =
        !outright && oppositeSpreadOutcome && typeof oppositeSpreadOutcome.point === 'number'
          ? { point: oppositeSpreadOutcome.point, price: oppositeSpreadOutcome.price }
          : null;
      const phrase = outright ? outcome.description?.trim() || undefined : undefined;
      const moneyAlts = altsOf('moneyline', (quote) => (quote.name === outcome.name ? outcome.name : null));
      const spreadAlts = spread
        ? altsOf('spread', (quote) =>
            quote.name === outcome.name && typeof quote.point === 'number' ? outcome.name : null,
          )
        : [];
      const totalAlts = total
        ? altsOf('total', (quote) => (quote.name === 'Over' || quote.name === 'Under' ? quote.name : null))
        : [];
      return [
        {
          id: outright ? `${game.id}:${outcome.name}:${phrase ?? 'win'}` : `${game.id}:${outcome.name}`,
          eventId: String(game.id),
          // Formula 1 keys one driver per race, so different drivers in the same
          // race stay distinct and two bets on the same driver share one key.
          eventKey: outright ? `${String(game.id).split(':')[0]}:${outcome.name}` : eventKeyOf(oddsKey, game),
          game: outright ? `${game.away_team}: ${outcome.name}` : `${game.away_team} @ ${game.home_team}`,
          pick: phrase ? `${outcome.name} ${phrase}` : `${outcome.name} to win`,
          team: outcome.name,
          opponent: opponentName,
          home: outcome.name === game.home_team,
          price: outcome.price,
          implied: implied(outcome.price) ?? 0,
          commence: game.commence_time,
          book: moneyMarket?.book ?? 'the book',
          phrase,
          spread,
          spreadBook: spread ? (spreadMarket?.book ?? null) : null,
          total: outright ? null : total,
          totalBook: !outright && total ? (totalMarket?.book ?? null) : null,
          alternatives: [...moneyAlts, ...spreadAlts, ...totalAlts],
          oppositeSpread,
        },
      ];
    });
  });
  return {
    legs,
    cachedAt: result.cached ? result.savedAt : null,
    oddsAt: result.savedAt,
    omitted: result.omitted ?? [],
    reads: result.reads ?? [],
    used: oddsRequestSource(url),
  };
}

export function lastWord(name: string) {
  return name.split(' ').at(-1) ?? name;
}

export type Nick = (name: string) => string;

export function listNames(names: string[]) {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')}, and ${names.at(-1)}`;
}

export function restPhrase(rest: string) {
  if (rest.startsWith('off a bye')) return 'off a bye';
  if (rest.startsWith('off a break')) return 'off a break';
  if (rest === 'season opener') return 'in their season opener';
  return `on ${rest}`;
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

export function slateGames(legs: Leg[]): SlateGame[] {
  const games = new Map<string, SlateGame>();
  for (const leg of legs) {
    const home = leg.home ? leg.team : leg.opponent;
    const away = leg.home ? leg.opponent : leg.team;
    const current = games.get(leg.eventId) ?? {
      eventId: leg.eventId,
      home,
      away,
      commence: leg.commence,
      homeImplied: 0,
      awayImplied: 0,
    };
    if (leg.home) current.homeImplied = leg.implied;
    else current.awayImplied = leg.implied;
    games.set(leg.eventId, current);
  }
  return [...games.values()].sort(
    (a, b) => Math.max(b.homeImplied, b.awayImplied) - Math.max(a.homeImplied, a.awayImplied),
  );
}
