import { NavLink, useSearchParams } from 'react-router-dom';
import styles from './results.module.css';
import { sharedSearch } from './search-params';

/** Analytics and Review keep the same date, model, and sport filters. */
export function ResultsSwitch() {
  const [params] = useSearchParams();
  // REVIEW-19: both destinations keep ?view= (playbook/runs) so the
  // Analytics -> Review round-trip does not reset the Review tab. Analytics
  // ignores view in its API query but carries it in the URL for Review.
  const analyticsSearch = sharedSearch(params, ['view']).toString();
  const suffix = analyticsSearch ? `?${analyticsSearch}` : '';
  const reviewSearch = sharedSearch(params, ['view']).toString();
  const reviewSuffix = reviewSearch ? `?${reviewSearch}` : '';
  return (
    <nav aria-label="Results views" className={styles.switch}>
      <NavLink to={`/analytics${suffix}`} className={({ isActive }) => `${styles.link} ${isActive ? styles.on : ''}`}>
        Analytics
      </NavLink>
      <NavLink
        to={`/review${reviewSuffix}`}
        className={({ isActive }) => `${styles.link} ${isActive ? styles.on : ''}`}
      >
        Review
      </NavLink>
    </nav>
  );
}
