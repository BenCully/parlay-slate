import type { ReviewDb, SqlValue } from '../db.js';

export type LegInsert = {
  leg_id: string;
  run_id: string;
  decision_id: string;
  board_kind: string;
  sport: string;
  league: string | null;
  odds_key: string | null;
  event_id: string;
  espn_event_id: string | null;
  kickoff: string;
  matchup: string;
  team: string;
  opponent: string;
  team_espn_id: string | null;
  opponent_espn_id: string | null;
  market: string;
  market_key: string | null;
  selection: string;
  side: string | null;
  player: string | null;
  line: number | null;
  book: string | null;
  american_price: number | null;
  implied_prob: number | null;
  fair_prob: number | null;
  fair_method: string | null;
  hold_pct: number | null;
  model_prob: number | null;
  model_prob_basis: string;
  edge: number | null;
  relevance: number | null;
  verdict: string | null;
  confidence: number | null;
  probabilities_json: string | null;
  action: string;
  confidence_tier: string;
  drop_reason: string | null;
  slip: string;
  rationale: string;
  eligibility: string;
  warning: string | null;
  evidence_hash: string | null;
  evidence_text: string | null;
  input_hash: string | null;
  provider: string | null;
  provider_model: string | null;
  prompt_version: string | null;
  quote_at: string | null;
  quote_state: string | null;
  alternatives_json: string | null;
  gradeable: number;
  not_gradeable_reason: string | null;
  risk_level: number | null;
  policy_version: string | null;
  derived_from: string | null;
  favorite_min: number | null;
  verify_min: number | null;
  context_on: number | null;
  back_to_back: number | null;
};

const LEG_COLUMNS = Object.keys({
  leg_id: '',
  run_id: '',
  decision_id: '',
  board_kind: '',
  sport: '',
  league: '',
  odds_key: '',
  event_id: '',
  espn_event_id: '',
  kickoff: '',
  matchup: '',
  team: '',
  opponent: '',
  team_espn_id: '',
  opponent_espn_id: '',
  market: '',
  market_key: '',
  selection: '',
  side: '',
  player: '',
  line: '',
  book: '',
  american_price: '',
  implied_prob: '',
  fair_prob: '',
  fair_method: '',
  hold_pct: '',
  model_prob: '',
  model_prob_basis: '',
  edge: '',
  relevance: '',
  verdict: '',
  confidence: '',
  probabilities_json: '',
  action: '',
  confidence_tier: '',
  drop_reason: '',
  slip: '',
  rationale: '',
  eligibility: '',
  warning: '',
  evidence_hash: '',
  evidence_text: '',
  input_hash: '',
  provider: '',
  provider_model: '',
  prompt_version: '',
  quote_at: '',
  quote_state: '',
  alternatives_json: '',
  gradeable: '',
  not_gradeable_reason: '',
  risk_level: '',
  policy_version: '',
  derived_from: '',
  favorite_min: '',
  verify_min: '',
  context_on: '',
  back_to_back: '',
} satisfies Record<keyof LegInsert, string>) as (keyof LegInsert)[];

export type ParlayInsert = {
  parlay_id: string;
  run_id: string;
  sport: string;
  league: string | null;
  ticket_id: string;
  rank: number;
  leg_count: number;
  market_product: number;
  fair_product: number | null;
  decimal_product: number;
  combined_american: number;
  stake_units: number;
  strategy_tag: string;
  shared_event: number;
  multi_book: number;
  comment: string;
  assumptions_json: string;
};

export type ParlayLegInsert = {
  parlay_id: string;
  position: number;
  leg_id: string | null;
  decision_id: string | null;
  event_id: string | null;
  team: string;
  book: string | null;
  american_price: number | null;
};

export function upsertLeg(db: ReviewDb, row: LegInsert) {
  const names = LEG_COLUMNS.join(', ');
  const values = LEG_COLUMNS.map((column) => `:${column}`).join(', ');
  const updates = LEG_COLUMNS.filter((column) => column !== 'leg_id')
    .map((column) => `${column} = excluded.${column}`)
    .join(', ');
  db.run(
    `INSERT INTO predicted_legs (${names}) VALUES (${values}) ON CONFLICT(leg_id) DO UPDATE SET ${updates}, removed_at = NULL`,
    row as unknown as Record<string, SqlValue>,
  );
}

export function deleteMissingLegs(db: ReviewDb, runId: string, keep: string[]) {
  const gone = db.all<{ leg_id: string }>(
    `SELECT leg_id FROM predicted_legs
     WHERE run_id = ? AND removed_at IS NULL AND leg_id NOT IN (SELECT value FROM json_each(?))`,
    [runId, JSON.stringify(keep)],
  );
  if (!gone.length) return [];
  const ids = gone.map((row) => row.leg_id);
  const manual = db.all<{
    leg_id: string;
    result: string;
    override_note: string | null;
    graded_by: string | null;
  }>(
    `SELECT leg_id, result, override_note, graded_by FROM leg_outcomes
     WHERE source = 'manual' AND leg_id IN (SELECT value FROM json_each(?))`,
    [JSON.stringify(ids)],
  );
  const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  for (const row of manual) {
    const history = db.all<Record<string, unknown>>(
      'SELECT result, source, note, actor, at FROM leg_outcome_history WHERE leg_id = ? ORDER BY id',
      [row.leg_id],
    );
    db.run(
      `INSERT INTO orphaned_overrides (leg_id, run_id, result, override_note, actor, history_json, removed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [row.leg_id, runId, row.result, row.override_note, row.graded_by, JSON.stringify(history), now],
    );
    db.run('UPDATE predicted_legs SET removed_at = ? WHERE leg_id = ?', [now, row.leg_id]);
  }
  const kept = new Set(manual.map((row) => row.leg_id));
  const drop = ids.filter((id) => !kept.has(id));
  if (drop.length) {
    db.run(`DELETE FROM predicted_legs WHERE leg_id IN (SELECT value FROM json_each(?))`, [JSON.stringify(drop)]);
  }
  return ids;
}

export function upsertParlay(db: ReviewDb, row: ParlayInsert) {
  const columns = Object.keys(row);
  const values = columns.map((column) => `:${column}`).join(', ');
  const updates = columns
    .filter((column) => column !== 'parlay_id')
    .map((column) => `${column} = excluded.${column}`)
    .join(', ');
  db.run(
    `INSERT INTO predicted_parlays (${columns.join(', ')}) VALUES (${values}) ON CONFLICT(parlay_id) DO UPDATE SET ${updates}`,
    row as unknown as Record<string, SqlValue>,
  );
}

export function replaceParlayLegs(db: ReviewDb, parlayId: string, legs: ParlayLegInsert[]) {
  db.run('DELETE FROM parlay_legs WHERE parlay_id = ?', [parlayId]);
  for (const leg of legs) {
    db.run(
      `INSERT INTO parlay_legs (parlay_id, position, leg_id, decision_id, event_id, team, book, american_price)
       VALUES (:parlay_id, :position, :leg_id, :decision_id, :event_id, :team, :book, :american_price)`,
      leg as unknown as Record<string, SqlValue>,
    );
  }
}

export function deleteMissingParlays(db: ReviewDb, runId: string, keep: string[]) {
  db.run(`DELETE FROM predicted_parlays WHERE run_id = ? AND parlay_id NOT IN (SELECT value FROM json_each(?))`, [
    runId,
    JSON.stringify(keep),
  ]);
}

export function gradeableSummary(db: ReviewDb, runId: string) {
  return db.get<{ gradeable: number | null; settled: number | null; legs: number }>(
    `SELECT
       SUM(CASE WHEN l.gradeable = 1 THEN 1 ELSE 0 END) AS gradeable,
       SUM(CASE WHEN l.gradeable = 1 AND o.result IN ('win','loss','push','void') THEN 1 ELSE 0 END) AS settled,
       COUNT(l.leg_id) AS legs
     FROM predicted_legs l
     LEFT JOIN leg_outcomes o ON o.leg_id = l.leg_id
     WHERE l.run_id = ? AND l.removed_at IS NULL`,
    [runId],
  );
}
