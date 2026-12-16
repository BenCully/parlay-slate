// Grade past slates against final results (R25).
//   npm run grade -- 2026-11-20 [model=jev] [--fixtures <dir>] [force]
// Reads snapshots/<day>-<model>.json (every model that day by default),
// grades structured decisions against final ESPN results, and writes
// grades/<day>-<model>.json. A rerun updates pending/unknown rows only and
// preserves settled rows (corrections) unless `force` is given. A save with
// no structured decisions is skipped and named. Live mode uses the review
// ESPN provider, which gates every fetch through core/network; tests and
// demos use `--fixtures <dir>` and never touch the network.
import { mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { resolveDataPaths } from '../core/paths.js';
import { closingLinesFor, type OddsCacheRecordLike, summarizeClosingLines } from '../grading/clv.js';
import { collectDecisions } from '../grading/collect.js';
import { type GradeFile, gradeDecisions, mergeGradeFile, oddsKeyForDecision } from '../grading/grade-run.js';
import { createFixtureProvider, listJsonFiles, type ResultsProvider } from '../grading/provider.js';
import { createEspnProvider } from '../review/outcomes/espn.js';
import { loadSavedSlate } from '../shared/legacy.js';
import type { SavedSlate } from '../shared/saved-slate.js';
import { isCalendarDay } from '../slate/window.js';
import { isDirectRun } from './entry.js';
import { scrubError } from './scrub.js';
import { writeAtomic } from './snapshot.js';

export type GradeOptions = {
  day: string;
  model?: string;
  fixturesDir?: string;
  force?: boolean;
  /** Injectable provider for tests; wins over fixturesDir and the live provider. */
  provider?: ResultsProvider;
  now?: number;
  snapshotsDir?: string;
  gradesDir?: string;
  /** Print average CLV by slip/model. The CLI sets this; unit callers inject records. */
  includeClosingLines?: boolean;
  closingRecords?: OddsCacheRecordLike[];
};

export type GradeRunResult = {
  lines: string[];
  files: { path: string; model: string; skipped?: string }[];
};

function countsLine(label: string, results: string[]): string {
  const count = (name: string) => results.filter((result) => result === name).length;
  const wins = count('win');
  const losses = count('loss');
  const hit = wins + losses ? `${Math.round((wins / (wins + losses)) * 1000) / 10}%` : 'n/a';
  return `${label}: ${wins}W-${losses}L hit ${hit} | ${count('push')} push | ${count('void')} void | ${count('cancelled')} cancelled | ${count('postponed')} postponed | ${count('unknown')} unknown | ${count('pending')} pending`;
}

export function summarizeWithSlips(file: GradeFile, slipsById: ReadonlyMap<string, string>): string[] {
  const lines = [`${file.day} ${file.model} (graded ${file.gradedAt}, grader ${file.graderVersion})`];
  for (const label of ['Take', 'Lean', 'Pass']) {
    const results = file.picks
      .filter((pick) => (slipsById.get(pick.id) ?? '').trim().toLowerCase().startsWith(label.toLowerCase()))
      .map((pick) => pick.result);
    if (results.length) lines.push(`  ${countsLine(label, results)}`);
  }
  lines.push(
    `  ${countsLine(
      'Tickets',
      file.tickets.map((ticket) => ticket.result),
    )}`,
  );
  return lines;
}

async function readExistingGrade(path: string): Promise<GradeFile | null> {
  try {
    const parsed = JSON.parse(await readFile(path, 'utf8')) as GradeFile;
    if (!parsed || !Array.isArray(parsed.picks) || !Array.isArray(parsed.tickets)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** Grade one day (one model, or every model with a snapshot that day). */
export async function runGrade(options: GradeOptions): Promise<GradeRunResult> {
  if (!isCalendarDay(options.day))
    throw new Error('Usage: npm run grade -- YYYY-MM-DD [model=jev] [--fixtures <dir>] [force]');
  const paths = resolveDataPaths();
  const snapshotsDir = options.snapshotsDir ?? paths.snapshots;
  const gradesDir = options.gradesDir ?? join(paths.root, 'grades');
  const now = options.now ?? Date.now();
  const gradedAt = new Date(now).toISOString();

  const names = (await listJsonFiles(snapshotsDir)).filter((name) => name.startsWith(`${options.day}-`));
  const wanted = options.model ? [`${options.day}-${options.model}.json`] : names;
  if (!wanted.length) {
    throw new Error(`No snapshots for ${options.day} in ${snapshotsDir}. Run a slate for that day first.`);
  }

  const provider =
    options.provider ??
    (options.fixturesDir ? await createFixtureProvider(resolve(options.fixturesDir)) : createEspnProvider());

  const lines: string[] = [];
  const files: GradeRunResult['files'] = [];
  for (const name of wanted) {
    const model = name.slice(options.day.length + 1).replace(/\.json$/, '');
    const snapshotPath = join(snapshotsDir, name);
    let slate: SavedSlate;
    try {
      const loaded = loadSavedSlate(JSON.parse(await readFile(snapshotPath, 'utf8')));
      if (!loaded.ok) throw new Error(loaded.message);
      slate = loaded.slate;
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unreadable snapshot';
      const skipped = `Skipped ${name}: ${reason}`;
      lines.push(skipped);
      files.push({ path: snapshotPath, model, skipped });
      continue;
    }
    const collected = collectDecisions(slate);
    if (!collected.decisions.length) {
      const skipped = `Skipped ${name}: no structured decisions in this save (picks were not recorded).`;
      lines.push(skipped);
      files.push({ path: snapshotPath, model, skipped });
      continue;
    }
    const fresh = await gradeDecisions(collected.decisions, collected.tickets, provider, { now });
    const gradePath = join(gradesDir, name);
    const existing = await readExistingGrade(gradePath);
    const merged = mergeGradeFile(existing, fresh, {
      day: options.day,
      model,
      gradedAt,
      force: options.force === true,
    });
    await mkdir(gradesDir, { recursive: true });
    await writeAtomic(gradePath, `${JSON.stringify(merged, null, 2)}\n`);
    const slips = new Map(collected.decisions.map((decision) => [decision.id, decision.slip]));
    lines.push(...summarizeWithSlips(merged, slips));
    if (options.includeClosingLines || options.closingRecords) {
      const oddsKeys = new Map(collected.decisions.map((decision) => [decision.id, oddsKeyForDecision(decision)]));
      const closings = await closingLinesFor(collected.decisions, {
        source: slate.oddsSource ?? undefined,
        oddsKeyOf: (decision) => oddsKeys.get((decision as { id?: string }).id ?? '') ?? null,
        records: options.closingRecords,
      });
      lines.push(
        ...summarizeClosingLines(
          collected.decisions.map((decision) => ({
            slip: decision.slip,
            model,
            closing: closings.get(decision.id) ?? {
              status: 'no closing line' as const,
              book: decision.book,
              americanPrice: null,
              closingImplied: null,
              pickImplied: decision.implied,
              move: null,
              savedAt: null,
              family: null,
            },
          })),
        ).map((line) => `  ${line}`),
      );
    }
    files.push({ path: gradePath, model });
  }
  return { lines, files };
}

export function parseGradeArgs(args: string[]): GradeOptions {
  const options: GradeOptions = { day: '', includeClosingLines: true };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    if (arg === '--') continue;
    if (arg === '--fixtures') {
      options.fixturesDir = args[index + 1] ?? '';
      index += 1;
    } else if (arg.startsWith('--fixtures=')) options.fixturesDir = arg.slice('--fixtures='.length);
    else if (arg === 'force' || arg === '--force') options.force = true;
    else if (arg === '--no-clv') options.includeClosingLines = false;
    else if (arg.startsWith('model=')) options.model = arg.slice('model='.length);
    else if (!arg.startsWith('-') && !options.day) options.day = arg;
  }
  return options;
}

if (isDirectRun(import.meta.url)) {
  runGrade(parseGradeArgs(process.argv.slice(2)))
    .then((result) => {
      for (const line of result.lines) process.stdout.write(`${line}\n`);
    })
    .catch((error: unknown) => {
      console.error(scrubError(error, 'Grading failed.'));
      process.exitCode = 1;
    });
}
