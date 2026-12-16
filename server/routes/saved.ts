import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import type { Dirent } from 'node:fs';
import { access, lstat, readdir, readFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { promisify } from 'node:util';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import { envIs, envSnapshot, envValue, setEnv } from '../../core/env.js';
import { type DataPaths, resolveDataPaths } from '../../core/paths.js';
import { assertRiskAllowed, defaultRisk, riskCeiling } from '../../core/risk-env.js';
import { normalizeModelName } from '../../decisions/judge.js';
import { playwrightState } from '../../intelligence/browser-resolver.js';
import { listSavedOdds } from '../../odds/cache.js';
import type { ReviewDb } from '../../review/db.js';
import {
  AcceptedRunSchema,
  type ApiError,
  ApiErrorSchema,
  CapabilitiesSchema,
  CompareSchema,
  HealthSchema,
  type ProgressDto,
  RunListSchema,
  type RunRequest,
  RunRequestSchema,
  RunSummarySchema,
  SavedOddsSchema,
  SlateSchema,
} from '../../shared/contracts.js';
import { isCalendarDay } from '../../shared/time.js';
import { SPORTS } from '../../sports/index.js';
import { registerAnalyticsRoutes } from '../analytics-routes.js';
import {
  type AuthSession,
  readSession,
  registerAuth,
  SESSION_CAP,
  SESSION_MAX_AGE_MS,
  sameToken,
  sessionCookieName,
  type VerifyIdToken,
} from '../auth.js';
import { type CatalogEntry, compareEntries, listCatalog, pageRuns, slateFor } from '../catalog.js';
import {
  type CognitoConfig,
  cognitoDomainError,
  cognitoFields,
  isLoopbackHost,
  isNodeTest,
  parseAccountEmails,
  redirectUriError,
} from '../exposure.js';
import { registerParlayRoutes } from '../intelligence-routes.js';
import { CLOCK_SKEW_MS, type JobRecord, JobSupervisor, SUBMISSION_TTL_MS } from '../jobs.js';
import { registerReviewRoutes } from '../review-routes.js';
import { seal } from '../seal.js';

import { SOURCE_LABELS } from './runs.js';

export function registerSavedRoutes(
  app: FastifyInstance,
  deps: {
    paths: DataPaths;
    entryById: (id: string) => Promise<CatalogEntry | undefined>;
    apiError: (
      code: string,
      message: string,
      requestId: string,
      retryable?: boolean,
      runId?: string | null,
    ) => ApiError;
  },
) {
  const { paths, entryById, apiError } = deps;
  app.get('/api/v1/saved-odds', async () => {
    const days = await listSavedOdds();
    return seal(
      SavedOddsSchema,
      {
        days: days.map((day) => ({
          day: day.day,
          source: day.source,
          sourceLabel: SOURCE_LABELS[day.source] ?? day.source,
          slates: day.slates.map((slate) => ({
            sport: slate.sport,
            games: slate.games,
            from: slate.from || null,
            to: slate.to || null,
          })),
          props: day.props,
          f1Note: 'Formula 1 prices stay on FanDuel, including when this day was saved from another source.',
        })),
      },
      'saved-odds',
    );
  });

  app.get('/api/v1/compare', async (request, reply) => {
    const query = request.query as { left?: string; right?: string; zone?: string };
    if (!query.left || !query.right)
      return reply.code(400).send(apiError('INVALID_OPTIONS', 'Compare needs left and right run ids.', request.id));
    const [left, right] = await Promise.all([entryById(query.left), entryById(query.right)]);
    if (!left || !right)
      return reply.code(404).send(apiError('RUN_NOT_FOUND', 'One of those saved runs was not found.', request.id));
    if (left.invalid || right.invalid)
      return reply
        .code(422)
        .send(apiError('SAVED_DATA_INVALID', 'One of those saved files could not be read.', request.id));
    const compared = await compareEntries(paths, left, right, query.zone === 'local' ? 'local' : 'et');
    if ('error' in compared) return reply.code(422).send(apiError('SAVED_DATA_INVALID', compared.error, request.id));
    return seal(CompareSchema, compared, 'compare');
  });
}
