import { NavLink, useSearchParams } from 'react-router-dom';
import styles from './results.module.css';

const SHARED = ['from', 'to', 'model', 'sport'] as const;

export function sharedSearch(params: URLSearchParams) {
  const next = new URLSearchParams();
  for (const key of SHARED) {
    const value = params.get(key);
    if (value) next.set(key, value);
  }
  return next;
}

/** Analytics and Review keep the same date, model, and sport filters. */
export function ResultsSwitch() {
  const [params] = useSearchParams();
  const search = sharedSearch(params).toString();
  const suffix = search ? `?${search}` : '';
  return (
    <nav aria-label="Results views" className={styles.switch}>
      <NavLink to={`/analytics${suffix}`} className={({ isActive }) => `${styles.link} ${isActive ? styles.on : ''}`}>Analytics</NavLink>
      <NavLink to={`/review${suffix}`} className={({ isActive }) => `${styles.link} ${isActive ? styles.on : ''}`}>Review</NavLink>
    </nav>
  );
}
