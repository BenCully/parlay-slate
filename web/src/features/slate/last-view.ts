/** Last sport/league/view for one run, remembered per browser. */
const LAST_VIEW_KEY = 'parlay-slate-view';

export type StoredView = {
  runId: string;
  sport: string;
  league: string;
  view: 'games' | 'props' | 'tickets';
  /** FLOW-04(b): filter fields remembered with the view for this run. */
  q?: string;
  action?: string;
  sort?: string;
  market?: string;
  propMarket?: string;
};

function isStoredView(value: unknown): value is StoredView {
  if (value == null || typeof value !== 'object') return false;
  const view = value as Record<string, unknown>;
  return (
    typeof view.runId === 'string' &&
    view.runId !== '' &&
    typeof view.sport === 'string' &&
    view.sport !== '' &&
    typeof view.league === 'string' &&
    (view.view === 'games' || view.view === 'props' || view.view === 'tickets') &&
    (view.q === undefined || typeof view.q === 'string') &&
    (view.action === undefined || typeof view.action === 'string') &&
    (view.sort === undefined || typeof view.sort === 'string') &&
    (view.market === undefined || typeof view.market === 'string') &&
    (view.propMarket === undefined || typeof view.propMarket === 'string')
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

const RETURN_KEY = 'parlay-slate-return';

/** FLOW-04(a): last slate URL for one run, session-scoped for the rail return. */
export function rememberSlateReturn(runId: string, url: string) {
  try {
    sessionStorage.setItem(RETURN_KEY, JSON.stringify({ runId, url }));
  } catch {
    /* Session storage can be blocked; the rail falls back to '/'. */
  }
}

export function readSlateReturn(runId: string): string | null {
  try {
    const raw = sessionStorage.getItem(RETURN_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (parsed == null || typeof parsed !== 'object') return null;
    const view = parsed as Record<string, unknown>;
    return view.runId === runId && typeof view.url === 'string' && view.url.startsWith('/') ? view.url : null;
  } catch {
    return null;
  }
}
