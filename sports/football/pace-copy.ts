// The one pace sentence, given a pace result and a price. Shared by the slate
// rows and the pasted-slip bullets, so the two surfaces cannot drift. The
// predicates live in pace.ts; this file only renders them. Never prints Take,
// Ready, Lean, or Pass: those words stay on the verify verdict.
import { decimalToAmerican, formatAmerican } from '../../shared/parlay-math.js';
import type { PaceMoneylineCall, PaceTotalCall } from './pace.js';

export type PaceBullet = { tone: 'positive' | 'neutral' | 'negative'; label: 'Pace'; text: string };

export const PACE_TICKET_ASSUMPTION = 'Pace treats these games as independent. It is not a book parlay quote.';

function percent(probability: number) {
  return `${Math.round(100 * probability)}%`;
}

function points(value: number) {
  return value.toFixed(1);
}

/** Integer percents, never formatPercent: the copy uses whole numbers (74%, 46%). */
function intConfidence(confidence: number | null) {
  return confidence == null ? null : `${Math.round(confidence)}%`;
}

function head(call: { game: { confidence: number | null; worstPath: string; playoff: boolean } }) {
  const parts: string[] = [];
  const confidence = intConfidence(call.game.confidence);
  if (confidence != null) parts.push(`Pace ${confidence} ${call.game.worstPath}.`);
  if (call.game.worstPath === 'shifted') {
    parts.push('This season is outside the prior four, so the price uses this season.');
  }
  return parts.join(' ');
}

function playoffNote(call: { game: { playoff: boolean } }) {
  return call.game.playoff ? ' Regular-season rate on a playoff game.' : '';
}

/** One sentence for a posted total side. Empty when there is nothing to say. */
export function paceTotalSentence(call: PaceTotalCall): string {
  const prefix = head(call);
  if (call.thin) {
    return [prefix, `Too thin to price the total.${playoffNote(call)}`].filter(Boolean).join(' ');
  }
  // Game state that could not be applied still leaves the pregame band. With no
  // pregame band either, the sentence is omitted.
  if (call.stateNote && !call.band) return '';
  const parts = [prefix];
  if (call.band) {
    const band = `80% band ${points(call.band.low)}–${points(call.band.high)}.`;
    const position = call.bandPosition ? ` Posted ${points(call.line)} is ${call.bandPosition}.` : '';
    parts.push(`${band}${position}`);
  }
  if (call.overpriced && call.modelProb != null && call.fairProb != null) {
    parts.push(`${call.side} is overpriced: model ${percent(call.modelProb)}, no-vig price ${percent(call.fairProb)}.`);
  }
  if (call.stateNote) parts.push(call.stateNote);
  const text = parts.filter(Boolean).join(' ');
  return text ? `${text}${playoffNote(call)}` : '';
}

/** One sentence for a posted moneyline side. Empty when there is nothing to say. */
export function paceMoneylineSentence(call: PaceMoneylineCall): string {
  const prefix = head(call);
  if (call.thin) {
    return [prefix, `Too thin to price the moneyline.${playoffNote(call)}`].filter(Boolean).join(' ');
  }
  if (call.modelProb == null || call.fairProb == null || call.verdict == null) {
    // A one-sided price has no no-vig number: the prefix still says what pace sees.
    return prefix ? `${prefix}${playoffNote(call)}` : '';
  }
  const verdict =
    call.verdict === 'worth-a-look'
      ? 'The price is worth a look.'
      : call.verdict === 'expensive'
        ? 'The moneyline is expensive.'
        : 'The moneyline is close to the pace price.';
  return `${prefix} Win model ${percent(call.modelProb)} against no-vig ${percent(call.fairProb)}. ${verdict}${playoffNote(call)}`;
}

/** The fifth bullet on an analyzed leg, only when a pace result exists. */
export function paceBulletFor(call: PaceTotalCall | PaceMoneylineCall): PaceBullet {
  const sentence = call.kind === 'total' ? paceTotalSentence(call) : paceMoneylineSentence(call);
  const negative = call.thin == null && (call.kind === 'total' ? call.overpriced : call.verdict === 'expensive');
  const positive = call.kind === 'moneyline' && call.verdict === 'worth-a-look';
  return {
    tone: negative ? 'negative' : positive ? 'positive' : 'neutral',
    label: 'Pace',
    text: sentence,
  };
}

export type PaceCostKind = 'expensive' | 'stacks' | 'singles-better' | 'optimal' | 'close';

export function paceTicketSentence(cost: 'expensive' | 'stacks'): string {
  return cost === 'expensive'
    ? 'Pace parlay is not optimal for cost: one leg is expensive, and a parlay multiplies that price.'
    : 'Pace does not see a separate parlay price. Each leg clears the pace edge, and combining them stacks each price.';
}

/** The cost sentence on a pasted slip, which has a real parlay price to compare. */
export function paceSlipCostSentence(cost: PaceCostKind, postedDecimal: number, noVigProduct: number | null): string {
  if (cost === 'expensive') {
    return 'Pace parlay is not optimal for cost: one leg is expensive, and a parlay multiplies that price.';
  }
  if (cost === 'singles-better') {
    return 'Pace parlay is not optimal for cost: the singles product pays more than the posted parlay.';
  }
  if (cost === 'optimal') {
    const posted = noVigProduct == null ? null : decimalToAmerican(noVigProduct);
    const quoted = decimalToAmerican(postedDecimal);
    if (posted != null && quoted != null) {
      return `Pace parlay is optimal for cost: posted ${formatAmerican(quoted)} against a no-vig leg product of ${formatAmerican(posted)}.`;
    }
  }
  return 'Pace parlay is close on cost.';
}
