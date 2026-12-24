import {
  acceptBugsinkDsn,
  acceptRelease,
  acceptTelemetryOrigin,
  acceptWebsiteId,
  telemetryEnvironment,
} from '../../../shared/telemetry-contracts.js';

export type BrowserTelemetry = {
  enabled: boolean;
  bugsinkWebDsn: string | null;
  umamiUrl: string | null;
  umamiWebsiteId: string | null;
  umamiReplay: boolean;
  release: string | null;
  environment: string;
};

export const TELEMETRY_OFF: BrowserTelemetry = {
  enabled: false,
  bugsinkWebDsn: null,
  umamiUrl: null,
  umamiWebsiteId: null,
  umamiReplay: false,
  release: null,
  environment: 'development',
};

export type ViteTelemetryFields = {
  dsn?: string;
  url?: string;
  websiteId?: string;
  replay?: string;
  release?: string;
};

export function telemetryMetaOn(
  doc: Pick<Document, 'querySelector'> = document,
  testMode = import.meta.env.MODE === 'test',
): boolean {
  if (testMode) return false;
  return doc.querySelector('meta[name="parlay-telemetry"]')?.getAttribute('content') === 'on';
}

function loopbackPage(hostname = globalThis.location?.hostname ?? ''): boolean {
  const host = hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

export function browserConfigFromFields(fields: ViteTelemetryFields, allowHttpLoopback: boolean): BrowserTelemetry {
  const dsn = acceptBugsinkDsn(fields.dsn?.trim(), 'VITE_BUGSINK_DSN', allowHttpLoopback);
  const origin = acceptTelemetryOrigin(fields.url?.trim(), 'VITE_UMAMI_URL', allowHttpLoopback);
  const websiteId = acceptWebsiteId(fields.websiteId?.trim());
  const umamiUrl = origin && websiteId ? origin : null;
  const release = acceptRelease(fields.release?.trim());
  if (!dsn && !umamiUrl) return TELEMETRY_OFF;
  return {
    enabled: true,
    bugsinkWebDsn: dsn,
    umamiUrl,
    umamiWebsiteId: umamiUrl ? websiteId : null,
    umamiReplay: Boolean(umamiUrl && fields.replay?.trim() === '1'),
    release,
    environment: telemetryEnvironment(allowHttpLoopback ? undefined : 'public'),
  };
}

function viteFields(): ViteTelemetryFields {
  return {
    dsn: import.meta.env.VITE_BUGSINK_DSN,
    url: import.meta.env.VITE_UMAMI_URL,
    websiteId: import.meta.env.VITE_UMAMI_WEBSITE_ID,
    replay: import.meta.env.VITE_UMAMI_REPLAY,
    release: import.meta.env.VITE_APP_VERSION,
  };
}

function configFromPayload(body: unknown, allowHttpLoopback: boolean): BrowserTelemetry {
  if (!body || typeof body !== 'object') return TELEMETRY_OFF;
  const record = body as Record<string, unknown>;
  if (record.schemaVersion !== 1 || record.enabled !== true) return TELEMETRY_OFF;
  const config = browserConfigFromFields(
    {
      dsn: typeof record.bugsinkWebDsn === 'string' ? record.bugsinkWebDsn : undefined,
      url: typeof record.umamiUrl === 'string' ? record.umamiUrl : undefined,
      websiteId: typeof record.umamiWebsiteId === 'string' ? record.umamiWebsiteId : undefined,
      replay: record.umamiReplay === true ? '1' : undefined,
      release: typeof record.release === 'string' ? record.release : undefined,
    },
    allowHttpLoopback,
  );
  if (!config.enabled) return TELEMETRY_OFF;
  const environment = typeof record.environment === 'string' ? record.environment.slice(0, 40) : config.environment;
  return { ...config, environment };
}

/** No meta tag means no fetch. A failure, including the 3s timeout, is off. */
export async function loadTelemetryConfig(): Promise<BrowserTelemetry> {
  if (import.meta.env.MODE === 'test') return TELEMETRY_OFF;
  if (!telemetryMetaOn(document, false)) return TELEMETRY_OFF;
  const vite = viteFields();
  const allowHttp = loopbackPage();
  if (vite.dsn?.trim() || vite.url?.trim()) return browserConfigFromFields(vite, allowHttp);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const response = await fetch('/api/v1/telemetry', { signal: controller.signal, cache: 'no-store' });
    if (!response.ok) return TELEMETRY_OFF;
    return configFromPayload(await response.json(), allowHttp);
  } catch {
    return TELEMETRY_OFF;
  } finally {
    clearTimeout(timer);
  }
}
