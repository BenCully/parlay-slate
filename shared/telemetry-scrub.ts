const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const EMAIL = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;

const DROP_HEADERS = new Set(['authorization', 'cookie', 'x-csrf-token', 'proxy-authorization']);

/** Patterns that do not need the server env. Safe to run in the browser. */
export function scrubPatternText(text: string): string {
  return text
    .replace(/apiKey=[^&\s]+/gi, 'apiKey=***')
    .replace(/x-bwin-accessid=[^&\s]+/gi, 'x-bwin-accessid=***')
    .replace(/client_secret=[^&\s]+/gi, 'client_secret=***')
    .replace(/Bearer \S+/g, 'Bearer ***')
    .replace(JWT, '[jwt]')
    .replace(EMAIL, '[email]');
}

/** Drop the query string and fragment. A sentence without either is unchanged. */
function stripUrlSecrets(url: string): string {
  const query = url.indexOf('?');
  const hash = url.indexOf('#');
  let end = url.length;
  if (query >= 0) end = Math.min(end, query);
  if (hash >= 0) end = Math.min(end, hash);
  return url.slice(0, end);
}

export type TelemetryEventShape = {
  message?: string;
  user?: unknown;
  request?: {
    url?: string;
    cookies?: unknown;
    data?: unknown;
    headers?: Record<string, unknown>;
  };
  exception?: { values?: Array<{ value?: string }> };
  breadcrumbs?: Array<TelemetryBreadcrumb | null> | null;
};

export type TelemetryBreadcrumb = {
  category?: string;
  message?: string;
  data?: { url?: string };
};

function httpCategory(category: string | undefined, message: string): boolean {
  return category === 'http' || category === 'fetch' || category === 'xhr' || /^https?:/i.test(message);
}

export function scrubTelemetryBreadcrumb<T extends TelemetryBreadcrumb>(
  crumb: T,
  scrub: (text: string) => string,
): T | null {
  const message = crumb.message ?? '';
  if (crumb.category === 'console' && /\/auth\b/i.test(message)) return null;
  if (typeof crumb.message === 'string') {
    const stripped = httpCategory(crumb.category, crumb.message) ? stripUrlSecrets(crumb.message) : crumb.message;
    crumb.message = scrub(stripped);
  }
  if (crumb.data && typeof crumb.data.url === 'string') crumb.data.url = stripUrlSecrets(crumb.data.url);
  return crumb;
}

/** Mutates the event. Drops cookies, auth headers, query strings, bodies, and user. */
export function scrubTelemetryEvent<T extends TelemetryEventShape>(event: T, scrub: (text: string) => string): T {
  if (event.request) {
    delete event.request.cookies;
    delete event.request.data;
    if (typeof event.request.url === 'string') event.request.url = stripUrlSecrets(event.request.url);
    const headers = event.request.headers;
    if (headers && typeof headers === 'object') {
      for (const key of Object.keys(headers)) {
        if (DROP_HEADERS.has(key.toLowerCase())) delete headers[key];
      }
    }
  }
  delete event.user;
  if (typeof event.message === 'string') event.message = scrub(event.message);
  for (const value of event.exception?.values ?? []) {
    if (typeof value.value === 'string') value.value = scrub(value.value);
  }
  if (Array.isArray(event.breadcrumbs)) {
    const next: Array<TelemetryBreadcrumb | null> = [];
    for (const crumb of event.breadcrumbs) {
      if (!crumb) continue;
      const scrubbed = scrubTelemetryBreadcrumb(crumb, scrub);
      if (scrubbed) next.push(scrubbed);
    }
    event.breadcrumbs = next;
  }
  return event;
}
