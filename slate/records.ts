import { noteEvidence } from '../core/evidence-sink.js';
import { textHash } from '../shared/hash.js';
import type { DecisionAction, SavedDecision, SavedTicket, SavedTicketLeg } from '../shared/saved-slate.js';

type Verdict = 'supported' | 'contradicted' | 'unsupported';

function evidenceHash(text: string) {
  return textHash(text);
}

export function actionFromVerdict(
  verdict: Verdict | null,
  status: 'ready' | 'review' | null,
  missed: boolean,
  dropped: boolean,
  noLine: boolean,
): DecisionAction {
  if (noLine) return 'no-line';
  if (missed) return 'no-call';
  if (dropped) return 'dropped';
  if (verdict === 'supported' && status === 'ready') return 'take';
  if (verdict === 'supported') return 'lean';
  return 'pass';
}

/**
 * Build one saved decision. The evidence text is hashed, never stored, and the
 * claim text joins the provider, the prompt version, and the evidence in the
 * decision input hash so an old decision cannot pass as a new prompt's (R13).
 */
export function decisionRecord(
  input: Omit<SavedDecision, 'evidenceHash' | 'inputHash'> & {
    evidence?: string | null;
    claim?: string | null;
  },
): SavedDecision {
  const { evidence, claim, ...rest } = input;
  noteEvidence(rest.id, rest.action, evidence);
  const inputHash = textHash(
    JSON.stringify({
      provider: rest.provider ?? null,
      promptVersion: rest.promptVersion ?? null,
      claim: claim ?? null,
      evidence: evidence ?? null,
    }),
  );
  return {
    ...rest,
    evidenceHash: evidence ? evidenceHash(evidence) : null,
    inputHash,
  };
}

export function ticketRecord(input: {
  id: string;
  legs: SavedTicketLeg[];
  marketProduct: number;
  decimalProduct: number;
  comment: string;
  sharedEvent: boolean;
  extraAssumptions?: string[];
  fairProduct?: number | null;
  fairDecimal?: number | null;
  payoutVsFairPct?: number | null;
}): SavedTicket {
  const books = new Set(input.legs.map((leg) => leg.book).filter((book): book is string => Boolean(book)));
  const assumptions = [
    'The market product multiplies vig-included prices. It is not a calibrated hit probability.',
    "The decimal product multiplies each leg's own price. It is not a sportsbook parlay quote.",
  ];
  if (books.size > 1)
    assumptions.push('These legs were posted at different books. A single book may not offer this combination.');
  if (input.sharedEvent) assumptions.push('More than one leg is from the same race. Those legs are not independent.');
  if (input.extraAssumptions?.length) assumptions.push(...input.extraAssumptions);
  return {
    id: input.id,
    // Legs pass through as built, quoteAt included when the leg carries one.
    legs: input.legs.map((leg) => (leg.quoteAt === undefined ? leg : { ...leg })),
    marketProduct: input.marketProduct,
    decimalProduct: input.decimalProduct,
    ...(input.fairProduct != null ? { fairProduct: input.fairProduct } : {}),
    ...(input.fairDecimal != null ? { fairDecimal: input.fairDecimal } : {}),
    ...(input.payoutVsFairPct != null ? { payoutVsFairPct: input.payoutVsFairPct } : {}),
    assumptions,
    comment: input.comment,
  };
}
