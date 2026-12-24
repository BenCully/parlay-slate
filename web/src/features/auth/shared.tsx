import type { ReactNode } from 'react';
import { ApiError } from '../../app/api';
import styles from './auth.module.css';

export function errorMessage(reason: unknown, fallback: string): string {
  if (reason instanceof ApiError) return reason.message;
  if (reason instanceof Error && reason.message) return reason.message;
  return fallback;
}

/** Only a same-origin absolute path is a safe post-login destination. */
export function safeNext(raw: string | null): string {
  return raw && raw.startsWith('/') && !raw.startsWith('//') ? raw : '/';
}

export function AuthShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className={styles.publicPage}>
      <section className={styles.card} data-pane="">
        <h1>{title}</h1>
        {children}
      </section>
    </div>
  );
}

export function ErrorNote({ message }: { message: string }) {
  if (!message) return null;
  return (
    <p className={styles.error} role="alert">
      {message}
    </p>
  );
}

export function SuccessNote({ message }: { message: string }) {
  if (!message) return null;
  return (
    <p className={styles.success} role="status">
      {message}
    </p>
  );
}
