/** Last sport/league/view for one run, remembered per browser. */
export const LAST_VIEW_KEY = 'parlay-slate-view';

export type StoredView = {
  runId: string;
  sport: string;
  league: string;
  view: 'games' | 'props' | 'tickets';
};

function isStoredView(value: unknown): value is StoredView {
  if (value == null || typeof value !== 'object') return false;
  const view = value as Record<string, unknown>;
  return (
    typeof view.runId === 'string'
    && view.runId !== ''
    && typeof view.sport === 'string'
    && view.sport !== ''
    && typeof view.league === 'string'
    && (view.view === 'games' || view.view === 'props' || view.view === 'tickets')
  );
}

export function readStoredView(): StoredView | null {
  try {
    const raw = localStorage.getItem(LAST_VIEW_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isStoredView(parsed) ? parsed : null;
  } catch {
    /* Storage can be blocked or hold a stale shape. No stored view applies. */
    return null;
  }
}

export function writeStoredView(view: StoredView) {
  try {
    localStorage.setItem(LAST_VIEW_KEY, JSON.stringify(view));
  } catch {
    /* The URL still carries this choice for the session. */
  }
}
