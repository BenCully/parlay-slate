import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { LessonDto } from '../../../../shared/review-contracts.js';
import { Button } from '../../components/Button';
import styles from './review.module.css';

const STATUSES = ['open', 'validated', 'applied', 'rejected'] as const;

function hitText(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return '—';
  return `${Math.round(value * 100)}%`;
}

function scopeText(scope: Record<string, unknown> | undefined) {
  if (!scope) return '';
  return Object.entries(scope)
    .map(
      ([key, value]) =>
        `${key}: ${typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : JSON.stringify(value)}`,
    )
    .join(' · ');
}

export type LessonPatch = { status?: LessonDto['status']; appliedRef?: string };

export function LessonCard({
  lesson,
  onValidate,
  onPatch,
  patchBusy,
}: {
  lesson: Pick<LessonDto, 'title' | 'body' | 'status' | 'category' | 'validatable' | 'validateReason'> &
    Partial<
      Pick<LessonDto, 'lessonId' | 'scope' | 'evidenceCount' | 'validation' | 'appliedRef' | 'origin' | 'runIds'>
    >;
  onValidate?: (id: string, holdoutDate: string) => void;
  onPatch?: (id: string, patch: LessonPatch) => void;
  patchBusy?: boolean;
}) {
  const [holdout, setHoldout] = useState('');
  const [status, setStatus] = useState<LessonDto['status']>(lesson.status);
  const [appliedRef, setAppliedRef] = useState(lesson.appliedRef ?? '');
  // A refetch after Save/Validate brings the server's status back through
  // props; without this the select keeps showing (and re-saving) the old one.
  useEffect(() => {
    setStatus(lesson.status);
    setAppliedRef(lesson.appliedRef ?? '');
  }, [lesson.lessonId, lesson.status, lesson.appliedRef]);
  const scope = scopeText(lesson.scope);
  const validation = lesson.validation ?? null;
  return (
    <article className={styles.card} data-pane="">
      <h3>{lesson.title}</h3>
      <p>
        {lesson.category} · {lesson.status}
      </p>
      <p>{lesson.body}</p>
      {scope ? <p>Scope: {scope}</p> : null}
      {lesson.evidenceCount != null ? <p>Evidence: {lesson.evidenceCount}</p> : null}
      {validation ? (
        <p>
          Validation: Before {hitText(validation.before?.hitRate)} → after {hitText(validation.after?.hitRate)}
          {validation.holdout
            ? ` · holdout ${validation.holdout.helped ? 'helped' : 'did not help'} · ${validation.holdout.affected} affected, ${validation.holdout.decided} decided`
            : ''}
        </p>
      ) : null}
      {lesson.appliedRef ? <p className={styles.muted}>Applied: {lesson.appliedRef}</p> : null}
      {lesson.origin ? <p className={styles.muted}>Origin: {lesson.origin}</p> : null}
      {lesson.runIds?.length ? (
        <p>
          Runs:{' '}
          {lesson.runIds.map((runId, index) => (
            <span key={runId}>
              {index > 0 ? ' ' : null}
              <Link to={`/review/runs/${runId}`}>{runId}</Link>
            </span>
          ))}
        </p>
      ) : null}
      {lesson.lessonId ? (
        <>
          <label className={styles.field}>
            Status
            <select
              aria-label="Status"
              value={status}
              onChange={(event) => setStatus(event.target.value as LessonDto['status'])}
            >
              {STATUSES.map((value) => (
                <option key={value} value={value}>
                  {value[0]!.toUpperCase()}
                  {value.slice(1)}
                </option>
              ))}
            </select>
          </label>
          {status === 'applied' ? (
            <label className={styles.field}>
              Applied reference
              <input
                aria-label="Applied reference"
                type="text"
                value={appliedRef}
                onChange={(event) => setAppliedRef(event.target.value)}
              />
            </label>
          ) : null}
          <Button
            variant="ghost"
            disabled={patchBusy || !onPatch}
            onClick={() => {
              const patch: LessonPatch = { status };
              if (status === 'applied' && appliedRef.trim()) patch.appliedRef = appliedRef.trim();
              onPatch?.(lesson.lessonId!, patch);
            }}
          >
            Save status
          </Button>
        </>
      ) : null}
      {lesson.status === 'open' ? (
        <label className={styles.field}>
          Holdout date
          <input
            aria-label={`Holdout date for ${lesson.title}`}
            type="date"
            value={holdout}
            onChange={(event) => setHoldout(event.target.value)}
          />
        </label>
      ) : null}
      <Button
        variant="ghost"
        disabled={!holdout || !lesson.lessonId}
        onClick={() => {
          if (holdout && lesson.lessonId) onValidate?.(lesson.lessonId, holdout);
        }}
      >
        Mark validated
      </Button>
      {lesson.validatable && !holdout ? <p>Enter a holdout date to validate.</p> : null}
      {!lesson.validatable && lesson.validateReason ? <p>{lesson.validateReason}</p> : null}
    </article>
  );
}
