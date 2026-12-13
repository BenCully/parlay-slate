import { toDecimal } from '../shared/parlay-math.js';
import type { ReviewDb } from './db.js';
import type { GradeName } from './grade.js';

const Z = 1.96;
const CLIP = 1e-6;

export type MetricLeg = {
  result: GradeName;
  action: string;
  american: number | null;
  fairProb: number | null;
  impliedProb: number | null;
  modelProb: number | null;
};

export type Wilson = { low: number; high: number };

export function wilsonInterval(wins: number, n: number): Wilson | null {
  if (n <= 0) return null;
  const p = wins / n;
  const z2 = Z * Z;
  const center = p + z2 / (2 * n);
  const margin = Z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n));
  const denom = 1 + z2 / n;
  return { low: (center - margin) / denom, high: (center + margin) / denom };
}

export function profitUnits(result: GradeName, american: number | null) {
  if (result === 'loss') return -1;
  if (result !== 'win' || american == null) return 0;
  const decimal = toDecimal(american);
  return decimal == null ? 0 : decimal - 1;
}

export function brierScore(pairs: { p: number; y: 0 | 1 }[]) {
  if (!pairs.length) return null;
  return pairs.reduce((sum, pair) => sum + (pair.p - pair.y) ** 2, 0) / pairs.length;
}

export function logLoss(pairs: { p: number; y: 0 | 1 }[]) {
  if (!pairs.length) return null;
  const total = pairs.reduce((sum, pair) => {
    const p = Math.min(1 - CLIP, Math.max(CLIP, pair.p));
    return sum + (pair.y * Math.log(p) + (1 - pair.y) * Math.log(1 - p));
  }, 0);
  return -total / pairs.length;
}

export type Calibration = {
  buckets: { key: string; n: number; meanP: number; hitRate: number | null; gap: number | null; lowSample: boolean }[];
  ece: number | null;
  mce: number | null;
};

const BUCKETS = ['<0.50', '0.50-0.60', '0.60-0.70', '0.70-0.80', '0.80-0.90', '0.90-1.00'] as const;

export function bucketOf(probability: number) {
  if (probability < 0.5) return '<0.50';
  if (probability < 0.6) return '0.50-0.60';
  if (probability < 0.7) return '0.60-0.70';
  if (probability < 0.8) return '0.70-0.80';
  if (probability < 0.9) return '0.80-0.90';
  return '0.90-1.00';
}

export function calibration(pairs: { p: number; y: 0 | 1 }[], minSample = 15): Calibration {
  const groups = new Map<string, { p: number; y: 0 | 1 }[]>();
  for (const key of BUCKETS) groups.set(key, []);
  for (const pair of pairs) groups.get(bucketOf(pair.p))?.push(pair);
  const n = pairs.length;
  let ece = 0;
  let mce: number | null = null;
  const buckets = [...groups.entries()].map(([key, rows]) => {
    const count = rows.length;
    const meanP = count ? rows.reduce((sum, row) => sum + row.p, 0) / count : 0;
    const hits = rows.filter((row) => row.y === 1).length;
    const hitRate = count ? hits / count : null;
    const gap = hitRate == null ? null : hitRate - meanP;
    if (count && n) ece += (count / n) * Math.abs(gap ?? 0);
    if (gap != null && count >= minSample) mce = mce == null ? Math.abs(gap) : Math.max(mce, Math.abs(gap));
    return { key, n: count, meanP, hitRate, gap, lowSample: count < minSample };
  });
  return { buckets, ece: n ? ece : null, mce };
}

export type LegScore = {
  wins: number;
  losses: number;
  pushes: number;
  voids: number;
  pending: number;
  hitRate: number | null;
  wilson: Wilson | null;
  expected: number | null;
  expectedBasis: 'fair' | 'vig-included' | null;
  lift: number | null;
  netUnits: number;
  staked: number;
  roi: number | null;
  brierModel: number | null;
  brierMarket: number | null;
  bss: number | null;
  logLossModel: number | null;
  logLossMarket: number | null;
  eceModel: number | null;
  mceModel: number | null;
};

export function scoreLegs(legs: MetricLeg[], minSample = 15): LegScore {
  const decided = legs.filter((leg) => leg.result === 'win' || leg.result === 'loss');
  const wins = decided.filter((leg) => leg.result === 'win').length;
  const losses = decided.length - wins;
  const hitRate = decided.length ? wins / decided.length : null;
  const market = decided.map((leg) => ({
    p: leg.fairProb ?? leg.impliedProb,
    kind: leg.fairProb == null ? 'vig-included' as const : 'fair' as const,
    y: (leg.result === 'win' ? 1 : 0) as 0 | 1,
  })).filter((row): row is { p: number; kind: 'fair' | 'vig-included'; y: 0 | 1 } => row.p != null);
  const expected = market.length ? market.reduce((sum, row) => sum + row.p, 0) / market.length : null;
  const modelPairs = decided.flatMap((leg) => leg.modelProb == null ? [] : [{ p: leg.modelProb, y: (leg.result === 'win' ? 1 : 0) as 0 | 1 }]);
  const marketPairs = market.map((row) => ({ p: row.p, y: row.y }));
  const brierModel = brierScore(modelPairs);
  const brierMarket = brierScore(marketPairs);
  const net = legs.reduce((sum, leg) => sum + (leg.result === 'win' || leg.result === 'loss' || leg.result === 'push' || leg.result === 'void' ? profitUnits(leg.result, leg.american) : 0), 0);
  const modelCal = calibration(modelPairs, minSample);
  return {
    wins,
    losses,
    pushes: legs.filter((leg) => leg.result === 'push').length,
    voids: legs.filter((leg) => leg.result === 'void').length,
    pending: legs.filter((leg) => leg.result === 'pending').length,
    hitRate,
    wilson: wilsonInterval(wins, decided.length),
    expected,
    expectedBasis: market.length ? (market.every((row) => row.kind === 'fair') ? 'fair' : 'vig-included') : null,
    lift: hitRate == null || expected == null ? null : hitRate - expected,
    netUnits: net,
    staked: decided.length,
    roi: decided.length ? net / decided.length : null,
    brierModel,
    brierMarket,
    bss: brierModel == null || brierMarket == null || brierMarket === 0 ? null : 1 - brierModel / brierMarket,
    logLossModel: logLoss(modelPairs),
    logLossMarket: logLoss(marketPairs),
    eceModel: modelCal.ece,
    mceModel: modelCal.mce,
  };
}

export function headlineScore(legs: MetricLeg[], minSample = 15) {
  return scoreLegs(legs.filter((leg) => leg.action === 'take'), minSample);
}

export function shadowScore(legs: MetricLeg[], minSample = 15) {
  return scoreLegs(legs.filter((leg) => leg.action !== 'take'), minSample);
}

const DIMENSIONS: Record<string, string> = {
  sport: 'l.sport',
  league: "COALESCE(l.league, '')",
  market: 'l.market',
  market_key: "COALESCE(l.market_key, '')",
  action: 'l.action',
  confidence_tier: 'l.confidence_tier',
  odds_bucket: `CASE
      WHEN l.implied_prob IS NULL THEN 'unpriced'
      WHEN l.implied_prob >= 0.75 THEN 'heavy_fav'
      WHEN l.implied_prob >= 0.55 THEN 'fav'
      WHEN l.implied_prob >= 0.45 THEN 'even'
      ELSE 'dog'
    END`,
  model: "COALESCE(r.model, '')",
  provider_model: "COALESCE(l.provider_model, '')",
  prompt_version: "COALESCE(l.prompt_version, '')",
  config_fingerprint: 'r.config_fingerprint',
  book: "COALESCE(l.book, '')",
  home_away: "CASE WHEN l.side IN ('home', 'away') THEN l.side ELSE 'unknown' END",
  weekday: `CASE CAST(strftime('%w', l.kickoff) AS INTEGER)
      WHEN 0 THEN 'Sun' WHEN 1 THEN 'Mon' WHEN 2 THEN 'Tue' WHEN 3 THEN 'Wed'
      WHEN 4 THEN 'Thu' WHEN 5 THEN 'Fri' ELSE 'Sat' END`,
  quote_state: "COALESCE(l.quote_state, '')",
};

export function breakdownDimensions() {
  return Object.keys(DIMENSIONS);
}

export function breakdown(db: ReviewDb, _filter: Record<string, unknown>, dimension: string) {
  const expression = DIMENSIONS[dimension];
  if (!expression) throw new Error(`Unknown breakdown dimension: ${dimension}`);
  return db.all<{ key: string; n: number }>(
    `SELECT ${expression} AS key, COUNT(*) AS n
     FROM predicted_legs l
     JOIN runs r ON r.run_id = l.run_id
     GROUP BY 1
     ORDER BY 1`,
  );
}
