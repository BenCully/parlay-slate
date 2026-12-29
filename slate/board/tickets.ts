import type { GameBrief } from '../../espn/evidence.js';
import { fairFields, fairProduct } from '../../shared/parlay-math.js';
import type { GatePolicy } from '../../shared/risk.js';
import type { SavedTicket } from '../../shared/saved-slate.js';
import { type PaceMoneylineCall, slatePaceCost } from '../../sports/football/pace.js';
import { PACE_TICKET_ASSUMPTION, paceTicketSentence } from '../../sports/football/pace-copy.js';
import { formatGate } from '../gate-copy.js';
import { ticketRecord } from '../records.js';
import { kickoffCell } from '../window.js';

// The gates live in shared/risk.ts. Do not copy a number here.

import { savedMark } from './decisions.js';
import type { Leg, Nick } from './legs.js';
import { listNames, priceText, toDecimal } from './legs.js';

// Leg carries no quote timestamp today: getLegs returns the board-level
// oddsAt (legs.ts) without stamping each leg. Read oddsAt when a caller
// stamps one, and omit the time (never invent one) when it does not.
type LegWithQuoteAt = Leg & { oddsAt?: string | null };

function quoteAtOf(leg: Leg): string | null {
  const raw = (leg as LegWithQuoteAt).oddsAt;
  return typeof raw === 'string' && raw ? raw : null;
}

/** Fair decimal and the posted product versus that price. Both, or neither. */
function fairPriceCheck(
  fair: number | null,
  decimalProduct: number,
): { fairDecimal?: number; payoutVsFairPct?: number } {
  if (fair == null || !Number.isFinite(fair) || !(fair > 0) || !Number.isFinite(decimalProduct)) return {};
  const fairDecimal = 1 / fair;
  const payoutVsFairPct = decimalProduct / fairDecimal - 1;
  if (!Number.isFinite(fairDecimal) || !Number.isFinite(payoutVsFairPct)) return {};
  return { fairDecimal, payoutVsFairPct };
}

function legText(leg: Leg, nick: Nick) {
  const quotedAt = quoteAtOf(leg);
  const quoted = quotedAt ? kickoffCell(quotedAt) : '';
  return `${nick(leg.team)}${leg.phrase ? ` ${leg.phrase}` : ''} ${priceText(leg.price)} @ ${leg.book}${quoted ? ` (${quoted})` : ''}`;
}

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
  // every leg. The execution disclosures below mirror ticketRecord's
  // structured assumptions (records.ts) in the rendered comment; the pace
  // assumption stays only in the structured record, so it is not repeated.
  const ticketText = tickets.map(({ parlay }) => {
    const cost = slatePaceCost(
      parlay.map((leg) => {
        const call = paceMoney.get(leg.id);
        return { edge: call?.edge ?? null, confidence: call?.game.confidence ?? null };
      }),
    );
    const gate = formatGate(policy.verifyMin);
    const base = `${listNames(parlay.map((leg) => nick(leg.team)))} each cleared ${gate}. The hit rate multiplies their market prices. It is not a separate forecast: clearing ${gate} is verification confidence, not a win probability.`;
    const books = [...new Set(parlay.map((leg) => leg.book).filter(Boolean))];
    const sharedEvent =
      new Set(parlay.map((leg) => (outright || leg.phrase ? leg.eventId.split(':')[0] : leg.eventId))).size <
      parlay.length;
    const disclosures = [
      books.length > 1
        ? `Legs are at ${listNames(books)}. A single book may not offer this combination.`
        : books.length === 1
          ? `All legs at ${books[0]}.`
          : null,
      sharedEvent ? 'Legs from the same race are not independent.' : null,
      'The market product multiplies vig-included prices. It is not a calibrated hit probability.',
      "The decimal product multiplies each leg's own price. It is not a sportsbook parlay quote.",
    ].filter(Boolean);
    return {
      cost,
      text: [base, cost ? paceTicketSentence(cost) : null, ...disclosures].filter(Boolean).join(' '),
    };
  });

  const ticketGroups = tickets.map(({ parlay, hitProb, payout }, index) => [
    [
      `${(hitProb * 100).toFixed(1)}% market product`,
      `${payout.toFixed(2)}x product`,
      parlay.map((leg) => legText(leg, nick)).join(' + '),
      ticketText[index]?.text ?? '',
    ],
  ]);
  const savedTickets: SavedTicket[] = tickets.map(({ parlay, hitProb, payout }, index) => {
    const fair = fairProduct(
      parlay.map((leg) =>
        leg.phrase ? null : fairFields(leg.price, [leg.price, leg.opponentPrice, leg.drawPrice]).fairProb,
      ),
    );
    return ticketRecord({
      id: `ticket-${index + 1}`,
      marketProduct: hitProb,
      decimalProduct: payout,
      sharedEvent:
        new Set(parlay.map((leg) => (outright || leg.phrase ? leg.eventId.split(':')[0] : leg.eventId))).size <
        parlay.length,
      comment: ticketText[index]?.text ?? '',
      extraAssumptions: ticketText[index]?.cost ? [PACE_TICKET_ASSUMPTION] : [],
      fairProduct: fair,
      ...fairPriceCheck(fair, payout),
      legs: parlay.map((leg) => {
        const teamMark = savedMark(briefs.find((item) => item.leg.id === leg.id)?.brief.pick.mark);
        const quotedAt = quoteAtOf(leg);
        return {
          decisionId: leg.id,
          eventId: leg.eventId,
          team: nick(leg.team),
          book: leg.book,
          americanPrice: leg.price,
          kickoff: leg.commence,
          ...(quotedAt ? { quoteAt: quotedAt } : {}),
          ...(leg.phrase ? { phrase: leg.phrase } : {}),
          ...(teamMark ? { teamMark } : {}),
        };
      }),
    });
  });
  return { ticketGroups, savedTickets };
}
