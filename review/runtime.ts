import type { DataPaths } from '../core/paths.js';
import { scrubError } from '../scripts/scrub.js';
import { backupDb } from './backup.js';
import { ingestAfterSnapshot } from './ingest.js';
import { openReview } from './import.js';
import { startOutcomeAutoFetch } from './service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Import on a timer-free first pass, then keep a local backup and grade finished games. */
export function startReviewRuntime(paths: DataPaths, activeRun: () => boolean = () => false) {
  void ingestAfterSnapshot(paths);
  void backupQuiet(paths);
  const timer = setInterval(() => { void backupQuiet(paths); }, DAY_MS);
  timer.unref();
  const stopFetch = startOutcomeAutoFetch({ paths, activeRun });
  return () => {
    clearInterval(timer);
    stopFetch();
  };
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
