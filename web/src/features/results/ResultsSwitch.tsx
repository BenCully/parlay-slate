import { NavLink, useSearchParams } from 'react-router-dom';
import styles from './results.module.css';
import { SHARED_KEYS, sharedSearch } from './search-params';

export { SHARED_KEYS, sharedSearch };

/** Analytics and Review keep the same date, model, and sport filters. */
export function ResultsSwitch() {
  const [params] = useSearchParams();
  const search = sharedSearch(params).toString();
  const suffix = search ? `?${search}` : '';
  return (
    <nav aria-label="Results views" className={styles.switch}>
      <NavLink to={`/analytics${suffix}`} className={({ isActive }) => `${styles.link} ${isActive ? styles.on : ''}`}>
        Analytics
      </NavLink>
      <NavLink to={`/review${suffix}`} className={({ isActive }) => `${styles.link} ${isActive ? styles.on : ''}`}>
        Review
      </NavLink>
    </nav>
  );
}
