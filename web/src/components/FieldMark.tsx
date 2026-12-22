import { type CSSProperties, type ReactNode, useDeferredValue, ViewTransition } from 'react';
import styles from './field-mark.module.css';

const COLS = 5;
const ROWS = 4;
const DOTS = Array.from({ length: COLS * ROWS }, (_, index) => ({
  col: index % COLS,
  row: Math.floor(index / COLS),
}));

function cx(x: number) {
  return 20 + x * 32;
}

function cy(y: number) {
  return 12 + y * 13.5;
}

export function FieldMark({ label, size = 'default' }: { label: string; size?: 'default' | 'compact' }) {
  return (
    <div className={styles.well} aria-busy="true" data-field-mark={size}>
      <p className="sr">{label}</p>
      <svg
        className={size === 'compact' ? `${styles.mark} ${styles.compact}` : styles.mark}
        viewBox="0 0 168 64"
        aria-hidden="true"
        focusable="false"
      >
        <g className={styles.cloud}>
          {DOTS.map((dot) => {
            const delay = { '--col': String(dot.col), '--row': String(dot.row) } as CSSProperties;
            return (
              <g key={`${dot.col}-${dot.row}`} data-dot="" style={delay}>
                <circle className={`${styles.dot} ${styles.mint}`} cx={cx(dot.col)} cy={cy(dot.row)} r="3.2" />
                <circle className={`${styles.dot} ${styles.ice}`} cx={cx(dot.col)} cy={cy(dot.row)} r="3.2" />
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}

/** Mark and incoming block share one transition name so only this slot fades. */
export function FieldSwap({
  pending,
  label,
  size = 'default',
  children,
}: {
  pending: boolean;
  label: string;
  size?: 'default' | 'compact';
  children: ReactNode;
}) {
  // A <ViewTransition> only fires on an async update, and a query flag flips
  // synchronously. Deferring the flag by one render keeps the swap inside a
  // transition, so the slot always cross-fades on `--dur-hover` (180ms) on
  // the existing ease, whatever committed the change.
  const deferredPending = useDeferredValue(pending);
  return (
    <ViewTransition name="auto" default="field-fade">
      {deferredPending ? <FieldMark label={label} size={size} /> : children}
    </ViewTransition>
  );
}

export function FieldOverlay({ show, label }: { show: boolean; label: string }) {
  if (!show) return null;
  return (
    <div className={styles.overlay}>
      <FieldMark label={label} />
    </div>
  );
}

export const fieldResultsClass = styles.results;
