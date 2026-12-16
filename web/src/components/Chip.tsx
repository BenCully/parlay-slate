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
  label: string;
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
