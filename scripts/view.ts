import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSavedSlate } from '../shared/legacy.js';
import { type SavedSlate, showSlate } from '../ui/screen.js';
import type { ScreenClose } from '../ui/term.js';
import { isDirectRun } from './entry.js';

const lastRunPath = fileURLToPath(new URL('../runs/last-run.json', import.meta.url));

export function slateFile(name?: string) {
  if (!name) return lastRunPath;
  if (name.endsWith('.json')) return resolve(name);
  return fileURLToPath(new URL(`../snapshots/${name}.json`, import.meta.url));
}

export function missingSlateLines(path: string) {
  return [
    `No saved slate at ${path}.`,
    'npm start writes runs/last-run.json and snapshots/<day>-<model>.json.',
    'npm run view opens the latest run. npm run view -- 2026-11-15-jev opens that snapshot.',
  ];
}

/**
 * Read and validate one saved file. A missing file names the save command; a
 * file that is present but wrong names the problem instead of opening (R13).
 */
export async function readSavedSlateFile(path: string): Promise<SavedSlate> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(path, 'utf8')) as unknown;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error(missingSlateLines(path).join('\n'));
    }
    throw new Error(`Invalid saved slate at ${path}: the file is not valid JSON.`);
  }
  const loaded = loadSavedSlate(parsed);
  if (!loaded.ok) throw new Error(`Invalid saved slate at ${path}: ${loaded.message}`);
  return loaded.slate;
}

export async function viewSavedSlate(name?: string, fromLauncher = false): Promise<ScreenClose> {
  return showSlate(await readSavedSlateFile(slateFile(name)), { fromLauncher });
}

if (isDirectRun(import.meta.url)) {
  const arg = process.argv.slice(2).find((item) => item !== '--');
  viewSavedSlate(arg).catch((error) => {
    const lines = error instanceof Error ? error.message.split('\n') : missingSlateLines(slateFile(arg));
    for (const line of lines) console.error(line);
    process.exit(1);
  });
}
