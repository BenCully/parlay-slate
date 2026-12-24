import { useSearchParams } from 'react-router-dom';
import styles from './review.module.css';
import { DIAGNOSTIC_TAGS } from './tag-labels';

const REVIEW_RUN_FILTER_PARAMS = ['grade', 'tag', 'from', 'to', 'model', 'sport'] as const;

export function hasActiveReviewFilters(params: URLSearchParams) {
  return REVIEW_RUN_FILTER_PARAMS.some((name) => {
    const value = params.get(name);
    return value != null && value !== '' && !(name === 'grade' && value === 'all');
  });
}

export function clearFilters(params: URLSearchParams) {
  const next = new URLSearchParams(params);
  for (const name of REVIEW_RUN_FILTER_PARAMS) next.delete(name);
  return next;
}

export function ReviewRunFilters() {
  const [params, setParams] = useSearchParams();
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const rangeInvalid = Boolean(from && to && from > to);
  function set(name: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    setParams(next, { replace: true });
  }
  return (
    <>
      <div className={styles.bar}>
        <label className={styles.field}>
          Grade
          <select
            aria-label="Grade"
            value={params.get('grade') ?? 'all'}
            onChange={(event) => set('grade', event.target.value === 'all' ? '' : event.target.value)}
          >
            <option value="all">All grades</option>
            <option value="ungraded">Ungraded</option>
            <option value="partial">Partial</option>
            <option value="graded">Graded</option>
            <option value="not-gradeable">Not gradeable</option>
          </select>
        </label>
        <label className={styles.field}>
          From
          <input aria-label="From" type="date" value={from} onChange={(event) => set('from', event.target.value)} />
        </label>
        <label className={styles.field}>
          To
          <input aria-label="To" type="date" value={to} onChange={(event) => set('to', event.target.value)} />
        </label>
        <label className={styles.field}>
          Model
          <select
            aria-label="Model"
            value={params.get('model') ?? ''}
            onChange={(event) => set('model', event.target.value)}
          >
            <option value="">All</option>
            <option value="jev">Jev</option>
            <option value="tail-jev">Tail-Jev</option>
          </select>
        </label>
        <label className={styles.field}>
          Sport
          <select
            aria-label="Sport"
            value={params.get('sport') ?? ''}
            onChange={(event) => set('sport', event.target.value)}
          >
            <option value="">All sports</option>
            <option value="football">Football</option>
            <option value="soccer">Soccer</option>
            <option value="hockey">Hockey</option>
            <option value="basketball">Basketball</option>
            <option value="baseball">Baseball</option>
            <option value="f1">Formula 1</option>
          </select>
        </label>
        <label className={styles.field}>
          Tag
          <select aria-label="Tag" value={params.get('tag') ?? ''} onChange={(event) => set('tag', event.target.value)}>
            <option value="">All tags</option>
            {DIAGNOSTIC_TAGS.map((tag) => (
              <option key={tag.id} value={tag.id}>
                {tag.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {rangeInvalid ? (
        <p role="alert" className={styles.error}>
          From ≤ To.
        </p>
      ) : null}
    </>
  );
}
