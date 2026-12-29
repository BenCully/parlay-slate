import type { CSSProperties } from 'react';
import styles from './slate.module.css';

export function clamp01(value: number) {
  return Math.min(1, Math.max(0, value));
}

export const percentText = (value: number) => `${Math.round(clamp01(value) * 100)}%`;
export const twoDecimalText = (value: number) => clamp01(value).toFixed(2);

/** The one-line legend under the board column head, explaining the meter labels and the bar text. */
export const METER_LEGEND_TEXT =
  'Implied = win chance from the price · Relevance = model rank score · Verify = model confidence in its verdict (not a win chance). The number after / is the bar that pick had to clear.';

export type MeterSummaryRow = {
  market: string;
  implied: number | null;
  relevance: number | null;
  confidence: number | null;
  chosenProbability?: number | null;
  fairProb?: number | null;
  dropReason?: 'gate' | 'cap';
  gates?: {
    favoriteMin?: number | null;
    rerankMin: number | null;
    verifyMin: number;
  } | null;
};

const percentWords = (value: number) => `${Math.round(clamp01(value) * 100)} percent`;

/**
 * A screen-reader reading of a row's meters, built only from recorded row
 * values and recorded gates. A missing bar drops its clause instead of
 * printing a number from anywhere else. Props rows pass `propsMode` because
 * the rank meter never renders there.
 */
export function meterSummaryText(row: MeterSummaryRow, propsMode = false): string {
  const parts: string[] = [];
  if (row.implied != null) {
    const gate = row.market === 'moneyline' ? (row.gates?.favoriteMin ?? null) : null;
    parts.push(`Price chance ${percentWords(row.implied)}${gate != null ? `, bar ${percentWords(gate)}` : ''}.`);
  }
  if (row.fairProb != null) parts.push(`Fair chance ${percentWords(row.fairProb)}.`);
  const check = row.chosenProbability ?? row.confidence;
  if (check != null) {
    const bar = row.gates?.verifyMin ?? null;
    parts.push(`Check ${twoDecimalText(check)}${bar != null ? `, bar ${twoDecimalText(bar)}` : ''}.`);
  }
  if (!propsMode && row.relevance != null) {
    const bar = row.gates?.rerankMin ?? null;
    const suffix = row.dropReason === 'gate' ? 'dropped' : row.dropReason === 'cap' ? 'at cap' : null;
    parts.push(
      `Rank score ${twoDecimalText(row.relevance)}${bar != null ? `, bar ${twoDecimalText(bar)}` : ''}${suffix ? `, ${suffix}` : ''}.`,
    );
  }
  return parts.join(' ');
}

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
        {gate != null ? <span className={styles.meterGate}> bar {format(gate)}</span> : null}
        {suffix ? ` ${suffix}` : ''}
      </span>
    </span>
  );
}
