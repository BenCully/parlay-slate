import styles from './review.module.css';

const LABEL: Record<string, string> = {
  win: 'Win',
  loss: 'Loss',
  push: 'Push',
  void: 'Void',
  pending: 'Pending',
};
const MARK: Record<string, string> = { win: '✓', loss: '✕', push: '=', void: '∅', pending: '…' };

export function recordTone(wins: number, losses: number) {
  if (losses > wins) return 'loss';
  if (wins > losses) return 'win';
  if (wins === 0 && losses === 0) return 'pending';
  return 'push';
}

export function ResultPill({ result }: { result: string }) {
  const name = LABEL[result] ?? 'Pending';
  return (
    <span className={`${styles.pill} ${styles[result] ?? styles.pending}`}>
      <span aria-hidden="true">{MARK[result] ?? '…'}</span>
      {name}
    </span>
  );
}
