import { Type } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import type { FastifyInstance } from 'fastify';
import type { DataPaths } from '../core/paths.js';
import { isNodeTest } from './exposure.js';
import { PostmortemCritiqueSchema, type PostmortemCritique } from '../shared/review-contracts.js';
import {
  FetchOutcomesResultSchema,
  ImportReportSchema,
  LegOutcomeSchema,
  LessonListSchema,
  LessonSchema,
  MatchCandidatesSchema,
  NotesSchema,
  PlaybookSchema,
  PostmortemDtoSchema,
  ReviewExistsSchema,
  ReviewRunIdsSchema,
  ReviewRunListSchema,
  ReviewRunSchema,
  WhatIfDtoSchema,
  type WhatIfDto,
} from '../shared/review-contracts.js';
import type { ApiError } from '../shared/contracts.js';
import type { ReviewDb } from '../review/db.js';
import { createEspnProvider } from '../review/outcomes/espn.js';
import { createFakeProvider } from '../review/outcomes/fake.js';
import { buildPacket } from '../review/postmortem/packet.js';
import { storeCritique, templateCritique } from '../review/postmortem/providers.js';
import { TAG_LABEL } from '../review/repo/analytics.js';
import { LEGACY_POLICY } from '../shared/risk.js';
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
} from '../review/repo/review-read.js';
import { clearOverride, fetchOutcomes, manualMatch, overrideLeg } from '../review/service.js';
import { importAll } from '../review/import.js';
import { createLesson, patchLesson, setLessonStatus } from '../review/lessons.js';
import { easternDay } from '../slate/window.js';
import { holdoutDateAllowed, HOLDOUT_DAY, whatIf, type WhatIfRule } from '../review/whatif.js';
import { seal } from './seal.js';
import { envIs } from '../core/env.js';
import { DIAGNOSTIC_TAG_IDS, type DiagnosticTag } from '../review/diagnostics.js';

type Reply = {
  code: (status: number) => { send: (body: unknown) => unknown };
  header: (name: string, value: string) => unknown;
  send: (body: unknown) => unknown;
};

const LEG_ID = /^leg_[0-9a-f]{24}$/;
const PM_ID = /^pm_[0-9a-f]{16}$/;
const LESSON_ID = /^les_[0-9a-f]{16}$/;
const CATEGORIES = new Set([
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
const TARGETS = new Set([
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
const RESULTS = new Set(['win', 'loss', 'push', 'void']);
const DayField = Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$', maxLength: 10 });
const FetchPendingSchema = Type.Object(
  { sinceDays: Type.Optional(Type.Integer({ minimum: 1, maximum: 14 })) },
  { additionalProperties: false },
);
const OutcomeBodySchema = Type.Object(
  {
    result: Type.Union([Type.Literal('win'), Type.Literal('loss'), Type.Literal('push'), Type.Literal('void')]),
    note: Type.String({ minLength: 1, maxLength: 400 }),
    actualValue: Type.Optional(Type.Union([Type.Number(), Type.Null()])),
    actualText: Type.Optional(Type.Union([Type.String({ maxLength: 200 }), Type.Null()])),
  },
  { additionalProperties: false },
);
const MatchBodySchema = Type.Object(
  { espnEventId: Type.String({ pattern: '^\\d{1,20}$', maxLength: 20 }) },
  { additionalProperties: false },
);
const PostmortemBodySchema = Type.Object(
  {
    provider: Type.Union([Type.Literal('template'), Type.Literal('jev'), Type.Literal('tail-jev')]),
  },
  { additionalProperties: false },
);
const PostmortemPatchSchema = Type.Object(
  {
    humanNotes: Type.Optional(Type.Union([Type.String({ maxLength: 8000 }), Type.Null()])),
    humanRating: Type.Optional(Type.Union([Type.Integer({ minimum: 1, maximum: 5 }), Type.Null()])),
  },
  { additionalProperties: false },
);
const NotesBodySchema = Type.Object({ notes: Type.String({ maxLength: 8000 }) }, { additionalProperties: false });
const LessonBodySchema = Type.Object(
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
const LessonPatchSchema = Type.Object(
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
const WhatIfBodySchema = Type.Object(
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
const ValidateBodySchema = Type.Object(
  {
    holdoutDate: Type.Optional(DayField),
  },
  { additionalProperties: false },
);

export function registerReviewRoutes(
  app: FastifyInstance,
  options: {
    paths: DataPaths;
    db: ReviewDb | null;
    engine: 'real' | 'fake';
    apiError: (
      code: string,
      message: string,
      requestId: string,
      retryable?: boolean,
      runId?: string | null,
    ) => ApiError;
    requireMutation: (request: unknown, reply: unknown) => { id: string; email?: string } | null;
    claimAnalyze: (sessionId: string) => boolean;
    activeRunId: () => string | null;
  },
) {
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

  app.get('/api/v1/review/runs', async (request, reply) => {
    const db = dbOr503(reply as Reply, request.id);
    if (!db) return;
    const query = request.query as Record<string, string | undefined>;
    const limit = Number(query.limit ?? 20);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      return reply
        .code(400)
        .send(options.apiError('INVALID_OPTIONS', 'Limit must be an integer from 1 to 50.', request.id));
    }
    if (query.cursor && !isRunId(query.cursor)) {
      return reply.code(400).send(options.apiError('INVALID_OPTIONS', 'That page cursor is not valid.', request.id));
    }
    if (query.cursor && !runExists(db, query.cursor)) {
      return reply.code(400).send(options.apiError('INVALID_OPTIONS', 'That page cursor is not valid.', request.id));
    }
    const grade = query.grade ?? null;
    if (grade && !['all', 'graded', 'partial', 'ungraded', 'not-gradeable'].includes(grade)) {
      return reply.code(400).send(options.apiError('INVALID_OPTIONS', 'Unknown grade filter.', request.id));
    }
    if (query.tag && !DIAGNOSTIC_TAG_IDS.includes(query.tag as (typeof DIAGNOSTIC_TAG_IDS)[number])) {
      return reply.code(400).send(options.apiError('INVALID_OPTIONS', 'Unknown diagnostic tag.', request.id));
    }
    const rows = listReviewRuns(db, {
      cursor: query.cursor ?? null,
      limit,
      grade,
      sport: query.sport ?? null,
      model: query.model ?? null,
      from: query.from ?? null,
      to: query.to ?? null,
      tag: query.tag ?? null,
    });
    return seal(
      ReviewRunListSchema,
      {
        runs: rows.map((row) => ({
          runId: String(row.run_id),
          savedAt: text(row.saved_at, 40),
          slateDay: dayOrNull(row.slate_day),
          oddsDay: dayOrNull(row.odds_day),
          model: row.model == null ? null : text(row.model, 40),
          oddsSource: row.odds_source == null ? null : text(row.odds_source, 40),
          gradeState: gradeState(row.grade_state),
          provenance: text(row.provenance, 40),
          riskLevel: riskLevelOrNull(row.risk_level),
          policyVersion: row.policy_version == null ? null : text(row.policy_version, 40),
          wins: int(row.wins),
          losses: int(row.losses),
          pushes: int(row.pushes),
          voids: int(row.voids),
          pending: int(row.pending),
          shadowWins: int(row.shadow_wins),
          shadowLosses: int(row.shadow_losses),
          unmatched: int(row.unmatched),
          netUnits: num(row.net_units) ?? 0,
          parlayWins: int(row.parlay_wins),
          parlayLosses: int(row.parlay_losses),
          tagCount: int(row.tag_count),
          criticalTags: int(row.critical_tags),
          sports: String(row.sports ?? '')
            .split(',')
            .map((sport) => sport.trim())
            .filter(Boolean)
            .slice(0, 8),
          topTags: topTags(db, String(row.run_id)).slice(0, 2),
        })),
        nextCursor: rows.length === limit ? String(rows[rows.length - 1]?.run_id ?? '') || null : null,
      },
      'review-runs',
    );
  });

  app.get('/api/v1/review/runs/:runId', async (request, reply) => {
    const db = dbOr503(reply as Reply, request.id);
    if (!db) return;
    const { runId } = request.params as { runId: string };
    if (!isRunId(runId))
      return reply.code(404).send(options.apiError('RUN_NOT_FOUND', 'No saved run uses that id.', request.id));
    const run = loadRun(db, runId);
    if (!run) return reply.code(404).send(options.apiError('RUN_NOT_FOUND', 'No saved run uses that id.', request.id));
    const score = db.get<Record<string, unknown>>(
      `SELECT wins, losses, pushes, voids, pending, net_units, shadow_wins, shadow_losses, parlay_wins, parlay_losses
       FROM v_run_scorecard WHERE run_id = ?`,
      [runId],
    );
    const listed = score ?? {};
    return seal(
      ReviewRunSchema,
      {
        run: {
          runId,
          savedAt: text(run.saved_at, 40),
          slateDay: dayOrNull(run.slate_day),
          oddsDay: dayOrNull(run.odds_day),
          model: run.model == null ? null : text(run.model, 40),
          oddsSource: run.odds_source == null ? null : text(run.odds_source, 40),
          gradeState: gradeState(run.grade_state),
          promptVersions: run.prompt_versions == null ? null : text(run.prompt_versions, 200),
          wins: int(listed.wins),
          losses: int(listed.losses),
          pushes: int(listed.pushes),
          voids: int(listed.voids),
          pending: int(listed.pending),
          shadowWins: int(listed.shadow_wins),
          shadowLosses: int(listed.shadow_losses),
          netUnits: num(listed.net_units) ?? 0,
          parlayWins: int(listed.parlay_wins),
          parlayLosses: int(listed.parlay_losses),
          gates: gatesOf(run.gates_json),
        },
        legs: loadLegs(db, runId).map(legDto),
        parlays: loadParlays(db, runId).map(parlayDto),
        layerA: layerA(loadLayerA(db, runId)),
        critiques: loadCritiques(db, runId).map((row) => critiqueDto(runId, row)),
        notes: text(loadNotes(db, runId)?.notes ?? '', 8000),
        notesUpdatedAt: loadNotes(db, runId)?.updated_at ?? null,
      },
      'review-run',
    );
  });

  app.get('/api/v1/review/runs/:runId/exists', async (request, reply) => {
    const db = dbOr503(reply as Reply, request.id);
    if (!db) return;
    const { runId } = request.params as { runId: string };
    return seal(ReviewExistsSchema, { exists: isRunId(runId) && Boolean(runExists(db, runId)) }, 'review-exists');
  });

  app.get('/api/v1/review/run-ids', async (request, reply) => {
    const db = dbOr503(reply as Reply, request.id);
    if (!db) return;
    return seal(
      ReviewRunIdsSchema,
      {
        runIds: listRunIds(db)
          .filter((id) => isRunId(id))
          .slice(0, 5000),
      },
      'review-ids',
    );
  });

  app.post(
    '/api/v1/review/runs/:runId/fetch-outcomes',
    { schema: { body: Type.Object({}, { additionalProperties: false }) } },
    async (request, reply) => {
      const session = options.requireMutation(request, reply);
      if (!session) return;
      const db = dbOr503(reply as Reply, request.id);
      if (!db) return;
      const { runId } = request.params as { runId: string };
      if (!isRunId(runId) || !runExists(db, runId))
        return reply.code(404).send(options.apiError('RUN_NOT_FOUND', 'No saved run uses that id.', request.id));
      if (options.activeRunId()) {
        return reply.code(409).send(options.apiError('RUN_BUSY', 'A slate is already running.', request.id));
      }
      if (!allowFetch(session.id, runId)) {
        return reply
          .code(429)
          .send(options.apiError('RATE_LIMITED', 'Wait a minute before fetching this run again.', request.id, true));
      }
      const result = await fetchOutcomes(db, provider(options.engine), {
        runId,
        until: fetchUntil(),
        manual: true,
      });
      return seal(FetchOutcomesResultSchema, scrubFetch(result), 'fetch-outcomes');
    },
  );

  app.post('/api/v1/review/fetch-pending', { schema: { body: FetchPendingSchema } }, async (request, reply) => {
    const session = options.requireMutation(request, reply);
    if (!session) return;
    const db = dbOr503(reply as Reply, request.id);
    if (!db) return;
    const body = request.body as { sinceDays?: number };
    const sinceDays = body.sinceDays ?? 7;
    if (!Number.isInteger(sinceDays) || sinceDays < 1 || sinceDays > 14) {
      return reply
        .code(400)
        .send(options.apiError('INVALID_OPTIONS', 'sinceDays must be an integer from 1 to 14.', request.id));
    }
    if (options.activeRunId()) {
      return reply.code(409).send(options.apiError('RUN_BUSY', 'A slate is already running.', request.id));
    }
    if (!allowFetch(session.id, null)) {
      return reply
        .code(429)
        .send(
          options.apiError('RATE_LIMITED', 'Too many outcome fetches. Wait a minute and try again.', request.id, true),
        );
    }
    const since = new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000).toISOString();
    const result = await fetchOutcomes(db, provider(options.engine), {
      since,
      until: fetchUntil(),
      manual: true,
    });
    return seal(FetchOutcomesResultSchema, scrubFetch(result), 'fetch-pending');
  });

  app.put('/api/v1/review/legs/:legId/outcome', { schema: { body: OutcomeBodySchema } }, async (request, reply) => {
    const session = options.requireMutation(request, reply);
    if (!session) return;
    const db = dbOr503(reply as Reply, request.id);
    if (!db) return;
    const { legId } = request.params as { legId: string };
    if (!LEG_ID.test(legId))
      return reply
        .code(404)
        .send(options.apiError('LEG_NOT_FOUND', 'That leg is not in the review index.', request.id));
    const body = request.body as {
      result?: string;
      note?: string;
      actualValue?: number | null;
      actualText?: string | null;
    };
    const note = typeof body.note === 'string' ? body.note.trim() : '';
    if (!body.result || !RESULTS.has(body.result) || note.length < 1 || note.length > 400) {
      return reply
        .code(400)
        .send(options.apiError('NOTE_REQUIRED', 'A note of 1 to 400 characters is required.', request.id));
    }
    try {
      overrideLeg(db, {
        legId,
        result: body.result as 'win' | 'loss' | 'push' | 'void',
        note,
        actualValue: typeof body.actualValue === 'number' ? body.actualValue : null,
        actualText: typeof body.actualText === 'string' ? body.actualText.slice(0, 200) : null,
        actor: session.email ?? 'local',
      });
    } catch (error) {
      return legError(reply as Reply, request.id, error, options.apiError);
    }
    return seal(LegOutcomeSchema, outcomeDto(db, legId), 'leg-outcome');
  });

  app.delete(
    '/api/v1/review/legs/:legId/outcome',
    { schema: { body: Type.Object({}, { additionalProperties: false }) } },
    async (request, reply) => {
      const session = options.requireMutation(request, reply);
      if (!session) return;
      const db = dbOr503(reply as Reply, request.id);
      if (!db) return;
      const { legId } = request.params as { legId: string };
      if (!LEG_ID.test(legId))
        return reply
          .code(404)
          .send(options.apiError('LEG_NOT_FOUND', 'That leg is not in the review index.', request.id));
      try {
        clearOverride(db, legId, session.email ?? 'local');
      } catch (error) {
        return legError(reply as Reply, request.id, error, options.apiError);
      }
      return seal(LegOutcomeSchema, outcomeDto(db, legId), 'leg-outcome');
    },
  );

  app.get('/api/v1/review/legs/:legId/candidates', async (request, reply) => {
    const db = dbOr503(reply as Reply, request.id);
    if (!db) return;
    const { legId } = request.params as { legId: string };
    if (!LEG_ID.test(legId))
      return reply
        .code(404)
        .send(options.apiError('LEG_NOT_FOUND', 'That leg is not in the review index.', request.id));
    const leg = db.get<{ odds_key: string | null; kickoff: string }>(
      'SELECT odds_key, kickoff FROM predicted_legs WHERE leg_id = ? AND removed_at IS NULL',
      [legId],
    );
    if (!leg)
      return reply
        .code(404)
        .send(options.apiError('LEG_NOT_FOUND', 'That leg is not in the review index.', request.id));
    const events = leg.odds_key
      ? neighborDays(leg.kickoff).flatMap((day) => eventsOnDay(db, leg.odds_key ?? '', day))
      : [];
    return seal(
      MatchCandidatesSchema,
      {
        events: events.slice(0, 40).map((event) => ({
          espnEventId: event.espn_event_id,
          label: `${event.away_name ?? 'Away'} at ${event.home_name ?? 'Home'}`.slice(0, 200),
        })),
      },
      'match-candidates',
    );
  });

  app.post('/api/v1/review/legs/:legId/match', { schema: { body: MatchBodySchema } }, async (request, reply) => {
    const session = options.requireMutation(request, reply);
    if (!session) return;
    const db = dbOr503(reply as Reply, request.id);
    if (!db) return;
    const { legId } = request.params as { legId: string };
    const body = request.body as { espnEventId?: string };
    if (!LEG_ID.test(legId))
      return reply
        .code(404)
        .send(options.apiError('LEG_NOT_FOUND', 'That leg is not in the review index.', request.id));
    if (!body.espnEventId || !/^\d{1,20}$/.test(body.espnEventId)) {
      return reply
        .code(400)
        .send(options.apiError('INVALID_OPTIONS', 'espnEventId must be the ESPN event id.', request.id));
    }
    try {
      manualMatch(db, legId, body.espnEventId, session.email ?? 'local');
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message === 'EVENT_NOT_FOUND')
        return reply
          .code(404)
          .send(options.apiError('NOT_FOUND', 'That ESPN event is not in the local cache.', request.id));
      return legError(reply as Reply, request.id, error, options.apiError);
    }
    return seal(LegOutcomeSchema, outcomeDto(db, legId), 'leg-outcome');
  });

  app.post(
    '/api/v1/review/runs/:runId/postmortem',
    { schema: { body: PostmortemBodySchema } },
    async (request, reply) => {
      if (!options.requireMutation(request, reply)) return;
      const db = dbOr503(reply as Reply, request.id);
      if (!db) return;
      const { runId } = request.params as { runId: string };
      const body = request.body as { provider?: string };
      if (!isRunId(runId) || !runExists(db, runId))
        return reply.code(404).send(options.apiError('RUN_NOT_FOUND', 'No saved run uses that id.', request.id));
      if (body.provider !== 'template') {
        const message =
          body.provider === 'tail-jev'
            ? 'Tail-Jev critique is not configured. AUTOJEV_URL and AUTOJEV_API_KEY do not enable it; Autojev does not return free JSON.'
            : 'Jev critique is not configured. TYPESAFE_API_KEY does not enable it; jev-recipes has no structured JSON API.';
        return reply.code(400).send(options.apiError('PROVIDER_NOT_CONFIGURED', message, request.id));
      }
      const tags = parseTags(loadLayerA(db, runId)?.tags_json);
      const legs = loadLegs(db, runId);
      const gates = gatesOf(loadRun(db, runId)?.gates_json);
      const packet = buildPacket({
        model: loadRun(db, runId)?.model == null ? null : String(loadRun(db, runId)?.model),
        gates: {
          rerankMin: gates.rerankMin,
          topK: gates.topK,
          verifyMin: gates.verifyMin,
          favoriteMin: gates.favoriteMin,
        },
        tags,
        legs: legs.map((leg) => ({
          legId: String(leg.leg_id),
          selection: text(leg.selection, 200),
          action: text(leg.action, 40),
          result: text(leg.result ?? 'pending', 20),
          price: num(leg.american_price),
          implied: num(leg.implied_prob),
          fair: num(leg.fair_prob),
          confidence: num(leg.confidence),
          rationale: text(leg.rationale, 600),
          warning: leg.warning == null ? null : text(leg.warning, 200),
        })),
      });
      const known = new Set(legs.map((leg) => String(leg.leg_id)));
      storeCritique(db, runId, 'template', templateCritique(packet), known);
      const latest = loadCritiques(db, runId)[0];
      if (!latest)
        return reply.code(500).send(options.apiError('INTERNAL', 'The critique was not stored.', request.id));
      return seal(PostmortemDtoSchema, critiqueDto(runId, latest), 'postmortem');
    },
  );

  app.patch('/api/v1/review/postmortems/:id', { schema: { body: PostmortemPatchSchema } }, async (request, reply) => {
    if (!options.requireMutation(request, reply)) return;
    const db = dbOr503(reply as Reply, request.id);
    if (!db) return;
    const { id } = request.params as { id: string };
    if (!PM_ID.test(id))
      return reply.code(404).send(options.apiError('NOT_FOUND', 'That post-mortem was not found.', request.id));
    const body = request.body as { humanNotes?: string | null; humanRating?: number | null };
    const row = db.get<{ run_id: string }>('SELECT run_id FROM run_postmortems WHERE postmortem_id = ?', [id]);
    if (!row) return reply.code(404).send(options.apiError('NOT_FOUND', 'That post-mortem was not found.', request.id));
    if (body.humanNotes != null && (typeof body.humanNotes !== 'string' || body.humanNotes.length > 8000)) {
      return reply
        .code(400)
        .send(options.apiError('INVALID_OPTIONS', 'Notes must be 8000 characters or fewer.', request.id));
    }
    if (
      body.humanRating != null &&
      (!Number.isInteger(body.humanRating) || body.humanRating < 1 || body.humanRating > 5)
    ) {
      return reply
        .code(400)
        .send(options.apiError('INVALID_OPTIONS', 'Rating must be an integer from 1 to 5.', request.id));
    }
    db.run(
      `UPDATE run_postmortems
       SET human_notes = COALESCE(?, human_notes), human_rating = COALESCE(?, human_rating), updated_at = ?
       WHERE postmortem_id = ?`,
      [body.humanNotes ?? null, body.humanRating ?? null, new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'), id],
    );
    const saved = loadCritiques(db, row.run_id).find((item) => item.postmortem_id === id);
    if (!saved)
      return reply.code(404).send(options.apiError('NOT_FOUND', 'That post-mortem was not found.', request.id));
    return seal(PostmortemDtoSchema, critiqueDto(row.run_id, saved), 'postmortem');
  });

  app.put('/api/v1/review/runs/:runId/notes', { schema: { body: NotesBodySchema } }, async (request, reply) => {
    const session = options.requireMutation(request, reply);
    if (!session) return;
    const db = dbOr503(reply as Reply, request.id);
    if (!db) return;
    const { runId } = request.params as { runId: string };
    const body = request.body as { notes?: string };
    if (!isRunId(runId) || !runExists(db, runId))
      return reply.code(404).send(options.apiError('RUN_NOT_FOUND', 'No saved run uses that id.', request.id));
    if (typeof body.notes !== 'string' || body.notes.length > 8000) {
      return reply
        .code(400)
        .send(options.apiError('INVALID_OPTIONS', 'Notes must be 8000 characters or fewer.', request.id));
    }
    return seal(NotesSchema, saveNotes(db, runId, body.notes, session.email ?? 'local'), 'notes');
  });

  app.get('/api/v1/review/lessons', async (request, reply) => {
    const db = dbOr503(reply as Reply, request.id);
    if (!db) return;
    const query = request.query as { status?: string; category?: string };
    return seal(
      LessonListSchema,
      {
        lessons: listLessons(db, query.status ?? null, query.category ?? null).map((row) => lessonDto(db, row)),
      },
      'lessons',
    );
  });

  app.post('/api/v1/review/lessons', { schema: { body: LessonBodySchema } }, async (request, reply) => {
    if (!options.requireMutation(request, reply)) return;
    const db = dbOr503(reply as Reply, request.id);
    if (!db) return;
    const body = request.body as {
      title: string;
      body: string;
      category: string;
      targetArea: string;
      origin?: 'human' | 'deterministic' | 'critique';
      scope?: unknown;
      runId?: string;
    };
    if (!CATEGORIES.has(body.category) || !TARGETS.has(body.targetArea)) {
      return reply
        .code(400)
        .send(options.apiError('INVALID_OPTIONS', 'A lesson needs a title, body, category, and target.', request.id));
    }
    if (body.runId && !isRunId(body.runId))
      return reply.code(400).send(options.apiError('INVALID_OPTIONS', 'That run id is not valid.', request.id));
    const id = createLesson(db, {
      title: body.title.slice(0, 160),
      body: body.body.slice(0, 4000),
      category: body.category,
      targetArea: body.targetArea,
      origin: body.origin ?? 'human',
      scope: plainScope(body.scope),
      runId: body.runId ?? null,
    });
    const row = getLesson(db, id);
    if (!row) return reply.code(500).send(options.apiError('INTERNAL', 'The lesson was not stored.', request.id));
    return seal(LessonSchema, lessonDto(db, row), 'lesson');
  });

  app.patch('/api/v1/review/lessons/:id', { schema: { body: LessonPatchSchema } }, async (request, reply) => {
    const session = options.requireMutation(request, reply);
    if (!session) return;
    const db = dbOr503(reply as Reply, request.id);
    if (!db) return;
    const { id } = request.params as { id: string };
    if (!LESSON_ID.test(id) || !getLesson(db, id))
      return reply.code(404).send(options.apiError('NOT_FOUND', 'That lesson was not found.', request.id));
    const body = request.body as {
      status?: 'open' | 'validated' | 'applied' | 'rejected';
      title?: string;
      body?: string;
      appliedRef?: string;
      scope?: unknown;
    };
    try {
      patchLesson(db, id, {
        title: typeof body.title === 'string' ? body.title.slice(0, 160) : undefined,
        body: typeof body.body === 'string' ? body.body.slice(0, 4000) : undefined,
        scope: body.scope == null ? undefined : plainScope(body.scope),
        status: body.status,
        appliedRef: body.appliedRef ?? null,
        actor: session.email ?? 'local',
      });
    } catch (error) {
      return lessonError(reply as Reply, request.id, error, options.apiError);
    }
    const row = getLesson(db, id);
    if (!row) return reply.code(404).send(options.apiError('NOT_FOUND', 'That lesson was not found.', request.id));
    return seal(LessonSchema, lessonDto(db, row), 'lesson');
  });

  app.post('/api/v1/review/whatif', { schema: { body: WhatIfBodySchema } }, async (request, reply) => {
    if (!options.requireMutation(request, reply)) return;
    const db = dbOr503(reply as Reply, request.id);
    if (!db) return;
    const body = request.body as {
      rule: WhatIfRule;
      from?: string;
      to?: string;
      holdoutDate?: string;
    };
    if (!ruleOk(body.rule))
      return reply
        .code(400)
        .send(options.apiError('INVALID_OPTIONS', 'That what-if rule is not supported.', request.id));
    if (body.holdoutDate != null && !HOLDOUT_DAY.test(body.holdoutDate)) {
      return reply.code(400).send(options.apiError('INVALID_OPTIONS', 'holdoutDate must be YYYY-MM-DD.', request.id));
    }
    return seal(
      WhatIfDtoSchema,
      runWhatIf(db, body.rule, body.holdoutDate ?? null, body.from ?? null, body.to ?? null),
      'what-if',
    );
  });

  app.post('/api/v1/review/lessons/:id/validate', { schema: { body: ValidateBodySchema } }, async (request, reply) => {
    const session = options.requireMutation(request, reply);
    if (!session) return;
    const db = dbOr503(reply as Reply, request.id);
    if (!db) return;
    const { id } = request.params as { id: string };
    const lesson = LESSON_ID.test(id) ? getLesson(db, id) : undefined;
    if (!lesson) return reply.code(404).send(options.apiError('NOT_FOUND', 'That lesson was not found.', request.id));
    const body = request.body as { holdoutDate?: string };
    if (body.holdoutDate != null && !HOLDOUT_DAY.test(body.holdoutDate)) {
      return reply.code(400).send(options.apiError('INVALID_OPTIONS', 'holdoutDate must be YYYY-MM-DD.', request.id));
    }
    let scope: Record<string, unknown> = {};
    try {
      scope = JSON.parse(String(lesson.scope_json ?? '{}')) as Record<string, unknown>;
    } catch {
      scope = {};
    }
    const rule = ruleFromScope(scope);
    if (body.holdoutDate) {
      const days = whatIfLegs(db, null, null)
        .filter(
          (leg) => leg.result === 'win' || leg.result === 'loss' || leg.result === 'push' || leg.result === 'void',
        )
        .map((leg) => easternDay(leg.kickoff))
        .filter((day) => HOLDOUT_DAY.test(day))
        .sort();
      const first = days[0];
      const last = days[days.length - 1];
      if (!first || !last || !holdoutDateAllowed(body.holdoutDate, first, last)) {
        return reply
          .code(400)
          .send(
            options.apiError(
              'INVALID_OPTIONS',
              'holdoutDate must fall strictly between the first and last graded day.',
              request.id,
            ),
          );
      }
    }
    const result = runWhatIf(db, rule, body.holdoutDate ?? null, null, null);
    try {
      setLessonStatus(db, id, 'validated', {
        validation: result,
        actor: session.email ?? 'local',
      });
    } catch {
      const affected = result.holdout?.affected ?? 0;
      const reason =
        affected < 20
          ? `Only ${affected} holdout legs would change. At least 20 are required.`
          : 'The holdout did not improve, so this lesson cannot be marked validated.';
      return reply.code(400).send(options.apiError('LESSON_NOT_VALIDATABLE', reason, request.id));
    }
    const row = getLesson(db, id);
    if (!row) return reply.code(404).send(options.apiError('NOT_FOUND', 'That lesson was not found.', request.id));
    return seal(LessonSchema, lessonDto(db, row), 'lesson');
  });

  app.get('/api/v1/review/playbook', async (request, reply) => {
    const db = dbOr503(reply as Reply, request.id);
    if (!db) return;
    return seal(PlaybookSchema, { lessons: listLessons(db, null, null).map((row) => lessonDto(db, row)) }, 'playbook');
  });

  app.post(
    '/api/v1/review/import',
    { schema: { body: Type.Object({}, { additionalProperties: false }) } },
    async (request, reply) => {
      if (!options.requireMutation(request, reply)) return;
      const db = dbOr503(reply as Reply, request.id);
      if (!db) return;
      const report = await importAll(options.paths, db);
      return seal(ImportReportSchema, report, 'import');
    },
  );

  app.get('/api/v1/review/export.csv', async (request, reply) => {
    const db = dbOr503(reply as Reply, request.id);
    if (!db) return;
    const body = exportLegCsv(db);
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="review.csv"')
      .send(body);
  });
}

function provider(engine: 'real' | 'fake') {
  if (engine === 'fake' || isNodeTest() || envIs('PARLAY_ENGINE', 'fake')) return createFakeProvider();
  return createEspnProvider();
}

function scrubFetch(result: {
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

function outcomeDto(db: ReviewDb, legId: string) {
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

function legDto(leg: Record<string, unknown>) {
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

function parlayDto(parlay: Record<string, unknown> & { legs: Record<string, unknown>[] }) {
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

function layerA(row: { postmortem_id: string; version: number; tags_json: string; created_at: string } | undefined) {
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

function critiqueDto(runId: string, row: Record<string, unknown>) {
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

function lessonDto(db: ReviewDb, row: Record<string, unknown>) {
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

function asWhatIf(raw: unknown): WhatIfDto | null {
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

function runWhatIf(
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

function side(value: {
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

function ruleFromScope(scope: Record<string, unknown>): WhatIfRule {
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

function ruleOk(rule: WhatIfRule) {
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

function plainScope(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, string | number | boolean | null> = {};
  for (const [key, item] of Object.entries(value).slice(0, 12)) {
    if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean' || item == null)
      out[key.slice(0, 40)] = item;
  }
  return out;
}

function parseTags(raw: string | undefined): DiagnosticTag[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as DiagnosticTag[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function gatesOf(raw: unknown) {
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

function riskLevelOrNull(value: unknown) {
  if (value == null) return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= 100 ? n : null;
}

function gradeState(value: unknown) {
  const textValue = String(value ?? '');
  if (textValue === 'graded' || textValue === 'partial' || textValue === 'not-gradeable' || textValue === 'ungraded')
    return textValue;
  return 'ungraded' as const;
}

function resultName(value: unknown): 'win' | 'loss' | 'push' | 'void' | 'pending' {
  const textValue = String(value ?? '');
  if (textValue === 'win' || textValue === 'loss' || textValue === 'push' || textValue === 'void') return textValue;
  return 'pending';
}

function legError(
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

function lessonError(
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

function fetchUntil() {
  return new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
}

function neighborDays(kickoff: string) {
  const day = easternDay(kickoff);
  if (!day) return [];
  const [year, month, date] = day.split('-').map(Number);
  return [-1, 0, 1].map((shift) => {
    const next = new Date(Date.UTC(year!, (month ?? 1) - 1, (date ?? 1) + shift));
    return next.toISOString().slice(0, 10).replaceAll('-', '');
  });
}

function int(value: unknown) {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

function num(value: unknown) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function text(value: unknown, max: number) {
  return String(value ?? '').slice(0, max);
}

function dayOrNull(value: unknown) {
  const day = String(value ?? '');
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}
