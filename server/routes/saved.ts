import type { FastifyInstance } from 'fastify';
import type { DataPaths } from '../../core/paths.js';
import { listSavedOdds } from '../../odds/cache.js';
import { type ApiError, CompareSchema, SavedOddsSchema } from '../../shared/contracts.js';
import { type CatalogEntry, compareEntries } from '../catalog.js';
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
