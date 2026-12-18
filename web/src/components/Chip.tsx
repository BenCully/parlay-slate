import type { ReactNode } from 'react';
import styles from './chip.module.css';

/**
 * Pressable pill (C-6): the one toggle-pill implementation. Pressed state is
 * the shared accent tint; callers keep the 44px target via min-height.
 */
export function Chip({
  pressed,
  onPressedChange,
  label,
  children,
  className,
}: {
  pressed: boolean;
  onPressedChange: (pressed: boolean) => void;
  /** Accessible name override. Omit when the visible text plus an sr span
   * already says it: an aria-label that differs from the visible text trips
   * axe label-content-name-mismatch (WCGC 2.5.3). */
  label?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={`${styles.chip} ${className ?? ''}`.trim()}
      aria-pressed={pressed}
      aria-label={label}
      onClick={() => onPressedChange(!pressed)}
    >
      {children}
    </button>
  );
}
