// R25 settlement policies on top of the review pure graders.
//
// Reused, not forked: `gradeLeg` (review/grade.ts) decides scores, spreads,
// totals, props and Formula 1 finishes; `settleTicket` (review/settle.ts)
// settles tickets; `statFor`/`PROP_STAT_MAP` (review/prop-stats.ts) read ESPN
// box-score stat keys; `teamIsHome` (review/match.ts) orients the sides.
//
// This module only adds what the review grader does not carry: distinct
// cancelled vs postponed states, an `unknown` state for a missing box score,
// stat, score or sports/market the policy table does not cover (never a loss
// or a void in disguise), and the explicit per-sport/market policy table.
// It imports no gate or risk policy and changes no gate: grading is a pure
// read of a finished result against the bet that was recorded.
import { gradeLeg } from '../review/grade.js';
import { teamIsHome } from '../review/match.js';
import type { EventResult } from '../review/outcomes/provider.js';
import { type PlayerStatLine, PROP_STAT_MAP, statFor } from '../review/prop-stats.js';
import { type Settlement as ReviewTicketSettlement, settleTicket } from '../review/settle.js';
import { nameKey } from '../shared/names.js';

/** The review grader version this wrapper delegates its arithmetic to. */
export { GRADER_VERSION } from '../review/grade.js';

/**
 * Every outcome a graded pick or ticket can carry. `cancelled` and
 * `postponed` stay distinct (the review grader folds both into `void`), and
 * `unknown` means the evidence needed to settle was not there: a missing box
 * score, an unpublished stat key, a completed event with no score, or a
 * sport/market outside the policy table. Unknown is never a loss or a void.
 */
export type SettlementResult = 'pending' | 'win' | 'loss' | 'push' | 'void' | 'cancelled' | 'postponed' | 'unknown';

export const SETTLED_RESULTS: readonly SettlementResult[] = ['win', 'loss', 'push', 'void', 'cancelled', 'postponed'];

/** True for a result a rerun must preserve unless forced (a correction). */
export function isSettledResult(result: string): boolean {
  return (SETTLED_RESULTS as readonly string[]).includes(result);
}

/** The slice of a saved decision settlement needs. */
export type SettleDecision = {
  market: string;
  marketKey?: string | null;
  side?: string | null;
  point?: number | null;
  team: string;
  opponent: string;
  player?: string | null;
  sport?: string | null;
  league?: string | null;
  /** Formula 1 bet phrase on a ticket leg, such as "to finish top 2". */
  phrase?: string | null;
  teamEspnId?: string | null;
  opponentEspnId?: string | null;
};

export type SettlementProvenance = {
  espnEventId: string | null;
  matchMethod: string | null;
  statusName: string | null;
  source: string | null;
  reason: string | null;
};

export type SettlementOutcome = {
  result: SettlementResult;
  actualValue: number | null;
  actualText: string | null;
  provenance: SettlementProvenance;
};

export type SettlementPolicy = {
  /** Parent sport label, or null for every sport. */
  sport: string | null;
  market: string;
  rule: string;
};

/**
 * The explicit settlement policy table (R25). One row per sport/market rule
 * this grader applies; a sport/market with no row settles `unknown`.
 */
export const SETTLEMENT_POLICIES: readonly SettlementPolicy[] = [
  {
    sport: null,
    market: 'moneyline',
    rule: 'Team score compared to opponent score; a tie is a push. Overtime and shootouts use the final ESPN score as posted.',
  },
  {
    sport: 'Soccer',
    market: 'moneyline',
    rule: 'Three-way moneyline: a draw is a loss for both sides. Extra time and penalties settle on the regulation score, as the review grader does.',
  },
  {
    sport: null,
    market: 'spread',
    rule: 'Margin plus the recorded point compared to 0; exactly 0 is a push.',
  },
  {
    sport: null,
    market: 'total',
    rule: 'Combined score compared to the recorded point; equal is a push.',
  },
  {
    sport: null,
    market: 'prop',
    rule: 'Box-score stat for the market key (PROP_STAT_MAP stat keys). A missing box score, or a played player whose stat key the box score did not publish, is unknown - never a loss or a void.',
  },
  {
    sport: null,
    market: 'prop',
    rule: 'A player who did not play (DNP/DNS, or absent from a box score that was posted) voids the prop. This is an explicit policy choice for every sport, including an MLB pitcher who does not appear: the prop voids here even where a book might require the pitcher to start or face a batter. A batter who does not bat likewise voids.',
  },
  {
    sport: 'Formula 1',
    market: 'moneyline',
    rule: 'Finishing position from the classification: win needs 1st, top2 needs 2nd or better, podium needs 3rd or better. DNS voids; DNF and DSQ lose.',
  },
  {
    sport: null,
    market: 'cancelled',
    rule: 'A cancelled event settles cancelled, distinct from postponed and from void.',
  },
  {
    sport: null,
    market: 'postponed',
    rule: 'A postponed, suspended or abandoned event settles postponed, distinct from cancelled and from void.',
  },
  {
    sport: null,
    market: 'ticket',
    rule: 'A void, cancelled or postponed leg drops out. Fewer than 2 live legs remaining settles the ticket void - a documented assumption, because books vary on a one-leg residual ticket. A push leg also drops out of the live count, the way the review settler counts it.',
  },
];

export const TICKET_POLICY = SETTLEMENT_POLICIES.find((policy) => policy.market === 'ticket')?.rule ?? '';

/** Policy text for one sport/market, the specific sport row before the generic one. */
export function policyFor(sport: string | null | undefined, market: string): string | null {
  const cleanSport = sport?.trim() ?? '';
  const specific = SETTLEMENT_POLICIES.find((policy) => policy.sport === cleanSport && policy.market === market);
  if (specific) return specific.rule;
  const generic = SETTLEMENT_POLICIES.find((policy) => policy.sport === null && policy.market === market);
  return generic?.rule ?? null;
}

const KNOWN_SPORTS = new Set([
  'football',
  'soccer',
  'hockey',
  'basketball',
  'baseball',
  'formula 1',
  'formula1',
  'f1',
  // League labels a saved decision may carry instead of the parent tab.
  'nfl',
  'ncaa',
  'nhl',
  'nba',
  'mlb',
  'epl',
  'premier league',
  'champions league',
  'la liga',
  'serie a',
  'bundesliga',
  'ligue 1',
  'mls',
]);

const KNOWN_MARKETS = new Set(['moneyline', 'spread', 'total', 'prop']);

/** The Formula 1 outright key (`win` | `top2` | `podium`) a row asks for, if any. */
export function f1MarketKey(decision: SettleDecision): 'win' | 'top2' | 'podium' | null {
  if (decision.marketKey === 'win' || decision.marketKey === 'top2' || decision.marketKey === 'podium') {
    return decision.marketKey;
  }
  const text = `${decision.phrase ?? ''} ${decision.side ?? ''}`.toLowerCase();
  if (/top\s*[- ]?2/.test(text)) return 'top2';
  if (/podium/.test(text)) return 'podium';
  if (/\bwin\b|finish (?:1st|first)|to finish first/.test(text)) return 'win';
  return null;
}

function isFormulaOne(decision: SettleDecision): boolean {
  const sport = (decision.sport ?? '').trim().toLowerCase();
  return sport === 'formula 1' || sport === 'formula1' || f1MarketKey(decision) != null;
}

function isSoccer(decision: SettleDecision): boolean {
  return (decision.sport ?? '').trim().toLowerCase() === 'soccer';
}

function outcome(
  result: SettlementResult,
  actualValue: number | null,
  actualText: string | null,
  event: EventResult | null,
  extra: Partial<SettlementProvenance> = {},
): SettlementOutcome {
  return {
    result,
    actualValue,
    actualText,
    provenance: {
      espnEventId: event?.espnEventId ?? null,
      matchMethod: extra.matchMethod ?? null,
      statusName: event?.statusName ?? null,
      source: extra.source ?? null,
      reason: extra.reason ?? null,
    },
  };
}

/**
 * Settle one pick against its matched final event and, for a prop, its box
 * score. `boxScore` is null when no box score was posted or fetched: a prop
 * then settles `unknown`, not void. An event that has not completed settles
 * `pending`; a sport or market outside the policy table settles `unknown`.
 */
export function settleDecision(
  decision: SettleDecision,
  event: EventResult | null,
  boxScore: PlayerStatLine[] | null,
  options: { matchMethod?: string | null; source?: string | null } = {},
): SettlementOutcome {
  const provenance = { matchMethod: options.matchMethod ?? null, source: options.source ?? null };
  if (!event) return outcome('unknown', null, null, null, { ...provenance, reason: 'no matching final event' });

  const status = (event.statusName ?? '').toUpperCase();
  if (/CANCEL/.test(status)) return outcome('cancelled', null, event.statusName, event, provenance);
  if (/POSTPON/.test(status)) return outcome('postponed', null, event.statusName, event, provenance);
  if (/ABANDON|SUSPEND|RAIN/.test(status)) {
    return outcome('postponed', null, event.statusName, event, provenance);
  }

  const sport = (decision.sport ?? '').trim().toLowerCase();
  if (!KNOWN_MARKETS.has(decision.market)) {
    return outcome('unknown', null, null, event, { ...provenance, reason: `unknown market "${decision.market}"` });
  }
  if (!sport && !isFormulaOne(decision)) {
    return outcome('unknown', null, null, event, { ...provenance, reason: 'unknown sport' });
  }
  if (sport && !KNOWN_SPORTS.has(sport)) {
    return outcome('unknown', null, null, event, { ...provenance, reason: `unknown sport "${decision.sport}"` });
  }

  if (event.state !== 'post' || !event.completed) {
    return outcome('pending', null, null, event, provenance);
  }

  const formula = isFormulaOne(decision);
  if (formula) {
    const key = f1MarketKey(decision);
    if (!key) return outcome('unknown', null, null, event, { ...provenance, reason: 'unknown Formula 1 market' });
    const driver = (event.finishOrder ?? []).find((row) => nameKey(row.driver) === nameKey(decision.team));
    if (!driver) {
      return outcome('unknown', null, null, event, { ...provenance, reason: 'driver not in the classification' });
    }
    const graded = gradeLeg({
      market: 'moneyline',
      marketKey: key,
      side: decision.side ?? null,
      line: decision.point ?? null,
      teamScore: null,
      opponentScore: null,
      sport: 'Formula 1',
      state: event.state,
      completed: event.completed,
      statusName: event.statusName,
      finishPosition: driver.position,
      starterStatus: driver.status,
    });
    if (graded.result === 'pending') {
      return outcome('unknown', graded.actualValue, graded.actualText, event, {
        ...provenance,
        reason: 'missing finishing position',
      });
    }
    return outcome(graded.result, graded.actualValue, graded.actualText, event, provenance);
  }

  if (decision.market === 'prop') return settleProp(decision, event, boxScore, provenance);

  const home = teamIsHome(decision.team, decision.teamEspnId ?? null, event);
  if (home == null || event.home.score == null || event.away.score == null) {
    return outcome('unknown', null, null, event, { ...provenance, reason: 'missing final score' });
  }
  const teamScore = home ? event.home.score : event.away.score;
  const opponentScore = home ? event.away.score : event.home.score;
  const graded = gradeLeg({
    market: decision.market as 'moneyline' | 'spread' | 'total',
    side: decision.side ?? null,
    line: decision.point ?? null,
    teamScore,
    opponentScore,
    sport: decision.sport ?? null,
    threeWay: isSoccer(decision) && decision.market === 'moneyline',
    state: event.state,
    completed: event.completed,
    statusName: event.statusName,
    periods: event.periods ?? null,
    teamIsHome: home,
  });
  if (graded.result === 'pending') {
    return outcome('unknown', graded.actualValue, graded.actualText, event, {
      ...provenance,
      reason: 'missing score, line or side needed to settle',
    });
  }
  return outcome(graded.result, graded.actualValue, graded.actualText, event, provenance);
}

function settleProp(
  decision: SettleDecision,
  event: EventResult,
  boxScore: PlayerStatLine[] | null,
  provenance: { matchMethod: string | null; source: string | null },
): SettlementOutcome {
  const marketKey = decision.marketKey ?? null;
  if (!marketKey || !(marketKey in PROP_STAT_MAP)) {
    return outcome('unknown', null, null, event, {
      ...provenance,
      reason: marketKey ? `unknown prop market "${marketKey}"` : 'missing prop market key',
    });
  }
  if (boxScore == null) {
    return outcome('unknown', null, null, event, { ...provenance, reason: 'missing box score' });
  }
  if (!decision.player) {
    return outcome('unknown', null, null, event, { ...provenance, reason: 'missing player name' });
  }
  const published = new Set<string>();
  for (const line of boxScore) for (const key of Object.keys(line.stats)) published.add(key);
  const player = boxScore.find((line) => nameKey(line.name) === nameKey(decision.player ?? '')) ?? null;
  const stat = statFor(marketKey, player, published);
  if (!stat.known) {
    return outcome('unknown', null, null, event, {
      ...provenance,
      reason: 'box score did not publish the stat for this market',
    });
  }
  const graded = gradeLeg({
    market: 'prop',
    marketKey,
    side: decision.side ?? null,
    line: decision.point ?? null,
    teamScore: event.home.score,
    opponentScore: event.away.score,
    sport: decision.sport ?? null,
    state: event.state,
    completed: event.completed,
    statusName: event.statusName,
    stat: stat.value,
    played: stat.played,
  });
  if (graded.result === 'pending') {
    return outcome('unknown', graded.actualValue, graded.actualText, event, {
      ...provenance,
      reason: 'missing line or side needed to settle the prop',
    });
  }
  return outcome(graded.result, graded.actualValue, graded.actualText, event, provenance);
}

export type TicketLegSettlement = {
  id: string;
  result: SettlementResult;
  americanPrice: number | null;
};

export type TicketSettlement = Omit<ReviewTicketSettlement, 'result'> & { result: SettlementResult };

/**
 * Settle a ticket from its legs' pick results, through the review settler with
 * the `void` one-leg rule: a void (or cancelled/postponed/push) leg drops out
 * and a ticket left with fewer than 2 live legs is void. A leg that is still
 * `unknown` keeps the ticket `unknown` unless a leg has already lost it.
 */
export function settleTicketOutcome(legs: TicketLegSettlement[]): TicketSettlement {
  const mapped = legs.map((leg) => ({
    id: leg.id,
    result:
      leg.result === 'cancelled' || leg.result === 'postponed'
        ? 'void'
        : leg.result === 'unknown'
          ? 'pending'
          : leg.result,
    american: leg.americanPrice,
  }));
  const settled = settleTicket(mapped, 1, 'void');
  const result: SettlementResult =
    settled.result === 'pending' && legs.some((leg) => leg.result === 'unknown') ? 'unknown' : settled.result;
  return { ...settled, result };
}
