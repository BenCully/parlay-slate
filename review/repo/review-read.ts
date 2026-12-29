import { labelForSport } from '../analytics/sports.js';
import type { ReviewDb, SqlValue } from '../db.js';
import type { GradeName } from '../grade.js';
import { stampIso } from '../time.js';

const RUN_ID = /^(?:run_[0-9a-f]{32}|file_[0-9a-f]{24})$/;

export function isRunId(value: string) {
  return RUN_ID.test(value);
}

export type RunListQuery = {
  cursor: string | null;
  limit: number;
  grade: string | null;
  sport: string | null;
  model: string | null;
  from: string | null;
  to: string | null;
  tag: string | null;
};

export function listReviewRuns(db: ReviewDb, query: RunListQuery) {
  const sport = query.sport ? (labelForSport(query.sport) ?? query.sport) : null;
  const params: Record<string, SqlValue> = {
    grade: query.grade && query.grade !== 'all' ? query.grade : null,
    sport,
    model: query.model,
    from: query.from,
    to: query.to,
    cursor: query.cursor,
    limit: query.limit,
    tag: query.tag,
  };
  return db.all<Record<string, SqlValue>>(
    `SELECT r.run_id, r.saved_at, r.slate_day, r.odds_day, r.model, r.odds_source, r.grade_state, r.provenance,
            r.prompt_versions, r.gates_json, r.risk_level, r.policy_version, r.leg_count, r.parlay_count,
            COALESCE(s.wins, 0) AS wins, COALESCE(s.losses, 0) AS losses, COALESCE(s.pushes, 0) AS pushes,
            COALESCE(s.voids, 0) AS voids, COALESCE(s.pending, 0) AS pending, COALESCE(s.net_units, 0) AS net_units,
            COALESCE(s.flip_wins, 0) AS flip_wins, COALESCE(s.flip_losses, 0) AS flip_losses,
            COALESCE(s.flip_pending, 0) AS flip_pending, COALESCE(s.flip_net_units, 0) AS flip_net_units,
            COALESCE(s.shadow_wins, 0) AS shadow_wins, COALESCE(s.shadow_losses, 0) AS shadow_losses,
            COALESCE(s.parlay_wins, 0) AS parlay_wins, COALESCE(s.parlay_losses, 0) AS parlay_losses,
            (SELECT COUNT(DISTINCT t.tag) FROM diagnostic_tag_legs t WHERE t.run_id = r.run_id) AS tag_count,
            (SELECT COUNT(DISTINCT t.tag) FROM diagnostic_tag_legs t WHERE t.run_id = r.run_id AND t.severity = 'critical') AS critical_tags,
            (SELECT COUNT(*) FROM predicted_legs l
              LEFT JOIN leg_outcomes o ON o.leg_id = l.leg_id
              WHERE l.run_id = r.run_id AND l.action = 'take' AND l.gradeable = 1 AND l.removed_at IS NULL
                AND (o.result IS NULL OR o.result = 'pending') AND l.espn_event_id IS NULL) AS unmatched,
            (SELECT group_concat(DISTINCT l.sport) FROM predicted_legs l WHERE l.run_id = r.run_id AND l.removed_at IS NULL) AS sports
     FROM runs r
     LEFT JOIN v_run_scorecard s ON s.run_id = r.run_id
     WHERE (:grade IS NULL OR r.grade_state = :grade)
       AND (:model IS NULL OR r.model = :model)
       AND (:from IS NULL OR r.slate_day >= :from)
       AND (:to IS NULL OR r.slate_day <= :to)
       AND (:sport IS NULL OR EXISTS (
         SELECT 1 FROM predicted_legs l WHERE l.run_id = r.run_id AND l.removed_at IS NULL AND l.sport = :sport
       ))
       AND (:tag IS NULL OR EXISTS (
         SELECT 1 FROM diagnostic_tag_legs t WHERE t.run_id = r.run_id AND t.tag = :tag
       ))
       AND (:cursor IS NULL OR r.saved_at < (SELECT saved_at FROM runs WHERE run_id = :cursor)
            OR (r.saved_at = (SELECT saved_at FROM runs WHERE run_id = :cursor) AND r.run_id < :cursor))
     ORDER BY r.saved_at DESC, r.run_id DESC
     LIMIT :limit`,
    params,
  );
}

export function runExists(db: ReviewDb, runId: string) {
  return db.get<{ run_id: string }>('SELECT run_id FROM runs WHERE run_id = ?', [runId]);
}

export function loadRun(db: ReviewDb, runId: string) {
  return db.get<Record<string, SqlValue>>('SELECT * FROM runs WHERE run_id = ?', [runId]);
}

export function loadLegs(db: ReviewDb, runId: string) {
  return db.all<Record<string, SqlValue>>(
    `SELECT l.leg_id, l.decision_id, l.sport, l.league, l.market, l.market_key, l.selection, l.team, l.opponent,
            l.player, l.line, l.book, l.american_price, l.implied_prob, l.fair_prob, l.verdict, l.confidence,
            l.action, l.slip, l.rationale, l.eligibility, l.warning, l.relevance, l.kickoff, l.gradeable,
            l.alternatives_json, l.quote_at, l.drop_reason, l.espn_event_id, l.odds_key, l.derived_from,
            l.clv_pct, l.beat_close,
            o.result, o.actual_value, o.actual_text, o.source, o.auto_result, o.override_note, o.updated_at,
            (SELECT group_concat(DISTINCT t.tag) FROM diagnostic_tag_legs t WHERE t.leg_id = l.leg_id) AS tags
     FROM predicted_legs l
     LEFT JOIN leg_outcomes o ON o.leg_id = l.leg_id
     WHERE l.run_id = ? AND l.removed_at IS NULL
     ORDER BY l.kickoff, l.leg_id
     LIMIT 5000`,
    [runId],
  );
}

export function loadParlays(db: ReviewDb, runId: string) {
  const parlays = db.all<Record<string, SqlValue>>(
    `SELECT p.parlay_id, p.sport, p.league, p.leg_count, p.combined_american, p.comment,
            o.result, o.legs_won, o.legs_lost, o.legs_pushed, o.legs_void, o.legs_pending,
            o.effective_leg_count, o.net_units, o.near_miss, o.settled_american, o.settled_decimal, o.busting_leg_id
     FROM predicted_parlays p
     LEFT JOIN parlay_outcomes o ON o.parlay_id = p.parlay_id
     WHERE p.run_id = ?
     ORDER BY p.rank`,
    [runId],
  );
  return parlays.map((parlay) => ({
    ...parlay,
    legs: db.all<Record<string, SqlValue>>(
      `SELECT pl.leg_id, pl.team, pl.american_price, COALESCE(o.result, 'pending') AS result
       FROM parlay_legs pl
       LEFT JOIN leg_outcomes o ON o.leg_id = pl.leg_id
       WHERE pl.parlay_id = ?
       ORDER BY pl.position`,
      [String(parlay.parlay_id)],
    ),
  }));
}

export function loadLayerA(db: ReviewDb, runId: string) {
  return db.get<{ postmortem_id: string; version: number; tags_json: string; created_at: string }>(
    `SELECT postmortem_id, version, tags_json, created_at FROM run_postmortems
     WHERE run_id = ? AND layer = 'deterministic' ORDER BY version DESC LIMIT 1`,
    [runId],
  );
}

export function loadCritiques(db: ReviewDb, runId: string) {
  return db.all<Record<string, SqlValue>>(
    `SELECT postmortem_id, version, critique_json, provider, prompt_version, human_notes, human_rating,
            input_tokens, output_tokens, created_at, updated_at
     FROM run_postmortems
     WHERE run_id = ? AND layer = 'critique'
     ORDER BY version DESC
     LIMIT 12`,
    [runId],
  );
}

export function loadNotes(db: ReviewDb, runId: string) {
  return db.get<{ notes: string; updated_at: string }>('SELECT notes, updated_at FROM run_notes WHERE run_id = ?', [
    runId,
  ]);
}

export function saveNotes(db: ReviewDb, runId: string, notes: string, actor = 'local') {
  const now = stampIso();
  db.run(
    `INSERT INTO run_notes (run_id, notes, updated_at, actor) VALUES (?, ?, ?, ?)
     ON CONFLICT(run_id) DO UPDATE SET notes = excluded.notes, updated_at = excluded.updated_at, actor = excluded.actor`,
    [runId, notes, now, actor],
  );
  return { notes, updatedAt: now };
}

export function parlaysTouching(db: ReviewDb, legId: string) {
  return db.all<{
    parlay_id: string;
    result: string | null;
    net_units: number | null;
    settled_american: number | null;
    near_miss: number | null;
  }>(
    `SELECT p.parlay_id, o.result, o.net_units, o.settled_american, o.near_miss
     FROM parlay_legs pl
     JOIN predicted_parlays p ON p.parlay_id = pl.parlay_id
     LEFT JOIN parlay_outcomes o ON o.parlay_id = p.parlay_id
     WHERE pl.leg_id = ?`,
    [legId],
  );
}

export function eventsOnDay(db: ReviewDb, oddsKey: string, day: string) {
  return db.all<{
    espn_event_id: string;
    home_name: string | null;
    away_name: string | null;
    start_at: string;
    status_name: string;
  }>(
    `SELECT espn_event_id, home_name, away_name, start_at, status_name
     FROM espn_events WHERE odds_key = ? AND scoreboard_day = ?`,
    [oddsKey, day],
  );
}

export function listLessons(db: ReviewDb, status: string | null, category: string | null) {
  return db.all<Record<string, SqlValue>>(
    `SELECT lesson_id, title, body, category, target_area, status, scope_json, evidence_json, validation_json,
            applied_ref, origin, created_at, updated_at
     FROM improvement_lessons
     WHERE (? IS NULL OR status = ?) AND (? IS NULL OR category = ?)
     ORDER BY updated_at DESC
     LIMIT 200`,
    [status, status, category, category],
  );
}

export function lessonLinks(db: ReviewDb, lessonId: string) {
  return db
    .all<{ run_id: string }>('SELECT run_id FROM lesson_links WHERE lesson_id = ?', [lessonId])
    .map((row) => row.run_id);
}

export function getLesson(db: ReviewDb, lessonId: string) {
  return db.get<Record<string, SqlValue>>('SELECT * FROM improvement_lessons WHERE lesson_id = ?', [lessonId]);
}

export function whatIfLegs(db: ReviewDb, from: string | null, to: string | null) {
  return db.all<{
    leg_id: string;
    result: GradeName | null;
    action: string;
    american_price: number | null;
    fair_prob: number | null;
    fair_method: string | null;
    implied_prob: number | null;
    model_prob: number | null;
    sport: string;
    league: string | null;
    market: string;
    confidence: number | null;
    hold_pct: number | null;
    kickoff: string;
  }>(
    `SELECT l.leg_id, COALESCE(o.result, 'pending') AS result, l.action, l.american_price, l.fair_prob,
            l.fair_method, l.implied_prob, l.model_prob, l.sport, l.league, l.market, l.confidence, l.hold_pct,
            l.kickoff
     FROM predicted_legs l
     LEFT JOIN leg_outcomes o ON o.leg_id = l.leg_id
     WHERE l.gradeable = 1 AND l.removed_at IS NULL AND l.action IN ('take','lean','pass','dropped')
       AND (? IS NULL OR l.kickoff >= ?) AND (? IS NULL OR l.kickoff < ?)`,
    [from, from, to, to],
  );
}

export function whatIfParlays(db: ReviewDb) {
  return db.all<{
    parlay_id: string;
    result: string | null;
    leg_count: number;
    leg_id: string | null;
  }>(
    `SELECT p.parlay_id, o.result, p.leg_count, pl.leg_id
     FROM predicted_parlays p
     LEFT JOIN parlay_outcomes o ON o.parlay_id = p.parlay_id
     LEFT JOIN parlay_legs pl ON pl.parlay_id = p.parlay_id
     ORDER BY p.parlay_id, pl.position`,
  );
}

export function exportLegCsv(db: ReviewDb) {
  const rows = db.all<Record<string, SqlValue>>(
    `SELECT l.leg_id, l.run_id, l.sport, l.league, l.market, l.action, COALESCE(o.result, 'pending') AS result,
            l.american_price, l.implied_prob, l.team, l.kickoff
     FROM predicted_legs l
     LEFT JOIN leg_outcomes o ON o.leg_id = l.leg_id
     WHERE l.gradeable = 1 AND l.removed_at IS NULL
     ORDER BY l.kickoff
     LIMIT 20000`,
  );
  const headers = [
    'leg_id',
    'run_id',
    'sport',
    'league',
    'market',
    'action',
    'result',
    'american_price',
    'implied_prob',
    'team',
    'kickoff',
  ];
  const lines = [headers.join(',')];
  for (const row of rows) {
    lines.push(headers.map((header) => csvCell(row[header])).join(','));
  }
  return `${lines.join('\n')}\n`;
}

function csvCell(value: unknown) {
  let text =
    value == null
      ? ''
      : String(value)
          .replace(/https?:\/\/\S+/gi, '')
          .replace(/apiKey(?:=|%3D)\S*/gi, '');
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function listRunIds(db: ReviewDb) {
  return db
    .all<{ run_id: string }>('SELECT run_id FROM runs ORDER BY saved_at DESC LIMIT 5000')
    .map((row) => row.run_id);
}

export function topTags(db: ReviewDb, runId: string) {
  return db
    .all<{ tag: string }>(
      `SELECT tag,
            MIN(CASE severity WHEN 'critical' THEN 0 WHEN 'warn' THEN 1 ELSE 2 END) AS rank,
            COUNT(*) AS n
     FROM diagnostic_tag_legs WHERE run_id = ?
     GROUP BY tag
     ORDER BY rank, n DESC, tag
     LIMIT 2`,
      [runId],
    )
    .map((row) => row.tag);
}
