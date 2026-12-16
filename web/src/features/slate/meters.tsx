import type { CSSProperties } from 'react';
import styles from './slate.module.css';

export function clamp01(value: number) {
  return Math.min(1, Math.max(0, value));
}

export const percentText = (value: number) => `${Math.round(clamp01(value) * 100)}%`;
export const twoDecimalText = (value: number) => clamp01(value).toFixed(2);

/**
 * One threshold meter: label, bar, tick, and readings. The bar and tick are
 * decorative; the numbers beside them carry the reading. A null gate drops
 * the tick and the gate text, so no gate number is ever invented here.
 */
export function Meter({
  label,
  value,
  gate,
  format,
  suffix,
}: {
  label: string;
  value: number;
  gate?: number | null;
  format: (value: number) => string;
  suffix?: string;
}) {
  const fill: CSSProperties = { width: `${clamp01(value) * 100}%` };
  const tick: CSSProperties = { left: `${clamp01(gate ?? 0) * 100}%` };
  return (
    <span className={styles.meter}>
      <span className={styles.meterLabel}>{label}</span>
      <span className={styles.meterBar} aria-hidden="true">
        <span className={styles.meterFill} style={fill} />
        {gate != null ? <span className={styles.meterTick} style={tick} /> : null}
      </span>
      <span className={styles.meterValue}>
        {format(value)}
        {gate != null ? <span className={styles.meterGate}> / {format(gate)}</span> : null}
        {suffix ? ` ${suffix}` : ''}
      </span>
    </span>
  );
}
