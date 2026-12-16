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

import { savedMark } from './decisions.js';
import type { Leg, Nick } from './legs.js';
import { listNames, priceText, toDecimal } from './legs.js';

export function buildTickets(args: {
  keep: Leg[];
  policy: GatePolicy;
  nick: Nick;
  paceMoney: Map<string, PaceMoneylineCall>;
  outright: boolean;
  briefs: { leg: Leg; brief: GameBrief }[];
}): { ticketGroups: string[][][]; savedTickets: SavedTicket[] } {
  const { keep, policy, nick, paceMoney, outright, briefs } = args;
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
  return { ticketGroups, savedTickets };
}
