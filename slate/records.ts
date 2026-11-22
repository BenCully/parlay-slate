import { textHash } from '../shared/hash.js';
import type { DecisionAction, SavedDecision, SavedTicket, SavedTicketLeg } from '../shared/saved-slate.js';

type Verdict = 'supported' | 'contradicted' | 'unsupported';

export function evidenceHash(text: string) {
  return textHash(text);
}

export function actionFromVerdict(verdict: Verdict | null, status: 'ready' | 'review' | null, missed: boolean, dropped: boolean, noLine: boolean): DecisionAction {
  if (noLine) return 'no-line';
  if (missed) return 'no-call';
  if (dropped) return 'dropped';
  if (verdict === 'supported' && status === 'ready') return 'take';
  if (verdict === 'supported') return 'lean';
  return 'pass';
}

export function decisionRecord(input: Omit<SavedDecision, 'evidenceHash'> & { evidence?: string | null }): SavedDecision {
  const { evidence, ...rest } = input;
  return { ...rest, evidenceHash: evidence ? evidenceHash(evidence) : null };
}

export function ticketRecord(input: {
  id: string;
  legs: SavedTicketLeg[];
  marketProduct: number;
  decimalProduct: number;
  comment: string;
  sharedEvent: boolean;
}): SavedTicket {
  const books = new Set(input.legs.map((leg) => leg.book).filter((book): book is string => Boolean(book)));
  const assumptions = [
    'The market product multiplies vig-included prices. It is not a calibrated hit probability.',
    'The decimal product multiplies each leg\'s own price. It is not a sportsbook parlay quote.',
  ];
  if (books.size > 1) assumptions.push('These legs were posted at different books. A single book may not offer this combination.');
  if (input.sharedEvent) assumptions.push('More than one leg is from the same race. Those legs are not independent.');
  return {
    id: input.id,
    legs: input.legs,
    marketProduct: input.marketProduct,
    decimalProduct: input.decimalProduct,
    assumptions,
    comment: input.comment,
  };
}
