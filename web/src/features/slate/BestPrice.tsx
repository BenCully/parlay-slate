import type { RowDto } from '../../../../shared/contracts.js';
import { bestQuote, formatAmerican } from '../../../../shared/parlay-math.js';
import styles from './slate.module.css';

/** Shown only when another book beats this row's price at the same line. */
export function BestPrice({ row }: { row: Extract<RowDto, { legacy: false }> }) {
  const best = bestQuote(row);
  if (!best) return null;
  return <span className={styles.bestPrice}>{`Best: ${best.book} ${formatAmerican(best.americanPrice)}`}</span>;
}
