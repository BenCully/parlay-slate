// Calibration report over graded picks (R25).
//   npm run calibration [from=YYYY-MM-DD] [to=YYYY-MM-DD] [model=jev]
// Reads grades/*.json joined with their snapshots' structured decisions and
// prints Take/Lean/Pass, model, sport, market, verdict-confidence-band, risk
// level and evidence cohorts, then Jev vs Tail-Jev history on identical
// evidence. This is a pure read: it imports no gate and changes nothing.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { resolveDataPaths } from '../core/paths.js';
import { buildCalibrationReport, type CalibrationRow, formatCalibrationReport } from '../grading/calibration.js';
import { type CollectedDecision, collectDecisions } from '../grading/collect.js';
import type { GradeFile } from '../grading/grade-run.js';
import { buildModelHistory, formatModelHistory } from '../grading/model-history.js';
import { listJsonFiles } from '../grading/provider.js';
import type { SettlementResult } from '../grading/settlement.js';
import { loadSavedSlate } from '../shared/legacy.js';
import type { SavedSlate } from '../shared/saved-slate.js';
import { isCalendarDay } from '../slate/window.js';
import { isDirectRun } from './entry.js';
import { scrubError } from './scrub.js';

export type CalibrationOptions = {
  from?: string;
  to?: string;
  model?: string;
  snapshotsDir?: string;
  gradesDir?: string;
};

type PairRow = CalibrationRow & {
  decision: {
    id: string;
    eventId: string;
    market: string;
    player?: string | null;
    side?: string | null;
    point?: number | null;
    team?: string | null;
  };
};

function rowFor(
  decision: CollectedDecision,
  input: { day: string; model: string; riskLevel: number | null; result: SettlementResult },
): PairRow {
  return {
    day: input.day,
    model: input.model,
    sport: decision.sport ?? decision.sportLabel,
    league: decision.league ?? decision.leagueLabel,
    market: decision.market,
    marketKey: decision.marketKey ?? null,
    slip: decision.slip,
    action: decision.action,
    verdict: decision.verdict,
    confidence: decision.confidence,
    provider: decision.provider,
    promptVersion: decision.promptVersion,
    implied: decision.implied,
    americanPrice: decision.americanPrice,
    riskLevel: input.riskLevel,
    result: input.result,
    inputHash: decision.inputHash,
    decision: {
      id: decision.id,
      eventId: decision.eventId,
      market: decision.market,
      player: decision.player,
      side: decision.side,
      point: decision.point,
      team: decision.team,
    },
  };
}

/** Join grade files with their snapshots into calibration rows. */
export async function calibrationRows(options: CalibrationOptions): Promise<{ rows: PairRow[]; notes: string[] }> {
  const paths = resolveDataPaths();
  const gradesDir = options.gradesDir ?? join(paths.root, 'grades');
  const snapshotsDir = options.snapshotsDir ?? paths.snapshots;
  const notes: string[] = [];
  const rows: PairRow[] = [];
  for (const name of await listJsonFiles(gradesDir)) {
    const day = name.slice(0, 10);
    const model = name.slice(11).replace(/\.json$/, '');
    if (!isCalendarDay(day) || !model) continue;
    if (options.from && day < options.from) continue;
    if (options.to && day > options.to) continue;
    if (options.model && model !== options.model) continue;
    let grade: GradeFile;
    try {
      grade = JSON.parse(await readFile(join(gradesDir, name), 'utf8')) as GradeFile;
    } catch {
      notes.push(`Skipped ${name}: unreadable grade file.`);
      continue;
    }
    let slate: SavedSlate;
    try {
      const loaded = loadSavedSlate(JSON.parse(await readFile(join(snapshotsDir, name), 'utf8')));
      if (!loaded.ok) throw new Error(loaded.message);
      slate = loaded.slate;
    } catch {
      notes.push(`Skipped ${name}: no readable snapshot to join.`);
      continue;
    }
    const results = new Map((grade.picks ?? []).map((pick) => [pick.id, pick.result as SettlementResult]));
    const collected = collectDecisions(slate);
    for (const decision of collected.decisions) {
      const result = results.get(decision.id);
      if (!result) continue;
      rows.push(
        rowFor(decision, {
          day: grade.day ?? day,
          model: grade.model ?? model,
          riskLevel: slate.risk?.level ?? null,
          result,
        }),
      );
    }
  }
  return { rows, notes };
}

/** The full calibration text: cohorts, then model history. */
export async function runCalibration(options: CalibrationOptions): Promise<string> {
  for (const value of [options.from, options.to]) {
    if (value && !isCalendarDay(value))
      throw new Error('Usage: npm run calibration [from=YYYY-MM-DD] [to=YYYY-MM-DD] [model=jev]');
  }
  const { rows, notes } = await calibrationRows(options);
  const report = buildCalibrationReport(rows);
  const history = buildModelHistory(rows);
  const body = `${formatCalibrationReport(report, { from: options.from, to: options.to })}\n${formatModelHistory(history)}`;
  return notes.length ? `${notes.join('\n')}\n${body}` : body;
}

export function parseCalibrationArgs(args: string[]): CalibrationOptions {
  const options: CalibrationOptions = {};
  for (const arg of args) {
    if (arg === '--') continue;
    if (arg.startsWith('from=')) options.from = arg.slice('from='.length);
    else if (arg.startsWith('to=')) options.to = arg.slice('to='.length);
    else if (arg.startsWith('model=')) options.model = arg.slice('model='.length);
  }
  return options;
}

if (isDirectRun(import.meta.url)) {
  runCalibration(parseCalibrationArgs(process.argv.slice(2)))
    .then((body) => process.stdout.write(body.endsWith('\n') ? body : `${body}\n`))
    .catch((error: unknown) => {
      console.error(scrubError(error, 'Calibration report failed.'));
      process.exitCode = 1;
    });
}
