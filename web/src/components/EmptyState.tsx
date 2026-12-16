import type { ReactNode } from 'react';
import { StateView } from './StateView';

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
  return (
    <StateView kind="empty" title={title} heading={heading} action={action}>
      {children}
    </StateView>
  );
}
