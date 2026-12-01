import { useEffect, useRef } from 'react';
import type { RowDto } from '../../../../shared/contracts.js';
import { Badge, type BadgeTone } from '../../components/Badge';
import { MOTION, staggerIn } from '../../motion/animate';
import { useMotion } from '../../motion/preferences';
import { actionClass, missingPropLine, rowAction, rowTitle } from '../format';
import { CrestMark } from './Crest';
import { resolveCrest, type TeamMark } from './crests';
import styles from './slate.module.css';

const TONE: Record<string, BadgeTone> = { take: 'take', lean: 'lean', pass: 'pass', call: 'call' };

export function DecisionList({
  label,
  rows,
  note,
  selectedId,
  staggerKey,
  league,
  sport,
  onOpen,
}: {
  label: string;
  rows: readonly RowDto[];
  note: string | null;
  selectedId: string | null;
  staggerKey: string;
  league: string;
  sport: string;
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
        <div className={styles.head} data-pane="" data-sticky="" aria-hidden="true">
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
            data-glass=""
            data-decision-row=""
            aria-haspopup="dialog"
            aria-expanded={selectedId === row.id}
            onClick={(event) => onOpen(row, event.currentTarget)}
          >
            <span className={styles.selection}>
              <CrestMark crests={rowCrests(row, league, sport)} />
              <SelectionText text={rowTitle(row)} stored={row.legacy} />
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

function SelectionText({ text, stored }: { text: string; stored: boolean }) {
  const at = text.split(/\s@\s/);
  return (
    <span className={styles.selectionText}>
      {stored ? <Badge>Stored</Badge> : null}
      {at.length === 2 ? (
        <span className={styles.match}>
          <span>{at[0]}</span>
          <span className={styles.at}>@</span>
          <span>{at[1]}</span>
        </span>
      ) : <span className={styles.wrap}>{text}</span>}
    </span>
  );
}

function marketLine(row: Extract<RowDto, { legacy: false }>) {
  const missing = missingPropLine(row);
  if (missing) return missing;
  const line = row.point == null ? row.side : `${row.side ?? ''} ${row.point}`.trim();
  return [row.market === 'prop' ? null : row.market, line].filter(Boolean).join(' ') || 'Not recorded';
}

function rowCrests(row: RowDto, league: string, sport: string) {
  const formula = sport === 'Formula 1';
  if (row.legacy) return [resolveCrest(row.team, formula ? null : league, null, { formula })];
  if (row.market === 'total') {
    return matchupNames(row).map((name) => resolveCrest(name, formula ? null : league, markFor(row, name), { formula }));
  }
  return [resolveCrest(row.team, formula ? null : league, row.teamMark ?? null, { formula })];
}

function matchupNames(row: Extract<RowDto, { legacy: false }>) {
  const parts = row.matchup.split(/\s@\s/).map((part) => part.trim()).filter(Boolean);
  if (parts.length === 2) return parts;
  return [row.team, row.opponent].filter(Boolean);
}

function markFor(row: Extract<RowDto, { legacy: false }>, name: string): TeamMark | null {
  if (name === row.team) return row.teamMark ?? null;
  if (name === row.opponent) return row.opponentMark ?? null;
  return null;
}

function priceBook(row: Extract<RowDto, { legacy: false }>) {
  return [row.priceText, row.book].filter(Boolean).join(' · ') || 'Not recorded';
}
