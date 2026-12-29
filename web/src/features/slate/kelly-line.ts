import type { RowDto, TicketDto } from '../../../../shared/contracts.js';
import { fractionalKelly, fractionalKellyFromAmerican, QUARTER_KELLY } from '../../../../shared/parlay-math.js';

function sentence(probability: number, fraction: number, bankroll: number) {
  const chance = probability.toFixed(2);
  const percent = (fraction * 100).toFixed(1);
  const dollars = (fraction * bankroll).toFixed(2);
  return `Quarter-Kelly stake if the model check (${chance}) were the true chance: ${percent}% of bankroll ($${dollars}).`;
}

function bankrollOk(bankroll: number) {
  return Number.isFinite(bankroll) && bankroll > 0;
}

/**
 * Display line for one supported row. chosenProbability is the mass of the
 * recorded verdict, so a pass would size the rejected side. Null unless the
 * verdict is supported and that mass beats the posted price.
 */
export function rowKellySentence(
  row: {
    verdict?: 'supported' | 'contradicted' | 'unsupported' | null;
    chosenProbability?: number | null;
    implied: number | null;
    americanPrice: number | null;
  },
  bankroll: number,
) {
  if (row.verdict !== 'supported') return null;
  const probability = row.chosenProbability;
  if (probability == null || !Number.isFinite(probability)) return null;
  if (row.implied == null || !(probability > row.implied)) return null;
  if (row.americanPrice == null || !bankrollOk(bankroll)) return null;
  const stake = fractionalKellyFromAmerican(probability, row.americanPrice, QUARTER_KELLY);
  if (stake == null) return null;
  return sentence(probability, stake, bankroll);
}

/** Product of the legs' model checks, or null when any leg has none. */
function ticketProbability(legs: TicketDto['legs'], rows: readonly RowDto[]) {
  if (!legs.length) return null;
  let product = 1;
  for (const leg of legs) {
    const id = leg.decisionId;
    if (!id) return null;
    const row = rows.find((item) => item.id === id);
    if (!row || row.legacy) return null;
    const chosen = row.chosenProbability;
    if (chosen == null || !Number.isFinite(chosen)) return null;
    product *= chosen;
  }
  return Number.isFinite(product) ? product : null;
}

/** Display line for one ticket. Uses decimalProduct as the decimal odds. */
export function ticketKellySentence(ticket: TicketDto, rows: readonly RowDto[], bankroll: number) {
  if (ticket.legacy || ticket.decimalProduct == null || !bankrollOk(bankroll)) return null;
  const probability = ticketProbability(ticket.legs, rows);
  if (probability == null) return null;
  if (ticket.marketProduct == null || !(probability > ticket.marketProduct)) return null;
  const stake = fractionalKelly(probability, ticket.decimalProduct, QUARTER_KELLY);
  if (stake == null) return null;
  return sentence(probability, stake, bankroll);
}
