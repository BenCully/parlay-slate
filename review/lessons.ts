import type { ReviewDb, SqlValue } from './db.js';
import { lessonId } from './ids.js';
import { stampIso } from './time.js';

export type LessonStatus = 'open' | 'validated' | 'applied' | 'rejected';

export type LessonInput = {
  title: string;
  body: string;
  category: string;
  targetArea: string;
  origin?: 'human' | 'deterministic' | 'critique';
  scope?: unknown;
  evidence?: unknown;
  runId?: string | null;
};

export function createLesson(db: ReviewDb, input: LessonInput) {
  const id = lessonId();
  const now = stampIso();
  db.run(
    `INSERT INTO improvement_lessons (
      lesson_id, title, body, category, target_area, status, scope_json, evidence_json, origin, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?)`,
    [id, input.title, input.body, input.category, input.targetArea, JSON.stringify(input.scope ?? {}), JSON.stringify(input.evidence ?? []), input.origin ?? 'human', now, now],
  );
  if (input.runId) {
    db.run('INSERT INTO lesson_links (lesson_id, run_id) VALUES (?, ?)', [id, input.runId]);
  }
  return id;
}

export function updateLesson(db: ReviewDb, id: string, patch: { title?: string; body?: string; scope?: unknown }) {
  const now = stampIso();
  db.run(
    `UPDATE improvement_lessons
     SET title = COALESCE(:title, title),
         body = COALESCE(:body, body),
         scope_json = COALESCE(:scope, scope_json),
         updated_at = :updated
     WHERE lesson_id = :id`,
    {
      title: patch.title ?? null,
      body: patch.body ?? null,
      scope: patch.scope == null ? null : JSON.stringify(patch.scope),
      updated: now,
      id,
    } as Record<string, SqlValue>,
  );
}

export function setLessonStatus(db: ReviewDb, id: string, status: LessonStatus, extra: { validation?: unknown; appliedRef?: string | null } = {}) {
  if (status === 'validated') {
    const validation = extra.validation as { nAffected?: number; holdout?: { helped?: boolean } } | undefined;
    if (!validation) throw new Error('validated requires validation_json');
    if ((validation.nAffected ?? 0) < 20 || validation.holdout?.helped !== true) {
      throw new Error('LESSON_NOT_VALIDATABLE');
    }
  }
  if (status === 'applied' && !extra.appliedRef) throw new Error('applied requires applied_ref');
  const now = stampIso();
  db.run(
    `UPDATE improvement_lessons
     SET status = :status,
         validation_json = COALESCE(:validation, validation_json),
         applied_ref = COALESCE(:applied, applied_ref),
         updated_at = :updated
     WHERE lesson_id = :id`,
    {
      status,
      validation: extra.validation == null ? null : JSON.stringify(extra.validation),
      applied: extra.appliedRef ?? null,
      updated: now,
      id,
    } as Record<string, SqlValue>,
  );
}
