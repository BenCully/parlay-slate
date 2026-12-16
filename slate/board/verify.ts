// One Games board and its Props board. The sport module supplies the odds key, the window, and the brief.
import {
  formatElapsed,
  info,
  isCancelled,
  problem as reportProblem,
  rethrowIfStopped,
  runElapsedMs,
  throwIfStopped,
} from '../../core/progress.js';
import {
  type DecisionModel,
  type DecisionUsage,
  decisionBreakerOpen,
  decisionBreakerProblem,
  decisionModel,
  verify,
} from '../../decisions/judge.js';
import { scrubText } from '../../scripts/scrub.js';
import type { GatePolicy } from '../../shared/risk.js';

const PARSE_ERROR =
  /zod|invalid_type|invalid input|expected .* received|Unexpected token|schema|validation|too_small|too_big|required|"code"\s*:|"path"\s*:/i;
/** A raw zod or JSON parse error reads as a short board-note sentence instead of its JSON dump. */
export function shortDecisionError(error: unknown, fallback: string) {
  const raw = error instanceof Error ? error.message : '';
  const trimmed = raw.trim();
  if (PARSE_ERROR.test(raw) || ((trimmed.startsWith('[') || trimmed.startsWith('{')) && /"message"\s*:/i.test(raw)))
    return fallback;
  return scrubText(raw || fallback);
}

// The gates live in shared/risk.ts. Do not copy a number here.

export type Check = {
  verdict: 'supported' | 'contradicted' | 'unsupported';
  confidence: number;
  status: 'ready' | 'review';
  probabilities?: Record<'supported' | 'contradicted' | 'unsupported', number>;
  /** Provider metadata for the call that produced this check (R13). */
  providerModel?: string | null;
  usage?: DecisionUsage | null;
  providerConfidence?: number | null;
  executionMs?: number | null;
};

export type VerifyClaim = { id: string; claim: string; evidence: string; batchKey?: string };

/** One group per game when claims carry a batch key. Otherwise slices of 50, for props. */
export function groupClaimsByBatch(claims: VerifyClaim[]): VerifyClaim[][] {
  if (!claims.some((claim) => claim.batchKey)) {
    const groups: VerifyClaim[][] = [];
    for (let index = 0; index < claims.length; index += 50) groups.push(claims.slice(index, index + 50));
    return groups;
  }
  const order: string[] = [];
  const byKey = new Map<string, VerifyClaim[]>();
  for (const claim of claims) {
    const key = claim.batchKey ?? claim.id;
    const group = byKey.get(key);
    if (group) group.push(claim);
    else {
      byKey.set(key, [claim]);
      order.push(key);
    }
  }
  return order.flatMap((key) => {
    const group = byKey.get(key);
    return group ? [group] : [];
  });
}

/** Named per-model verify concurrency. Tail-Jev asks one claim at a time, so it runs one worker. */
export const VERIFY_WORKERS: Record<DecisionModel, number> = { jev: 2, 'tail-jev': 1 };

export type VerifyContext = { stage?: string; league?: string | null; sport?: string | null };

export async function verifyAll(claims: VerifyClaim[], policy: GatePolicy, context?: VerifyContext) {
  const groups = groupClaimsByBatch(claims);
  const perGame = claims.some((claim) => claim.batchKey);
  const slots: Array<(Check & { id: string })[] | undefined> = new Array(groups.length);
  const problems: string[] = [];
  let next = 0;
  let stopped = false;
  const completedClaims = () => slots.reduce((sum, rows) => sum + (rows?.length ?? 0), 0);
  const runOne = async (index: number) => {
    const slice = groups[index];
    if (!slice) return;
    try {
      const result = await verify({
        claims: slice.map(({ id, claim, evidence }) => ({ id, claim, evidence })),
        minConfidence: policy.verifyMin,
        stage: context?.stage,
        league: context?.league ?? null,
        sport: context?.sport ?? null,
      });
      slots[index] = result.checks;
      if (result.problem) problems.push(scrubText(result.problem));
      if (result.stopped) stopped = true;
    } catch (error) {
      rethrowIfStopped(error);
      if (isCancelled(error)) throw error;
      const message = shortDecisionError(error, 'The decision check failed.');
      problems.push(message);
      reportProblem(message, { stage: 'verify' });
    }
    // Progress only after the chunk answers (R18): completed counts the claims
    // whose checks are in hand, not the chunk just dispatched.
    const done = completedClaims();
    info(`Checking ${done} of ${claims.length} claims... (${formatElapsed(runElapsedMs())} elapsed)`, {
      stage: 'verify',
      completed: done,
      total: claims.length,
      ...(context?.sport ? { sport: context.sport } : {}),
      ...(context?.league ? { league: context.league } : {}),
    });
  };
  const worker = async () => {
    for (;;) {
      if (stopped || decisionBreakerOpen()) return;
      const index = next;
      next += 1;
      if (index >= groups.length) return;
      throwIfStopped();
      await runOne(index);
    }
  };
  const workers = VERIFY_WORKERS[decisionModel()];
  if (perGame && workers > 1) await Promise.all(Array.from({ length: workers }, () => worker()));
  else {
    for (let index = 0; index < groups.length; index += 1) {
      if (decisionBreakerOpen()) {
        problems.push(decisionBreakerProblem());
        break;
      }
      await runOne(index);
      if (stopped) break;
    }
  }
  if (decisionBreakerOpen()) problems.push(decisionBreakerProblem());
  const checks = slots.flatMap((rows) => rows ?? []);
  const problem = [...new Set(problems)].join(' ');
  return { checks, ...(problem ? { problem } : {}) };
}
