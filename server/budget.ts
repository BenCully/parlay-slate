import type { Dirent } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { DataPaths } from '../core/paths.js';

/** Odds cache, ESPN cache, and saved slips together. A new run stops at this size. */
export const DATA_BUDGET_BYTES = 1024 * 1024 * 1024;

export async function directoryBytes(dir: string, stopAt: number): Promise<number> {
  let total = 0;
  let entries: Dirent[];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) total += await directoryBytes(path, Math.max(0, stopAt - total));
    else if (entry.isFile()) {
      try {
        total += (await lstat(path)).size;
      } catch {
        // A file that disappears during the walk is not counted.
      }
    }
    if (total >= stopAt) return total;
  }
  return total;
}

export async function savedDataBytes(
  paths: Pick<DataPaths, 'oddsCache' | 'espnCache' | 'runs'>,
  stopAt = DATA_BUDGET_BYTES,
) {
  let total = 0;
  for (const dir of [paths.oddsCache, paths.espnCache, join(paths.runs, 'parlay-intelligence')]) {
    total += await directoryBytes(dir, Math.max(0, stopAt - total));
    if (total >= stopAt) return total;
  }
  return total;
}
