// Per-run stage timing (FUTURE-IDEAS 8, landed with R18).
//
// `timed` wraps a stage, records its wall time even when the stage throws,
// then rethrows. At the end of a run one JSON line per run is appended to
// gitignored runs/timing.jsonl: an array of {at, model, day, sport, stage,
// ms, cached} entries. TIMING_LOG=0 turns the file write off; the in-memory
// entries still exist so a caller can read totals. A write failure never
// fails the run.
import { appendFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { envValue } from '../core/env.js';

export type TimingEntry = {
  at: string;
  model: string;
  day: string;
  sport: string;
  stage: string;
  ms: number;
  cached: boolean | null;
};

let entries: TimingEntry[] = [];
let model = '';
let day = '';

export function resetTiming(next?: { model?: string; day?: string }) {
  entries = [];
  model = next?.model ?? '';
  day = next?.day ?? '';
}

export function setTimingContext(next: { model?: string; day?: string }) {
  if (next.model != null) model = next.model;
  if (next.day != null) day = next.day;
}

export function timingEntries(): TimingEntry[] {
  return entries.map((entry) => ({ ...entry }));
}

/** Total milliseconds per sport over the buffered entries. */
export function timingSportTotals(source: TimingEntry[] = entries): Map<string, number> {
  const totals = new Map<string, number>();
  for (const entry of source) totals.set(entry.sport, (totals.get(entry.sport) ?? 0) + entry.ms);
  return totals;
}

/**
 * Run `fn` and record the stage. `options.cached` is read after `fn`
 * finishes, so a stage that learns it read from cache while running can pass
 * a holder object and set `cached` on it before returning.
 */
export async function timed<T>(
  stage: string,
  sport: string,
  fn: () => Promise<T>,
  options?: { cached?: boolean | null },
): Promise<T> {
  const started = performance.now();
  try {
    return await fn();
  } finally {
    entries.push({
      at: new Date().toISOString(),
      model,
      day,
      sport,
      stage,
      ms: Math.round(performance.now() - started),
      cached: options?.cached ?? null,
    });
  }
}

function defaultTimingFile() {
  const root = envValue('PARLAY_DATA_ROOT');
  if (root) return join(root, 'runs', 'timing.jsonl');
  return fileURLToPath(new URL('../runs/timing.jsonl', import.meta.url));
}

/** TIMING_LOG=0 is off. TIMING_LOG_PATH picks the file. Under the test runner
 *  the default file stays off unless TIMING_LOG=1 or a path is set. */
export function timingLogFile() {
  if (envValue('TIMING_LOG') === '0') return '';
  const custom = envValue('TIMING_LOG_PATH');
  if (custom) return custom;
  if (envValue('NODE_TEST_CONTEXT') && envValue('TIMING_LOG') !== '1') return '';
  return defaultTimingFile();
}

let chain: Promise<void> = Promise.resolve();

/** Append this run's entries as one JSON line (an array). Returns the entry
 *  count written, or 0 when logging is off or nothing was timed. */
export async function flushTimingLog(next?: { model?: string; day?: string }): Promise<number> {
  const pending = entries;
  entries = [];
  if (!pending.length) return 0;
  const file = timingLogFile();
  if (!file) return 0;
  const line = `${JSON.stringify(
    pending.map((entry) => ({
      ...entry,
      model: entry.model || next?.model || model,
      day: entry.day || next?.day || day,
    })),
  )}\n`;
  const run = chain
    .then(async () => {
      await mkdir(dirname(file), { recursive: true });
      await appendFile(file, line);
    })
    .catch(() => {
      console.error('Timing log was not written.');
    });
  chain = run;
  await run;
  return pending.length;
}
