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

export function registerReviewLessonsRoutes(app: FastifyInstance, ctx: ReviewContext) {
  const { options } = ctx;
  app.get('/api/v1/review/lessons', async (request, reply) => {
    const db = ctx.dbOr503(reply as Reply, request.id);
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
    if (!ctx.options.requireMutation(request, reply)) return;
    const db = ctx.dbOr503(reply as Reply, request.id);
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
        .send(
          ctx.options.apiError('INVALID_OPTIONS', 'A lesson needs a title, body, category, and target.', request.id),
        );
    }
    if (body.runId && !isRunId(body.runId))
      return reply.code(400).send(ctx.options.apiError('INVALID_OPTIONS', 'That run id is not valid.', request.id));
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
    if (!row) return reply.code(500).send(ctx.options.apiError('INTERNAL', 'The lesson was not stored.', request.id));
    return seal(LessonSchema, lessonDto(db, row), 'lesson');
  });

  app.patch('/api/v1/review/lessons/:id', { schema: { body: LessonPatchSchema } }, async (request, reply) => {
    const session = ctx.options.requireMutation(request, reply);
    if (!session) return;
    const db = ctx.dbOr503(reply as Reply, request.id);
    if (!db) return;
    const { id } = request.params as { id: string };
    if (!LESSON_ID.test(id) || !getLesson(db, id))
      return reply.code(404).send(ctx.options.apiError('NOT_FOUND', 'That lesson was not found.', request.id));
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
      return lessonError(reply as Reply, request.id, error, ctx.options.apiError);
    }
    const row = getLesson(db, id);
    if (!row) return reply.code(404).send(ctx.options.apiError('NOT_FOUND', 'That lesson was not found.', request.id));
    return seal(LessonSchema, lessonDto(db, row), 'lesson');
  });

  app.post('/api/v1/review/whatif', { schema: { body: WhatIfBodySchema } }, async (request, reply) => {
    if (!ctx.options.requireMutation(request, reply)) return;
    const db = ctx.dbOr503(reply as Reply, request.id);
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
        .send(ctx.options.apiError('INVALID_OPTIONS', 'That what-if rule is not supported.', request.id));
    if (body.holdoutDate != null && !HOLDOUT_DAY.test(body.holdoutDate)) {
      return reply
        .code(400)
        .send(ctx.options.apiError('INVALID_OPTIONS', 'holdoutDate must be YYYY-MM-DD.', request.id));
    }
    return seal(
      WhatIfDtoSchema,
      runWhatIf(db, body.rule, body.holdoutDate ?? null, body.from ?? null, body.to ?? null),
      'what-if',
    );
  });

  app.post('/api/v1/review/lessons/:id/validate', { schema: { body: ValidateBodySchema } }, async (request, reply) => {
    const session = ctx.options.requireMutation(request, reply);
    if (!session) return;
    const db = ctx.dbOr503(reply as Reply, request.id);
    if (!db) return;
    const { id } = request.params as { id: string };
    const lesson = LESSON_ID.test(id) ? getLesson(db, id) : undefined;
    if (!lesson)
      return reply.code(404).send(ctx.options.apiError('NOT_FOUND', 'That lesson was not found.', request.id));
    const body = request.body as { holdoutDate?: string };
    if (body.holdoutDate != null && !HOLDOUT_DAY.test(body.holdoutDate)) {
      return reply
        .code(400)
        .send(ctx.options.apiError('INVALID_OPTIONS', 'holdoutDate must be YYYY-MM-DD.', request.id));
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
            ctx.options.apiError(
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
      return reply.code(400).send(ctx.options.apiError('LESSON_NOT_VALIDATABLE', reason, request.id));
    }
    const row = getLesson(db, id);
    if (!row) return reply.code(404).send(ctx.options.apiError('NOT_FOUND', 'That lesson was not found.', request.id));
    return seal(LessonSchema, lessonDto(db, row), 'lesson');
  });

  app.get('/api/v1/review/playbook', async (request, reply) => {
    const db = ctx.dbOr503(reply as Reply, request.id);
    if (!db) return;
    return seal(PlaybookSchema, { lessons: listLessons(db, null, null).map((row) => lessonDto(db, row)) }, 'playbook');
  });

  app.post(
    '/api/v1/review/import',
    { schema: { body: Type.Object({}, { additionalProperties: false }) } },
    async (request, reply) => {
      if (!ctx.options.requireMutation(request, reply)) return;
      const db = ctx.dbOr503(reply as Reply, request.id);
      if (!db) return;
      const report = await importAll(ctx.options.paths, db);
      return seal(ImportReportSchema, report, 'import');
    },
  );

  app.get('/api/v1/review/export.csv', async (request, reply) => {
    const db = ctx.dbOr503(reply as Reply, request.id);
    if (!db) return;
    const body = exportLegCsv(db);
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="review.csv"')
      .send(body);
  });
}
