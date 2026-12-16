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
import {
  asWhatIf,
  CATEGORIES,
  createReviewContext,
  critiqueDto,
  DayField,
  dayOrNull,
  FetchPendingSchema,
  fetchUntil,
  gatesOf,
  gradeState,
  int,
  LEG_ID,
  LESSON_ID,
  LessonBodySchema,
  LessonPatchSchema,
  layerA,
  legDto,
  legError,
  lessonDto,
  lessonError,
  MatchBodySchema,
  NotesBodySchema,
  neighborDays,
  num,
  OutcomeBodySchema,
  outcomeDto,
  PM_ID,
  PostmortemBodySchema,
  PostmortemPatchSchema,
  parlayDto,
  parseTags,
  plainScope,
  provider,
  RESULTS,
  type Reply,
  type ReviewContext,
  type ReviewRoutesOptions,
  resultName,
  riskLevelOrNull,
  ruleFromScope,
  ruleOk,
  runWhatIf,
  scrubFetch,
  side,
  TARGETS,
  text,
  ValidateBodySchema,
  WhatIfBodySchema,
} from './review-shared.js';

export function registerReviewLegsRoutes(app: FastifyInstance, ctx: ReviewContext) {
  const { options } = ctx;
  app.post(
    '/api/v1/review/runs/:runId/fetch-outcomes',
    { schema: { body: Type.Object({}, { additionalProperties: false }) } },
    async (request, reply) => {
      const session = ctx.options.requireMutation(request, reply);
      if (!session) return;
      const db = ctx.dbOr503(reply as Reply, request.id);
      if (!db) return;
      const { runId } = request.params as { runId: string };
      if (!isRunId(runId) || !runExists(db, runId))
        return reply.code(404).send(ctx.options.apiError('RUN_NOT_FOUND', 'No saved run uses that id.', request.id));
      if (ctx.options.activeRunId()) {
        return reply.code(409).send(ctx.options.apiError('RUN_BUSY', 'A slate is already running.', request.id));
      }
      if (!ctx.allowFetch(session.id, runId)) {
        return reply
          .code(429)
          .send(
            ctx.options.apiError('RATE_LIMITED', 'Wait a minute before fetching this run again.', request.id, true),
          );
      }
      const result = await fetchOutcomes(db, provider(ctx.options.engine), {
        runId,
        until: fetchUntil(),
        manual: true,
      });
      return seal(FetchOutcomesResultSchema, scrubFetch(result), 'fetch-outcomes');
    },
  );

  app.post('/api/v1/review/fetch-pending', { schema: { body: FetchPendingSchema } }, async (request, reply) => {
    const session = ctx.options.requireMutation(request, reply);
    if (!session) return;
    const db = ctx.dbOr503(reply as Reply, request.id);
    if (!db) return;
    const body = request.body as { sinceDays?: number };
    const sinceDays = body.sinceDays ?? 7;
    if (!Number.isInteger(sinceDays) || sinceDays < 1 || sinceDays > 14) {
      return reply
        .code(400)
        .send(ctx.options.apiError('INVALID_OPTIONS', 'sinceDays must be an integer from 1 to 14.', request.id));
    }
    if (ctx.options.activeRunId()) {
      return reply.code(409).send(ctx.options.apiError('RUN_BUSY', 'A slate is already running.', request.id));
    }
    if (!ctx.allowFetch(session.id, null)) {
      return reply
        .code(429)
        .send(
          ctx.options.apiError(
            'RATE_LIMITED',
            'Too many outcome fetches. Wait a minute and try again.',
            request.id,
            true,
          ),
        );
    }
    const since = new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000).toISOString();
    const result = await fetchOutcomes(db, provider(ctx.options.engine), {
      since,
      until: fetchUntil(),
      manual: true,
    });
    return seal(FetchOutcomesResultSchema, scrubFetch(result), 'fetch-pending');
  });

  app.put('/api/v1/review/legs/:legId/outcome', { schema: { body: OutcomeBodySchema } }, async (request, reply) => {
    const session = ctx.options.requireMutation(request, reply);
    if (!session) return;
    const db = ctx.dbOr503(reply as Reply, request.id);
    if (!db) return;
    const { legId } = request.params as { legId: string };
    if (!LEG_ID.test(legId))
      return reply
        .code(404)
        .send(ctx.options.apiError('LEG_NOT_FOUND', 'That leg is not in the review index.', request.id));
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
        .send(ctx.options.apiError('NOTE_REQUIRED', 'A note of 1 to 400 characters is required.', request.id));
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
      return legError(reply as Reply, request.id, error, ctx.options.apiError);
    }
    return seal(LegOutcomeSchema, outcomeDto(db, legId), 'leg-outcome');
  });

  app.delete(
    '/api/v1/review/legs/:legId/outcome',
    { schema: { body: Type.Object({}, { additionalProperties: false }) } },
    async (request, reply) => {
      const session = ctx.options.requireMutation(request, reply);
      if (!session) return;
      const db = ctx.dbOr503(reply as Reply, request.id);
      if (!db) return;
      const { legId } = request.params as { legId: string };
      if (!LEG_ID.test(legId))
        return reply
          .code(404)
          .send(ctx.options.apiError('LEG_NOT_FOUND', 'That leg is not in the review index.', request.id));
      try {
        clearOverride(db, legId, session.email ?? 'local');
      } catch (error) {
        return legError(reply as Reply, request.id, error, ctx.options.apiError);
      }
      return seal(LegOutcomeSchema, outcomeDto(db, legId), 'leg-outcome');
    },
  );

  app.get('/api/v1/review/legs/:legId/candidates', async (request, reply) => {
    const db = ctx.dbOr503(reply as Reply, request.id);
    if (!db) return;
    const { legId } = request.params as { legId: string };
    if (!LEG_ID.test(legId))
      return reply
        .code(404)
        .send(ctx.options.apiError('LEG_NOT_FOUND', 'That leg is not in the review index.', request.id));
    const leg = db.get<{ odds_key: string | null; kickoff: string }>(
      'SELECT odds_key, kickoff FROM predicted_legs WHERE leg_id = ? AND removed_at IS NULL',
      [legId],
    );
    if (!leg)
      return reply
        .code(404)
        .send(ctx.options.apiError('LEG_NOT_FOUND', 'That leg is not in the review index.', request.id));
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
    const session = ctx.options.requireMutation(request, reply);
    if (!session) return;
    const db = ctx.dbOr503(reply as Reply, request.id);
    if (!db) return;
    const { legId } = request.params as { legId: string };
    const body = request.body as { espnEventId?: string };
    if (!LEG_ID.test(legId))
      return reply
        .code(404)
        .send(ctx.options.apiError('LEG_NOT_FOUND', 'That leg is not in the review index.', request.id));
    if (!body.espnEventId || !/^\d{1,20}$/.test(body.espnEventId)) {
      return reply
        .code(400)
        .send(ctx.options.apiError('INVALID_OPTIONS', 'espnEventId must be the ESPN event id.', request.id));
    }
    try {
      manualMatch(db, legId, body.espnEventId, session.email ?? 'local');
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message === 'EVENT_NOT_FOUND')
        return reply
          .code(404)
          .send(ctx.options.apiError('NOT_FOUND', 'That ESPN event is not in the local cache.', request.id));
      return legError(reply as Reply, request.id, error, ctx.options.apiError);
    }
    return seal(LegOutcomeSchema, outcomeDto(db, legId), 'leg-outcome');
  });

  app.post(
    '/api/v1/review/runs/:runId/postmortem',
    { schema: { body: PostmortemBodySchema } },
    async (request, reply) => {
      if (!ctx.options.requireMutation(request, reply)) return;
      const db = ctx.dbOr503(reply as Reply, request.id);
      if (!db) return;
      const { runId } = request.params as { runId: string };
      const body = request.body as { provider?: string };
      if (!isRunId(runId) || !runExists(db, runId))
        return reply.code(404).send(ctx.options.apiError('RUN_NOT_FOUND', 'No saved run uses that id.', request.id));
      if (body.provider !== 'template') {
        const message =
          body.provider === 'tail-jev'
            ? 'Tail-Jev critique is not configured. AUTOJEV_URL and AUTOJEV_API_KEY do not enable it; Autojev does not return free JSON.'
            : 'Jev critique is not configured. TYPESAFE_API_KEY does not enable it; jev-recipes has no structured JSON API.';
        return reply.code(400).send(ctx.options.apiError('PROVIDER_NOT_CONFIGURED', message, request.id));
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
        return reply.code(500).send(ctx.options.apiError('INTERNAL', 'The critique was not stored.', request.id));
      return seal(PostmortemDtoSchema, critiqueDto(runId, latest), 'postmortem');
    },
  );

  app.patch('/api/v1/review/postmortems/:id', { schema: { body: PostmortemPatchSchema } }, async (request, reply) => {
    if (!ctx.options.requireMutation(request, reply)) return;
    const db = ctx.dbOr503(reply as Reply, request.id);
    if (!db) return;
    const { id } = request.params as { id: string };
    if (!PM_ID.test(id))
      return reply.code(404).send(ctx.options.apiError('NOT_FOUND', 'That post-mortem was not found.', request.id));
    const body = request.body as { humanNotes?: string | null; humanRating?: number | null };
    const row = db.get<{ run_id: string }>('SELECT run_id FROM run_postmortems WHERE postmortem_id = ?', [id]);
    if (!row)
      return reply.code(404).send(ctx.options.apiError('NOT_FOUND', 'That post-mortem was not found.', request.id));
    if (body.humanNotes != null && (typeof body.humanNotes !== 'string' || body.humanNotes.length > 8000)) {
      return reply
        .code(400)
        .send(ctx.options.apiError('INVALID_OPTIONS', 'Notes must be 8000 characters or fewer.', request.id));
    }
    if (
      body.humanRating != null &&
      (!Number.isInteger(body.humanRating) || body.humanRating < 1 || body.humanRating > 5)
    ) {
      return reply
        .code(400)
        .send(ctx.options.apiError('INVALID_OPTIONS', 'Rating must be an integer from 1 to 5.', request.id));
    }
    db.run(
      `UPDATE run_postmortems
       SET human_notes = COALESCE(?, human_notes), human_rating = COALESCE(?, human_rating), updated_at = ?
       WHERE postmortem_id = ?`,
      [body.humanNotes ?? null, body.humanRating ?? null, new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'), id],
    );
    const saved = loadCritiques(db, row.run_id).find((item) => item.postmortem_id === id);
    if (!saved)
      return reply.code(404).send(ctx.options.apiError('NOT_FOUND', 'That post-mortem was not found.', request.id));
    return seal(PostmortemDtoSchema, critiqueDto(row.run_id, saved), 'postmortem');
  });
}
