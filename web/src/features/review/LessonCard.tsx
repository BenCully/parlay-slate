import type { LessonDto } from '../../../../shared/review-contracts.js';
import { Button } from '../../components/Button';
import styles from './review.module.css';

export function LessonCard({ lesson }: { lesson: Pick<LessonDto, 'title' | 'body' | 'status' | 'category' | 'validatable' | 'validateReason'> }) {
  return (
    <article className={styles.card}>
      <h3>{lesson.title}</h3>
      <p>{lesson.category} · {lesson.status}</p>
      <p>{lesson.body}</p>
      <Button variant="ghost" disabled={!lesson.validatable}>Mark validated</Button>
      {!lesson.validatable && lesson.validateReason ? <p>{lesson.validateReason}</p> : null}
    </article>
  );
}
