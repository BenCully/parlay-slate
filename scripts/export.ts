// Export a ticket sheet from a saved slate's structured decisions (R25).
//   npm run export -- 2026-11-20 [model=jev] [format=md|csv] [--out]
// Markdown sections per sport (Take rows, then tickets with market product
// and decimal product as recorded) or one CSV row per decision. Stdout by
// default; `--out` writes runs/exports/<day>-<model>.<ext>. A save without
// structured decisions is a clear error. Slip strings are never parsed.
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { resolveDataPaths } from '../core/paths.js';
import { collectDecisions } from '../grading/collect.js';
import { buildCsvExport, buildMarkdownExport } from '../grading/export-sheet.js';
import { listJsonFiles } from '../grading/provider.js';
import { loadSavedSlate } from '../shared/legacy.js';
import type { SavedSlate } from '../shared/saved-slate.js';
import { isCalendarDay } from '../slate/window.js';
import { isDirectRun } from './entry.js';
import { scrubError } from './scrub.js';
import { writeAtomic } from './snapshot.js';

export type ExportFormat = 'md' | 'csv';

export type ExportOptions = {
  day: string;
  model?: string;
  format?: ExportFormat;
  out?: boolean;
  snapshotsDir?: string;
  runsDir?: string;
};

export type ExportResult = { body: string; path: string | null; model: string; format: ExportFormat };

/** Export one day's snapshot. Throws a clear error when the save has no decisions. */
export async function runExport(options: ExportOptions): Promise<ExportResult> {
  if (!isCalendarDay(options.day)) {
    throw new Error('Usage: npm run export -- YYYY-MM-DD [model=jev] [format=md|csv] [--out]');
  }
  const format = options.format ?? 'md';
  if (format !== 'md' && format !== 'csv') throw new Error(`Unknown format "${format}". Use md or csv.`);
  const paths = resolveDataPaths();
  const snapshotsDir = options.snapshotsDir ?? paths.snapshots;

  let model = options.model ?? '';
  if (!model) {
    const names = (await listJsonFiles(snapshotsDir)).filter((name) => name.startsWith(`${options.day}-`));
    const models = names.map((name) => name.slice(options.day.length + 1).replace(/\.json$/, ''));
    if (!models.length) throw new Error(`No snapshots for ${options.day} in ${snapshotsDir}.`);
    model = models.includes('jev') ? 'jev' : (models[0] ?? '');
    if (models.length > 1 && !models.includes('jev')) {
      throw new Error(
        `More than one model saved for ${options.day} (${models.join(', ')}). Name one with model=<model>.`,
      );
    }
  }

  const snapshotPath = join(snapshotsDir, `${options.day}-${model}.json`);
  let slate: SavedSlate;
  try {
    const loaded = loadSavedSlate(JSON.parse(await readFile(snapshotPath, 'utf8')));
    if (!loaded.ok) throw new Error(loaded.message);
    slate = loaded.slate;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error(`No snapshot at ${snapshotPath}. Run a slate for ${options.day} model=${model} first.`);
    }
    throw error;
  }
  const collected = collectDecisions(slate);
  if (!collected.decisions.length) {
    throw new Error(
      `Snapshot ${snapshotPath} has no structured decisions (picks were not recorded), so there is nothing to export.`,
    );
  }
  const meta = { day: options.day, model, savedAt: slate.savedAt };
  const body = format === 'csv' ? buildCsvExport(collected, meta) : buildMarkdownExport(collected, meta);
  if (!options.out) return { body, path: null, model, format };
  const runsDir = options.runsDir ?? paths.runs;
  const exportsDir = join(runsDir, 'exports');
  const path = join(exportsDir, `${options.day}-${model}.${format}`);
  await mkdir(exportsDir, { recursive: true });
  await writeAtomic(path, body);
  return { body, path, model, format };
}

export function parseExportArgs(args: string[]): ExportOptions {
  const options: ExportOptions = { day: '' };
  for (const arg of args) {
    if (arg === '--') continue;
    if (arg === '--out') options.out = true;
    else if (arg.startsWith('model=')) options.model = arg.slice('model='.length);
    else if (arg.startsWith('format=')) options.format = arg.slice('format='.length) as ExportFormat;
    else if (!arg.startsWith('-') && !options.day) options.day = arg;
  }
  return options;
}

if (isDirectRun(import.meta.url)) {
  runExport(parseExportArgs(process.argv.slice(2)))
    .then((result) => process.stdout.write(result.body))
    .catch((error: unknown) => {
      console.error(scrubError(error, 'Export failed.'));
      process.exitCode = 1;
    });
}
