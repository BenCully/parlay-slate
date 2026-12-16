import type { ReactNode } from 'react';
import styles from './field.module.css';

/**
 * Labelled control (C-5/DS-04): one field recipe. The control child should
 * carry `className={fieldStyles.control}` (or the shared `control` class
 * below via FieldControl) so every select/input/text shares the sunken
 * glass fill, 8px 12px padding, 44px floor, and control radius.
 */
export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: children are the labelled control by contract (C-5).
    <label className={styles.field}>
      <span className={styles.label}>{label}</span>
      {children}
      {hint ? <span className={styles.hint}>{hint}</span> : null}
    </label>
  );
}

export const fieldControlClass = styles.control;
