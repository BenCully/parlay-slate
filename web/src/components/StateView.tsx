import type { ReactNode } from 'react';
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
}: {
  kind: 'empty' | 'error';
  title: string;
  heading?: 'h1' | 'h2' | 'p';
  body?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  secondaryAction?: ReactNode;
  icon?: ReactNode;
}) {
  const Title = heading === 'p' ? 'p' : heading;
  const hasCopy = body != null || children != null;
  return (
    <section
      className={styles.panel}
      data-pane=""
      data-state-kind={kind}
      role={kind === 'error' ? 'alert' : undefined}
    >
      {icon ? <div className={styles.icon}>{icon}</div> : null}
      <Title className={heading === 'p' ? styles.quiet : styles.title}>{title}</Title>
      {hasCopy ? (
        <div className={styles.copy}>
          {body}
          {children}
        </div>
      ) : null}
      {action || secondaryAction ? (
        <div className={styles.actions}>
          {action}
          {secondaryAction}
        </div>
      ) : null}
    </section>
  );
}
