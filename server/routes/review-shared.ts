import { Type } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import type { FastifyInstance } from 'fastify';
import { envIs } from '../../core/env.js';
import type { DataPaths } from '../../core/paths.js';
import type { ReviewDb } from '../../review/db.js';
import { DIAGNOSTIC_TAG_IDS, type DiagnosticTag } from '../../review/diagnostics.js';
import { importAll } from '../../review/import.js';
import { createLesson, patchLesson, setLessonStatus } from '../../review/lessons.js';
import { createEspnProvider } from '../../review/outcomes/espn.js';
import { createFakeProvider } from '../../review/outcomes/fake.js';
import { buildPacket } from '../../review/postmortem/packet.js';
import { storeCritique, templateCritique } from '../../review/postmortem/providers.js';
import { TAG_LABEL } from '../../review/repo/analytics.js';
import {
  eventsOnDay,
  exportLegCsv,
  getLesson,
  isRunId,
  legRun,
  lessonLinks,
  listLessons,
  listReviewRuns,
  listRunIds,
  loadCritiques,
  loadLayerA,
  loadLegs,
  loadNotes,
  loadParlays,
  loadRun,
  parlaysTouching,
  runExists,
  saveNotes,
  topTags,
  whatIfLegs,
  whatIfParlays,
} from '../../review/repo/review-read.js';
import { clearOverride, fetchOutcomes, manualMatch, overrideLeg } from '../../review/service.js';
import { HOLDOUT_DAY, holdoutDateAllowed, type WhatIfRule, whatIf } from '../../review/whatif.js';
import type { ApiError } from '../../shared/contracts.js';
import {
  FetchOutcomesResultSchema,
  ImportReportSchema,
  LegOutcomeSchema,
  LessonListSchema,
  LessonSchema,
  MatchCandidatesSchema,
  NotesSchema,
  PlaybookSchema,
  type PostmortemCritique,
  PostmortemCritiqueSchema,
  PostmortemDtoSchema,
  ReviewExistsSchema,
  ReviewRunIdsSchema,
  ReviewRunListSchema,
  ReviewRunSchema,
  type WhatIfDto,
  WhatIfDtoSchema,
} from '../../shared/review-contracts.js';
import { LEGACY_POLICY } from '../../shared/risk.js';
import { easternDay } from '../../slate/window.js';
import { isNodeTest } from '../exposure.js';
import { seal } from '../seal.js';

export type Reply = {
  code: (status: number) => { send: (body: unknown) => unknown };
  header: (name: string, value: string) => unknown;
  send: (body: unknown) => unknown;
};

export const LEG_ID = /^leg_[0-9a-f]{24}$/;
export const PM_ID = /^pm_[0-9a-f]{16}$/;
export const LESSON_ID = /^les_[0-9a-f]{16}$/;
export const CATEGORIES = new Set([
  'calibration',
  'market-selection',
  'price-filter',
  'sport-specific',
  'evidence-quality',
  'prompt',
  'gate-proposal',
  'ticket-construction',
  'data-pipeline',
  'other',
]);
export const TARGETS = new Set([
  'verify-prompt',
  'rerank-query',
  'evidence-brief',
  'odds-filter',
  'ticket-builder',
  'props-profile',
  'gates',
  'sport-config',
  'none',
]);
export const RESULTS = new Set(['win', 'loss', 'push', 'void']);
export const DayField = Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$', maxLength: 10 });
export const FetchPendingSchema = Type.Object(
  { sinceDays: Type.Optional(Type.Integer({ minimum: 1, maximum: 14 })) },
  { additionalProperties: false },
);
export const OutcomeBodySchema = Type.Object(
  {
    result: Type.Union([Type.Literal('win'), Type.Literal('loss'), Type.Literal('push'), Type.Literal('void')]),
    note: Type.String({ minLength: 1, maxLength: 400 }),
    actualValue: Type.Optional(Type.Union([Type.Number(), Type.Null()])),
    actualText: Type.Optional(Type.Union([Type.String({ maxLength: 200 }), Type.Null()])),
  },
  { additionalProperties: false },
);
export const MatchBodySchema = Type.Object(
  { espnEventId: Type.String({ pattern: '^\\d{1,20}$', maxLength: 20 }) },
  { additionalProperties: false },
);
export const PostmortemBodySchema = Type.Object(
  {
    provider: Type.Union([Type.Literal('template'), Type.Literal('jev'), Type.Literal('tail-jev')]),
  },
  { additionalProperties: false },
);
export const PostmortemPatchSchema = Type.Object(
  {
    humanNotes: Type.Optional(Type.Union([Type.String({ maxLength: 8000 }), Type.Null()])),
    humanRating: Type.Optional(Type.Union([Type.Integer({ minimum: 1, maximum: 5 }), Type.Null()])),
  },
  { additionalProperties: false },
);
export const NotesBodySchema = Type.Object(
  { notes: Type.String({ maxLength: 8000 }) },
  { additionalProperties: false },
);
export const LessonBodySchema = Type.Object(
  {
    title: Type.String({ minLength: 1, maxLength: 160 }),
    body: Type.String({ minLength: 1, maxLength: 4000 }),
    category: Type.String({ minLength: 1, maxLength: 40 }),
    targetArea: Type.String({ minLength: 1, maxLength: 40 }),
    origin: Type.Optional(Type.Union([Type.Literal('human'), Type.Literal('deterministic'), Type.Literal('critique')])),
    scope: Type.Optional(Type.Object({}, { additionalProperties: true })),
    runId: Type.Optional(Type.String({ maxLength: 40 })),
  },
  { additionalProperties: false },
);
export const LessonPatchSchema = Type.Object(
  {
    title: Type.Optional(Type.String({ minLength: 1, maxLength: 160 })),
    body: Type.Optional(Type.String({ minLength: 1, maxLength: 4000 })),
    scope: Type.Optional(Type.Object({}, { additionalProperties: true })),
    status: Type.Optional(
      Type.Union([Type.Literal('open'), Type.Literal('validated'), Type.Literal('applied'), Type.Literal('rejected')]),
    ),
    appliedRef: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
  },
  { additionalProperties: false },
);
export const WhatIfBodySchema = Type.Object(
  {
    rule: Type.Union([
      Type.Object(
        {
          type: Type.Literal('exclude-slice'),
          sport: Type.Optional(Type.String({ maxLength: 40 })),
          league: Type.Optional(Type.String({ maxLength: 40 })),
          market: Type.Optional(Type.String({ maxLength: 40 })),
          impliedMin: Type.Optional(Type.Number({ minimum: 0, maximum: 1 })),
          impliedMax: Type.Optional(Type.Number({ minimum: 0, maximum: 1 })),
        },
        { additionalProperties: false },
      ),
      Type.Object(
        { type: Type.Literal('min-confidence'), min: Type.Number({ minimum: 0, maximum: 1 }) },
        { additionalProperties: false },
      ),
      Type.Object(
        { type: Type.Literal('max-legs'), max: Type.Integer({ minimum: 1, maximum: 6 }) },
        { additionalProperties: false },
      ),
      Type.Object(
        {
          type: Type.Literal('exclude-high-vig'),
          holdMin: Type.Number({ minimum: 0, maximum: 1 }),
        },
        { additionalProperties: false },
      ),
      Type.Object(
        {
          type: Type.Literal('require-fresh-price'),
          maxAgeHours: Type.Number({ minimum: 0, maximum: 168 }),
        },
        { additionalProperties: false },
      ),
    ]),
    from: Type.Optional(DayField),
    to: Type.Optional(DayField),
    holdoutDate: Type.Optional(DayField),
  },
  { additionalProperties: false },
);
export const ValidateBodySchema = Type.Object(
  {
    holdoutDate: Type.Optional(DayField),
  },
  { additionalProperties: false },
);

export type ReviewRoutesOptions = {
  paths: DataPaths;
  db: ReviewDb | null;
  engine: 'real' | 'fake';
  apiError: (code: string, message: string, requestId: string, retryable?: boolean, runId?: string | null) => ApiError;
  requireMutation: (request: unknown, reply: unknown) => { id: string; email?: string } | null;
  claimAnalyze: (sessionId: string) => boolean;
  activeRunId: () => string | null;
};

export type ReviewContext = {
  options: ReviewRoutesOptions;
  dbOr503: (reply: Reply, requestId: string) => ReviewDb | null;
  allowFetch: (sessionId: string, runId: string | null) => boolean;
};

export function createReviewContext(options: ReviewRoutesOptions): ReviewContext {
  const runFetchedAt = new Map<string, number>();
  const sessionFetches = new Map<string, number[]>();

  function dbOr503(reply: Reply, requestId: string) {
    if (options.db) return options.db;
    reply.code(503).send(options.apiError('REVIEW_UNAVAILABLE', 'Review storage is unavailable.', requestId, true));
    return null;
  }

  function allowFetch(sessionId: string, runId: string | null) {
    const now = Date.now();
    const recent = (sessionFetches.get(sessionId) ?? []).filter((stamp) => now - stamp < 60_000);
    if (recent.length >= 6) return false;
    if (runId && now - (runFetchedAt.get(runId) ?? 0) < 60_000) return false;
    recent.push(now);
    sessionFetches.set(sessionId, recent);
    if (runId) runFetchedAt.set(runId, now);
    return true;
  }

  return { options, dbOr503, allowFetch };
}

export function provider(engine: 'real' | 'fake') {
  if (engine === 'fake' || isNodeTest() || envIs('PARLAY_ENGINE', 'fake')) return createFakeProvider();
  return createEspnProvider();
}

export function scrubFetch(result: {
  checked: number;
  settled: number;
  stillPending: number;
  unmatched: number;
  errors: string[];
}) {
  return {
    checked: result.checked,
    settled: result.settled,
    stillPending: result.stillPending,
    unmatched: result.unmatched,
    errors: result.errors
      .map((error) =>
        error
          .replace(/https?:\/\/\S+/gi, '')
          .replace(/apiKey(?:=|%3D)\S*/gi, '')
          .slice(0, 300),
      )
      .slice(0, 20),
  };
}

export function outcomeDto(db: ReviewDb, legId: string) {
  const row = db.get<Record<string, unknown>>('SELECT * FROM leg_outcomes WHERE leg_id = ?', [legId]);
  return {
    legId,
    result: resultName(row?.result),
    actualValue: num(row?.actual_value),
    actualText: row?.actual_text == null ? null : text(row.actual_text, 200),
    source: row?.source === 'manual' ? ('manual' as const) : ('auto_api' as const),
    autoResult: row?.auto_result == null ? null : resultName(row.auto_result),
    overrideNote: row?.override_note == null ? null : text(row.override_note, 400),
    updatedAt: text(row?.updated_at ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'), 40),
    parlays: parlaysTouching(db, legId).map((parlay) => ({
      parlayId: parlay.parlay_id,
      result: resultName(parlay.result),
      netUnits: num(parlay.net_units) ?? 0,
      settledAmerican: parlay.settled_american == null ? null : int(parlay.settled_american),
      nearMiss: parlay.near_miss === 1,
    })),
  };
}

export function legDto(leg: Record<string, unknown>) {
  return {
    legId: String(leg.leg_id),
    decisionId: text(leg.decision_id, 80),
    sport: text(leg.sport, 40),
    league: leg.league == null ? null : text(leg.league, 40),
    market: text(leg.market, 40),
    marketKey: leg.market_key == null ? null : text(leg.market_key, 80),
    selection: text(leg.selection, 200),
    team: text(leg.team, 120),
    opponent: text(leg.opponent, 120),
    player: leg.player == null ? null : text(leg.player, 120),
    line: num(leg.line),
    book: leg.book == null ? null : text(leg.book, 40),
    americanPrice: leg.american_price == null ? null : int(leg.american_price),
    impliedProb: num(leg.implied_prob),
    fairProb: num(leg.fair_prob),
    verdict: leg.verdict == null ? null : text(leg.verdict, 40),
    confidence: num(leg.confidence),
    action: text(leg.action, 20),
    slip: text(leg.slip, 400),
    comment: text(leg.rationale, 2000),
    eligibility: text(leg.eligibility, 2000),
    warning: leg.warning == null ? null : text(leg.warning, 400),
    relevance: num(leg.relevance),
    kickoff: text(leg.kickoff, 40),
    gradeable: Number(leg.gradeable) === 1,
    result: resultName(leg.result),
    actualValue: num(leg.actual_value),
    actualText: leg.actual_text == null ? null : text(leg.actual_text, 200),
    source: leg.source === 'manual' || leg.source === 'auto_api' ? leg.source : null,
    autoResult: leg.auto_result == null ? null : resultName(leg.auto_result),
    overrideNote: leg.override_note == null ? null : text(leg.override_note, 400),
    tags: String(leg.tags ?? '')
      .split(',')
      .map((tag) => tag.trim())
      .filter(Boolean)
      .slice(0, 16),
    espnEventId:
      leg.espn_event_id == null || !/^\d{1,20}$/.test(String(leg.espn_event_id)) ? null : String(leg.espn_event_id),
  };
}

export function parlayDto(parlay: Record<string, unknown> & { legs: Record<string, unknown>[] }) {
  return {
    parlayId: String(parlay.parlay_id),
    sport: text(parlay.sport, 40),
    league: parlay.league == null ? null : text(parlay.league, 40),
    legCount: int(parlay.leg_count),
    result: resultName(parlay.result),
    legsWon: int(parlay.legs_won),
    legsLost: int(parlay.legs_lost),
    legsPushed: int(parlay.legs_pushed),
    legsVoid: int(parlay.legs_void),
    legsPending: int(parlay.legs_pending),
    effectiveLegCount: int(parlay.effective_leg_count ?? parlay.leg_count),
    netUnits: num(parlay.net_units) ?? 0,
    nearMiss: Number(parlay.near_miss) === 1,
    settledAmerican: parlay.settled_american == null ? null : int(parlay.settled_american),
    combinedAmerican: int(parlay.combined_american),
    settledDecimal: num(parlay.settled_decimal),
    bustingLegId: parlay.busting_leg_id == null ? null : text(parlay.busting_leg_id, 40),
    comment: text(parlay.comment, 800),
    legs: parlay.legs.map((leg) => ({
      legId: leg.leg_id == null || !LEG_ID.test(String(leg.leg_id)) ? null : String(leg.leg_id),
      team: text(leg.team, 120),
      americanPrice: leg.american_price == null ? null : int(leg.american_price),
      result: resultName(leg.result),
    })),
  };
}

export function layerA(
  row: { postmortem_id: string; version: number; tags_json: string; created_at: string } | undefined,
) {
  if (!row || !PM_ID.test(row.postmortem_id)) return null;
  return {
    postmortemId: row.postmortem_id,
    version: row.version,
    createdAt: text(row.created_at, 40),
    tags: parseTags(row.tags_json)
      .slice(0, 20)
      .map((tag) => ({
        tag: tag.tag,
        label: TAG_LABEL[tag.tag] ?? tag.tag,
        severity: tag.severity,
        evidence: tag.evidence.slice(0, 600),
        legIds: tag.legIds.filter((id) => LEG_ID.test(id)).slice(0, 40),
        suggestion: tag.suggestion.slice(0, 600),
      })),
  };
}

export function critiqueDto(runId: string, row: Record<string, unknown>) {
  let critique: PostmortemCritique | null = null;
  let invalid = true;
  try {
    const parsed = JSON.parse(String(row.critique_json ?? 'null')) as unknown;
    if (Value.Check(PostmortemCritiqueSchema, parsed)) {
      critique = parsed;
      invalid = false;
    }
  } catch {
    invalid = true;
  }
  return {
    postmortemId: String(row.postmortem_id),
    runId,
    version: int(row.version),
    provider: row.provider == null ? null : text(row.provider, 40),
    promptVersion: row.prompt_version == null ? null : text(row.prompt_version, 20),
    critique,
    invalid,
    humanNotes: row.human_notes == null ? null : text(row.human_notes, 8000),
    humanRating: row.human_rating == null ? null : int(row.human_rating),
    inputTokens: row.input_tokens == null ? null : int(row.input_tokens),
    outputTokens: row.output_tokens == null ? null : int(row.output_tokens),
    createdAt: text(row.created_at, 40),
    updatedAt: text(row.updated_at, 40),
  };
}

export function lessonDto(db: ReviewDb, row: Record<string, unknown>) {
  let scope: Record<string, unknown> = {};
  try {
    scope = plainScope(JSON.parse(String(row.scope_json ?? '{}')));
  } catch {
    scope = {};
  }
  const validation = asWhatIf(row.validation_json);
  const holdout = validation?.holdout;
  const validatable = Boolean(holdout && holdout.affected >= 20 && holdout.decided >= 10 && holdout.helped === true);
  let evidenceCount = 0;
  try {
    const evidence = JSON.parse(String(row.evidence_json ?? '[]')) as unknown[];
    evidenceCount = Array.isArray(evidence) ? evidence.length : 0;
  } catch {
    evidenceCount = 0;
  }
  return {
    lessonId: String(row.lesson_id),
    title: text(row.title, 160),
    body: text(row.body, 4000),
    category: String(row.category),
    targetArea: String(row.target_area),
    status: String(row.status),
    scope,
    evidenceCount,
    validation,
    appliedRef: row.applied_ref == null ? null : text(row.applied_ref, 200),
    origin: row.origin === 'deterministic' || row.origin === 'critique' ? row.origin : ('human' as const),
    createdAt: text(row.created_at, 40),
    updatedAt: text(row.updated_at, 40),
    runIds: lessonLinks(db, String(row.lesson_id))
      .filter((id) => isRunId(id))
      .slice(0, 20),
    validatable,
    validateReason: validatable ? null : 'Needs a what-if on at least 20 legs and a holdout that still helps.',
  };
}

export function asWhatIf(raw: unknown): WhatIfDto | null {
  let value = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }
  if (!Value.Check(WhatIfDtoSchema, value)) return null;
  return value;
}

export function runWhatIf(
  db: ReviewDb,
  rule: WhatIfRule,
  holdoutDate: string | null,
  from: string | null,
  to: string | null,
): WhatIfDto {
  const legs = whatIfLegs(db, from, to).map((leg) => ({
    legId: leg.leg_id,
    result: leg.result ?? ('pending' as const),
    action: leg.action,
    american: leg.american_price,
    fairProb: leg.fair_prob,
    impliedProb: leg.implied_prob,
    modelProb: leg.model_prob,
    sport: leg.sport,
    league: leg.league,
    market: leg.market,
    implied: leg.implied_prob,
    confidence: leg.confidence,
    holdPct: leg.hold_pct,
    day: easternDay(leg.kickoff) || null,
  }));
  const grouped = new Map<
    string,
    {
      parlayId: string;
      legIds: string[];
      result: 'win' | 'loss' | 'push' | 'void' | 'pending';
      legCount: number;
    }
  >();
  for (const row of whatIfParlays(db)) {
    const current = grouped.get(row.parlay_id) ?? {
      parlayId: row.parlay_id,
      legIds: [],
      result: resultName(row.result),
      legCount: row.leg_count,
    };
    if (row.leg_id) current.legIds.push(row.leg_id);
    grouped.set(row.parlay_id, current);
  }
  const result = whatIf(legs, [...grouped.values()], rule, holdoutDate);
  return {
    before: side(result.before),
    after: side(result.after),
    nAffected: result.nAffected,
    parlaysBefore: result.parlaysBefore,
    parlaysAfter: result.parlaysAfter,
    holdout: result.holdout
      ? {
          before: side(result.holdout.before),
          after: side(result.holdout.after),
          helped: result.holdout.helped,
          affected: result.holdout.affected,
          decided: result.holdout.decided,
        }
      : null,
  };
}

export function side(value: {
  hitRate: number | null;
  netUnits: number;
  roi: number | null;
  brierModel: number | null;
  wins: number;
  losses: number;
}) {
  return {
    hitRate: value.hitRate,
    netUnits: value.netUnits,
    roi: value.roi,
    brierModel: value.brierModel,
    wins: value.wins,
    losses: value.losses,
  };
}

export function ruleFromScope(scope: Record<string, unknown>): WhatIfRule {
  if (typeof scope.minConfidence === 'number') return { type: 'min-confidence', min: scope.minConfidence };
  if (typeof scope.maxLegs === 'number') return { type: 'max-legs', max: scope.maxLegs };
  return {
    type: 'exclude-slice',
    sport: typeof scope.sport === 'string' ? scope.sport : undefined,
    league: typeof scope.league === 'string' ? scope.league : undefined,
    market: typeof scope.market === 'string' ? scope.market : undefined,
    impliedMin: typeof scope.impliedMin === 'number' ? scope.impliedMin : undefined,
    impliedMax: typeof scope.impliedMax === 'number' ? scope.impliedMax : undefined,
  };
}

export function ruleOk(rule: WhatIfRule) {
  if (rule.type === 'min-confidence') return typeof rule.min === 'number' && rule.min >= 0 && rule.min <= 1;
  if (rule.type === 'max-legs') return Number.isInteger(rule.max) && rule.max >= 1 && rule.max <= 6;
  if (rule.type === 'exclude-high-vig')
    return typeof rule.holdMin === 'number' && rule.holdMin >= 0 && rule.holdMin <= 1;
  if (rule.type === 'require-fresh-price')
    return typeof rule.maxAgeHours === 'number' && rule.maxAgeHours >= 0 && rule.maxAgeHours <= 168;
  if (rule.type === 'exclude-slice') {
    return (
      (rule.impliedMin == null || typeof rule.impliedMin === 'number') &&
      (rule.impliedMax == null || typeof rule.impliedMax === 'number')
    );
  }
  return false;
}

export function plainScope(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, string | number | boolean | null> = {};
  for (const [key, item] of Object.entries(value).slice(0, 12)) {
    if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean' || item == null)
      out[key.slice(0, 40)] = item;
  }
  return out;
}

export function parseTags(raw: string | undefined): DiagnosticTag[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as DiagnosticTag[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function gatesOf(raw: unknown) {
  let parsed: {
    risk?: number | null;
    policyVersion?: string | null;
    favoriteMin?: number;
    rerankMin?: number;
    topK?: number;
    verifyMin?: number;
    ticketSizes?: number[];
    maxTickets?: number;
    propMinSampleGames?: number;
  } = {};
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw) as typeof parsed;
    } catch {
      parsed = {};
    }
  }
  return {
    risk: typeof parsed.risk === 'number' && Number.isFinite(parsed.risk) ? parsed.risk : null,
    policyVersion: typeof parsed.policyVersion === 'string' ? parsed.policyVersion : null,
    favoriteMin:
      typeof parsed.favoriteMin === 'number' && Number.isFinite(parsed.favoriteMin)
        ? parsed.favoriteMin
        : LEGACY_POLICY.minImplied,
    rerankMin:
      typeof parsed.rerankMin === 'number' && Number.isFinite(parsed.rerankMin)
        ? parsed.rerankMin
        : LEGACY_POLICY.rerankMin,
    topK: typeof parsed.topK === 'number' && Number.isFinite(parsed.topK) ? parsed.topK : LEGACY_POLICY.rerankTopK,
    verifyMin:
      typeof parsed.verifyMin === 'number' && Number.isFinite(parsed.verifyMin)
        ? parsed.verifyMin
        : LEGACY_POLICY.verifyMin,
    ticketSizes: Array.isArray(parsed.ticketSizes) ? parsed.ticketSizes : LEGACY_POLICY.ticketSizes,
    maxTickets:
      typeof parsed.maxTickets === 'number' && Number.isFinite(parsed.maxTickets)
        ? parsed.maxTickets
        : LEGACY_POLICY.maxTickets,
    propMinSampleGames:
      typeof parsed.propMinSampleGames === 'number' && Number.isFinite(parsed.propMinSampleGames)
        ? parsed.propMinSampleGames
        : LEGACY_POLICY.propMinSampleGames,
  };
}

export function riskLevelOrNull(value: unknown) {
  if (value == null) return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= 100 ? n : null;
}

export function gradeState(value: unknown) {
  const textValue = String(value ?? '');
  if (textValue === 'graded' || textValue === 'partial' || textValue === 'not-gradeable' || textValue === 'ungraded')
    return textValue;
  return 'ungraded' as const;
}

export function resultName(value: unknown): 'win' | 'loss' | 'push' | 'void' | 'pending' {
  const textValue = String(value ?? '');
  if (textValue === 'win' || textValue === 'loss' || textValue === 'push' || textValue === 'void') return textValue;
  return 'pending';
}

export function legError(
  reply: Reply,
  requestId: string,
  error: unknown,
  apiError: (code: string, message: string, requestId: string) => ApiError,
) {
  const message = error instanceof Error ? error.message : '';
  if (message === 'LEG_NOT_FOUND')
    return reply.code(404).send(apiError('LEG_NOT_FOUND', 'That leg is not in the review index.', requestId));
  if (message === 'A note is required.' || message.includes('note'))
    return reply.code(400).send(apiError('NOTE_REQUIRED', 'A note of 1 to 400 characters is required.', requestId));
  return reply.code(400).send(apiError('INVALID_OPTIONS', 'That result could not be saved.', requestId));
}

export function lessonError(
  reply: Reply,
  requestId: string,
  error: unknown,
  apiError: (code: string, message: string, requestId: string) => ApiError,
) {
  const message = error instanceof Error ? error.message : '';
  if (message === 'LESSON_NOT_FOUND')
    return reply.code(404).send(apiError('NOT_FOUND', 'That lesson was not found.', requestId));
  if (message === 'LESSON_BAD_TRANSITION')
    return reply
      .code(400)
      .send(apiError('LESSON_BAD_TRANSITION', 'That lesson status change is not allowed.', requestId));
  if (message === 'LESSON_NOT_VALIDATABLE') {
    return reply
      .code(400)
      .send(
        apiError(
          'LESSON_NOT_VALIDATABLE',
          'Needs a what-if on at least 20 holdout legs and a holdout that still helps.',
          requestId,
        ),
      );
  }
  if (message.includes('applied_ref'))
    return reply.code(400).send(apiError('INVALID_OPTIONS', 'Marking a lesson applied needs a reference.', requestId));
  if (message.includes('validation_json'))
    return reply
      .code(400)
      .send(
        apiError(
          'LESSON_NOT_VALIDATABLE',
          'Needs a what-if on at least 20 holdout legs and a holdout that still helps.',
          requestId,
        ),
      );
  return reply.code(400).send(apiError('INVALID_OPTIONS', 'That lesson could not be saved.', requestId));
}

export function fetchUntil() {
  return new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
}

export function neighborDays(kickoff: string) {
  const day = easternDay(kickoff);
  if (!day) return [];
  const [year, month, date] = day.split('-').map(Number);
  return [-1, 0, 1].map((shift) => {
    const next = new Date(Date.UTC(year!, (month ?? 1) - 1, (date ?? 1) + shift));
    return next.toISOString().slice(0, 10).replaceAll('-', '');
  });
}

export function int(value: unknown) {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

export function num(value: unknown) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function text(value: unknown, max: number) {
  return String(value ?? '').slice(0, max);
}

export function dayOrNull(value: unknown) {
  const day = String(value ?? '');
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}
