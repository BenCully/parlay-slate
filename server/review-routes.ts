// Review route registration, split by group (Phase 5). Registration order
// matches the pre-split file: runs, then legs/outcomes/postmortems, then
// lessons/whatif/playbook/import/export. One inert exception: the run-notes
// PUT registers at the end of the runs group instead of after postmortems;
// no method+pattern overlaps it, so matching is unchanged.
import type { FastifyInstance } from 'fastify';
import { registerReviewLegsRoutes } from './routes/review-legs.js';
import { registerReviewLessonsRoutes } from './routes/review-lessons.js';
import { registerReviewRunsRoutes } from './routes/review-runs.js';
import { createReviewContext, type ReviewRoutesOptions } from './routes/review-shared.js';

export type { ReviewRoutesOptions } from './routes/review-shared.js';

export function registerReviewRoutes(app: FastifyInstance, options: ReviewRoutesOptions) {
  const ctx = createReviewContext(options);
  registerReviewRunsRoutes(app, ctx);
  registerReviewLegsRoutes(app, ctx);
  registerReviewLessonsRoutes(app, ctx);
}
