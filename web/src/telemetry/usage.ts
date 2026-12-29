import type { BrowserTelemetry } from './config.js';

export type UsageEvent =
  | {
      name: 'run_started';
      data: { mode: string; sport_count: number; weather: boolean; props: boolean; prop_context: boolean };
    }
  | { name: 'run_finished'; data: { status: 'done' | 'failed' | 'cancelled' } }
  | { name: 'slate_tab_viewed'; data: { tab: 'games' | 'props' | 'tickets' } }
  | { name: 'bet_detail_opened'; data: { decision: 'take' | 'lean' | 'pass' | 'no_call'; sport: string } }
  | { name: 'weather_toggled'; data: { on: boolean } }
  | { name: 'prop_context_toggled'; data: { on: boolean } }
  | { name: 'weather_panel_opened'; data: { place: 'header' | 'detail' } }
  | { name: 'saved_run_opened'; data: { source: 'history' | 'home' } }
  | { name: 'compare_opened'; data: Record<string, never> }
  | { name: 'share_link_copied'; data: Record<string, never> };

type UmamiTracker = { track?: (name: string, data?: Record<string, unknown>) => void };

declare global {
  interface Window {
    umamiConfig?: {
      websiteId: string;
      hostUrl: string;
      domains: string[];
      performance: boolean;
      excludeSearch: boolean;
      doNotTrack: boolean;
    };
    umami?: UmamiTracker;
  }
}

type Pending = { name: string; data: Record<string, unknown> };

let gate: 'pending' | 'off' | 'on' = 'pending';
let ready = false;
const pending: Pending[] = [];

export function usagePlan(config: BrowserTelemetry): Array<{ src: string; websiteId: string }> {
  if (!config.enabled || !config.umamiUrl || !config.umamiWebsiteId) return [];
  const scripts = [{ src: `${config.umamiUrl}/script.js`, websiteId: config.umamiWebsiteId }];
  if (config.umamiReplay) scripts.push({ src: `${config.umamiUrl}/recorder.js`, websiteId: config.umamiWebsiteId });
  return scripts;
}

export function usageSport(sport: string): string {
  const cleaned = sport.trim().slice(0, 40);
  return /^[A-Za-z][A-Za-z0-9 .'-]{0,39}$/.test(cleaned) ? cleaned : 'unknown';
}

export function markUsageOff(): void {
  gate = 'off';
  pending.length = 0;
}

function send(name: string, data: Record<string, unknown>): void {
  try {
    window.umami?.track?.(name, data);
  } catch {
    // Never throw into the UI.
  }
}

function flush(): void {
  if (!ready || !window.umami?.track) return;
  for (const event of pending.splice(0)) send(event.name, event.data);
}

export function startUsageTracking(config: BrowserTelemetry): void {
  if (import.meta.env.MODE === 'test') {
    markUsageOff();
    return;
  }
  const scripts = usagePlan(config);
  if (scripts.length === 0) {
    markUsageOff();
    return;
  }
  const first = scripts[0];
  if (!first) {
    markUsageOff();
    return;
  }
  gate = 'on';
  const origin = config.umamiUrl ?? '';
  window.umamiConfig = {
    websiteId: first.websiteId,
    hostUrl: origin,
    domains: [location.hostname],
    performance: true,
    excludeSearch: true,
    doNotTrack: true,
  };
  for (const script of scripts) appendScript(script.src, script.websiteId, script.src.endsWith('/script.js'));
}

function appendScript(src: string, websiteId: string, tracker: boolean): void {
  const script = document.createElement('script');
  script.defer = true;
  script.src = src;
  script.dataset.websiteId = websiteId;
  script.onerror = () => undefined;
  if (tracker) {
    script.onload = () => {
      ready = true;
      queueMicrotask(flush);
    };
  }
  document.head.appendChild(script);
}

/** No-op until Umami has loaded, and whenever telemetry is off. Never throws. */
export function trackUsage<E extends UsageEvent>(name: E['name'], data: E['data']): void {
  try {
    if (gate === 'off') return;
    const payload = data as Record<string, unknown>;
    if (gate !== 'on' || !ready) {
      if (pending.length < 20) pending.push({ name, data: payload });
      return;
    }
    send(name, payload);
  } catch {
    // Never throw into the UI.
  }
}
