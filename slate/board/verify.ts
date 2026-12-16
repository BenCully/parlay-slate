// One Games board and its Props board. The sport module supplies the odds key, the window, and the brief.
import { info, isCancelled, problem as reportProblem, rethrowIfStopped, throwIfStopped } from '../../core/progress.js';
import {
  DECISION_PROMPT_VERSION,
  type DecisionModel,
  type DecisionUsage,
  decisionBreakerOpen,
  decisionBreakerProblem,
  decisionModel,
  rerank,
  verify,
} from '../../decisions/judge.js';
import type { GameBrief } from '../../espn/evidence.js';
import { BOOKS, bookLabel, postedMarket } from '../../odds/books.js';
import {
  ageLabel,
  type BookRead,
  buildCoverage,
  isDirectOddsSource,
  type OddsOutcome,
  oddsGet,
  oddsReplayDay,
  oddsRequestSource,
  oddsSource,
  oddsSourceLabel,
} from '../../odds/cache.js';
import { eventKeyOf } from '../../odds/direct.js';
import { loadPropBoard, type SlateGame } from '../../props/board.js';
import { scrubText } from '../../scripts/scrub.js';
import { implied } from '../../shared/parlay-math.js';
import { assertPolicyWithinBounds, type GatePolicy, LEGACY_POLICY } from '../../shared/risk.js';
import type {
  SavedBoard,
  SavedDecision,
  SavedProps,
  SavedQuoteAlt,
  SavedTicket,
  SourceCoverage,
} from '../../shared/saved-slate.js';
import {
  type PaceMoneylineCall,
  type PaceTable,
  paceMoneylineCall,
  paceTotalCall,
  seasonYearOf,
  slatePaceCost,
} from '../../sports/football/pace.js';
import {
  PACE_TICKET_ASSUMPTION,
  paceMoneylineSentence,
  paceTicketSentence,
  paceTotalSentence,
} from '../../sports/football/pace-copy.js';
import { f1MarketKey } from '../../sports/formula1/market.js';
import type { BoardSource } from '../../sports/types.js';
import { formatAtGate, formatGate, formatPercent } from '../gate-copy.js';
import { mapPool } from '../pool.js';
import { actionFromVerdict, decisionRecord, ticketRecord } from '../records.js';
import { kickoffCell } from '../window.js';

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
  return order.map((key) => byKey.get(key)!);
}

/** Named per-model verify concurrency. Tail-Jev asks one claim at a time, so it runs one worker. */
export const VERIFY_WORKERS: Record<DecisionModel, number> = { jev: 2, 'tail-jev': 1 };

export async function verifyAll(claims: VerifyClaim[], policy: GatePolicy) {
  const groups = groupClaimsByBatch(claims);
  const perGame = claims.some((claim) => claim.batchKey);
  const slots: Array<(Check & { id: string })[] | undefined> = new Array(groups.length);
  const problems: string[] = [];
  let next = 0;
  let stopped = false;
  const completedClaims = () => slots.reduce((sum, rows) => sum + (rows?.length ?? 0), 0);
  const runOne = async (index: number) => {
    const slice = groups[index]!;
    const done = completedClaims();
    info(`Checking ${done + slice.length} of ${claims.length} claims...`, {
      stage: 'verify',
      completed: done,
      total: claims.length,
    });
    try {
      const result = await verify({
        claims: slice.map(({ id, claim, evidence }) => ({ id, claim, evidence })),
        minConfidence: policy.verifyMin,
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
