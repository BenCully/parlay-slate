// One Games board and its Props board. The sport module supplies the odds key, the window, and the brief.
import { info, isCancelled, problem as reportProblem, rethrowIfStopped, throwIfStopped } from '../core/progress.js';
import {
  rerank,
  verify,
  DECISION_PROMPT_VERSION,
  decisionModel,
  decisionBreakerOpen,
  decisionBreakerProblem,
  type DecisionModel,
  type DecisionUsage,
} from '../decisions/judge.js';
import { BOOKS, postedMarket, bookLabel } from '../odds/books.js';
import { eventKeyOf } from '../odds/direct.js';
import type { GameBrief } from '../espn/evidence.js';
import {
  ageLabel,
  buildCoverage,
  isDirectOddsSource,
  oddsGet,
  oddsReplayDay,
  oddsRequestSource,
  oddsSource,
  oddsSourceLabel,
  type BookRead,
  type OddsOutcome,
} from '../odds/cache.js';
import { loadPropBoard, type SlateGame } from '../props/board.js';
import { scrubText } from '../scripts/scrub.js';
import type {
  SavedBoard,
  SavedDecision,
  SavedProps,
  SavedQuoteAlt,
  SavedTicket,
  SourceCoverage,
} from '../shared/saved-slate.js';
import type { BoardSource } from '../sports/types.js';
import { kickoffCell } from './window.js';
import { mapPool } from './pool.js';
import { f1MarketKey } from '../sports/formula1/market.js';
import { actionFromVerdict, decisionRecord, ticketRecord } from './records.js';
import {
  paceMoneylineCall,
  paceTotalCall,
  seasonYearOf,
  slatePaceCost,
  type PaceMoneylineCall,
  type PaceTable,
} from '../sports/football/pace.js';
import {
  PACE_TICKET_ASSUMPTION,
  paceMoneylineSentence,
  paceTicketSentence,
  paceTotalSentence,
} from '../sports/football/pace-copy.js';
import { LEGACY_POLICY, assertPolicyWithinBounds, type GatePolicy } from '../shared/risk.js';
import { formatAtGate, formatGate, formatPercent } from './gate-copy.js';
import { implied } from '../shared/parlay-math.js';

// The gates live in shared/risk.ts. Do not copy a number here.

const PARSE_ERROR =
  /zod|invalid_type|invalid input|expected .* received|Unexpected token|schema|validation|too_small|too_big|required|"code"\s*:|"path"\s*:/i;
/** A raw zod or JSON parse error reads as a short board-note sentence instead of its JSON dump. */
function shortDecisionError(error: unknown, fallback: string) {
  const raw = error instanceof Error ? error.message : '';
  const trimmed = raw.trim();
  if (PARSE_ERROR.test(raw) || ((trimmed.startsWith('[') || trimmed.startsWith('{')) && /"message"\s*:/i.test(raw)))
    return fallback;
  return scrubText(raw || fallback);
}

type Quote = { point: number; price: number };

/** Another book's quote for the same selection. The chosen book keeps its own fields. */
type AltQuote = {
  market: 'moneyline' | 'spread' | 'total';
  side: string;
  book: string;
  americanPrice: number;
  point: number | null;
};

type Leg = {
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

export { implied } from '../shared/parlay-math.js';

export function toDecimal(american: number) {
  return american < 0 ? 1 + 100 / -american : 1 + american / 100;
}

function priceText(price: number) {
  return `${price > 0 ? '+' : ''}${price}`;
}

function atBook(detail: string, book: string | null) {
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

function withCache(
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

async function getLegs(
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

function lastWord(name: string) {
  return name.split(' ').at(-1) ?? name;
}

type Nick = (name: string) => string;

function listNames(names: string[]) {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')}, and ${names.at(-1)}`;
}

function restPhrase(rest: string) {
  if (rest.startsWith('off a bye')) return 'off a bye';
  if (rest.startsWith('off a break')) return 'off a break';
  if (rest === 'season opener') return 'in their season opener';
  return `on ${rest}`;
}

export type DropReason = 'gate' | 'cap';

export type Judgment =
  | { kind: 'dropped'; relevance: number | null; reason: DropReason }
  | { kind: 'missed'; stage: 'rerank' | 'verify' }
  | {
      kind: 'checked';
      verdict: 'supported' | 'contradicted' | 'unsupported';
      confidence: number;
      status: 'ready' | 'review';
    };

/** Two decimals, unless rounding would move the score across the rerank gate. */
export function formatRelevance(value: number, policy: GatePolicy = LEGACY_POLICY) {
  return formatAtGate(value, policy.rerankMin);
}

export function droppedCall(
  relevance: number | null,
  reason: DropReason,
  thing = 'win',
  policy: GatePolicy = LEGACY_POLICY,
) {
  const floor = formatGate(policy.rerankMin);
  if (reason === 'cap' && relevance != null) {
    return `Rerank scored the brief at ${formatRelevance(relevance, policy)}, which clears ${floor}, but only the top ${policy.rerankTopK} briefs are checked. Left out.`;
  }
  if (relevance == null) return `Rerank scored the brief under ${floor}, so the ${thing} was never checked. Left out.`;
  return `Rerank scored the brief at ${formatRelevance(relevance, policy)}, under ${floor}, so the ${thing} was never checked. Left out.`;
}

/** Two decimals, unless rounding would move the score across the verify gate
 *  and the label would contradict the Take/Lean verb. */
export function formatConfidence(value: number, policy: GatePolicy = LEGACY_POLICY) {
  return formatAtGate(value, policy.verifyMin);
}

/** The Decision label reads the verdict first. An unsupported or contradicted
 *  check is a Pass at any confidence; only supported verdicts can say Take
 *  (clears the verify gate) or Lean (short of it). */
function decisionLabel(judgment: Judgment, policy: GatePolicy = LEGACY_POLICY) {
  if (judgment.kind === 'missed') return 'No call';
  if (judgment.kind === 'dropped') {
    return judgment.relevance == null ? 'Dropped' : `Dropped ${formatRelevance(judgment.relevance, policy)}`;
  }
  const confidence = formatConfidence(judgment.confidence, policy);
  if (judgment.verdict !== 'supported') return `Pass ${confidence}`;
  return `${judgment.status === 'ready' ? 'Take' : 'Lean'} ${confidence}`;
}

function points(value: number) {
  return value.toFixed(1);
}

function signed(value: number) {
  const text = value.toFixed(1);
  return value > 0 ? `+${text}` : text;
}

function marginText(side: GameBrief['pick']) {
  return side.margin == null ? 'no recent games' : `${signed(side.margin)} per game over the last 5`;
}

function scoringText(side: GameBrief['pick']) {
  if (side.scored == null || side.allowed == null) return 'no recent games';
  return `${side.scored.toFixed(1)} scored and ${side.allowed.toFixed(1)} allowed`;
}

function tableClause(brief: GameBrief, nameOf: (name: string) => string) {
  const parts = [brief.pick, brief.opponent]
    .filter((side) => side.table)
    .map((side) => `${nameOf(side.name)} ${side.table}`);
  return parts.length ? `Table: ${parts.join('; ')}.` : '';
}

function lineContext(leg: Leg, brief: GameBrief) {
  return [
    `${brief.pick.name} are ${brief.pick.record}, ${brief.pick.rest}, margin ${marginText(brief.pick)}, scoring ${scoringText(brief.pick)}. Injury: ${brief.pick.injury}.`,
    `${brief.opponent.name} are ${brief.opponent.record}, ${brief.opponent.rest}, margin ${marginText(brief.opponent)}, scoring ${scoringText(brief.opponent)}. Injury: ${brief.opponent.injury}.`,
    tableClause(brief, (name) => name),
    leg.home ? `${leg.team} is at home.` : `${leg.team} is on the road.`,
  ]
    .filter(Boolean)
    .join(' ');
}

function spreadClaim(leg: Leg, unit: string) {
  const point = leg.spread!.point;
  const when = kickoffLabel(leg.commence);
  if (point < 0) return `${leg.team} wins by more than ${Math.abs(point)} ${unit} on ${when}.`;
  if (point > 0) return `${leg.team} covers ${signed(point)} on ${when}.`;
  return `${leg.team} does not lose on ${when}.`;
}

type Check = {
  verdict: 'supported' | 'contradicted' | 'unsupported';
  confidence: number;
  status: 'ready' | 'review';
  probabilities?: Record<'supported' | 'contradicted' | 'unsupported', number>;
  /** Provider metadata for the call that produced this check (R13). */
  providerModel?: string | null;
  usage?: DecisionUsage | null;
  providerConfidence?: number | null;
  executionMs?: number | null;
};

function gateSentence(check: Check, thing: string, policy: GatePolicy = LEGACY_POLICY) {
  const confidence = formatConfidence(check.confidence, policy);
  const gate = formatGate(policy.verifyMin);
  if (check.verdict === 'supported' && check.status === 'ready')
    return `Verify supports the ${thing} at ${confidence}, which clears ${gate}.`;
  if (check.verdict === 'supported') return `Verify leans toward the ${thing} at ${confidence}, short of ${gate}.`;
  if (check.verdict === 'contradicted') return `Verify says the brief cuts against the ${thing} at ${confidence}.`;
  return `Verify says the brief does not establish the ${thing} at ${confidence}.`;
}

function sideLabel(check: Check, policy: GatePolicy = LEGACY_POLICY) {
  const confidence = formatConfidence(check.confidence, policy);
  if (check.verdict === 'supported' && check.status === 'ready') return `Take ${confidence}`;
  if (check.verdict === 'supported') return `Lean ${confidence}`;
  return `Pass ${confidence}`;
}

function slipVerb(status: 'ready' | 'review') {
  return status === 'ready' ? 'Take' : 'Lean';
}

export function moneylineSlip(
  leg: { team: string; price: number; phrase?: string },
  judgment: Judgment,
  nick: Nick = lastWord,
) {
  if (judgment.kind === 'checked' && judgment.verdict === 'supported') {
    const who = nick(leg.team);
    const bet = leg.phrase ? `${who} ${leg.phrase}` : who;
    return `${slipVerb(judgment.status)} ${bet} ${priceText(leg.price)}`;
  }
  return 'Pass';
}

export function spreadSlip(
  leg: { team: string; opponent: string; spread: { point: number } | null },
  check: Check,
  nick: Nick = lastWord,
) {
  const point = leg.spread!.point;
  const verb = slipVerb(check.status);
  if (check.verdict === 'supported') return `${verb} ${nick(leg.team)} ${signed(point)}`;
  if (check.verdict === 'contradicted') return `${verb} ${nick(leg.opponent)} ${signed(-point)}`;
  return 'Pass';
}

export function totalSlip(side: 'Over' | 'Under', point: number, check: Check) {
  if (check.verdict !== 'supported') return 'Pass';
  return `${slipVerb(check.status)} the ${side.toLowerCase()} ${points(point)}`;
}

function callSentence(judgment: Judgment, thing: string, policy: GatePolicy = LEGACY_POLICY) {
  if (judgment.kind === 'missed') {
    return judgment.stage === 'rerank'
      ? 'Rerank did not return a score for the brief. Left out.'
      : `Verify did not return a decision for the ${thing}. Left out.`;
  }
  if (judgment.kind === 'dropped') return droppedCall(judgment.relevance, judgment.reason, thing, policy);
  const confidence = formatConfidence(judgment.confidence, policy);
  const gate = formatGate(policy.verifyMin);
  if (judgment.verdict === 'supported' && judgment.status === 'ready') {
    return `Verify says the brief supports the ${thing} at ${confidence}, which clears ${gate}. Eligible for a parlay.`;
  }
  if (judgment.verdict === 'supported')
    return `Verify leans toward the ${thing} at ${confidence}, short of ${gate}. Left out.`;
  if (judgment.verdict === 'contradicted')
    return `Verify says the brief cuts against the ${thing} at ${confidence}. Left out.`;
  return `Verify says the brief does not establish the ${thing} at ${confidence}. Left out.`;
}

function decisionComment(
  leg: Leg,
  brief: GameBrief,
  judgment: Judgment,
  nick: Nick,
  shortNames: boolean,
  pace: string | null,
  policy: GatePolicy = LEGACY_POLICY,
) {
  const opp = nick(brief.opponent.name);
  const article = shortNames ? '' : 'the ';
  const site = leg.home ? `hosting ${article}${opp}` : `at ${article}${opp}`;
  const facts = `${brief.pick.record}, ${restPhrase(brief.pick.rest)}, ${site} (${brief.opponent.record}, ${restPhrase(brief.opponent.rest)}).`;
  const notes = [brief.pick, brief.opponent]
    .filter((side) => side.injury !== 'no significant injuries listed')
    .map((side) => `${nick(side.name)}, ${side.injury}`);
  const injuries = notes.length ? `Injuries: ${notes.join('; ')}.` : 'No significant injuries on either report.';
  const table = tableClause(brief, nick);
  const price = atBook(`Price is ${priceText(leg.price)}`, leg.book);
  return [price, facts, table, injuries, callSentence(judgment, 'win', policy), pace].filter(Boolean).join(' ');
}

function outrightComment(leg: Leg, brief: GameBrief, judgment: Judgment, policy: GatePolicy = LEGACY_POLICY) {
  const price = atBook(`Price is ${priceText(leg.price)}`, leg.book);
  return [price, brief.text, callSentence(judgment, 'bet', policy)].filter(Boolean).join(' ');
}

function spreadComment(leg: Leg, brief: GameBrief, check: Check, nick: Nick, policy: GatePolicy = LEGACY_POLICY) {
  const quote = leg.spread!;
  return [
    atBook(`${nick(leg.team)} ${signed(quote.point)} (${priceText(quote.price)})`, leg.spreadBook),
    `Last 5 margin: ${nick(brief.pick.name)} ${marginText(brief.pick)}; ${nick(brief.opponent.name)} ${marginText(brief.opponent)}.`,
    tableClause(brief, nick),
    gateSentence(check, 'cover', policy),
  ]
    .filter(Boolean)
    .join(' ');
}

function supportChance(check: Check) {
  return check.probabilities?.supported ?? check.confidence;
}

function totalComment(
  leg: Leg,
  brief: GameBrief,
  side: 'Over' | 'Under',
  check: Check,
  otherSide: 'Over' | 'Under',
  other: Check,
  nick: Nick,
  pace: string | null,
  policy: GatePolicy = LEGACY_POLICY,
) {
  const quote = leg.total!;
  const price = side === 'Over' ? quote.overPrice : quote.underPrice;
  return [
    atBook(`${side} ${points(quote.point)} (${priceText(price)})`, leg.totalBook),
    `${nick(brief.pick.name)} last 5: ${scoringText(brief.pick)}. ${nick(brief.opponent.name)} last 5: ${scoringText(brief.opponent)}.`,
    tableClause(brief, nick),
    `The ${side.toLowerCase()} is the stronger side (${supportChance(check).toFixed(2)} vs ${supportChance(other).toFixed(2)}).`,
    gateSentence(check, side === 'Over' ? 'over' : 'under', policy),
    pace,
  ]
    .filter(Boolean)
    .join(' ');
}

function kickoffLabel(iso: string) {
  return new Date(iso).toLocaleDateString('en-US', {
    timeZone: 'America/New_York',
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

function slateGames(legs: Leg[]): SlateGame[] {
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

type VerifyClaim = { id: string; claim: string; evidence: string; batchKey?: string };

/** One group per game when claims carry a batch key. Otherwise slices of 50, for props. */
export function groupClaimsByBatch(claims: VerifyClaim[]): VerifyClaim[][] {
  if (!claims.some((claim) => claim.batchKey)) {
    const groups: VerifyClaim[][] = [];
    for (let index = 0; index < claims.length; index += 50) groups.push(claims.slice(index, index + 50));
    return groups;
  }
  const order: string[] = [];
  const byKey = new Map<string, VerifyClaim[]>();
  for (const claim of claims) {
    const key = claim.batchKey ?? claim.id;
    const group = byKey.get(key);
    if (group) group.push(claim);
    else {
      byKey.set(key, [claim]);
      order.push(key);
    }
  }
  return order.map((key) => byKey.get(key)!);
}

/** Named per-model verify concurrency. Tail-Jev asks one claim at a time, so it runs one worker. */
export const VERIFY_WORKERS: Record<DecisionModel, number> = { jev: 2, 'tail-jev': 1 };

async function verifyAll(claims: VerifyClaim[], policy: GatePolicy) {
  const groups = groupClaimsByBatch(claims);
  const perGame = claims.some((claim) => claim.batchKey);
  const slots: Array<(Check & { id: string })[] | undefined> = new Array(groups.length);
  const problems: string[] = [];
  let next = 0;
  let stopped = false;
  const completedClaims = () => slots.reduce((sum, rows) => sum + (rows?.length ?? 0), 0);
  const runOne = async (index: number) => {
    const slice = groups[index]!;
    const done = completedClaims();
    info(`Checking ${done + slice.length} of ${claims.length} claims...`, {
      stage: 'verify',
      completed: done,
      total: claims.length,
    });
    try {
      const result = await verify({
        claims: slice.map(({ id, claim, evidence }) => ({ id, claim, evidence })),
        minConfidence: policy.verifyMin,
      });
      slots[index] = result.checks;
      if (result.problem) problems.push(scrubText(result.problem));
      if (result.stopped) stopped = true;
    } catch (error) {
      rethrowIfStopped(error);
      if (isCancelled(error)) throw error;
      const message = shortDecisionError(error, 'The decision check failed.');
      problems.push(message);
      reportProblem(message, { stage: 'verify' });
    }
  };
  const worker = async () => {
    for (;;) {
      if (stopped || decisionBreakerOpen()) return;
      const index = next;
      next += 1;
      if (index >= groups.length) return;
      throwIfStopped();
      await runOne(index);
    }
  };
  const workers = VERIFY_WORKERS[decisionModel()];
  if (perGame && workers > 1) await Promise.all(Array.from({ length: workers }, () => worker()));
  else {
    for (let index = 0; index < groups.length; index += 1) {
      if (decisionBreakerOpen()) {
        problems.push(decisionBreakerProblem());
        break;
      }
      await runOne(index);
      if (stopped) break;
    }
  }
  if (decisionBreakerOpen()) problems.push(decisionBreakerProblem());
  const checks = slots.flatMap((rows) => rows ?? []);
  const problem = [...new Set(problems)].join(' ');
  return { checks, ...(problem ? { problem } : {}) };
}

async function propTab(pending: ReturnType<typeof loadPropBoard>, policy: GatePolicy): Promise<SavedProps> {
  try {
    const board = await pending;
    const verified = board.claims.length ? await verifyAll(board.claims, policy) : { checks: [] };
    if (board.remaining != null) info(`Odds API credits remaining: ${board.remaining}.`, { stage: 'odds' });
    return await board.finish(verified.checks, verified.problem);
  } catch (error) {
    const message = shortDecisionError(error, 'Player props failed.');
    return { title: 'Player props', groups: [], note: message, availability: 'failed' };
  }
}

export type BuiltBoard = SavedBoard & { props: SavedProps };

export type BoardBuildOptions = { includeProps?: boolean; league?: string; policy?: GatePolicy };

export async function buildBoard(
  source: BoardSource,
  day: string | undefined,
  options?: BoardBuildOptions,
): Promise<BuiltBoard> {
  const policy = assertPolicyWithinBounds(options?.policy ?? LEGACY_POLICY);
  return buildBoardInner(source, day, options?.includeProps !== false, options?.league ?? null, policy);
}

/** Keep one moneyline per event. The higher implied price stays. Home wins a tie. */
function onePerEvent(legs: Leg[]): { kept: Leg[]; games: number } {
  const best = new Map<string, Leg>();
  const collided = new Set<string>();
  for (const leg of legs) {
    const current = best.get(leg.eventId);
    if (!current) {
      best.set(leg.eventId, leg);
      continue;
    }
    collided.add(leg.eventId);
    const legWins = leg.implied > current.implied || (leg.implied === current.implied && leg.home && !current.home);
    if (legWins) best.set(leg.eventId, leg);
  }
  const ids = new Set([...best.values()].map((leg) => leg.id));
  return { kept: legs.filter((leg) => ids.has(leg.id)), games: collided.size };
}

/** Formula 1 keeps the hardest posted bet that clears the policy floor for each driver:
 *  race win, then top 2, then podium. Two drivers from one race stay separate. */
function outrightFavorite(legs: Leg[]): { kept: Leg[]; games: number } {
  const rankOf = (leg: Leg) => {
    const key = f1MarketKey(leg.phrase);
    if (key === 'win') return 0;
    if (key === 'top2') return 1;
    if (key === 'podium') return 2;
    return 3;
  };
  const best = new Map<string, Leg>();
  for (const leg of legs) {
    const current = best.get(leg.eventKey);
    if (current && rankOf(current) <= rankOf(leg)) continue;
    best.set(leg.eventKey, leg);
  }
  const ids = new Set([...best.values()].map((leg) => leg.id));
  return { kept: legs.filter((leg) => ids.has(leg.id)), games: 0 };
}

async function buildBoardInner(
  source: BoardSource,
  day: string | undefined,
  includeProps: boolean,
  league: string | null,
  policy: GatePolicy,
): Promise<BuiltBoard> {
  const slate = await source.window(day);
  const outright = source.outright === true;
  const pulled = await getLegs(source.oddsKey, slate.from, slate.to, source.threeWay, outright);
  const allLegs = pulled.legs;
  const cachedAt = pulled.cachedAt;
  const oddsAt = pulled.oddsAt;
  const coverage = buildCoverage({
    configured: oddsSource(),
    used: pulled.used,
    reads: pulled.reads,
    at: oddsAt || new Date().toISOString(),
  });
  const priced = allLegs.filter((leg) => leg.implied >= policy.minImplied);
  const favoriteOnly = outright ? outrightFavorite(priced) : onePerEvent(priced);
  const legs = favoriteOnly.kept;
  const game = favoriteOnly.games === 1 ? 'game' : 'games';
  const guardSentence =
    favoriteOnly.games > 0
      ? `${favoriteOnly.games} near-even ${game} kept ${favoriteOnly.games === 1 ? 'its' : 'their'} favorite only.`
      : '';
  if (favoriteOnly.games > 0) {
    info(`${favoriteOnly.games} near-even ${game} kept ${favoriteOnly.games === 1 ? 'its' : 'their'} favorite only`, {
      stage: 'odds',
    });
  }
  const propBoard =
    source.profile === null || !includeProps ? null : loadPropBoard(slateGames(allLegs), source.profile, policy);
  propBoard?.catch(() => {});
  // Canonical events, not display phrases (R07): alias spellings count once.
  const games = new Set(legs.map((leg) => leg.eventKey)).size;
  const replay = oddsReplayDay();
  const floorText = formatPercent(policy.minImplied);
  const drivers = `${games} driver${games === 1 ? '' : 's'} priced at ${floorText} or better`;
  const title = outright
    ? replay
      ? `${slate.label}. Odds saved on ${replay}: ${drivers}.`
      : `${slate.label}: ${drivers}.`
    : replay
      ? `${slate.label}. Odds saved on ${replay}: ${games} game${games === 1 ? '' : 's'} with a favorite at ${floorText} or better.`
      : `${slate.label}: ${games} upcoming game${games === 1 ? '' : 's'} with a favorite at ${floorText} or better.`;
  const skippedProps: SavedProps =
    source.profile === null || includeProps
      ? {
          title: outright ? 'Props' : 'Player props',
          groups: [] as string[][][],
          note: source.propsNote,
          availability: 'empty',
        }
      : {
          title: 'Player props',
          groups: [],
          note: 'Props were not requested for this run.',
          availability: 'empty',
        };
  const noteFor = (note?: string) =>
    withCache(
      [note, guardSentence, ...pulled.omitted].filter(Boolean).join(' '),
      cachedAt,
      source.fanduelNote,
      coverage,
    );
  info(title, { stage: 'odds' });
  if (!legs.length) {
    const props = propBoard ? await propTab(propBoard, policy) : skippedProps;
    info('No qualifying legs.', { stage: 'odds' });
    return {
      title,
      groups: [],
      note: noteFor('No qualifying legs.'),
      props,
      oddsAt,
      availability: 'empty',
      cached: cachedAt != null,
      decisions: [],
      sourceCoverage: coverage,
    };
  }

  const briefs = await mapPool(legs, 6, async (leg) => {
    const brief = await source.getBrief(leg);
    return { leg, brief, observedAt: new Date().toISOString() };
  });
  // One season table for the whole board, only when the source set the hook.
  // The source owns the call, the way it owns getBrief; a failed read leaves
  // the board without pace instead of failing the board.
  const pacePending = (async (): Promise<PaceTable | null> => {
    if (!source.pace || !allLegs.length) return null;
    try {
      const earliest = allLegs.reduce((first, leg) =>
        Date.parse(leg.commence) < Date.parse(first.commence) ? leg : first,
      );
      const seasonYear = seasonYearOf(earliest.commence);
      if (seasonYear == null) return null;
      return await source.pace(seasonYear);
    } catch {
      return null;
    }
  })();
  const shorts = new Map<string, string>();
  if (source.shortNames) {
    for (const { leg, brief } of briefs) {
      shorts.set(leg.team, brief.pick.short);
      shorts.set(leg.opponent, brief.opponent.short);
      shorts.set(brief.pick.name, brief.pick.short);
      shorts.set(brief.opponent.name, brief.opponent.short);
    }
  }
  const nick = (name: string) => shorts.get(name) ?? lastWord(name);
  let rankProblem = '';
  let ranked: Awaited<ReturnType<typeof rerank>>;
  try {
    ranked = await rerank({
      query: source.query,
      items: briefs.map((row) => ({ id: row.leg.id, text: `${row.leg.pick}. ${row.brief.text}` })),
      topK: policy.rerankTopK,
      minRelevance: policy.rerankMin,
    });
    rankProblem = scrubText(ranked.problem ?? '');
  } catch (error) {
    rethrowIfStopped(error);
    rankProblem = shortDecisionError(error, 'The decision check failed.');
    reportProblem(rankProblem, { stage: 'rerank' });
    // When the run breaker is open there is nothing to verify: Games and Props
    // verification both fail fast (R12).
    ranked = { items: [], scored: [], ...(decisionBreakerOpen() ? { stopped: true } : {}) };
  }
  const scoreOf = new Map(ranked.scored.map((item) => [item.id, item.relevance]));
  const rankedIds = new Set(ranked.items.map((item) => item.id));

  // Pace calls for every priced row: one moneyline sentence per side, and one
  // total sentence per side of the game's total. A row without both team
  // marks, or a game the table cannot price, keeps today's comment.
  const paceTable = await pacePending;
  const paceMoney = new Map<string, PaceMoneylineCall>();
  const paceMoneySentences = new Map<string, string>();
  const paceTotalSentences = new Map<string, { Over: string; Under: string }>();
  if (paceTable) {
    const sidesByEvent = new Map<string, { home: number | null; away: number | null }>();
    for (const leg of allLegs) {
      const sides = sidesByEvent.get(leg.eventId) ?? { home: null, away: null };
      if (leg.home) sides.home = leg.price;
      else sides.away = leg.price;
      sidesByEvent.set(leg.eventId, sides);
    }
    for (const { leg, brief } of briefs) {
      const homeAbbr = (leg.home ? brief.pick.mark?.abbr : brief.opponent.mark?.abbr) ?? null;
      const awayAbbr = (leg.home ? brief.opponent.mark?.abbr : brief.pick.mark?.abbr) ?? null;
      if (!homeAbbr || !awayAbbr) continue;
      const sides = sidesByEvent.get(leg.eventId);
      const otherAmerican = (leg.home ? sides?.away : sides?.home) ?? null;
      const moneyCall = paceMoneylineCall(paceTable, {
        homeAbbr,
        awayAbbr,
        kickoff: leg.commence,
        side: leg.home ? 'home' : 'away',
        american: leg.price,
        otherAmerican,
      });
      if (moneyCall) {
        paceMoney.set(leg.id, moneyCall);
        const sentence = otherAmerican == null ? '' : paceMoneylineSentence(moneyCall);
        if (sentence) paceMoneySentences.set(leg.id, sentence);
      }
      if (leg.total) {
        const base = {
          homeAbbr,
          awayAbbr,
          kickoff: leg.commence,
          overPrice: leg.total.overPrice,
          underPrice: leg.total.underPrice,
        };
        const overCall = paceTotalCall(paceTable, { ...base, line: leg.total.point, side: 'Over' });
        const underCall = paceTotalCall(paceTable, {
          ...base,
          line: leg.total.point,
          side: 'Under',
        });
        const sentences = {
          Over: overCall ? paceTotalSentence(overCall) : '',
          Under: underCall ? paceTotalSentence(underCall) : '',
        };
        if (sentences.Over || sentences.Under) paceTotalSentences.set(leg.id, sentences);
      }
    }
  }

  const claims = briefs.flatMap(({ leg, brief }) => {
    const batchKey = leg.eventId;
    const rows: VerifyClaim[] = rankedIds.has(leg.id)
      ? [
          {
            id: leg.id,
            batchKey,
            claim: `${leg.pick} on ${kickoffLabel(leg.commence)}.`,
            evidence: brief.text,
          },
        ]
      : [];
    if (leg.spread) {
      rows.push({
        id: `${leg.id}:spread`,
        batchKey,
        claim: spreadClaim(leg, source.unit),
        evidence: lineContext(leg, brief),
      });
    }
    if (leg.total) {
      const when = kickoffLabel(leg.commence);
      rows.push(
        {
          id: `${leg.id}:over`,
          batchKey,
          claim: `${leg.game} goes over ${points(leg.total.point)} total ${source.unit} on ${when}.`,
          evidence: lineContext(leg, brief),
        },
        {
          id: `${leg.id}:under`,
          batchKey,
          claim: `${leg.game} stays under ${points(leg.total.point)} total ${source.unit} on ${when}.`,
          evidence: lineContext(leg, brief),
        },
      );
    }
    return rows;
  });
  const verified =
    claims.length && !ranked.stopped
      ? await verifyAll(claims, policy)
      : { checks: [] as (Check & { id: string })[], problem: undefined as string | undefined };
  const problem = [rankProblem, verified.problem].filter(Boolean).join(' ');
  const verdict = new Map(verified.checks.map((check) => [check.id, check]));
  const ordered = [...briefs].sort((a, b) => b.leg.implied - a.leg.implied);
  const claimOf = new Map(claims.map((row) => [row.id, row.claim]));
  // Provenance shared by every decision on this board (R13). The provider model
  // version, the full probabilities, and the call timing ride on each check.
  const prov = {
    sport: source.oddsKey,
    league: league ?? null,
    provider: decisionModel(),
    promptVersion: DECISION_PROMPT_VERSION,
    gates: {
      favoriteMin: policy.minImplied,
      rerankMin: policy.rerankMin,
      topK: policy.rerankTopK,
      verifyMin: policy.verifyMin,
      ticketSizes: [...policy.ticketSizes],
      maxTickets: policy.maxTickets,
      propMinSampleGames: policy.propMinSampleGames,
    },
    quoteAt: oddsAt || null,
    quoteState: (cachedAt != null ? 'cached' : 'live') as 'cached' | 'live',
    evidenceCutoff: null as string | null,
  };

  const judgmentFor = (id: string): Judgment => {
    const check = verdict.get(id);
    if (!rankedIds.has(id)) {
      const relevance = scoreOf.get(id);
      if (relevance == null) return { kind: 'missed', stage: 'rerank' };
      if (relevance >= policy.rerankMin) return { kind: 'dropped', relevance, reason: 'cap' };
      return { kind: 'dropped', relevance, reason: 'gate' };
    }
    if (!check) return { kind: 'missed', stage: 'verify' };
    return {
      kind: 'checked',
      verdict: check.verdict,
      confidence: check.confidence,
      status: check.status,
    };
  };

  const groups = ordered.map(({ leg, brief }) => {
    const judgment = judgmentFor(leg.id);
    const when = kickoffCell(leg.commence);
    const paceSentence = paceMoneySentences.get(leg.id) ?? null;
    const moneyline = [
      leg.phrase ? `${leg.team} ${leg.phrase}` : leg.team,
      when,
      priceText(leg.price),
      `${(leg.implied * 100).toFixed(1)}%`,
      decisionLabel(judgment, policy),
      moneylineSlip(leg, judgment, nick),
      outright
        ? outrightComment(leg, brief, judgment, policy)
        : decisionComment(leg, brief, judgment, nick, source.shortNames, paceSentence, policy),
    ];
    const spreadCheck = verdict.get(`${leg.id}:spread`);
    const spread = !leg.spread
      ? ['  Spread', when, 'n/a', 'n/a', 'No line', 'Pass', 'No book posted a spread.']
      : !spreadCheck
        ? [
            '  Spread',
            when,
            signed(leg.spread.point),
            priceText(leg.spread.price),
            'No call',
            'Pass',
            `${atBook(`${nick(leg.team)} ${signed(leg.spread.point)} (${priceText(leg.spread.price)})`, leg.spreadBook)} Verify did not return a spread decision.`,
          ]
        : [
            '  Spread',
            when,
            signed(leg.spread.point),
            priceText(leg.spread.price),
            sideLabel(spreadCheck, policy),
            spreadSlip(leg, spreadCheck, nick),
            spreadComment(leg, brief, spreadCheck, nick, policy),
          ];
    if (outright) return [moneyline];
    const overCheck = verdict.get(`${leg.id}:over`);
    const underCheck = verdict.get(`${leg.id}:under`);
    const total = totalRow(
      leg,
      brief,
      overCheck,
      underCheck,
      nick,
      when,
      paceTotalSentences.get(leg.id) ?? null,
      policy,
    );
    return [moneyline, spread, total];
  });

  const gameRows = ordered.map(({ leg, brief, observedAt }) =>
    gameDecisions(
      leg,
      brief,
      judgmentFor(leg.id),
      verdict.get(leg.id),
      verdict.get(`${leg.id}:spread`),
      verdict.get(`${leg.id}:over`),
      verdict.get(`${leg.id}:under`),
      nick,
      outright,
      source.shortNames,
      scoreOf.get(leg.id) ?? null,
      brief.text,
      { ...prov, evidenceObservedAt: observedAt, evidenceCutoff: leg.commence },
      ranked,
      claimOf,
      paceMoneySentences.get(leg.id) ?? null,
      paceTotalSentences.get(leg.id) ?? null,
      policy,
    ),
  );
  const decisions = gameRows.flatMap((row) => row.decisions);
  const derivedDecisions = gameRows.flatMap((row) => row.derived);
  const meta = {
    decisions,
    ...(derivedDecisions.length ? { derivedDecisions } : {}),
    cached: cachedAt != null,
    availability: groups.length ? ('ready' as const) : ('empty' as const),
    sourceCoverage: coverage,
  };

  const keep = verified.checks
    .filter((check) => check.status === 'ready' && check.verdict === 'supported')
    .map((check) => legs.find((leg) => leg.id === check.id)!)
    .filter(Boolean);
  const props = propBoard ? await propTab(propBoard, policy) : skippedProps;
  if (keep.length < 2) {
    const names = keep.map((leg) => nick(leg.team));
    const onlyName = names.length === 1 ? (source.shortNames ? names[0] : `the ${names[0]}`) : '';
    const gate = formatGate(policy.verifyMin);
    const only = onlyName ? ` Only ${onlyName} cleared ${gate}.` : '';
    const note = [`No parlay. A ticket needs two legs the brief supports at ${gate} or better.${only}`, problem]
      .filter(Boolean)
      .join(' ');
    return { title, groups, note: noteFor(note), props, oddsAt, ...meta };
  }

  const combos: Leg[][] = [];
  const pick = (start: number, cur: Leg[], size: number) => {
    if (cur.length === size) return combos.push([...cur]);
    for (let i = start; i < keep.length; i++) {
      const leg = keep[i];
      if (!leg) continue;
      // One leg per canonical event, not per display phrase (R07): alias
      // spellings of one game dedupe, and Formula 1 keeps its same-race
      // permission because each driver selection carries its own key.
      if (!cur.some((item) => item.eventKey === leg.eventKey)) pick(i + 1, [...cur, leg], size);
    }
  };
  for (const size of policy.ticketSizes) pick(0, [], size);

  const tickets = combos
    .map((parlay) => ({
      parlay,
      hitProb: parlay.reduce((product, leg) => product * leg.implied, 1),
      payout: parlay.reduce((product, leg) => product * toDecimal(leg.price), 1),
    }))
    .sort((a, b) => b.hitProb - a.hitProb)
    .slice(0, policy.maxTickets);

  // The pace cost verdict rides on the ticket comment, and the independence
  // assumption joins the ticket's other assumptions, only when pace priced
  // every leg.
  const ticketText = tickets.map(({ parlay }) => {
    const cost = slatePaceCost(
      parlay.map((leg) => {
        const call = paceMoney.get(leg.id);
        return { edge: call?.edge ?? null, confidence: call?.game.confidence ?? null };
      }),
    );
    const base = `${listNames(parlay.map((leg) => nick(leg.team)))} each cleared ${formatGate(policy.verifyMin)}. The hit rate multiplies their market prices. It is not a separate prediction.`;
    return {
      cost,
      text: cost ? `${base} ${paceTicketSentence(cost)}` : base,
    };
  });

  const ticketGroups = tickets.map(({ hitProb, payout }, index) => [
    [
      `${(hitProb * 100).toFixed(1)}%`,
      `${payout.toFixed(2)}x`,
      tickets[index]!.parlay.map(
        (leg) => `${nick(leg.team)}${leg.phrase ? ` ${leg.phrase}` : ''} ${priceText(leg.price)}`,
      ).join(' + '),
      ticketText[index]!.text,
    ],
  ]);
  const savedTickets: SavedTicket[] = tickets.map(({ parlay, hitProb, payout }, index) =>
    ticketRecord({
      id: `ticket-${index + 1}`,
      marketProduct: hitProb,
      decimalProduct: payout,
      sharedEvent:
        new Set(parlay.map((leg) => (outright || leg.phrase ? leg.eventId.split(':')[0] : leg.eventId))).size <
        parlay.length,
      comment: ticketText[index]!.text,
      extraAssumptions: ticketText[index]!.cost ? [PACE_TICKET_ASSUMPTION] : [],
      legs: parlay.map((leg) => {
        const teamMark = savedMark(briefs.find((item) => item.leg.id === leg.id)?.brief.pick.mark);
        return {
          decisionId: leg.id,
          eventId: leg.eventId,
          team: nick(leg.team),
          book: leg.book,
          americanPrice: leg.price,
          kickoff: leg.commence,
          ...(leg.phrase ? { phrase: leg.phrase } : {}),
          ...(teamMark ? { teamMark } : {}),
        };
      }),
    }),
  );
  return {
    title,
    groups,
    ticketGroups,
    tickets: savedTickets,
    note: noteFor(problem || undefined),
    props,
    oddsAt,
    ...meta,
  };
}

/** Provenance shared by every decision on one board (R13). */
type DecisionProv = {
  sport: string;
  league: string | null;
  provider: string;
  promptVersion: string;
  gates: {
    favoriteMin: number;
    rerankMin: number;
    topK: number;
    verifyMin: number;
    ticketSizes: number[];
    maxTickets: number;
    propMinSampleGames: number;
  };
  quoteAt: string | null;
  quoteState: 'cached' | 'live';
  evidenceObservedAt: string | null;
  evidenceCutoff: string | null;
};

function gameDecisions(
  leg: Leg,
  brief: GameBrief,
  judgment: Judgment,
  moneyCheck: Check | undefined,
  spreadCheck: Check | undefined,
  overCheck: Check | undefined,
  underCheck: Check | undefined,
  nick: Nick,
  outright: boolean,
  shortNames: boolean,
  relevance: number | null,
  evidence: string,
  prov: DecisionProv,
  ranked: Awaited<ReturnType<typeof rerank>>,
  claimOf: Map<string, string>,
  paceMoney: string | null,
  paceTotal: { Over: string; Under: string } | null,
  policy: GatePolicy = LEGACY_POLICY,
): { decisions: SavedDecision[]; derived: SavedDecision[] } {
  // The rerank call produced the relevance for every row on this board; the
  // verify call produced each check. Timing and usage come from that call (R13).
  const rankMeta = {
    providerModel: ranked.providerModel ?? null,
    usage: ranked.usage ?? null,
    executionMs: ranked.executionMs ?? null,
  };
  const metaOf = (check: Check | undefined, dropReason: 'gate' | 'cap' | null) => {
    if (dropReason) {
      return {
        ...rankMeta,
        providerConfidence: null,
        probabilities: null,
        chosenProbability: null,
        dropReason,
      };
    }
    if (!check) {
      return {
        providerModel: null,
        usage: null,
        executionMs: null,
        providerConfidence: null,
        probabilities: null,
        chosenProbability: null,
        dropReason: null,
      };
    }
    const probabilities =
      check.probabilities && Object.keys(check.probabilities).length
        ? ({ ...check.probabilities } as Record<string, number>)
        : null;
    const chosenProbability = probabilities?.[check.verdict] ?? check.confidence;
    return {
      providerModel: check.providerModel ?? null,
      usage: check.usage ?? null,
      executionMs: check.executionMs ?? null,
      providerConfidence: check.providerConfidence ?? null,
      probabilities,
      chosenProbability,
      dropReason: null,
    };
  };
  const moneyMeta = metaOf(moneyCheck, judgment.kind === 'dropped' ? judgment.reason : null);
  const spreadMeta = metaOf(spreadCheck, null);
  // A failed injury report rides on the affected pick, not only stderr (R02).
  const injuryWarning =
    [brief.pick.injury, brief.opponent.injury].find((injury) => injury.includes('injury report unavailable')) ?? null;
  const moneyline = decisionRecord({
    id: leg.id,
    eventId: leg.eventId,
    market: 'moneyline',
    marketKey: outright ? f1MarketKey(leg.phrase) : null,
    matchup: leg.game,
    team: leg.team,
    opponent: leg.opponent,
    player: null,
    side: leg.phrase ?? null,
    point: null,
    kickoff: leg.commence,
    book: leg.book,
    americanPrice: leg.price,
    implied: leg.implied,
    action: actionFromVerdict(
      judgment.kind === 'checked' ? judgment.verdict : null,
      judgment.kind === 'checked' ? judgment.status : null,
      judgment.kind === 'missed',
      judgment.kind === 'dropped',
      false,
    ),
    actionLabel: decisionLabel(judgment, policy),
    slip: moneylineSlip(leg, judgment, nick),
    comment: outright
      ? outrightComment(leg, brief, judgment, policy)
      : decisionComment(leg, brief, judgment, nick, shortNames, paceMoney, policy),
    relevance,
    verdict: judgment.kind === 'checked' ? judgment.verdict : null,
    confidence: judgment.kind === 'checked' ? judgment.confidence : null,
    eligibility:
      judgment.kind === 'dropped'
        ? droppedCall(judgment.relevance, judgment.reason, 'win', policy)
        : judgment.kind === 'missed'
          ? 'No call. The model did not return this decision.'
          : gateSentence(
              {
                verdict: judgment.verdict,
                confidence: judgment.confidence,
                status: judgment.status,
              },
              'win',
              policy,
            ),
    evidence,
    warning: injuryWarning ? `Injury status unknown: ${injuryWarning}.` : null,
    ...prov,
    ...moneyMeta,
    quotedAlternatives: leg.alternatives.filter((alt) => alt.market === 'moneyline'),
    claim: claimOf.get(leg.id) ?? null,
  });
  if (outright) return { decisions: [stampMarks(moneyline, brief)], derived: [] };
  const spread = !leg.spread
    ? decisionRecord({
        id: `${leg.id}:spread`,
        eventId: leg.eventId,
        market: 'spread',
        matchup: leg.game,
        team: leg.team,
        opponent: leg.opponent,
        player: null,
        side: null,
        point: null,
        kickoff: leg.commence,
        book: null,
        americanPrice: null,
        implied: null,
        action: 'no-line',
        actionLabel: 'No line',
        slip: 'Pass',
        comment: 'No book posted a spread.',
        relevance: null,
        verdict: null,
        confidence: null,
        eligibility: 'No book posted a spread.',
        evidence,
        warning: 'No posted spread.',
        ...prov,
        providerModel: null,
        usage: null,
        executionMs: null,
        providerConfidence: null,
        probabilities: null,
        chosenProbability: null,
        dropReason: null,
        quotedAlternatives: [],
        claim: null,
      })
    : decisionRecord({
        id: `${leg.id}:spread`,
        eventId: leg.eventId,
        market: 'spread',
        matchup: leg.game,
        team: leg.team,
        opponent: leg.opponent,
        player: null,
        side: leg.spread.point < 0 ? 'favorite' : 'underdog',
        point: leg.spread.point,
        kickoff: leg.commence,
        book: leg.spreadBook,
        americanPrice: leg.spread.price,
        implied: implied(leg.spread.price),
        action: spreadCheck
          ? actionFromVerdict(spreadCheck.verdict, spreadCheck.status, false, false, false)
          : 'no-call',
        actionLabel: spreadCheck ? sideLabel(spreadCheck, policy) : 'No call',
        slip: spreadCheck ? spreadSlip(leg, spreadCheck, nick) : 'Pass',
        comment: spreadCheck
          ? spreadComment(leg, brief, spreadCheck, nick, policy)
          : 'Verify did not return a spread decision.',
        relevance: null,
        verdict: spreadCheck?.verdict ?? null,
        confidence: spreadCheck?.confidence ?? null,
        eligibility: spreadCheck
          ? gateSentence(spreadCheck, 'spread', policy)
          : 'No call. Verify did not return a spread decision.',
        evidence,
        warning: null,
        ...prov,
        ...spreadMeta,
        quotedAlternatives: leg.alternatives.filter((alt) => alt.market === 'spread'),
        claim: claimOf.get(`${leg.id}:spread`) ?? null,
      });
  const spreadFlip =
    leg.spread && spreadCheck?.verdict === 'contradicted'
      ? decisionRecord({
          id: `${leg.id}:spread-flip`,
          eventId: leg.eventId,
          market: 'spread',
          matchup: leg.game,
          team: leg.opponent,
          opponent: leg.team,
          player: null,
          side: (leg.oppositeSpread?.point ?? -leg.spread.point) < 0 ? 'favorite' : 'underdog',
          point: leg.oppositeSpread?.point ?? -leg.spread.point,
          kickoff: leg.commence,
          book: leg.spreadBook,
          americanPrice: leg.oppositeSpread?.price ?? null,
          implied: leg.oppositeSpread ? implied(leg.oppositeSpread.price) : null,
          action: spreadCheck.status === 'ready' ? 'take' : 'lean',
          actionLabel: `${spreadCheck.status === 'ready' ? 'Take' : 'Lean'} ${formatConfidence(spreadCheck.confidence, policy)}`,
          slip: spreadSlip(leg, spreadCheck, nick),
          comment: spreadComment(leg, brief, spreadCheck, nick, policy),
          relevance: null,
          verdict: 'contradicted',
          confidence: spreadCheck.confidence,
          eligibility: gateSentence(spreadCheck, 'spread', policy),
          evidence,
          warning: null,
          derivedFrom: 'spread-flip',
          ...prov,
          providerModel: spreadCheck.providerModel ?? null,
          usage: spreadCheck.usage ?? null,
          executionMs: spreadCheck.executionMs ?? null,
          providerConfidence: spreadCheck.providerConfidence ?? null,
          probabilities:
            spreadCheck.probabilities && Object.keys(spreadCheck.probabilities).length
              ? ({ ...spreadCheck.probabilities } as Record<string, number>)
              : null,
          chosenProbability: spreadCheck.probabilities?.[spreadCheck.verdict] ?? spreadCheck.confidence,
          dropReason: null,
          quotedAlternatives: [],
          claim: claimOf.get(`${leg.id}:spread`) ?? null,
        })
      : null;
  const total = totalDecision(leg, overCheck, underCheck, evidence, prov, claimOf, paceTotal, policy);
  const aligned = [moneyline, spread, total].map((decision) => stampMarks(decision, brief));
  const derived = spreadFlip ? [stampMarks(spreadFlip, brief)] : [];
  return { decisions: aligned, derived };
}

function savedMark(mark: GameBrief['pick']['mark']) {
  if (!mark?.espnId) return undefined;
  return { espnId: mark.espnId, abbr: mark.abbr, logo: mark.logo };
}

function stampMarks(decision: SavedDecision, brief: GameBrief): SavedDecision {
  const teamMark = savedMark(brief.pick.mark);
  const opponentMark = savedMark(brief.opponent.mark);
  if (!teamMark && !opponentMark) return decision;
  return {
    ...decision,
    ...(teamMark ? { teamMark } : {}),
    ...(opponentMark ? { opponentMark } : {}),
  };
}

function totalDecision(
  leg: Leg,
  overCheck: Check | undefined,
  underCheck: Check | undefined,
  evidence: string,
  prov: DecisionProv,
  claimOf: Map<string, string>,
  paceTotal: { Over: string; Under: string } | null,
  policy: GatePolicy = LEGACY_POLICY,
): SavedDecision {
  const base = {
    id: `${leg.id}:total`,
    eventId: leg.eventId,
    market: 'total' as const,
    matchup: leg.game,
    team: leg.team,
    opponent: leg.opponent,
    player: null,
    kickoff: leg.commence,
    relevance: null,
    evidence,
    ...prov,
    quotedAlternatives: [] as SavedQuoteAlt[],
  };
  if (!leg.total) {
    return decisionRecord({
      ...base,
      side: null,
      point: null,
      book: null,
      americanPrice: null,
      implied: null,
      action: 'no-line',
      actionLabel: 'No line',
      slip: 'Pass',
      comment: 'No book posted a total.',
      verdict: null,
      confidence: null,
      eligibility: 'No book posted a total.',
      warning: 'No posted total.',
      providerModel: null,
      usage: null,
      executionMs: null,
      providerConfidence: null,
      probabilities: null,
      chosenProbability: null,
      dropReason: null,
      claim: null,
    });
  }
  if (!overCheck || !underCheck) {
    return decisionRecord({
      ...base,
      side: null,
      point: leg.total.point,
      book: leg.totalBook,
      americanPrice: null,
      implied: null,
      action: 'no-call',
      actionLabel: 'No call',
      slip: 'Pass',
      comment: 'Verify did not return an over/under decision.',
      verdict: null,
      confidence: null,
      eligibility: 'No call. Verify did not return an over/under decision.',
      warning: null,
      providerModel: null,
      usage: null,
      executionMs: null,
      providerConfidence: null,
      probabilities: null,
      chosenProbability: null,
      dropReason: null,
      quotedAlternatives: leg.alternatives.filter((alt) => alt.market === 'total'),
      claim: null,
    });
  }
  const overLeans = supportChance(overCheck) >= supportChance(underCheck);
  const side = overLeans ? 'Over' : 'Under';
  const check = overLeans ? overCheck : underCheck;
  const price = side === 'Over' ? leg.total.overPrice : leg.total.underPrice;
  const probabilities =
    check.probabilities && Object.keys(check.probabilities).length
      ? ({ ...check.probabilities } as Record<string, number>)
      : null;
  const pace = paceTotal?.[side] ?? null;
  return decisionRecord({
    ...base,
    side,
    point: leg.total.point,
    book: leg.totalBook,
    americanPrice: price,
    implied: implied(price),
    action: actionFromVerdict(check.verdict, check.status, false, false, false),
    actionLabel: sideLabel(check, policy),
    slip: totalSlip(side, leg.total.point, check),
    comment: [gateSentence(check, `${side.toLowerCase()} total`, policy), pace].filter(Boolean).join(' '),
    verdict: check.verdict,
    confidence: check.confidence,
    eligibility: gateSentence(check, `${side.toLowerCase()} total`, policy),
    warning: null,
    providerModel: check.providerModel ?? null,
    usage: check.usage ?? null,
    executionMs: check.executionMs ?? null,
    providerConfidence: check.providerConfidence ?? null,
    probabilities,
    chosenProbability: probabilities?.[check.verdict] ?? check.confidence,
    dropReason: null,
    quotedAlternatives: leg.alternatives.filter((alt) => alt.market === 'total' && alt.side === side),
    claim: claimOf.get(`${leg.id}:${side.toLowerCase()}`) ?? null,
  });
}

function totalRow(
  leg: Leg,
  brief: GameBrief,
  overCheck: Check | undefined,
  underCheck: Check | undefined,
  nick: Nick,
  when: string,
  paceTotal: { Over: string; Under: string } | null,
  policy: GatePolicy = LEGACY_POLICY,
) {
  if (!leg.total) return ['  Over/Under', when, 'n/a', 'n/a', 'No line', 'Pass', 'No book posted a total.'];
  if (!overCheck || !underCheck) {
    const quote = atBook(`Total ${points(leg.total.point)}`, leg.totalBook);
    return [
      '  Over/Under',
      when,
      points(leg.total.point),
      'n/a',
      'No call',
      'Pass',
      `${quote} Verify did not return an over/under decision.`,
    ];
  }
  const overLeans = supportChance(overCheck) >= supportChance(underCheck);
  const side = overLeans ? 'Over' : 'Under';
  const check = overLeans ? overCheck : underCheck;
  const otherSide = overLeans ? 'Under' : 'Over';
  const other = overLeans ? underCheck : overCheck;
  const price = side === 'Over' ? leg.total.overPrice : leg.total.underPrice;
  return [
    `  ${side}`,
    when,
    points(leg.total.point),
    priceText(price),
    sideLabel(check, policy),
    totalSlip(side, leg.total.point, check),
    totalComment(leg, brief, side, check, otherSide, other, nick, paceTotal?.[side] ?? null, policy),
  ];
}
