import { deleteEnv, envIs, envValue, setEnv } from '../core/env.js';
import {
  acceptBugsinkDsn,
  acceptRelease,
  acceptTelemetryOrigin,
  acceptWebsiteId,
  type TelemetryConfig,
  telemetryEnvironment,
} from '../shared/telemetry-contracts.js';
import { isNodeTest } from './exposure.js';

/** Today's header, byte for byte, when telemetry is off. */
export const BASE_CONTENT_SECURITY_POLICY =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https://a.espncdn.com data: blob:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

export type TelemetryEnv = {
  offline: boolean;
  e2e: boolean;
  fakeEngine: boolean;
  nodeTest: boolean;
  publicHost?: string;
  bugsinkDsn?: string;
  bugsinkWebDsn?: string;
  umamiUrl?: string;
  umamiWebsiteId?: string;
  umamiReplay: boolean;
  release?: string;
};

export function currentTelemetryEnv(): TelemetryEnv {
  return {
    offline: envIs('PARLAY_OFFLINE', '1'),
    e2e: envIs('PARLAY_E2E', '1'),
    fakeEngine: envIs('PARLAY_ENGINE', 'fake'),
    nodeTest: isNodeTest(),
    publicHost: envValue('PARLAY_PUBLIC_HOST'),
    bugsinkDsn: envValue('BUGSINK_DSN'),
    bugsinkWebDsn: envValue('BUGSINK_WEB_DSN'),
    umamiUrl: envValue('UMAMI_URL'),
    umamiWebsiteId: envValue('UMAMI_WEBSITE_ID'),
    umamiReplay: envIs('UMAMI_REPLAY', '1'),
    release: envValue('SENTRY_RELEASE'),
  };
}

/** True when telemetry must not load, send, or change CSP or HTML. */
export function telemetryOff(env: TelemetryEnv = currentTelemetryEnv()): boolean {
  return env.offline || env.e2e || env.fakeEngine || env.nodeTest;
}

const DISABLED = (environment: string): TelemetryConfig => ({
  schemaVersion: 1,
  enabled: false,
  bugsinkWebDsn: null,
  umamiUrl: null,
  umamiWebsiteId: null,
  umamiReplay: false,
  release: null,
  environment,
});

/** Browser config from runtime env only. The bundle reads VITE_* itself. */
export function browserTelemetryConfig(env: TelemetryEnv = currentTelemetryEnv()): TelemetryConfig {
  const environment = telemetryEnvironment(env.publicHost);
  if (telemetryOff(env)) return DISABLED(environment);
  const loopback = !env.publicHost;
  const dsn = acceptBugsinkDsn(env.bugsinkWebDsn, 'BUGSINK_WEB_DSN', loopback);
  const origin = acceptTelemetryOrigin(env.umamiUrl, 'UMAMI_URL', loopback);
  const websiteId = acceptWebsiteId(env.umamiWebsiteId);
  const umamiUrl = origin && websiteId ? origin : null;
  const release = acceptRelease(env.release);
  const enabled = Boolean(dsn || umamiUrl);
  if (!enabled) return DISABLED(environment);
  return {
    schemaVersion: 1,
    enabled: true,
    bugsinkWebDsn: dsn,
    umamiUrl,
    umamiWebsiteId: umamiUrl ? websiteId : null,
    umamiReplay: Boolean(umamiUrl && env.umamiReplay),
    release,
    environment,
  };
}

export function serverDsn(env: TelemetryEnv = currentTelemetryEnv()): string | null {
  if (telemetryOff(env)) return null;
  return acceptBugsinkDsn(env.bugsinkDsn, 'BUGSINK_DSN', !env.publicHost);
}

/** Distinct browser origins for script-src and connect-src. Empty when off. */
export function telemetryOrigins(env: TelemetryEnv = currentTelemetryEnv()): string[] {
  const config = browserTelemetryConfig(env);
  const origins = new Set<string>();
  if (config.bugsinkWebDsn) {
    try {
      origins.add(new URL(config.bugsinkWebDsn).origin);
    } catch {
      // acceptBugsinkDsn already rejected a DSN that does not parse.
    }
  }
  if (config.umamiUrl) origins.add(config.umamiUrl);
  return [...origins].sort();
}

/** Any valid browser or backend value, and no off switch. */
export function telemetryConfigured(env: TelemetryEnv = currentTelemetryEnv()): boolean {
  if (telemetryOff(env)) return false;
  return Boolean(serverDsn(env) || browserTelemetryConfig(env).enabled);
}

export function serverTelemetryWanted(env: TelemetryEnv = currentTelemetryEnv()): boolean {
  return Boolean(serverDsn(env));
}

/** Written for operators. Decisions use telemetryConfigured(), not this variable. */
export function publishTelemetryFlag(env: TelemetryEnv = currentTelemetryEnv()): void {
  if (telemetryConfigured(env)) setEnv('PARLAY_TELEMETRY_CONFIGURED', '1');
  else deleteEnv('PARLAY_TELEMETRY_CONFIGURED');
}

export function contentSecurityPolicy(origins: readonly string[]): string {
  if (origins.length === 0) return BASE_CONTENT_SECURITY_POLICY;
  const extra = origins.join(' ');
  return BASE_CONTENT_SECURITY_POLICY.replace("script-src 'self'", `script-src 'self' ${extra}`).replace(
    "connect-src 'self'",
    `connect-src 'self' ${extra}`,
  );
}

export function injectTelemetryMeta(html: string): string {
  if (html.includes('name="parlay-telemetry"')) return html;
  return html.replace('</head>', '<meta name="parlay-telemetry" content="on">\n  </head>');
}
