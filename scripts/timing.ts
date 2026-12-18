// Prints median and slowest stage times over the last N runs in
// runs/timing.jsonl. Reads the log only; no network.
// run: npm run timing [N]        N from the argument, else TIMING_RUNS, else 10
import { readFile } from 'node:fs/promises';
import { envValue } from '../core/env.js';
import type { TimingEntry } from '../slate/timing.js';
import { timingLogFile } from '../slate/timing.js';
import { isDirectRun } from './entry.js';

export type TimingStageRow = {
  sport: string;
  stage: string;
  runs: number;
  medianMs: number;
  totalMs: number;
};

export type TimingSummary = {
  rows: TimingStageRow[];
  slowest: TimingEntry[];
  runCount: number;
};

function isTimingEntry(value: unknown): value is TimingEntry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.at === 'string' &&
    typeof entry.stage === 'string' &&
    typeof entry.sport === 'string' &&
    typeof entry.ms === 'number' &&
    Number.isFinite(entry.ms)
  );
}

/**
 * Parse the log. One line per run is an array of entries; a bare entry line
 * counts as a one-entry run, so older hand-written logs still read.
 */
export function parseTimingLines(text: string): TimingEntry[][] {
  const runs: TimingEntry[][] = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed) as unknown;
    } catch {
      continue;
    }
    if (Array.isArray(parsed)) {
      const entries = parsed.filter(isTimingEntry);
      if (entries.length) runs.push(entries);
    } else if (isTimingEntry(parsed)) {
      runs.push([parsed]);
    }
  }
  return runs;
}

export function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? (sorted[mid] ?? 0) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

/** Median ms per sport+stage over the last `lastN` runs, plus the slowest
 *  single entries. A stage's ms within one run sums its entries. */
export function summarizeTiming(runs: TimingEntry[][], lastN: number): TimingSummary {
  const wanted = Number.isFinite(lastN) && lastN > 0 ? Math.floor(lastN) : 10;
  const recent = runs.slice(-wanted);
  const byKey = new Map<string, { sport: string; stage: string; values: number[]; totalMs: number }>();
  const slowest: TimingEntry[] = [];
  for (const run of recent) {
    const perRun = new Map<string, number>();
    for (const entry of run) {
      slowest.push(entry);
      const key = `${entry.sport}\0${entry.stage}`;
      perRun.set(key, (perRun.get(key) ?? 0) + entry.ms);
    }
    for (const [key, ms] of perRun) {
      const [sport, stage] = key.split('\0');
      const row = byKey.get(key) ?? { sport: sport ?? '', stage: stage ?? '', values: [], totalMs: 0 };
      row.values.push(ms);
      row.totalMs += ms;
      byKey.set(key, row);
    }
  }
  const rows = [...byKey.values()]
    .map((row) => ({
      sport: row.sport,
      stage: row.stage,
      runs: row.values.length,
      medianMs: median(row.values),
      totalMs: row.totalMs,
    }))
    .sort((a, b) => b.medianMs - a.medianMs);
  slowest.sort((a, b) => b.ms - a.ms);
  return { rows, slowest: slowest.slice(0, 5), runCount: recent.length };
}

export function formatTimingSummary(summary: TimingSummary, lastN: number): string {
  if (!summary.runCount) return `No timing runs in the log yet. A slate run writes runs/timing.jsonl.`;
  const lines = [`Timing over the last ${summary.runCount} run${summary.runCount === 1 ? '' : 's'} (asked ${lastN}):`];
  for (const row of summary.rows) {
    lines.push(
      `  ${row.sport} ${row.stage}: median ${Math.round(row.medianMs)}ms over ${row.runs} run${row.runs === 1 ? '' : 's'}`,
    );
  }
  lines.push('Slowest single stages:');
  for (const entry of summary.slowest) {
    lines.push(`  ${entry.sport} ${entry.stage}: ${entry.ms}ms at ${entry.at}`);
  }
  return lines.join('\n');
}

export function timingRunCount(argv: string[]): number {
  const arg = argv[0];
  const fromArg = arg != null && /^\d+$/.test(arg.trim()) ? Number(arg.trim()) : NaN;
  if (Number.isFinite(fromArg) && fromArg > 0) return fromArg;
  const fromEnv = Number(envValue('TIMING_RUNS'));
  return Number.isFinite(fromEnv) && fromEnv > 0 ? Math.floor(fromEnv) : 10;
}

if (isDirectRun(import.meta.url)) {
  const file = timingLogFile();
  const lastN = timingRunCount(process.argv.slice(2));
  if (!file) {
    console.log('TIMING_LOG=0 turns the timing log off. Unset it to record runs.');
    process.exit(0);
  }
  let text = '';
  try {
    text = await readFile(file, 'utf8');
  } catch {
    console.log('No timing log yet. A slate run writes runs/timing.jsonl.');
    process.exit(0);
  }
  console.log(formatTimingSummary(summarizeTiming(parseTimingLines(text), lastN), lastN));
}
