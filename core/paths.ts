import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { envValue } from './env.js';

export type DataPaths = {
  root: string;
  runs: string;
  lastRun: string;
  snapshots: string;
  oddsCache: string;
  espnCache: string;
  jobs: string;
  events: string;
  idempotency: string;
  history: string;
  catalog: string;
  review: string;
  reviewDb: string;
  reviewBackups: string;
};

function packageRoot(start: string) {
  let dir = resolve(start);
  for (let hop = 0; hop < 8; hop += 1) {
    const file = join(dir, 'package.json');
    if (existsSync(file)) {
      try {
        const body = JSON.parse(readFileSync(file, 'utf8')) as { name?: string };
        if (body.name === 'parlays') return dir;
      } catch {
        // Keep walking. A broken package.json is not the data root.
      }
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return resolve(start);
}

/** Repository root, or PARLAY_DATA_ROOT when a run asks for another directory. */
export function defaultDataRoot() {
  const configured = envValue('PARLAY_DATA_ROOT');
  if (configured) return resolve(configured);
  return packageRoot(process.cwd());
}

export function resolveDataPaths(root = defaultDataRoot()): DataPaths {
  const runs = join(root, 'runs');
  const web = join(runs, 'web');
  const review = join(runs, 'review');
  const configured = envValue('PARLAY_REVIEW_DB');
  const reviewDb = configured && configured !== '0' ? configured : join(review, 'parlay-review.sqlite');
  return {
    root,
    runs,
    lastRun: join(runs, 'last-run.json'),
    snapshots: join(root, 'snapshots'),
    oddsCache: envValue('ODDS_CACHE_DIR') || join(root, 'odds-cache'),
    espnCache: envValue('ESPN_CACHE_DIR') || join(root, 'espn-cache'),
    jobs: join(web, 'jobs'),
    events: join(web, 'events'),
    idempotency: join(web, 'idempotency'),
    history: join(runs, 'history'),
    catalog: join(web, 'catalog.json'),
    review,
    reviewDb,
    reviewBackups: join(review, 'backups'),
  };
}
