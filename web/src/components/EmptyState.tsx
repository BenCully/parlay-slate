import type { ReactNode } from 'react';
import styles from './empty.module.css';

export function EmptyState({
  title,
  heading = 'h2',
  children,
  action,
}: {
  title: string;
  heading?: 'h1' | 'h2' | 'p';
  children?: ReactNode;
  action?: ReactNode;
}) {
  const Title = heading === 'p' ? 'p' : heading;
  return (
    <section className={styles.panel} data-pane="">
      <Title className={heading === 'p' ? styles.quiet : styles.title}>{title}</Title>
      {children ? <div className={styles.copy}>{children}</div> : null}
      {action}
    </section>
  );
}
