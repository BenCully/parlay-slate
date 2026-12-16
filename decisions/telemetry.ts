// Run-scoped provider-request telemetry (R18).
//
// One record per provider request, from the adapters in decisions/judge.ts —
// never from saved decision rows. A chunk's usage is copied onto every row it
// produced, so summing rows would count one chargeable request many times;
// the aggregate here reconciles exactly once per recorded request instead.
// Records carry no request body, key, or endpoint. No dollar costs: nobody
// configured a tariff.
import type { SavedUsageSummary } from '../shared/saved-slate.js';

export type DecisionUsage = { inputTokens: number | null; outputTokens: number | null };

export type CacheState = 'miss' | 'hit' | 'bypass';

export type ProviderRequestRecord = {
  provider: string;
  model: string | null;
  stage: string;
  league: string | null;
  sport: string | null;
  itemCount: number;
  claimCount: number;
  durationMs: number;
  /** Null means the provider did not report it. Unknown is never zero-filled. */
  inputTokens: number | null;
  outputTokens: number | null;
  success: boolean;
  retries: number;
  cacheState: CacheState;
  at: string;
};

export type RecordProviderRequestInput = {
  provider: string;
  model?: string | null;
  stage: string;
  league?: string | null;
  sport?: string | null;
  itemCount?: number;
  claimCount?: number;
  durationMs: number;
  inputTokens?: number | null;
  outputTokens?: number | null;
  success: boolean;
  retries?: number;
  cacheState?: CacheState;
  at?: string;
};

let records: ProviderRequestRecord[] = [];

export function resetTelemetry() {
  records = [];
}

function nonNegative(value: number | undefined, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
}

function knownTokens(value: number | null | undefined) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Record one provider request. A cache hit is recorded for traceability but
 *  is not a chargeable request, so it never enters the request/token totals. */
export function recordProviderRequest(input: RecordProviderRequestInput): ProviderRequestRecord {
  const record: ProviderRequestRecord = {
    provider: input.provider,
    model: typeof input.model === 'string' && input.model.trim() ? input.model.trim() : null,
    stage: input.stage,
    league: input.league ?? null,
    sport: input.sport ?? null,
    itemCount: nonNegative(input.itemCount),
    claimCount: nonNegative(input.claimCount),
    durationMs: nonNegative(input.durationMs),
    inputTokens: knownTokens(input.inputTokens),
    outputTokens: knownTokens(input.outputTokens),
    success: input.success,
    retries: nonNegative(input.retries),
    cacheState: input.cacheState ?? 'miss',
    at: input.at ?? new Date().toISOString(),
  };
  records.push(record);
  return { ...record };
}

export function telemetryRecords(): ProviderRequestRecord[] {
  return records.map((record) => ({ ...record }));
}

/** Record one exact-cache hit (R19): traceable, successful, zero duration by
 *  default, and never chargeable — the aggregate counts it as a hit only. */
export function recordCacheHit(
  input: Omit<RecordProviderRequestInput, 'success' | 'cacheState' | 'durationMs'> & { durationMs?: number },
): ProviderRequestRecord {
  return recordProviderRequest({ ...input, success: true, cacheState: 'hit', durationMs: input.durationMs ?? 0 });
}

/** Provider usage off a raw payload: snake_case or camelCase counts, with a
 *  missing side left null (unknown is never zero-filled). */
export function usageOf(raw: unknown): DecisionUsage | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const input = row.input_tokens ?? row.inputTokens;
  const output = row.output_tokens ?? row.outputTokens;
  const inputTokens = typeof input === 'number' && Number.isFinite(input) ? input : null;
  const outputTokens = typeof output === 'number' && Number.isFinite(output) ? output : null;
  if (inputTokens == null && outputTokens == null) return null;
  return { inputTokens, outputTokens };
}

export function addUsage(total: DecisionUsage | null, next: DecisionUsage | null | undefined): DecisionUsage | null {
  if (!next) return total;
  const sum = (a: number | null, b: number | null): number | null =>
    a == null && b == null ? null : (a ?? 0) + (b ?? 0);
  return {
    inputTokens: sum(total?.inputTokens ?? null, next.inputTokens),
    outputTokens: sum(total?.outputTokens ?? null, next.outputTokens),
  };
}

type StageTotals = SavedUsageSummary['byStage'][string];

function stageTotals(into: StageTotals, record: ProviderRequestRecord) {
  into.requests += 1;
  if (!record.success) into.failures += 1;
  if (record.inputTokens == null || record.outputTokens == null) into.unknownCount += 1;
  into.inputTokens += record.inputTokens ?? 0;
  into.outputTokens += record.outputTokens ?? 0;
  into.durationMs += record.durationMs;
}

/**
 * Aggregate the recorded requests. Token totals sum only reported values;
 * a request missing either count bumps `unknownCount` and contributes
 * nothing to the missing side. Cache hits count only as hits.
 */
export function telemetryAggregate(at = new Date().toISOString()): SavedUsageSummary {
  const summary: SavedUsageSummary = {
    at,
    requests: 0,
    failures: 0,
    unknownCount: 0,
    inputTokens: 0,
    outputTokens: 0,
    durationMs: 0,
    cacheHits: 0,
    cacheMisses: 0,
    cacheBypasses: 0,
    byStage: {},
  };
  for (const record of records) {
    if (record.cacheState === 'hit') {
      summary.cacheHits += 1;
      continue;
    }
    if (record.cacheState === 'bypass') summary.cacheBypasses += 1;
    else summary.cacheMisses += 1;
    summary.requests += 1;
    if (!record.success) summary.failures += 1;
    if (record.inputTokens == null || record.outputTokens == null) summary.unknownCount += 1;
    summary.inputTokens += record.inputTokens ?? 0;
    summary.outputTokens += record.outputTokens ?? 0;
    summary.durationMs += record.durationMs;
    const stage = summary.byStage[record.stage] ?? {
      requests: 0,
      failures: 0,
      unknownCount: 0,
      inputTokens: 0,
      outputTokens: 0,
      durationMs: 0,
    };
    stageTotals(stage, record);
    summary.byStage[record.stage] = stage;
  }
  return summary;
}

/** One printable line for the end of a run. Empty when nothing was recorded. */
export function telemetrySummaryText(summary: SavedUsageSummary = telemetryAggregate()): string {
  if (!summary.requests && !summary.cacheHits) return '';
  const stages = Object.entries(summary.byStage)
    .map(([stage, totals]) => `${stage} ${totals.requests}`)
    .join(', ');
  const seconds = (summary.durationMs / 1000).toFixed(1);
  return (
    `Model usage: ${summary.requests} request${summary.requests === 1 ? '' : 's'} (${stages || 'none'}), ` +
    `known ${summary.inputTokens} in / ${summary.outputTokens} out tokens, ${summary.unknownCount} unknown, ` +
    `${summary.failures} failure${summary.failures === 1 ? '' : 's'}, ${seconds}s provider time, ` +
    `cache hits ${summary.cacheHits}, misses ${summary.cacheMisses}.`
  );
}

export type DecisionEstimateInput = {
  model: 'jev' | 'tail-jev';
  /** Items handed to rerank. */
  rerankItems?: number;
  /** Games claims. Jev sends one game per request, so also pass `gamesBatches`. */
  gamesClaims?: number;
  /** Games verify requests for jev: one per game (or per batch a caller groups). */
  gamesBatches?: number;
  propsClaims?: number;
};

export type DecisionEstimate = {
  rerankRequests: number;
  gamesVerifyRequests: number;
  propsVerifyRequests: number;
  totalRequests: number;
};

/**
 * Request counts only, for a dry-run estimate (R18/R20 hook). This says
 * nothing about tokens or charges: token use depends on provider usage
 * reporting, which is unknown until a request returns.
 *
 * Jev: rerank is one request, Games verify is one per game batch, Props
 * verify chunks at 50 claims. Tail-Jev: one request per rerank item and
 * per claim.
 */
export function estimateDecisionRequests(input: DecisionEstimateInput): DecisionEstimate {
  const count = (value: number | undefined) =>
    typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  const rerankItems = count(input.rerankItems);
  const gamesClaims = count(input.gamesClaims);
  const propsClaims = count(input.propsClaims);
  const rerankRequests = input.model === 'tail-jev' ? rerankItems : rerankItems ? 1 : 0;
  const gamesVerifyRequests = input.model === 'tail-jev' ? gamesClaims : count(input.gamesBatches);
  const propsVerifyRequests = input.model === 'tail-jev' ? propsClaims : propsClaims ? Math.ceil(propsClaims / 50) : 0;
  return {
    rerankRequests,
    gamesVerifyRequests,
    propsVerifyRequests,
    totalRequests: rerankRequests + gamesVerifyRequests + propsVerifyRequests,
  };
}
