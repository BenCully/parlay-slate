import type { ReactNode } from 'react';
import styles from './badge.module.css';

export type BadgeTone = 'take' | 'lean' | 'pass' | 'call' | 'neutral' | 'win' | 'loss';

export function Badge({
  tone = 'neutral',
  size = 'md',
  children,
}: {
  tone?: BadgeTone;
  size?: 'sm' | 'md';
  children: ReactNode;
}) {
  const toneClass = tone === 'win' ? styles.take : tone === 'loss' ? styles.call : styles[tone];
  return <span className={`${styles.badge} ${toneClass} ${size === 'sm' ? styles.sm : ''}`.trim()}>{children}</span>;
}

const RESULT_LABEL: Record<string, string> = {
  win: 'Win',
  loss: 'Loss',
  push: 'Push',
  void: 'Void',
  pending: 'Pending',
};
const RESULT_MARK: Record<string, string> = { win: '✓', loss: '✕', push: '=', void: '∅', pending: '…' };
const RESULT_TONE: Record<string, BadgeTone> = {
  win: 'win',
  loss: 'loss',
  push: 'neutral',
  void: 'neutral',
  pending: 'neutral',
};

/** Graded-result badge (formerly ResultPill, C-7): mark glyph + word, never color alone. */
export function ResultBadge({ result }: { result: string }) {
  return (
    <Badge tone={RESULT_TONE[result] ?? 'neutral'} size="sm">
      <span aria-hidden="true">{RESULT_MARK[result] ?? '…'}</span>&nbsp;{RESULT_LABEL[result] ?? 'Pending'}
    </Badge>
  );
}
