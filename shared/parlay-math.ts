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

type SavedFairMethod = 'devig-2way' | 'devig-3way' | 'raw-onesided';

export type SavedFair = {
  fairProb: number | null;
  holdPct: number | null;
  fairMethod: SavedFairMethod | null;
};

/**
 * No-vig chance and book hold for one posted price.
 * `sides` is every American price in that market, including the selected one.
 * A missing other side stays raw-onesided: no fair chance and no hold.
 * Four or more prices are not a 2-way or 3-way market, so the fair chance stays off.
 */
export function marketFair(selected: number | null, sides: Array<number | null | undefined>): SavedFair {
  if (selected == null || !Number.isFinite(selected) || selected === 0) {
    return { fairProb: null, holdPct: null, fairMethod: null };
  }
  const posted = sides.filter(
    (price): price is number => typeof price === 'number' && Number.isFinite(price) && price !== 0,
  );
  if (!posted.includes(selected)) posted.push(selected);
  const fair = fairFromSides(selected, posted);
  if (fair.probMethod !== 'devig-2way' && fair.probMethod !== 'devig-3way') {
    return {
      fairProb: null,
      holdPct: null,
      fairMethod: fair.probMethod === 'raw-onesided' ? 'raw-onesided' : null,
    };
  }
  if (fair.fairWinProb == null) return { fairProb: null, holdPct: null, fairMethod: null };
  let holdPct = -1;
  for (const price of posted) {
    const probability = implied(price);
    if (probability == null) return { fairProb: null, holdPct: null, fairMethod: null };
    holdPct += probability;
  }
  return { fairProb: fair.fairWinProb, holdPct, fairMethod: fair.probMethod };
}

/** Decision fields for a posted price. Omitted when the row has no price, so an unpriced row stays unchanged. */
export function fairFields(selected: number | null, sides: Array<number | null | undefined>): Partial<SavedFair> {
  if (selected == null || !Number.isFinite(selected) || selected === 0) return {};
  return marketFair(selected, sides);
}

/** Product of no-vig chances. Null when any leg has no fair chance. Does not rank a ticket. */
export function fairProduct(chances: Array<number | null | undefined>): number | null {
  if (!chances.length) return null;
  let product = 1;
  for (const chance of chances) {
    if (chance == null || !Number.isFinite(chance) || chance <= 0) return null;
    product *= chance;
  }
  return product;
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
