import type { DataPaths } from '../core/paths.js';
import { scrubError } from '../scripts/scrub.js';
import { importAll, openReview } from './import.js';
import { envIs } from '../core/env.js';

/** Best-effort index of saved slates. A failure is logged and never thrown. */
export async function ingestAfterSnapshot(paths: DataPaths) {
  if (envIs('PARLAY_REVIEW_DB', '0')) return;
  try {
    const db = openReview(paths);
    if (!db) return;
    await importAll(paths, db);
  } catch (error) {
    console.error(`Review ingest failed: ${scrubError(error, 'Review ingest failed.')}`);
  }
}
