// Jev vs Tail-Jev history over graded days (R25): pair the two models'
// picks on identical evidence and count where they agreed, where only one
// took a pick, and how those Takes did. Pairing uses the shared decision
// identity (`decisionKeyOf`, imported from shared/legacy - the terminal
// compare and the saved-slate DTO join on the same key); two rows pair only
// when their evidence is identical, meaning their `inputHash` values match
// whenever both recorded one. Nothing here reads a gate.
import { decisionKeyOf } from '../shared/legacy.js';
import type { CalibrationRow } from './calibration.js';

export type PairCounts = {
  pairs: number;
  bothTake: number;
  bothTakeHits: number;
  bothTakeMisses: number;
  onlyJevTake: number;
  onlyJevTakeHits: number;
  onlyTailTake: number;
  onlyTailTakeHits: number;
  bothPass: number;
  disagreements: number;
};

export type ModelHistory = {
  days: string[];
  total: PairCounts;
  bySport: Record<string, PairCounts>;
  incompatibleEvidence: number;
  unpaired: number;
};

function emptyCounts(): PairCounts {
  return {
    pairs: 0,
    bothTake: 0,
    bothTakeHits: 0,
    bothTakeMisses: 0,
    onlyJevTake: 0,
    onlyJevTakeHits: 0,
    onlyTailTake: 0,
    onlyTailTakeHits: 0,
    bothPass: 0,
    disagreements: 0,
  };
}

/** Slip group: take, lean, pass, or other. */
export function slipGroup(row: { slip: string; action?: string }): 'take' | 'lean' | 'pass' | 'other' {
  const slip = row.slip.trim().toLowerCase();
  if (slip.startsWith('take')) return 'take';
  if (slip.startsWith('lean')) return 'lean';
  if (slip.startsWith('pass')) return 'pass';
  if (row.action === 'take') return 'take';
  if (row.action === 'lean') return 'lean';
  if (row.action === 'pass' || row.action === 'dropped') return 'pass';
  return 'other';
}

function modelOf(row: CalibrationRow): 'jev' | 'tail-jev' | null {
  const model = row.model.trim().toLowerCase();
  if (model === 'jev') return 'jev';
  if (model === 'tail-jev' || model === 'autojev') return 'tail-jev';
  const provider = (row.provider ?? '').trim().toLowerCase();
  if (provider === 'jev') return 'jev';
  if (provider === 'tail-jev' || provider === 'autojev') return 'tail-jev';
  return null;
}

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

/** The pairing key for one row: shared decision identity (event, market, player/team, point). */
export function pairingKeyOf(row: PairRow): string {
  return `${row.day}\n${decisionKeyOf({
    market: row.decision.market,
    eventId: row.decision.eventId,
    id: row.decision.id,
    player: row.decision.player ?? null,
    side: row.decision.side ?? null,
    point: row.decision.point ?? null,
    team: row.decision.team ?? null,
  })}`;
}

/**
 * Pair jev and tail-jev rows with identical evidence. `rows` carry the saved
 * decision (`decision`) beside the grading fields; see scripts/calibration.ts
 * for how rows are assembled. A hit counts when every Take side in the
 * category won; a miss when a Take side lost with none still pending/unknown.
 */
export function buildModelHistory(rows: PairRow[]): ModelHistory {
  const total = emptyCounts();
  const bySport: Record<string, PairCounts> = {};
  const days = new Set<string>();
  let incompatibleEvidence = 0;
  let unpaired = 0;

  const groups = new Map<string, PairRow[]>();
  for (const row of rows) {
    if (!modelOf(row)) continue;
    const key = pairingKeyOf(row);
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }

  for (const list of groups.values()) {
    const jevRows = list.filter((row) => modelOf(row) === 'jev');
    const tailRows = list.filter((row) => modelOf(row) === 'tail-jev');
    for (const jev of jevRows) {
      const index = tailRows.findIndex((tail) => !jev.inputHash || !tail.inputHash || jev.inputHash === tail.inputHash);
      if (index < 0) {
        if (tailRows.length) incompatibleEvidence += 1;
        else unpaired += 1;
        continue;
      }
      const tail = tailRows.splice(index, 1)[0];
      if (!tail) continue;
      days.add(jev.day);
      const sport = jev.sport || tail.sport || 'unknown sport';
      const counts = bySport[sport] ?? emptyCounts();
      bySport[sport] = counts;
      for (const target of [total, counts]) target.pairs += 1;

      const jevSlip = slipGroup(jev);
      const tailSlip = slipGroup(tail);
      if (jevSlip !== tailSlip) {
        total.disagreements += 1;
        counts.disagreements += 1;
      }
      if (jevSlip === 'take' && tailSlip === 'take') {
        for (const target of [total, counts]) target.bothTake += 1;
        if (jev.result === 'win' && tail.result === 'win') {
          for (const target of [total, counts]) target.bothTakeHits += 1;
        } else if (
          (jev.result === 'loss' || tail.result === 'loss') &&
          jev.result !== 'pending' &&
          jev.result !== 'unknown' &&
          tail.result !== 'pending' &&
          tail.result !== 'unknown'
        ) {
          for (const target of [total, counts]) target.bothTakeMisses += 1;
        }
      } else if (jevSlip === 'take' && tailSlip === 'pass') {
        for (const target of [total, counts]) target.onlyJevTake += 1;
        if (jev.result === 'win') {
          for (const target of [total, counts]) target.onlyJevTakeHits += 1;
        }
      } else if (tailSlip === 'take' && jevSlip === 'pass') {
        for (const target of [total, counts]) target.onlyTailTake += 1;
        if (tail.result === 'win') {
          for (const target of [total, counts]) target.onlyTailTakeHits += 1;
        }
      } else if (jevSlip === 'pass' && tailSlip === 'pass') {
        for (const target of [total, counts]) target.bothPass += 1;
      }
    }
    unpaired += tailRows.length;
  }

  const sortedBySport: Record<string, PairCounts> = {};
  for (const sport of Object.keys(bySport).sort()) {
    const counts = bySport[sport];
    if (counts) sortedBySport[sport] = counts;
  }
  return { days: [...days].sort(), total, bySport: sortedBySport, incompatibleEvidence, unpaired };
}

function countsLine(label: string, counts: PairCounts): string {
  return (
    `${label}: ${counts.pairs} paired | both Take ${counts.bothTake} (${counts.bothTakeHits} hit, ${counts.bothTakeMisses} miss) | ` +
    `only Jev Take ${counts.onlyJevTake} (${counts.onlyJevTakeHits} hit) | only Tail-Jev Take ${counts.onlyTailTake} (${counts.onlyTailTakeHits} hit) | ` +
    `both Pass ${counts.bothPass} | disagreements ${counts.disagreements}`
  );
}

/** Render model history as plain text (also printed at the end of calibration). */
export function formatModelHistory(history: ModelHistory): string {
  const lines: string[] = [];
  lines.push('Model history - Jev vs Tail-Jev on identical evidence');
  lines.push(
    history.days.length
      ? `Days covered: ${history.days.join(', ')}`
      : 'No paired graded days yet. Grade a day for both models, then rerun.',
  );
  lines.push(countsLine('Total', history.total));
  for (const [sport, counts] of Object.entries(history.bySport)) lines.push(countsLine(sport, counts));
  if (history.incompatibleEvidence) {
    lines.push(
      `${history.incompatibleEvidence} same pick(s) had different inputHash values across models and were not paired as identical evidence.`,
    );
  }
  if (history.unpaired) lines.push(`${history.unpaired} pick(s) had no counterpart in the other model.`);
  lines.push('A hit counts when every Take side in the category won.');
  return `${lines.join('\n')}\n`;
}
