import type { ReviewDb, SqlValue } from '../db.js';
import type { GradeName } from '../grade.js';

export type StoredEvent = {
  espn_event_id: string;
  odds_key: string;
  scoreboard_day: string;
  start_at: string;
  state: string;
  status_name: string;
  completed: number;
  home_espn_id: string | null;
  away_espn_id: string | null;
  home_name: string | null;
  away_name: string | null;
  home_score: number | null;
  away_score: number | null;
  periods_json: string | null;
  summary_json: string | null;
  fetched_at: string;
  final_at: string | null;
  final_refetched?: number | null;
};

export function upsertEvent(db: ReviewDb, row: StoredEvent) {
  db.run(
    `INSERT INTO espn_events (
      espn_event_id, odds_key, scoreboard_day, start_at, state, status_name, completed,
      home_espn_id, away_espn_id, home_name, away_name, home_score, away_score,
      periods_json, summary_json, fetched_at, final_at
    ) VALUES (
      :espn_event_id, :odds_key, :scoreboard_day, :start_at, :state, :status_name, :completed,
      :home_espn_id, :away_espn_id, :home_name, :away_name, :home_score, :away_score,
      :periods_json, :summary_json, :fetched_at, :final_at
    )
    ON CONFLICT(espn_event_id) DO UPDATE SET
      state = excluded.state,
      status_name = excluded.status_name,
      completed = excluded.completed,
      home_score = excluded.home_score,
      away_score = excluded.away_score,
      periods_json = excluded.periods_json,
      summary_json = COALESCE(excluded.summary_json, espn_events.summary_json),
      fetched_at = excluded.fetched_at,
      final_at = CASE WHEN espn_events.completed = 1 THEN COALESCE(excluded.final_at, espn_events.final_at) ELSE excluded.final_at END,
      final_refetched = CASE WHEN espn_events.completed = 1 THEN 1 ELSE espn_events.final_refetched END
    WHERE espn_events.completed = 0
       OR (espn_events.completed = 1 AND espn_events.final_refetched = 0)`,
    row as unknown as Record<string, SqlValue>,
  );
}

export function getEvent(db: ReviewDb, id: string) {
  return db.get<StoredEvent>('SELECT * FROM espn_events WHERE espn_event_id = ?', [id]);
}

export function eventsForDay(db: ReviewDb, oddsKey: string, day: string) {
  return db.all<StoredEvent>('SELECT * FROM espn_events WHERE odds_key = ? AND scoreboard_day = ?', [oddsKey, day]);
}

export function setSummary(db: ReviewDb, id: string, summary: string) {
  db.run('UPDATE espn_events SET summary_json = ? WHERE espn_event_id = ? AND summary_json IS NULL', [summary, id]);
}

export type OutcomeRow = {
  leg_id: string;
  result: GradeName;
  actual_value: number | null;
  actual_text: string | null;
  home_score: number | null;
  away_score: number | null;
  espn_event_id: string | null;
  match_method: string | null;
  settled_at: string | null;
  source: 'auto_api' | 'manual';
  auto_result: GradeName | null;
  override_note: string | null;
  graded_by: string | null;
  grader_version: string;
  updated_at: string;
};

export function getOutcome(db: ReviewDb, legId: string) {
  return db.get<OutcomeRow>('SELECT * FROM leg_outcomes WHERE leg_id = ?', [legId]);
}

export function upsertAutoOutcome(db: ReviewDb, row: OutcomeRow) {
  const existing = getOutcome(db, row.leg_id);
  if (existing?.source === 'manual') {
    db.run('UPDATE leg_outcomes SET auto_result = ?, updated_at = ? WHERE leg_id = ?', [
      row.result,
      row.updated_at,
      row.leg_id,
    ]);
    return;
  }
  db.run(
    `INSERT INTO leg_outcomes (
      leg_id, result, actual_value, actual_text, home_score, away_score, espn_event_id, match_method,
      settled_at, source, auto_result, override_note, graded_by, grader_version, updated_at
    ) VALUES (
      :leg_id, :result, :actual_value, :actual_text, :home_score, :away_score, :espn_event_id, :match_method,
      :settled_at, :source, :auto_result, :override_note, :graded_by, :grader_version, :updated_at
    )
    ON CONFLICT(leg_id) DO UPDATE SET
      result = excluded.result,
      actual_value = excluded.actual_value,
      actual_text = excluded.actual_text,
      home_score = excluded.home_score,
      away_score = excluded.away_score,
      espn_event_id = excluded.espn_event_id,
      match_method = excluded.match_method,
      settled_at = excluded.settled_at,
      source = 'auto_api',
      auto_result = excluded.auto_result,
      graded_by = excluded.graded_by,
      grader_version = excluded.grader_version,
      updated_at = excluded.updated_at
    WHERE leg_outcomes.source = 'auto_api'`,
    row as unknown as Record<string, SqlValue>,
  );
}

export function writeManualOutcome(db: ReviewDb, row: OutcomeRow) {
  db.run(
    `INSERT INTO leg_outcomes (
      leg_id, result, actual_value, actual_text, home_score, away_score, espn_event_id, match_method,
      settled_at, source, auto_result, override_note, graded_by, grader_version, updated_at
    ) VALUES (
      :leg_id, :result, :actual_value, :actual_text, :home_score, :away_score, :espn_event_id, :match_method,
      :settled_at, :source, :auto_result, :override_note, :graded_by, :grader_version, :updated_at
    )
    ON CONFLICT(leg_id) DO UPDATE SET
      result = excluded.result,
      actual_value = excluded.actual_value,
      actual_text = excluded.actual_text,
      source = 'manual',
      override_note = excluded.override_note,
      graded_by = excluded.graded_by,
      updated_at = excluded.updated_at`,
    row as unknown as Record<string, SqlValue>,
  );
}

export function appendHistory(
  db: ReviewDb,
  legId: string,
  result: string,
  source: string,
  note: string | null,
  actor: string,
  at: string,
) {
  db.run('INSERT INTO leg_outcome_history (leg_id, result, source, note, actor, at) VALUES (?, ?, ?, ?, ?, ?)', [
    legId,
    result,
    source,
    note,
    actor,
    at,
  ]);
}

export function setLegEvent(db: ReviewDb, legId: string, espnEventId: string | null) {
  db.run('UPDATE predicted_legs SET espn_event_id = ? WHERE leg_id = ?', [espnEventId, legId]);
}
