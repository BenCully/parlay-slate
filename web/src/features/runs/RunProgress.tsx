import { useEffect, useState } from 'react';
import { Button } from '../../components/Button';
import shell from '../../styles/ui.module.css';
import styles from './runs.module.css';
import type { LeagueRunState, RunProgressSnapshot } from './use-run-events';

function progressPercent(progress: Pick<RunProgressSnapshot, 'completed' | 'total'>) {
  if (typeof progress.completed !== 'number' || typeof progress.total !== 'number' || progress.total <= 0) return null;
  return Math.round((progress.completed / progress.total) * 100);
}

export function progressLabel(status: string, progress: RunProgressSnapshot) {
  const place = [progress.sport, progress.league].filter(Boolean).join(' · ') || progress.stage || status;
  const percent = progressPercent(progress);
  return percent == null ? place : `${place} · ${percent}%`;
}

/** `m:ss` under an hour, `h:mm:ss` past it. Negative spans read as zero. */
export function formatElapsed(durationMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(durationMs / 1000));
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const hours = Math.floor(totalSeconds / 3600);
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`;
  return `${minutes}:${seconds}`;
}

const STATE_WORDS: Record<LeagueRunState | 'queued', string> = {
  queued: 'Queued',
  building: 'Building',
  saved: 'Saved',
  failed: 'Failed',
};

function splitLeagueKey(key: string): { sport: string; league: string } {
  const slash = key.indexOf('/');
  if (slash < 0) return { sport: key, league: key };
  return { sport: key.slice(0, slash), league: key.slice(slash + 1) };
}

export function RunProgressPanel({
  status,
  progress,
  disconnected,
  cancelPending,
  cancelError,
  onCancel,
  roster,
  startedAt,
  leagues,
}: {
  status: string;
  progress: RunProgressSnapshot;
  disconnected: boolean;
  cancelPending: boolean;
  cancelError: string;
  onCancel: () => void;
  /** League keys (`sport/league`) in run order, from the run summary when known. */
  roster?: string[];
  startedAt?: string | null;
  /** League states seen over the event stream; unseen roster leagues read as queued. */
  leagues?: ReadonlyMap<string, LeagueRunState>;
}) {
  const startedMs = startedAt ? Date.parse(startedAt) : Number.NaN;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (Number.isNaN(startedMs)) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [startedMs]);

  const seen = leagues ?? new Map<string, LeagueRunState>();
  const orderedKeys = [...(roster ?? []), ...[...seen.keys()].filter((key) => !(roster ?? []).includes(key))];
  const total = roster?.length || seen.size;
  const done = orderedKeys.filter((key) => {
    const state = seen.get(key);
    return state === 'saved' || state === 'failed';
  }).length;
  const valueNow = Math.min(done, total);
  const percent = total > 0 ? Math.round((valueNow / total) * 100) : null;

  const groups: Array<{
    sport: string;
    items: Array<{ key: string; league: string; state: LeagueRunState | 'queued' }>;
  }> = [];
  for (const key of orderedKeys) {
    const { sport, league } = splitLeagueKey(key);
    const state = seen.get(key) ?? 'queued';
    const group = groups.find((item) => item.sport === sport);
    if (group) group.items.push({ key, league, state });
    else groups.push({ sport, items: [{ key, league, state }] });
  }

  const savedCount = Math.min(orderedKeys.filter((key) => seen.get(key) === 'saved').length, total);

  return (
    <div className={shell.banner} data-pane="">
      <div className={styles.progressSticky}>
        <div className={styles.progressHeader}>
          <div className={styles.progressHeaderMain}>
            <strong>Run progress</strong>
            {percent != null && total > 0 ? <span className={styles.progressPercent}>{percent}%</span> : null}
            {!Number.isNaN(startedMs) ? (
              <span className={shell.help} aria-hidden="true">
                Elapsed {formatElapsed(now - startedMs)}
              </span>
            ) : null}
          </div>
          <Button variant="ghost" onClick={onCancel} disabled={cancelPending}>
            Cancel run
          </Button>
        </div>
        <p className={`${shell.help} ${styles.chargeWarning}`}>
          A model request that already started can still be charged. Completed boards stay.
        </p>
      </div>
      <div className={styles.progressBody}>
        <p className={shell.help}>{progressLabel(status, progress)}</p>
        <p className={shell.help} role="status" aria-live="polite" aria-atomic="true">
          {progress.message}
        </p>
        {percent != null && total > 0 ? (
          <div className={styles.progressBarRow}>
            <div
              className={styles.progressBarTrack}
              role="progressbar"
              aria-label="Leagues finished"
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={valueNow}
            >
              <div className={styles.progressBarFill} style={{ width: `${percent}%` }} />
            </div>
          </div>
        ) : null}
        {groups.length ? (
          <details className={styles.checklistDetails}>
            <summary>
              {savedCount} of {total} leagues saved
            </summary>
            <ul className={styles.checklist}>
              {groups.map((group) => (
                <li key={group.sport}>
                  <span className={styles.checklistSport}>{group.sport}</span>
                  <ul className={styles.checklistList}>
                    {group.items.map((item) => (
                      <li key={item.key} data-state={item.state} className={styles[`state-${item.state}`]}>
                        {`${item.league} — ${STATE_WORDS[item.state]}`}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        {disconnected ? (
          <p className={shell.error}>The browser lost the event stream. Reload this page to attach again.</p>
        ) : null}
        {cancelError ? (
          <p className={shell.error} role="alert">
            {cancelError}
          </p>
        ) : null}
      </div>
    </div>
  );
}
