// American prices, no-vig win chance, and parlay products. The browser and the API share this file.
// The slate favorite gate stays in slate/board.ts. These helpers do not drop a leg.

export type ProbMethod = 'devig-2way' | 'devig-3way' | 'raw-onesided' | 'unknown';

export type FairPrice = {
  rawImpliedProb: number | null;
  fairWinProb: number | null;
  probMethod: ProbMethod;
};

export type QuoteLeg = {
  legId: string;
  label: string;
  american: number | null;
  fairWinProb: number | null;
  rawImpliedProb: number | null;
  included: boolean;
  gradeRank?: number;
};

export type SlipQuote = {
  legCount: number;
  activeLegCount: number;
  calculatedDecimal: number | null;
  calculatedAmerican: number | null;
  rawCombinedImpliedProb: number | null;
  fairCombinedWinProb: number | null;
  oneInN: number | null;
  estimatedHoldPct: number | null;
  tenPayout: number | null;
  hundredPayout: number | null;
  weakestLegId: string | null;
  dropWeakest: {
    legId: string;
    legLabel: string;
    newFairWinProb: number;
    newAmericanPrice: number;
  } | null;
};

/** Decimal odds. Negative American prices use 1 + 100 / |price|. */
export function toDecimal(american: number) {
  if (!Number.isFinite(american) || american === 0) return null;
  const decimal = american < 0 ? 1 + 100 / -american : 1 + american / 100;
  return decimal > 1 ? decimal : null;
}

/** The only stake fraction the app offers. Display only; it is not a gate. */
export const QUARTER_KELLY = 0.25;

/**
 * Fractional Kelly as a fraction of bankroll. Full Kelly is (b*p - q) / b
 * with b = decimal - 1 and q = 1 - p. Null when probability is not finite
 * and inside (0, 1], decimal is not above 1, the chance does not beat the
 * posted implied price 1/decimal, or the full stake is not finite and
 * strictly positive. A legal probability needs no extra cap: q is then
 * non-negative, so the stake stays within the fraction of bankroll.
 */
export function fractionalKelly(probability: number, decimal: number, fraction: number) {
  if (!Number.isFinite(probability) || probability <= 0 || probability > 1) return null;
  if (!Number.isFinite(decimal) || decimal <= 1) return null;
  if (!Number.isFinite(fraction) || fraction <= 0) return null;
  if (!(probability > 1 / decimal)) return null;
  const b = decimal - 1;
  const q = 1 - probability;
  const full = (b * probability - q) / b;
  if (!Number.isFinite(full) || full <= 0) return null;
  const stake = full * fraction;
  return Number.isFinite(stake) && stake > 0 ? stake : null;
}

/** Same stake from an American price, via toDecimal. */
export function fractionalKellyFromAmerican(probability: number, american: number, fraction: number) {
  const decimal = toDecimal(american);
  if (decimal == null) return null;
  return fractionalKelly(probability, decimal, fraction);
}

/** Posted implied probability, vig included. */
export function implied(american: number) {
  if (!Number.isFinite(american) || american === 0) return null;
  const probability = american < 0 ? -american / (-american + 100) : 100 / (american + 100);
  return probability > 0 && probability < 1 ? probability : null;
}

export function decimalToAmerican(decimal: number) {
  if (!Number.isFinite(decimal) || decimal <= 1) return null;
  const american = decimal >= 2 ? (decimal - 1) * 100 : -100 / (decimal - 1);
  if (!Number.isFinite(american) || american === 0) return null;
  return Math.round(american);
}

export function formatAmerican(price: number) {
  const rounded = Math.round(price);
  if (!Number.isFinite(rounded) || rounded === 0) return '';
  return rounded > 0 ? `+${rounded}` : String(rounded);
}

export function formatPercent(probability: number) {
  return `${(probability * 100).toFixed(1)}%`;
}

export function formatMoney(amount: number) {
  return `$${amount.toFixed(2)}`;
}

/** ~1 in N, one decimal. */
function oneIn(probability: number | null) {
  if (probability == null || probability <= 0 || probability > 1) return null;
  return Math.round((1 / probability) * 10) / 10;
}

/** Proportional no-vig. Two or more positive implied probabilities are required. */
export function devig(raw: number[]) {
  if (raw.length < 2 || raw.some((probability) => !Number.isFinite(probability) || probability <= 0)) return null;
  const sum = raw.reduce((total, probability) => total + probability, 0);
  if (sum <= 0) return null;
  return raw.map((probability) => probability / sum);
}

/** Fair win chance for the selected American price when the other sides are known. */
export function fairFromSides(selected: number | null, sides: number[]): FairPrice {
  if (selected == null || !Number.isFinite(selected)) {
    return { rawImpliedProb: null, fairWinProb: null, probMethod: 'unknown' };
  }
  const rawImpliedProb = implied(selected);
  const posted = sides.filter((price) => Number.isFinite(price) && price !== 0);
  if (!posted.includes(selected)) posted.push(selected);
  if (posted.length < 2 || rawImpliedProb == null) {
    return {
      rawImpliedProb,
      fairWinProb: null,
      probMethod: rawImpliedProb == null ? 'unknown' : 'raw-onesided',
    };
  }
  const raw = posted.map((price) => implied(price));
  if (raw.some((probability) => probability == null)) {
    return { rawImpliedProb, fairWinProb: null, probMethod: 'unknown' };
  }
  const fair = devig(raw as number[]);
  const index = posted.indexOf(selected);
  const fairWinProb = fair && index >= 0 ? (fair[index] ?? null) : null;
  const probMethod: ProbMethod = posted.length === 2 ? 'devig-2way' : posted.length === 3 ? 'devig-3way' : 'unknown';
  return { rawImpliedProb, fairWinProb, probMethod };
}

function stakePayout(decimal: number, stake: number) {
  const total = Math.round(decimal * stake * 100) / 100;
  return { total, profit: Math.round((total - stake) * 100) / 100 };
}

function product(values: number[]) {
  return values.reduce((total, value) => total * value, 1);
}

/** Combined price and fair hit chance for the legs that are included. */
export function quoteSlip(legs: QuoteLeg[]): SlipQuote {
  const active = legs.filter(
    (leg) => leg.included && leg.american != null && (leg.fairWinProb != null || leg.rawImpliedProb != null),
  );
  const decimals = active.flatMap((leg) => {
    const decimal = leg.american == null ? null : toDecimal(leg.american);
    return decimal == null ? [] : [decimal];
  });
  const calculatedDecimal = decimals.length === active.length && active.length ? product(decimals) : null;
  const calculatedAmerican = calculatedDecimal == null ? null : decimalToAmerican(calculatedDecimal);
  const rawCombinedImpliedProb = calculatedDecimal == null ? null : 1 / calculatedDecimal;
  const probs = active
    .map((leg) => leg.fairWinProb ?? leg.rawImpliedProb)
    .filter((probability): probability is number => probability != null);
  const fairCombinedWinProb = probs.length === active.length && active.length ? product(probs) : null;
  const hold =
    rawCombinedImpliedProb == null || fairCombinedWinProb == null
      ? null
      : Math.round((rawCombinedImpliedProb - fairCombinedWinProb) * 10000) / 10000;
  const payout = calculatedDecimal == null ? null : stakePayout(calculatedDecimal, 10);
  const hundred = calculatedDecimal == null ? null : stakePayout(calculatedDecimal, 100);
  const weakest = weakestLeg(active);
  const dropWeakest = weakest && active.length > 1 ? dropOne(active, weakest.legId) : null;
  return {
    legCount: legs.length,
    activeLegCount: active.length,
    calculatedDecimal,
    calculatedAmerican,
    rawCombinedImpliedProb,
    fairCombinedWinProb,
    oneInN: oneIn(fairCombinedWinProb),
    estimatedHoldPct: hold,
    tenPayout: payout?.total ?? null,
    hundredPayout: hundred?.total ?? null,
    weakestLegId: weakest?.legId ?? null,
    dropWeakest,
  };
}

function weakestLeg(legs: QuoteLeg[]) {
  if (!legs.length) return null;
  return (
    [...legs].sort((left, right) => {
      const grade = (right.gradeRank ?? 0) - (left.gradeRank ?? 0);
      if (grade) return grade;
      const leftProb = left.fairWinProb ?? left.rawImpliedProb ?? 1;
      const rightProb = right.fairWinProb ?? right.rawImpliedProb ?? 1;
      return leftProb - rightProb;
    })[0] ?? null
  );
}

function dropOne(legs: QuoteLeg[], legId: string) {
  const next = quoteSlip(legs.map((leg) => ({ ...leg, included: leg.legId === legId ? false : leg.included })));
  const label = legs.find((leg) => leg.legId === legId)?.label ?? 'That leg';
  if (next.fairCombinedWinProb == null || next.calculatedAmerican == null) return null;
  return {
    legId,
    legLabel: label,
    newFairWinProb: next.fairCombinedWinProb,
    newAmericanPrice: next.calculatedAmerican,
  };
}

/** Fade outranks a pass, then the lowest win chance. Used when a grade is known. */
export function gradeRank(grade: string | null | undefined) {
  if (grade === 'fade') return 3;
  if (grade === 'pass' || grade === 'no-call') return 2;
  if (grade === 'lean') return 1;
  return 0;
}
