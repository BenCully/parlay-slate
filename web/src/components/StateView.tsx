import type { ReactNode } from 'react';
import { Button } from './Button';
import styles from './state-view.module.css';

export function StateView({
  kind,
  title,
  heading = 'h2',
  body,
  children,
  action,
  secondaryAction,
  icon,
  onRetry,
}: {
  kind: 'empty' | 'error';
  title: string;
  heading?: 'h1' | 'h2' | 'p';
  body?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  secondaryAction?: ReactNode;
  icon?: ReactNode;
  /** Error preset (formerly Retry, C-3): renders a ghost "Try again" action. */
  onRetry?: () => void;
}) {
  const retryAction = onRetry ? (
    <Button variant="ghost" onClick={onRetry}>
      Try again
    </Button>
  ) : null;
  const primaryAction = action ?? retryAction;
  const Title = heading === 'p' ? 'p' : heading;
  const hasCopy = body != null || children != null;
  return (
    <section className={styles.panel} data-pane="" data-state-kind={kind} role={kind === 'error' ? 'alert' : undefined}>
      {icon ? <div className={styles.icon}>{icon}</div> : null}
      <Title className={heading === 'p' ? styles.quiet : styles.title}>{title}</Title>
      {hasCopy ? (
        <div className={styles.copy}>
          {body}
          {children}
        </div>
      ) : null}
      {primaryAction || secondaryAction ? (
        <div className={styles.actions}>
          {primaryAction}
          {secondaryAction}
        </div>
      ) : null}
    </section>
  );
}
