import type { ReviewDb, SqlValue } from './db.js';
import { withTx } from './db.js';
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
    [
      id,
      input.title,
      input.body,
      input.category,
      input.targetArea,
      JSON.stringify(input.scope ?? {}),
      JSON.stringify(input.evidence ?? []),
      input.origin ?? 'human',
      now,
      now,
    ],
  );
  if (input.runId) {
    db.run('INSERT INTO lesson_links (lesson_id, run_id) VALUES (?, ?)', [id, input.runId]);
  }
  return id;
}

const TRANSITIONS: Record<LessonStatus, readonly LessonStatus[]> = {
  open: ['validated', 'rejected'],
  validated: ['applied', 'rejected', 'open'],
  applied: ['rejected'],
  rejected: [],
};

const HOLDOUT_AFFECTED_MIN = 20;

export type LessonPatch = {
  title?: string;
  body?: string;
  scope?: unknown;
  status?: LessonStatus;
  validation?: unknown;
  appliedRef?: string | null;
  actor?: string | null;
};

export function updateLesson(
  db: ReviewDb,
  id: string,
  patch: { title?: string; body?: string; scope?: unknown; actor?: string | null },
) {
  const now = stampIso();
  db.run(
    `UPDATE improvement_lessons
     SET title = COALESCE(:title, title),
         body = COALESCE(:body, body),
         scope_json = COALESCE(:scope, scope_json),
         changed_by = COALESCE(:actor, changed_by),
         updated_at = :updated
     WHERE lesson_id = :id`,
    {
      title: patch.title ?? null,
      body: patch.body ?? null,
      scope: patch.scope == null ? null : JSON.stringify(patch.scope),
      actor: patch.actor ?? null,
      updated: now,
      id,
    } as Record<string, SqlValue>,
  );
}

export function setLessonStatus(
  db: ReviewDb,
  id: string,
  status: LessonStatus,
  extra: { validation?: unknown; appliedRef?: string | null; actor?: string | null } = {},
) {
  withTx(db, () => {
    applyLessonStatus(db, id, status, extra);
  });
}

/** Title and status land together. A rejected status change rolls the title back. */
export function patchLesson(db: ReviewDb, id: string, patch: LessonPatch) {
  withTx(db, () => {
    const current = lessonStatus(db, id);
    if (patch.status && patch.status !== current) assertTransition(current, patch.status, patch);
    if (patch.title != null || patch.body != null || patch.scope != null) {
      updateLesson(db, id, patch);
    }
    if (patch.status && patch.status !== current) applyLessonStatus(db, id, patch.status, patch, current);
  });
}

function lessonStatus(db: ReviewDb, id: string) {
  const row = db.get<{ status: LessonStatus }>('SELECT status FROM improvement_lessons WHERE lesson_id = ?', [id]);
  if (!row) throw new Error('LESSON_NOT_FOUND');
  return row.status;
}

function assertTransition(
  current: LessonStatus,
  status: LessonStatus,
  extra: { validation?: unknown; appliedRef?: string | null },
) {
  if (!TRANSITIONS[current].includes(status)) throw new Error('LESSON_BAD_TRANSITION');
  if (status === 'validated') assertValidatable(extra.validation);
  if (status === 'applied' && !extra.appliedRef) throw new Error('applied requires applied_ref');
}

function assertValidatable(validation: unknown) {
  const parsed = validation as { holdout?: { helped?: boolean; affected?: number; decided?: number } } | undefined;
  if (!parsed) throw new Error('validated requires validation_json');
  const affected = parsed.holdout?.affected ?? 0;
  const decided = parsed.holdout?.decided ?? 0;
  if (affected < HOLDOUT_AFFECTED_MIN || decided < 10 || parsed.holdout?.helped !== true) {
    throw new Error('LESSON_NOT_VALIDATABLE');
  }
}

function applyLessonStatus(
  db: ReviewDb,
  id: string,
  status: LessonStatus,
  extra: { validation?: unknown; appliedRef?: string | null; actor?: string | null },
  known?: LessonStatus,
) {
  const current = known ?? lessonStatus(db, id);
  if (current !== status) assertTransition(current, status, extra);
  const now = stampIso();
  db.run(
    `UPDATE improvement_lessons
     SET status = :status,
         validation_json = COALESCE(:validation, validation_json),
         applied_ref = COALESCE(:applied, applied_ref),
         changed_by = :actor,
         updated_at = :updated
     WHERE lesson_id = :id`,
    {
      status,
      validation: extra.validation == null ? null : JSON.stringify(extra.validation),
      applied: extra.appliedRef ?? null,
      actor: extra.actor || 'local',
      updated: now,
      id,
    } as Record<string, SqlValue>,
  );
}
