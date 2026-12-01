import { Button } from '../../components/Button';
import shell from '../../styles/ui.module.css';
import type { RunProgressSnapshot } from './use-run-events';

export function progressPercent(progress: Pick<RunProgressSnapshot, 'completed' | 'total'>) {
  if (typeof progress.completed !== 'number' || typeof progress.total !== 'number' || progress.total <= 0) return null;
  return Math.round((progress.completed / progress.total) * 100);
}

export function progressLabel(status: string, progress: RunProgressSnapshot) {
  const place = [progress.sport, progress.league].filter(Boolean).join(' · ') || progress.stage || status;
  const percent = progressPercent(progress);
  return percent == null ? place : `${place} · ${percent}%`;
}

export function RunProgressPanel({
  status,
  progress,
  disconnected,
  cancelPending,
  cancelError,
  onCancel,
}: {
  status: string;
  progress: RunProgressSnapshot;
  disconnected: boolean;
  cancelPending: boolean;
  cancelError: string;
  onCancel: () => void;
}) {
  return (
    <div className={shell.banner} data-pane="" role="status">
      <div>
        <strong>Run progress</strong>
        <p className={shell.help}>{progressLabel(status, progress)}</p>
        <p className={shell.help}>{progress.message}</p>
        {disconnected ? (
          <p className={shell.error}>The browser lost the event stream. Reload this page to attach again.</p>
        ) : null}
        {cancelError ? <p className={shell.error} role="alert">{cancelError}</p> : null}
      </div>
      <Button variant="ghost" onClick={onCancel} disabled={cancelPending}>Cancel run</Button>
    </div>
  );
}
