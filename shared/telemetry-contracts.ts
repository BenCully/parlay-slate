import { type Static, Type } from '@sinclair/typebox';

/** Public browser telemetry config. DSNs and the website id are public by design. */
export const TelemetryConfigSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    enabled: Type.Boolean(),
    bugsinkWebDsn: Type.Union([Type.String({ maxLength: 300 }), Type.Null()]),
    umamiUrl: Type.Union([Type.String({ maxLength: 300 }), Type.Null()]),
    umamiWebsiteId: Type.Union([Type.String({ maxLength: 64 }), Type.Null()]),
    umamiReplay: Type.Boolean(),
    release: Type.Union([Type.String({ maxLength: 100 }), Type.Null()]),
    environment: Type.String({ maxLength: 40 }),
  },
  { additionalProperties: false },
);

export type TelemetryConfig = Static<typeof TelemetryConfigSchema>;

const warned = new Set<string>();

/** One warning per field name. The value itself is never printed. */
function warnTelemetry(name: string): void {
  if (warned.has(name)) return;
  warned.add(name);
  console.warn(`Ignoring ${name}: the value is not usable for telemetry.`);
}

export function resetTelemetryWarnings(): void {
  warned.clear();
}

function loopbackHost(hostname: string): boolean {
  const host = hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

function parsedUrl(raw: string | undefined, name: string): URL | null {
  if (!raw) return null;
  if (raw.length > 300) {
    warnTelemetry(name);
    return null;
  }
  try {
    return new URL(raw);
  } catch {
    warnTelemetry(name);
    return null;
  }
}

function allowedProtocol(url: URL, allowHttpLoopback: boolean, name: string): boolean {
  if (url.protocol === 'https:') return true;
  if (allowHttpLoopback && url.protocol === 'http:' && loopbackHost(url.hostname)) return true;
  warnTelemetry(name);
  return false;
}

/**
 * An origin for a script or a CSP source: https, or http on loopback when this
 * process is not public. No userinfo, query, hash, or path other than `/`.
 */
export function acceptTelemetryOrigin(
  raw: string | undefined,
  name: string,
  allowHttpLoopback: boolean,
): string | null {
  const url = parsedUrl(raw, name);
  if (!url) return null;
  if (!allowedProtocol(url, allowHttpLoopback, name)) return null;
  if (url.username || url.password || url.search || url.hash) {
    warnTelemetry(name);
    return null;
  }
  if (url.pathname !== '/' && url.pathname !== '') {
    warnTelemetry(name);
    return null;
  }
  return url.origin;
}

/**
 * A Bugsink/Sentry DSN. The public key is the URL user, and the project id is
 * the path. Those are required, unlike an origin used for CSP.
 */
export function acceptBugsinkDsn(raw: string | undefined, name: string, allowHttpLoopback: boolean): string | null {
  const url = parsedUrl(raw, name);
  if (!url) return null;
  if (!allowedProtocol(url, allowHttpLoopback, name)) return null;
  if (!url.username || url.password || url.search || url.hash) {
    warnTelemetry(name);
    return null;
  }
  const project = url.pathname.replace(/^\//, '').replace(/\/$/, '');
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(project)) {
    warnTelemetry(name);
    return null;
  }
  url.pathname = `/${project}`;
  url.search = '';
  url.hash = '';
  return url.href;
}

export function acceptWebsiteId(raw: string | undefined): string | null {
  if (!raw) return null;
  if (/^[A-Za-z0-9-]{1,64}$/.test(raw)) return raw;
  warnTelemetry('UMAMI_WEBSITE_ID');
  return null;
}

export function acceptRelease(raw: string | undefined): string | null {
  if (!raw) return null;
  if (/^[A-Za-z0-9._+]{1,100}$/.test(raw)) return raw;
  warnTelemetry('SENTRY_RELEASE');
  return null;
}

export function telemetryEnvironment(publicHost: string | undefined): string {
  return publicHost ? 'production' : 'development';
}

/**
 * Sentry 11 replaced `sendDefaultPii` with `dataCollection`. Every category
 * stays off. beforeSend still scrubs anything that gets through.
 */
export const sentryDataCollection = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  frameContextLines: 0,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
};
