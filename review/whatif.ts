import type { MetricLeg } from './metrics.js';
import { scoreLegs } from './metrics.js';

export type WhatIfRule =
  | {
      type: 'exclude-slice';
      sport?: string;
      league?: string;
      market?: string;
      impliedMin?: number;
      impliedMax?: number;
    }
  | { type: 'min-confidence'; min: number }
  | { type: 'max-legs'; max: number }
  | { type: 'exclude-high-vig'; holdMin: number }
  | { type: 'require-fresh-price'; maxAgeHours: number };

export type WhatIfLeg = MetricLeg & {
  legId: string;
  sport?: string | null;
  league?: string | null;
  market?: string | null;
  implied?: number | null;
  confidence?: number | null;
  holdPct?: number | null;
  quoteAgeHours?: number | null;
  day?: string | null;
  parlayId?: string | null;
};

export type WhatIfParlay = {
  parlayId: string;
  legIds: string[];
  result: 'win' | 'loss' | 'push' | 'void' | 'pending';
  legCount: number;
};

export const HOLDOUT_DAY = /^\d{4}-\d{2}-\d{2}$/;
const HOLDOUT_MIN_AFFECTED = 5;
const HOLDOUT_MIN_DECIDED = 10;
const HOLDOUT_MIN_GAIN = 0.5;

export type HoldoutScore = {
  before: ReturnType<typeof side>;
  after: ReturnType<typeof side>;
  helped: boolean;
  affected: number;
  decided: number;
};

/** A holdout day must be YYYY-MM-DD and strictly inside the graded span. */
export function holdoutDateAllowed(date: string, first: string, last: string) {
  return HOLDOUT_DAY.test(date) && date > first && date < last;
}

export function whatIf(legs: WhatIfLeg[], parlays: WhatIfParlay[], rule: WhatIfRule, holdoutDate?: string | null) {
  const takes = legs.filter((leg) => leg.action === 'take');
  const kept = takes.filter((leg) => keepLeg(leg, rule, parlays));
  const affected = takes.filter((leg) => !kept.includes(leg));
  const before = side(takes);
  const after = side(kept);
  const holdout = holdoutOf(takes, kept, affected, holdoutDate ?? null);
  return {
    before,
    after,
    nAffected: affected.length,
    parlaysBefore: parlayRecord(parlays),
    parlaysAfter: parlayRecord(parlays.filter((parlay) => passesParlay(parlay, rule, affected))),
    holdout,
  };
}

function holdoutOf(
  takes: WhatIfLeg[],
  kept: WhatIfLeg[],
  affected: WhatIfLeg[],
  holdoutDate: string | null,
): HoldoutScore | null {
  if (!holdoutDate) return null;
  const graded = takes.filter(
    (leg) => leg.result === 'win' || leg.result === 'loss' || leg.result === 'push' || leg.result === 'void',
  );
  const days = graded
    .map((leg) => leg.day)
    .filter((day): day is string => typeof day === 'string' && HOLDOUT_DAY.test(day))
    .sort();
  const first = days[0];
  const last = days[days.length - 1];
  const empty = side([]);
  if (!first || !last || !holdoutDateAllowed(holdoutDate, first, last)) {
    return { before: empty, after: empty, helped: false, affected: 0, decided: 0 };
  }
  const inWindow = (leg: WhatIfLeg) => (leg.day ?? '') >= holdoutDate;
  const windowTakes = takes.filter(inWindow);
  const windowKept = kept.filter(inWindow);
  const windowAffected = affected.filter(inWindow);
  const decided = windowTakes.filter((leg) => leg.result === 'win' || leg.result === 'loss');
  const before = side(windowTakes);
  const after = side(windowKept);
  const gain = after.netUnits - before.netUnits;
  const helped =
    windowAffected.length >= HOLDOUT_MIN_AFFECTED &&
    decided.length >= HOLDOUT_MIN_DECIDED &&
    gain >= HOLDOUT_MIN_GAIN &&
    after.netUnits > before.netUnits;
  return { before, after, helped, affected: windowAffected.length, decided: decided.length };
}

function keepLeg(leg: WhatIfLeg, rule: WhatIfRule, parlays: WhatIfParlay[]) {
  if (rule.type === 'exclude-slice') {
    if (rule.sport && leg.sport !== rule.sport) return true;
    if (rule.league && leg.league !== rule.league) return true;
    if (rule.market && leg.market !== rule.market) return true;
    if (rule.impliedMin != null && (leg.implied ?? leg.impliedProb ?? 0) < rule.impliedMin) return true;
    if (rule.impliedMax != null && (leg.implied ?? leg.impliedProb ?? 1) > rule.impliedMax) return true;
    return false;
  }
  if (rule.type === 'min-confidence') return (leg.confidence ?? 0) >= rule.min;
  if (rule.type === 'exclude-high-vig') return (leg.holdPct ?? 0) < rule.holdMin;
  if (rule.type === 'require-fresh-price') return (leg.quoteAgeHours ?? 0) <= rule.maxAgeHours;
  const ticket = parlays.find((parlay) => parlay.legIds.includes(leg.legId));
  return !ticket || ticket.legCount <= rule.max;
}

function passesParlay(parlay: WhatIfParlay, rule: WhatIfRule, affected: WhatIfLeg[]) {
  if (rule.type === 'max-legs') return parlay.legCount <= rule.max;
  return !parlay.legIds.some((id) => affected.some((leg) => leg.legId === id));
}

function side(legs: WhatIfLeg[]) {
  const score = scoreLegs(legs);
  return {
    hitRate: score.hitRate,
    netUnits: score.netUnits,
    roi: score.roi,
    brierModel: score.brierModel,
    wins: score.wins,
    losses: score.losses,
  };
}

function parlayRecord(parlays: WhatIfParlay[]) {
  return {
    wins: parlays.filter((parlay) => parlay.result === 'win').length,
    losses: parlays.filter((parlay) => parlay.result === 'loss').length,
  };
}
