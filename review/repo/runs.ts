import type { ReviewDb, SqlValue } from '../db.js';

export type RunRow = {
  run_id: string;
  source_path: string;
  source_kind: string;
  content_hash: string;
  schema_version: number | null;
  provenance: string;
  status: string;
  started_at: string | null;
  saved_at: string;
  slate_day: string | null;
  odds_day: string | null;
  odds_at: string | null;
  mode: string | null;
  model: string | null;
  provider_models: string | null;
  prompt_versions: string | null;
  odds_source: string | null;
  gates_json: string | null;
  risk_level: number | null;
  policy_version: string | null;
  config_fingerprint: string;
  sports_json: string;
  leg_count: number;
  parlay_count: number;
  input_tokens: number | null;
  output_tokens: number | null;
  raw_snapshot: string | null;
  grade_state: string;
  graded_at: string | null;
  imported_at: string;
  updated_at: string;
  weather_on: number | null;
};

const RUN_COLUMNS = [
  'run_id',
  'source_path',
  'source_kind',
  'content_hash',
  'schema_version',
  'provenance',
  'status',
  'started_at',
  'saved_at',
  'slate_day',
  'odds_day',
  'odds_at',
  'mode',
  'model',
  'provider_models',
  'prompt_versions',
  'odds_source',
  'gates_json',
  'risk_level',
  'policy_version',
  'config_fingerprint',
  'sports_json',
  'leg_count',
  'parlay_count',
  'input_tokens',
  'output_tokens',
  'raw_snapshot',
  'grade_state',
  'graded_at',
  'imported_at',
  'updated_at',
  'weather_on',
] as const;

export function getRun(db: ReviewDb, runId: string) {
  return db.get<RunRow>('SELECT * FROM runs WHERE run_id = ?', [runId]);
}

export function getSource(db: ReviewDb, runId: string, sourcePath: string) {
  return db.get<{ content_hash: string }>('SELECT content_hash FROM run_sources WHERE run_id = ? AND source_path = ?', [
    runId,
    sourcePath,
  ]);
}

export function upsertRun(db: ReviewDb, row: RunRow) {
  const insert = RUN_COLUMNS.map((column) => `:${column}`).join(', ');
  const update = RUN_COLUMNS.filter((column) => column !== 'run_id' && column !== 'imported_at')
    .map((column) => `${column} = excluded.${column}`)
    .join(', ');
  db.run(
    `INSERT INTO runs (${RUN_COLUMNS.join(', ')}) VALUES (${insert})
     ON CONFLICT(run_id) DO UPDATE SET ${update}`,
    row as unknown as Record<string, SqlValue>,
  );
}

export function touchSource(db: ReviewDb, runId: string, sourcePath: string, contentHash: string, seenAt: string) {
  db.run(
    `INSERT INTO run_sources (run_id, source_path, content_hash, seen_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(run_id, source_path) DO UPDATE SET content_hash = excluded.content_hash, seen_at = excluded.seen_at`,
    [runId, sourcePath, contentHash, seenAt],
  );
}

export function setGradeState(
  db: ReviewDb,
  runId: string,
  gradeState: string,
  gradedAt: string | null,
  updatedAt: string,
) {
  db.run('UPDATE runs SET grade_state = ?, graded_at = ?, updated_at = ? WHERE run_id = ?', [
    gradeState,
    gradedAt,
    updatedAt,
    runId,
  ]);
}
