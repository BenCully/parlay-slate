import type { DataPaths } from '../core/paths.js';
import { scrubError } from '../scripts/scrub.js';
import { ingestAfterSnapshot } from './ingest.js';
import { openReview } from './import.js';
import { startOutcomeAutoFetch } from './service.js';
import { envIs } from '../core/env.js';

/** Import once, check the database, and grade finished games. Daily backups stay on the CLI. */
export function startReviewRuntime(paths: DataPaths, activeRun: () => boolean = () => false) {
  void ingestAfterSnapshot(paths);
  void checkQuiet(paths);
  return startOutcomeAutoFetch({ paths, activeRun });
}

async function checkQuiet(paths: DataPaths) {
  if (envIs('PARLAY_REVIEW_DB', '0')) return;
  try {
    const db = openReview(paths);
    if (!db) return;
    const checks = db.all<Record<string, string>>('PRAGMA quick_check');
    const messages = checks.map((row) => Object.values(row)[0] ?? '');
    if (messages.length !== 1 || messages[0] !== 'ok') {
      console.error(`Review database check failed: ${messages.join('; ') || 'no result'}`);
    }
  } catch (error) {
    console.error(`Review database check failed: ${scrubError(error, 'Review database check failed.')}`);
  }
}
