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

function samePoint(left: number | null, right: number | null) {
  if (left == null || right == null) return left == null && right == null;
  return left === right;
}

function lineSide(side: string | null | undefined) {
  return side === 'Over' || side === 'Under' || side === 'Yes';
}

/** Null and 0.5 are the yes line. A null point is not some other number. */
function yesLinePoint(point: number | null) {
  return point == null || point === 0.5;
}

type QuotedRow = {
  market: string;
  side?: string | null;
  team?: string | null;
  point: number | null;
};

type QuotedAlt = {
  market: string;
  side?: string | null;
  point: number | null;
};

/**
 * Over, Under, and Yes have to be the same word. Spread and moneyline quotes
 * store the team name, while the decision side is favorite, underdog, or empty.
 */
function sameQuoteSide(row: QuotedRow, alt: QuotedAlt) {
  const rowSide = row.side ?? null;
  const altSide = alt.side ?? null;
  if (lineSide(rowSide) && lineSide(altSide)) return rowSide === altSide;
  if (row.market === 'spread' || row.market === 'moneyline') {
    const team = row.team?.trim() ?? '';
    if (team && altSide && !lineSide(altSide)) return altSide === team;
    if (lineSide(altSide)) return false;
    return true;
  }
  if (rowSide && altSide && !lineSide(rowSide) && !lineSide(altSide)) return rowSide === altSide;
  return true;
}

function sameQuotePoint(row: QuotedRow, alt: QuotedAlt) {
  if (row.side === 'Yes' && alt.side === 'Yes' && yesLinePoint(row.point) && yesLinePoint(alt.point)) return true;
  return samePoint(row.point, alt.point);
}

/** Same market, side, and point. A yes line treats 0.5 as that selection. */
export function sameQuotedSelection(row: QuotedRow, alt: QuotedAlt) {
  return alt.market === row.market && sameQuoteSide(row, alt) && sameQuotePoint(row, alt);
}

/**
 * Another book's price for this same selection, only when it is a better
 * American price at the same point. A higher American number is the better
 * price for the bettor (-135 beats -150). Computed at render, not saved.
 */
export function bestQuote(row: {
  book: string | null;
  americanPrice: number | null;
  point: number | null;
  market: string;
  side?: string | null;
  team?: string | null;
  quotedAlternatives?: readonly {
    market: string;
    book: string;
    americanPrice: number;
    point: number | null;
    side?: string | null;
  }[];
}): { book: string; americanPrice: number; point: number | null } | null {
  const price = row.americanPrice;
  if (price == null || !Number.isFinite(price) || !row.book) return null;
  let best: { book: string; americanPrice: number; point: number | null } | null = null;
  for (const alt of row.quotedAlternatives ?? []) {
    if (alt.book === row.book || !sameQuotedSelection(row, alt)) continue;
    if (!Number.isFinite(alt.americanPrice) || alt.americanPrice <= price) continue;
    if (!best || alt.americanPrice > best.americanPrice) {
      best = { book: alt.book, americanPrice: alt.americanPrice, point: alt.point };
    }
  }
  return best;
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
