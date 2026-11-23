import { useEffect, useRef } from 'react';
import type { RowDto } from '../../../../shared/contracts.js';
import { Badge, type BadgeTone } from '../../components/Badge';
import { MOTION, staggerIn } from '../../motion/animate';
import { useMotion } from '../../motion/preferences';
import { actionClass, rowAction, rowTitle } from '../format';
import styles from './slate.module.css';

const TONE: Record<string, BadgeTone> = { take: 'take', lean: 'lean', pass: 'pass', call: 'call' };

export function DecisionList({
  label,
  rows,
  note,
  selectedId,
  staggerKey,
  onOpen,
}: {
  label: string;
  rows: readonly RowDto[];
  note: string | null;
  selectedId: string | null;
  staggerKey: string;
  onOpen: (row: RowDto, trigger: HTMLButtonElement) => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const { resolved } = useMotion();
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const nodes = Array.from(root.querySelectorAll('[data-decision-row]')).slice(0, MOTION.staggerCap);
    staggerIn(nodes, resolved);
    // Search and action filters must not replay this entrance.
  }, [staggerKey, resolved]);

  return (
    <section ref={ref} className={styles.list} aria-label={label}>
      {note ? <p className={styles.note}>{note}</p> : null}
      {rows.length ? (
        <div className={styles.head} aria-hidden="true">
          <span>Selection</span>
          <span>Kickoff</span>
          <span>Market</span>
          <span>Price</span>
          <span>Action</span>
        </div>
      ) : null}
      {rows.map((row) => {
        const tone = TONE[actionClass(row.legacy ? row.decisionText : row.action)] ?? 'pass';
        return (
          <button
            key={row.id}
            type="button"
            className={styles.row}
            data-decision-row=""
            aria-haspopup="dialog"
            aria-expanded={selectedId === row.id}
            onClick={(event) => onOpen(row, event.currentTarget)}
          >
            <span className={styles.selection}>
              {row.legacy ? <Badge>Stored</Badge> : null} {rowTitle(row)}
            </span>
            <span className={styles.kick}>{row.legacy ? (row.dateText || 'Not recorded') : row.kickoffLabel}</span>
            <span className={styles.market}>{row.legacy ? (row.marketText || 'Not recorded') : marketLine(row)}</span>
            <span className={styles.price}>{row.legacy ? (row.lineText || 'Not recorded') : priceBook(row)}</span>
            <span className={styles.action}><Badge tone={tone}>{row.legacy ? rowAction(row) : row.actionLabel}</Badge></span>
          </button>
        );
      })}
    </section>
  );
}

function marketLine(row: Extract<RowDto, { legacy: false }>) {
  const line = row.point == null ? row.side : `${row.side ?? ''} ${row.point}`.trim();
  return [row.market, line].filter(Boolean).join(' ') || 'Not recorded';
}

function priceBook(row: Extract<RowDto, { legacy: false }>) {
  return [row.priceText, row.book].filter(Boolean).join(' · ') || 'Not recorded';
}
