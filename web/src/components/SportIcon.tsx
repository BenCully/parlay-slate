import type { CSSProperties } from 'react';
import type { SportId } from '../features/sport-id';
import styles from './sport-icon.module.css';

/** Simple stroke pictograms. The readable name sits beside the icon. */
export function SportIcon({ sport, style }: { sport: SportId; style?: CSSProperties }) {
  return (
    <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true" style={style}>
      {sport === 'football' ? <Football /> : null}
      {sport === 'soccer' ? <Soccer /> : null}
      {sport === 'hockey' ? <Hockey /> : null}
      {sport === 'basketball' ? <Basketball /> : null}
      {sport === 'baseball' ? <Baseball /> : null}
      {sport === 'f1' ? <Wheel /> : null}
    </svg>
  );
}

function Football() {
  return (
    <g fill="none" stroke="currentColor" strokeWidth="1.6">
      <ellipse cx="12" cy="12" rx="8" ry="5.2" transform="rotate(-28 12 12)" />
      <path d="M10.2 10.2 13.8 13.8" />
      <path d="M9.6 12.2h1.4M12.8 11.6h1.4" />
    </g>
  );
}

function Soccer() {
  return (
    <g fill="none" stroke="currentColor" strokeWidth="1.6">
      <circle cx="12" cy="12" r="7.2" />
      <path d="M12 7.2 14.6 9.4 13.6 12.6H10.4L9.4 9.4Z" />
      <path d="M12 7.2V4.8M14.6 9.4 17.4 8.2M13.6 12.6 15.6 16.2M10.4 12.6 8.4 16.2M9.4 9.4 6.6 8.2" />
    </g>
  );
}

function Hockey() {
  return (
    <g fill="none" stroke="currentColor" strokeWidth="1.6">
      <ellipse cx="12" cy="12" rx="7.4" ry="3.4" />
      <path d="M5.2 12h13.6" />
    </g>
  );
}

function Basketball() {
  return (
    <g fill="none" stroke="currentColor" strokeWidth="1.6">
      <circle cx="12" cy="12" r="7.2" />
      <path d="M12 4.8v14.4M4.8 12h14.4M6.6 7.2c2.2 1.6 3.6 3 3.6 4.8s-1.4 3.2-3.6 4.8M17.4 7.2c-2.2 1.6-3.6 3-3.6 4.8s1.4 3.2 3.6 4.8" />
    </g>
  );
}

function Baseball() {
  return (
    <g fill="none" stroke="currentColor" strokeWidth="1.6">
      <circle cx="12" cy="12" r="7.2" />
      <path d="M8.2 6.6c1.6 1.8 1.6 9 0 10.8M15.8 6.6c-1.6 1.8-1.6 9 0 10.8" />
    </g>
  );
}

function Wheel() {
  return (
    <g fill="none" stroke="currentColor" strokeWidth="1.6">
      <circle cx="12" cy="12" r="7.2" />
      <circle cx="12" cy="12" r="2.2" />
      <path d="M12 4.8v3.2M12 16v3.2M4.8 12h3.2M16 12h3.2" />
    </g>
  );
}
