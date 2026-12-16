import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import type { LessonDto } from '../../../../shared/review-contracts.js';
import { Button } from '../../components/Button';
import styles from './review.module.css';

const STATUSES = ['open', 'validated', 'applied', 'rejected'] as const;

function hitText(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return '—';
  return `${Math.round(value * 100)}%`;
}

function titleCase(value: string) {
  return value
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
    .join(' ');
}

/**
 * The server still sends the older validateReason wording; show the
 * plain-language version for the known strings, anything else verbatim.
 */
function validateReasonText(reason: string) {
  if (
    reason === 'Needs a what-if on at least 20 legs and a holdout that still helps.' ||
    reason === 'Needs a what-if on at least 20 holdout legs and a holdout that still helps.'
  ) {
    return 'Not ready to validate: run a what-if over at least 20 legs and pick a holdout date where it still helps.';
  }
  return reason;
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
  validateBusy,
}: {
  lesson: Pick<LessonDto, 'title' | 'body' | 'status' | 'category' | 'validatable' | 'validateReason'> &
    Partial<
      Pick<LessonDto, 'lessonId' | 'scope' | 'evidenceCount' | 'validation' | 'appliedRef' | 'origin' | 'runIds'>
    >;
  onValidate?: (id: string, holdoutDate: string) => void;
  onPatch?: (id: string, patch: LessonPatch) => void;
  patchBusy?: boolean;
  validateBusy?: boolean;
}) {
  const [holdout, setHoldout] = useState('');
  const [status, setStatus] = useState<LessonDto['status']>(lesson.status);
  const [appliedRef, setAppliedRef] = useState(lesson.appliedRef ?? '');
  const lessonId = lesson.lessonId;
  // A refetch after Save/Validate brings the server's status back through
  // props; without this the select keeps showing (and re-saving) the old one.
  // biome-ignore lint/correctness/useExhaustiveDependencies: lessonId is the reset trigger when a different lesson is shown
  useEffect(() => {
    setStatus(lesson.status);
    setAppliedRef(lesson.appliedRef ?? '');
  }, [lesson.lessonId, lesson.status, lesson.appliedRef]);
  const scope = scopeText(lesson.scope);
  const validation = lesson.validation ?? null;
  const appliedHelpId = useId();
  const unchanged = status === lesson.status && appliedRef === (lesson.appliedRef ?? '');
  const needsAppliedRef = status === 'applied' && appliedRef.trim() === '';
  const saveDisabled = patchBusy || !onPatch || unchanged || needsAppliedRef;
  return (
    <article className={styles.card} data-pane="">
      <h3>{lesson.title}</h3>
      <p>
        {titleCase(lesson.category)} · {titleCase(lesson.status)}
      </p>
      <p>{lesson.body}</p>
      {scope ? <p>Scope: {scope}</p> : null}
      <p>Evidence: {lesson.evidenceCount ? lesson.evidenceCount : 'none recorded yet'}</p>
      {validation ? (
        <p>
          Validation: Before {hitText(validation.before?.hitRate)} → after {hitText(validation.after?.hitRate)}
          {validation.holdout
            ? ` · ${validation.holdout.helped ? 'held up on later games' : 'did not hold up on later games'} · ${validation.holdout.affected} changed, ${validation.holdout.decided} with a result`
            : ''}
        </p>
      ) : null}
      {lesson.appliedRef ? <p className={styles.muted}>Applied in: {lesson.appliedRef}</p> : null}
      {lesson.origin ? (
        <p className={styles.muted}>
          {lesson.origin === 'human' ? 'Added by you' : `Origin: ${titleCase(lesson.origin)}`}
        </p>
      ) : null}
      {lesson.runIds?.length ? (
        <p>
          Runs:{' '}
          {lesson.runIds.map((runId, index) => (
            <span key={runId}>
              {index > 0 ? ' ' : null}
              <Link to={`/review/runs/${runId}`} title={runId}>
                Review run …{runId.slice(-6)}
              </Link>
            </span>
          ))}
        </p>
      ) : null}
      {lessonId ? (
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
                  {value.charAt(0).toUpperCase()}
                  {value.slice(1)}
                </option>
              ))}
            </select>
          </label>
          {status === 'applied' ? (
            <label className={styles.field}>
              Where it was applied (PR, commit, or note)
              <input
                aria-label="Where it was applied (PR, commit, or note)"
                aria-describedby={needsAppliedRef ? appliedHelpId : undefined}
                type="text"
                value={appliedRef}
                onChange={(event) => setAppliedRef(event.target.value)}
              />
            </label>
          ) : null}
          {needsAppliedRef ? <p id={appliedHelpId}>Add where it was applied first.</p> : null}
          <Button
            variant="ghost"
            disabled={saveDisabled}
            aria-busy={patchBusy || undefined}
            aria-describedby={needsAppliedRef ? appliedHelpId : undefined}
            onClick={() => {
              const patch: LessonPatch = { status };
              if (status === 'applied' && appliedRef.trim()) patch.appliedRef = appliedRef.trim();
              onPatch?.(lessonId, patch);
            }}
          >
            {patchBusy ? 'Saving status…' : 'Save status'}
          </Button>
        </>
      ) : null}
      {lesson.status === 'open' ? (
        <>
          <label className={styles.field}>
            Holdout date
            <input
              aria-label={`Holdout date for ${lesson.title}`}
              type="date"
              value={holdout}
              onChange={(event) => setHoldout(event.target.value)}
            />
          </label>
          <Button
            variant="ghost"
            disabled={!holdout || !lesson.lessonId || validateBusy}
            aria-busy={validateBusy || undefined}
            onClick={() => {
              if (holdout && lesson.lessonId) onValidate?.(lesson.lessonId, holdout);
            }}
          >
            {validateBusy ? 'Validating…' : 'Validate with holdout'}
          </Button>
          {lesson.validatable && !holdout ? <p>Pick a holdout date, then press Validate with holdout.</p> : null}
          {!lesson.validatable && lesson.validateReason ? <p>{validateReasonText(lesson.validateReason)}</p> : null}
        </>
      ) : null}
    </article>
  );
}
