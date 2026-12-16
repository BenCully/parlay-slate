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

export function registerReviewRunsRoutes(app: FastifyInstance, ctx: ReviewContext) {
  const { options } = ctx;
  app.get('/api/v1/review/runs', async (request, reply) => {
    const db = ctx.dbOr503(reply as Reply, request.id);
    if (!db) return;
    const query = request.query as Record<string, string | undefined>;
    const limit = Number(query.limit ?? 20);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      return reply
        .code(400)
        .send(ctx.options.apiError('INVALID_OPTIONS', 'Limit must be an integer from 1 to 50.', request.id));
    }
    if (query.cursor && !isRunId(query.cursor)) {
      return reply
        .code(400)
        .send(ctx.options.apiError('INVALID_OPTIONS', 'That page cursor is not valid.', request.id));
    }
    if (query.cursor && !runExists(db, query.cursor)) {
      return reply
        .code(400)
        .send(ctx.options.apiError('INVALID_OPTIONS', 'That page cursor is not valid.', request.id));
    }
    const grade = query.grade ?? null;
    if (grade && !['all', 'graded', 'partial', 'ungraded', 'not-gradeable'].includes(grade)) {
      return reply.code(400).send(ctx.options.apiError('INVALID_OPTIONS', 'Unknown grade filter.', request.id));
    }
    if (query.tag && !DIAGNOSTIC_TAG_IDS.includes(query.tag as (typeof DIAGNOSTIC_TAG_IDS)[number])) {
      return reply.code(400).send(ctx.options.apiError('INVALID_OPTIONS', 'Unknown diagnostic tag.', request.id));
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
    const db = ctx.dbOr503(reply as Reply, request.id);
    if (!db) return;
    const { runId } = request.params as { runId: string };
    if (!isRunId(runId))
      return reply.code(404).send(ctx.options.apiError('RUN_NOT_FOUND', 'No saved run uses that id.', request.id));
    const run = loadRun(db, runId);
    if (!run)
      return reply.code(404).send(ctx.options.apiError('RUN_NOT_FOUND', 'No saved run uses that id.', request.id));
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
    const db = ctx.dbOr503(reply as Reply, request.id);
    if (!db) return;
    const { runId } = request.params as { runId: string };
    return seal(ReviewExistsSchema, { exists: isRunId(runId) && Boolean(runExists(db, runId)) }, 'review-exists');
  });

  app.get('/api/v1/review/run-ids', async (request, reply) => {
    const db = ctx.dbOr503(reply as Reply, request.id);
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

  app.put('/api/v1/review/runs/:runId/notes', { schema: { body: NotesBodySchema } }, async (request, reply) => {
    const session = ctx.options.requireMutation(request, reply);
    if (!session) return;
    const db = ctx.dbOr503(reply as Reply, request.id);
    if (!db) return;
    const { runId } = request.params as { runId: string };
    const body = request.body as { notes?: string };
    if (!isRunId(runId) || !runExists(db, runId))
      return reply.code(404).send(ctx.options.apiError('RUN_NOT_FOUND', 'No saved run uses that id.', request.id));
    if (typeof body.notes !== 'string' || body.notes.length > 8000) {
      return reply
        .code(400)
        .send(ctx.options.apiError('INVALID_OPTIONS', 'Notes must be 8000 characters or fewer.', request.id));
    }
    return seal(NotesSchema, saveNotes(db, runId, body.notes, session.email ?? 'local'), 'notes');
  });
}
