// Calibration cohorts over graded picks (R25). This is a pure read: it
// imports no gate and no risk policy, and it can never move a gate.
//
// Framing that matters: a decision's `confidence` is the verifier's
// confidence in a SUPPORT VERDICT on the stored evidence. It is not a win
// probability. Confidence-band hit rates below are therefore descriptive
// verdict cohorts ("picks the verifier backed at 0.80+ won X%"), not a
// calibration curve for a forecast. The only Brier score here uses the
// market implied probability as the forecast, and is labeled as such:
// Brier (market implied) = mean((implied - y)^2) over settled win/loss picks.
import { implied, toDecimal } from '../shared/parlay-math.js';
import type { SettlementResult } from './settlement.js';

export type CalibrationRow = {
  day: string;
  model: string;
  /** Parent sport label, such as Football or Soccer. */
  sport: string;
  league: string | null;
  market: string;
  marketKey?: string | null;
  slip: string;
  action?: string;
  verdict: string | null;
  /** Verifier confidence in the support verdict. Not a win probability. */
  confidence: number | null;
  provider?: string | null;
  promptVersion?: string | null;
  implied: number | null;
  americanPrice: number | null;
  /** Run risk level recorded on the slate, or null for a pre-risk save. */
  riskLevel: number | null;
  result: SettlementResult;
  inputHash?: string | null;
  settledDecimal?: number | null;
};

export type CohortStats = {
  key: string;
  picks: number;
  wins: number;
  losses: number;
  pushes: number;
  voids: number;
  cancelled: number;
  postponed: number;
  unknown: number;
  pending: number;
  /** Wins over wins+losses; null when nothing settled win/loss. */
  hitRate: number | null;
  avgImplied: number | null;
  /** Brier of the market implied probability as the forecast; null if no implied. */
  brierImplied: number | null;
  avgConfidence: number | null;
  /** Flat 1-unit stakes on settled win/loss picks with a known price. */
  flatStaked: number;
  flatNetUnits: number | null;
  tooFewToRead: boolean;
};

export type CalibrationReport = {
  rows: number;
  settled: number;
  cohorts: Record<string, CohortStats[]>;
  overall: CohortStats;
};

export const COHORT_DIMENSIONS = [
  'slip',
  'model',
  'sport',
  'market',
  'confidenceBand',
  'riskLevel',
  'provider',
  'promptVersion',
  'verdict',
] as const;

export type CohortDimension = (typeof COHORT_DIMENSIONS)[number];

const BANDS: { label: string; low: number; high: number }[] = [
  { label: '0.50-0.60', low: 0.5, high: 0.6 },
  { label: '0.60-0.70', low: 0.6, high: 0.7 },
  { label: '0.70-0.80', low: 0.7, high: 0.8 },
  { label: '0.80-0.90', low: 0.8, high: 0.9 },
  { label: '0.90-1.00', low: 0.9, high: 1.01 },
];

/** Descriptive verdict-confidence band for a row. Confidence is not a forecast. */
export function confidenceBand(confidence: number | null): string {
  if (confidence == null || !Number.isFinite(confidence)) return 'no confidence recorded';
  for (const band of BANDS) {
    if (confidence >= band.low && confidence < band.high) return band.label;
  }
  return confidence < 0.5 ? 'below 0.50' : 'above 1.00';
}

function slipOf(row: CalibrationRow): string {
  const slip = row.slip.trim();
  if (slip) return slip;
  if (row.action === 'take') return 'Take';
  if (row.action === 'lean') return 'Lean';
  if (row.action === 'pass' || row.action === 'dropped') return 'Pass';
  return 'No call';
}

function dimensionKey(row: CalibrationRow, dimension: CohortDimension): string {
  switch (dimension) {
    case 'slip':
      return slipOf(row);
    case 'model':
      return row.model || 'unknown model';
    case 'sport':
      return row.sport || 'unknown sport';
    case 'market':
      return row.market || 'unknown market';
    case 'confidenceBand':
      return confidenceBand(row.confidence);
    case 'riskLevel':
      return row.riskLevel == null ? 'Pre-risk' : `risk ${row.riskLevel}`;
    case 'provider':
      return row.provider?.trim() || row.model || 'unknown provider';
    case 'promptVersion':
      return row.promptVersion?.trim() || 'no prompt version recorded';
    case 'verdict':
      return row.verdict?.trim() || 'no verdict recorded';
  }
}

function emptyStats(key: string): CohortStats {
  return {
    key,
    picks: 0,
    wins: 0,
    losses: 0,
    pushes: 0,
    voids: 0,
    cancelled: 0,
    postponed: 0,
    unknown: 0,
    pending: 0,
    hitRate: null,
    avgImplied: null,
    brierImplied: null,
    avgConfidence: null,
    flatStaked: 0,
    flatNetUnits: null,
    tooFewToRead: true,
  };
}

/** Summarize one cohort. Push/void/cancelled/postponed/unknown/pending never enter hit rate or returns. */
export function summarizeRows(key: string, rows: CalibrationRow[]): CohortStats {
  const stats = emptyStats(key);
  let impliedSum = 0;
  let impliedCount = 0;
  let brierSum = 0;
  let brierCount = 0;
  let confidenceSum = 0;
  let confidenceCount = 0;
  let net = 0;
  let staked = 0;
  for (const row of rows) {
    stats.picks += 1;
    if (row.result === 'win') stats.wins += 1;
    else if (row.result === 'loss') stats.losses += 1;
    else if (row.result === 'push') stats.pushes += 1;
    else if (row.result === 'void') stats.voids += 1;
    else if (row.result === 'cancelled') stats.cancelled += 1;
    else if (row.result === 'postponed') stats.postponed += 1;
    else if (row.result === 'unknown') stats.unknown += 1;
    else stats.pending += 1;

    if (row.confidence != null && Number.isFinite(row.confidence)) {
      confidenceSum += row.confidence;
      confidenceCount += 1;
    }
    const settled = row.result === 'win' || row.result === 'loss';
    if (!settled) continue;
    const price = row.implied ?? (row.americanPrice != null ? implied(row.americanPrice) : null);
    if (price != null && Number.isFinite(price)) {
      impliedSum += price;
      impliedCount += 1;
      const y = row.result === 'win' ? 1 : 0;
      brierSum += (price - y) ** 2;
      brierCount += 1;
    }
    const decimal = row.settledDecimal ?? (row.americanPrice != null ? toDecimal(row.americanPrice) : null);
    if (decimal != null && Number.isFinite(decimal)) {
      staked += 1;
      net += row.result === 'win' ? decimal - 1 : -1;
    }
  }
  const decided = stats.wins + stats.losses;
  stats.hitRate = decided ? stats.wins / decided : null;
  stats.avgImplied = impliedCount ? impliedSum / impliedCount : null;
  stats.brierImplied = brierCount ? brierSum / brierCount : null;
  stats.avgConfidence = confidenceCount ? confidenceSum / confidenceCount : null;
  stats.flatStaked = staked;
  stats.flatNetUnits = staked ? net : null;
  stats.tooFewToRead = decided < 20;
  return stats;
}

function cohortFor(rows: CalibrationRow[], dimension: CohortDimension): CohortStats[] {
  const groups = new Map<string, CalibrationRow[]>();
  for (const row of rows) {
    const key = dimensionKey(row, dimension);
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  return [...groups.entries()]
    .map(([key, list]) => summarizeRows(key, list))
    .sort((a, b) => a.key.localeCompare(b.key));
}

/** Build every cohort dimension plus the overall line from graded rows. */
export function buildCalibrationReport(rows: CalibrationRow[]): CalibrationReport {
  const cohorts = {} as Record<string, CohortStats[]>;
  for (const dimension of COHORT_DIMENSIONS) cohorts[dimension] = cohortFor(rows, dimension);
  const overall = summarizeRows('all settled grading', rows);
  return {
    rows: rows.length,
    settled: overall.wins + overall.losses,
    cohorts,
    overall,
  };
}

function pct(value: number | null): string {
  return value == null ? 'n/a' : `${(value * 100).toFixed(1)}%`;
}

function num(value: number | null, digits = 3): string {
  return value == null ? 'n/a' : value.toFixed(digits);
}

function statsLine(stats: CohortStats): string {
  const flag = stats.tooFewToRead ? ' [too few to read]' : '';
  const record = `${stats.wins}W-${stats.losses}L`;
  const others = [
    stats.pushes ? `${stats.pushes} push` : '',
    stats.voids ? `${stats.voids} void` : '',
    stats.cancelled ? `${stats.cancelled} cancelled` : '',
    stats.postponed ? `${stats.postponed} postponed` : '',
    stats.unknown ? `${stats.unknown} unknown` : '',
    stats.pending ? `${stats.pending} pending` : '',
  ]
    .filter(Boolean)
    .join(', ');
  const returns =
    stats.flatNetUnits == null
      ? 'flat-stake n/a'
      : `flat-stake ${stats.flatNetUnits >= 0 ? '+' : ''}${stats.flatNetUnits.toFixed(2)}u on ${stats.flatStaked}`;
  return [
    `${stats.key}: ${record}${others ? ` (${others})` : ''}`,
    `hit ${pct(stats.hitRate)}`,
    `avg implied ${pct(stats.avgImplied)}`,
    `Brier (market implied) ${num(stats.brierImplied)}`,
    `avg verdict confidence ${num(stats.avgConfidence)}`,
    returns,
    flag,
  ].join(' | ');
}

const DIMENSION_TITLES: Record<CohortDimension, string> = {
  slip: 'By slip (Take / Lean / Pass)',
  model: 'By model',
  sport: 'By sport',
  market: 'By market',
  confidenceBand: 'By verdict-confidence band (descriptive only - see note)',
  riskLevel: 'By risk level',
  provider: 'By provider',
  promptVersion: 'By prompt version',
  verdict: 'By verdict',
};

/** Render the calibration report as plain text for the CLI. */
export function formatCalibrationReport(report: CalibrationReport, range?: { from?: string; to?: string }): string {
  const lines: string[] = [];
  lines.push('Calibration - graded picks');
  if (range?.from || range?.to) {
    lines.push(`Range: ${range.from ?? 'earliest'} to ${range.to ?? 'latest'}`);
  }
  lines.push(
    `${report.rows} picks, ${report.settled} settled win/loss. Hit rate is wins / (wins+losses); push, void, cancelled, postponed, unknown and pending stay out of it.`,
  );
  lines.push(`Overall: ${statsLine(report.overall)}`);
  lines.push('');
  lines.push('Note: verifier confidence is confidence in a support verdict, not a win probability.');
  lines.push('Confidence-band hit rates are descriptive verdict cohorts. The Brier score uses market');
  lines.push('implied probability as the forecast, labeled above as "Brier (market implied)".');
  lines.push('This report is descriptive only. It never changes a gate.');
  for (const dimension of COHORT_DIMENSIONS) {
    const groups = report.cohorts[dimension] ?? [];
    if (!groups.length) continue;
    lines.push('');
    lines.push(DIMENSION_TITLES[dimension]);
    for (const group of groups) lines.push(`  ${statsLine(group)}`);
  }
  return `${lines.join('\n')}\n`;
}
