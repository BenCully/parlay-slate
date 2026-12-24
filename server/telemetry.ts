import { sentryDataCollection } from '../shared/telemetry-contracts.js';
import { browserTelemetryConfig, serverDsn, serverTelemetryWanted, type TelemetryEnv } from './telemetry-config.js';
import { scrubServerBreadcrumb, scrubServerEvent } from './telemetry-scrub.js';

type SentryModule = typeof import('@sentry/node');

let client: SentryModule | null = null;

/** Loads @sentry/node only after the gate passes. Returns false when off or init fails. */
export async function initServerTelemetry(env?: TelemetryEnv): Promise<boolean> {
  if (client) return true;
  if (!serverTelemetryWanted(env)) return false;
  const dsn = serverDsn(env);
  if (!dsn) return false;
  const browser = browserTelemetryConfig(env);
  try {
    const Sentry = await import('@sentry/node');
    Sentry.init({
      dsn,
      tracesSampleRate: 0,
      dataCollection: sentryDataCollection,
      environment: browser.environment,
      ...(browser.release ? { release: browser.release } : {}),
      shutdownTimeout: 2000,
      beforeSend(event) {
        try {
          return scrubServerEvent(event);
        } catch {
          return null;
        }
      },
      beforeBreadcrumb(breadcrumb) {
        try {
          return scrubServerBreadcrumb(breadcrumb);
        } catch {
          return null;
        }
      },
    });
    client = Sentry;
    console.log('Error reporting: on');
    return true;
  } catch {
    console.error('Error reporting: failed to start.');
    return false;
  }
}

export function captureServerError(
  error: unknown,
  context: { requestId?: string; route?: string; method?: string } = {},
): void {
  if (!client) return;
  try {
    const reported = error instanceof Error ? error : new Error('request failed');
    client.withScope((scope) => {
      if (context.requestId) scope.setTag('requestId', context.requestId.slice(0, 80));
      if (context.route) scope.setTag('route', context.route.slice(0, 200));
      if (context.method) scope.setTag('method', context.method.slice(0, 16));
      client?.captureException(reported);
    });
  } catch {
    // A reporting failure must not change the request or the run.
  }
}

/** Bounded so a dead collector cannot hold shutdown. */
export async function flushServerTelemetry(ms = 2000): Promise<void> {
  if (!client) return;
  await Promise.race([
    client.flush(ms).then(
      () => undefined,
      () => undefined,
    ),
    new Promise<void>((resolve) => setTimeout(resolve, ms)),
  ]);
}
