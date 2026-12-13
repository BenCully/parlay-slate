import type { ReviewDb } from '../db.js';
import { backupRecords } from './lessons.js';

export function exportRows(db: ReviewDb) {
  const legs = db.all<Record<string, unknown>>(
    `SELECT l.*, o.result AS outcome, o.actual_value, o.actual_text, o.source AS outcome_source, o.override_note
     FROM predicted_legs l
     LEFT JOIN leg_outcomes o ON o.leg_id = l.leg_id
     ORDER BY l.kickoff, l.leg_id`,
  );
  const records = backupRecords(db);
  return { legs, ...records };
}
