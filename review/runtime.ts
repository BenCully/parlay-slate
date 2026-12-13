import type { DataPaths } from '../core/paths.js';
import { scrubError } from '../scripts/scrub.js';
import { backupDb } from './backup.js';
import { ingestAfterSnapshot } from './ingest.js';
import { openReview } from './import.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Import on a timer-free first pass, then keep a local backup. Failures stay off the request path. */
export function startReviewRuntime(paths: DataPaths) {
  void ingestAfterSnapshot(paths);
  void backupQuiet(paths);
  const timer = setInterval(() => { void backupQuiet(paths); }, DAY_MS);
  timer.unref();
  return () => clearInterval(timer);
}

async function backupQuiet(paths: DataPaths) {
  if (process.env.PARLAY_REVIEW_DB === '0') return;
  try {
    const db = openReview(paths);
    if (!db) return;
    await backupDb(db, paths, { gzip: true });
  } catch (error) {
    console.error(`Review backup failed: ${scrubError(error, 'Review backup failed.')}`);
  }
}
