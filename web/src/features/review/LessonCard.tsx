import { useState } from 'react';
import type { LessonDto } from '../../../../shared/review-contracts.js';
import { Button } from '../../components/Button';
import styles from './review.module.css';

export function LessonCard({
  lesson,
  onValidate,
}: {
  lesson: Pick<LessonDto, 'title' | 'body' | 'status' | 'category' | 'validatable' | 'validateReason'> & { lessonId?: string };
  onValidate?: (id: string, holdoutDate: string) => void;
}) {
  const [holdout, setHoldout] = useState('');
  return (
    <article className={styles.card}>
      <h3>{lesson.title}</h3>
      <p>{lesson.category} · {lesson.status}</p>
      <p>{lesson.body}</p>
      {lesson.status === 'open' ? (
        <label className={styles.field}>Holdout date
          <input aria-label={`Holdout date for ${lesson.title}`} type="date" value={holdout} onChange={(event) => setHoldout(event.target.value)} />
        </label>
      ) : null}
      <Button variant="ghost" disabled={!lesson.validatable && !holdout} onClick={() => { if (holdout && lesson.lessonId) onValidate?.(lesson.lessonId, holdout); }}>Mark validated</Button>
      {!lesson.validatable && lesson.validateReason ? <p>{lesson.validateReason}</p> : null}
    </article>
  );
}
