import type { ReviewDb } from '../db.js';

export function backupRecords(db: ReviewDb) {
  return {
    lessons: db.all<Record<string, unknown>>('SELECT * FROM improvement_lessons ORDER BY created_at'),
    overrides: db.all<Record<string, unknown>>(
      `SELECT * FROM leg_outcomes WHERE source = 'manual' ORDER BY updated_at`,
    ),
    notes: db.all<Record<string, unknown>>('SELECT * FROM run_notes ORDER BY updated_at'),
  };
}
