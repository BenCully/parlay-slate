// The gates live here. Do not copy a number into another file.
// A level changes gates only. It never changes the Jev questions.
import type { SavedRisk } from './saved-slate.js';

export const RISK_POLICY_VERSION = '1';
export const RISK_MIN = 0;
export const RISK_MAX = 100;
export const RISK_DEFAULT = 50;
export const RISK_PRESETS = { conservative: 25, balanced: 50, aggressive: 75 } as const;

/** Ticket sizes change at these levels: 2 only below 20, 4 from 70. */
export const RISK_TICKET_EDGES = { twoLegsOnlyBelow: 20, fourLegsFrom: 70 } as const;

/** Analytics risk tiers: conservative <= 34, balanced <= 64, aggressive >= 65. Pre-risk is NULL. */
export const RISK_TIER_EDGES = { conservativeMax: 34, balancedMax: 64 } as const;

/** [at 0, at 50, at 100]. Probabilities are in hundredths. */
export const RISK_ANCHORS = {
  minImplied: [70, 60, 50],
  rerankMin: [70, 60, 50],
  verifyMin: [90, 80, 70],
  rerankTopK: [6, 8, 12],
  maxTickets: [4, 10, 20],
  propMinSampleGames: [5, 3, 3],
} as const;

/** Hard safety bounds, enforced after interpolation. */
export const RISK_BOUNDS = {
  minImplied: [0.5, 0.7],
  rerankMin: [0.5, 0.7],
  verifyMin: [0.7, 0.9],
  rerankTopK: [6, 12],
  maxTickets: [4, 20],
  propMinSampleGames: [3, 5],
  maxLegs: 4,
} as const;

export type GatePolicy = {
  riskPct: number;
  policyVersion: string;
  minImplied: number;
  rerankMin: number;
  rerankTopK: number;
  verifyMin: number;
  ticketSizes: number[];
  maxTickets: number;
  propMinSampleGames: number;
};

export class RiskBoundsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RiskBoundsError';
  }
}

export function clampRisk(input: unknown): number {
  const n = typeof input === 'string' && input.trim() !== '' ? Number(input) : input;
  if (typeof n !== 'number' || !Number.isFinite(n)) return RISK_DEFAULT;
  return Math.min(RISK_MAX, Math.max(RISK_MIN, Math.round(n)));
}

function lerp3(r: number, [a, b, c]: readonly [number, number, number]): number {
  return r <= 50 ? a + Math.round(((b - a) * r) / 50) : b + Math.round(((c - b) * (r - 50)) / 50);
}

export function ticketSizesFor(r: number): number[] {
  if (r < RISK_TICKET_EDGES.twoLegsOnlyBelow) return [2];
  if (r < RISK_TICKET_EDGES.fourLegsFrom) return [2, 3];
  return [2, 3, 4];
}

const within = (v: number, [lo, hi]: readonly [number, number]) => v >= lo && v <= hi;

/** Throws unless every field is inside the fixed bounds. */
export function assertPolicyWithinBounds(p: GatePolicy): GatePolicy {
  const b = RISK_BOUNDS;
  const bad: string[] = [];
  if (!Number.isInteger(p.riskPct) || p.riskPct < RISK_MIN || p.riskPct > RISK_MAX) bad.push('riskPct');
  if (!within(p.minImplied, b.minImplied)) bad.push('minImplied');
  if (!within(p.rerankMin, b.rerankMin)) bad.push('rerankMin');
  if (!within(p.verifyMin, b.verifyMin)) bad.push('verifyMin');
  if (!Number.isInteger(p.rerankTopK) || !within(p.rerankTopK, b.rerankTopK)) bad.push('rerankTopK');
  if (!Number.isInteger(p.maxTickets) || !within(p.maxTickets, b.maxTickets)) bad.push('maxTickets');
  if (!Number.isInteger(p.propMinSampleGames) || !within(p.propMinSampleGames, b.propMinSampleGames))
    bad.push('propMinSampleGames');
  const s = p.ticketSizes;
  const expected = ticketSizesFor(p.riskPct);
  if (!Array.isArray(s) || s.length !== expected.length || s.some((n, i) => n !== expected[i])) bad.push('ticketSizes');
  if (p.policyVersion !== RISK_POLICY_VERSION) bad.push('policyVersion');
  if (bad.length) throw new RiskBoundsError(`Gate policy outside the fixed bounds: ${bad.join(', ')}.`);
  return p;
}

export function resolveRiskPolicy(input?: unknown): GatePolicy {
  const r = clampRisk(input ?? RISK_DEFAULT);
  const p = (k: 'minImplied' | 'rerankMin' | 'verifyMin') => lerp3(r, RISK_ANCHORS[k]) / 100;
  const i = (k: 'rerankTopK' | 'maxTickets' | 'propMinSampleGames') => lerp3(r, RISK_ANCHORS[k]);
  return assertPolicyWithinBounds({
    riskPct: r,
    policyVersion: RISK_POLICY_VERSION,
    minImplied: p('minImplied'),
    rerankMin: p('rerankMin'),
    rerankTopK: i('rerankTopK'),
    verifyMin: p('verifyMin'),
    ticketSizes: ticketSizesFor(r),
    maxTickets: i('maxTickets'),
    propMinSampleGames: i('propMinSampleGames'),
  });
}

/** The exact values hard-coded before risk levels. resolveRiskPolicy(50) must deepEqual this. */
export const LEGACY_POLICY: GatePolicy = {
  riskPct: 50,
  policyVersion: RISK_POLICY_VERSION,
  minImplied: 0.6,
  rerankMin: 0.6,
  rerankTopK: 8,
  verifyMin: 0.8,
  ticketSizes: [2, 3],
  maxTickets: 10,
  propMinSampleGames: 3,
};

export function riskTier(r: number | null): 'conservative' | 'balanced' | 'aggressive' | 'unknown' {
  if (r == null) return 'unknown';
  if (r <= RISK_TIER_EDGES.conservativeMax) return 'conservative';
  if (r <= RISK_TIER_EDGES.balancedMax) return 'balanced';
  return 'aggressive';
}

/** One risk block shape shared by the engine and the fake engine. */
export function riskBlockOf(policy: GatePolicy): SavedRisk {
  const p = assertPolicyWithinBounds(policy);
  return {
    level: p.riskPct,
    policyVersion: p.policyVersion,
    gates: {
      minImplied: p.minImplied,
      rerankMin: p.rerankMin,
      rerankTopK: p.rerankTopK,
      verifyMin: p.verifyMin,
      ticketSizes: [...p.ticketSizes],
      maxTickets: p.maxTickets,
      propMinSampleGames: p.propMinSampleGames,
    },
  };
}
