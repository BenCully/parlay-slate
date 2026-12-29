import { sentryDataCollection } from '../../../shared/telemetry-contracts.js';
import type { BrowserTelemetry } from './config.js';
import { scrubBrowserBreadcrumb, scrubBrowserEvent } from './scrub.js';

let reporting = false;

/** Loads @sentry/react only after the gate passes. No tracing, profiling, or replay. */
export async function startErrorReporting(config: BrowserTelemetry): Promise<void> {
  if (import.meta.env.MODE === 'test') return;
  if (reporting || !config.enabled || !config.bugsinkWebDsn) return;
  try {
    const Sentry = await import('@sentry/react');
    Sentry.init({
      dsn: config.bugsinkWebDsn,
      tracesSampleRate: 0,
      dataCollection: sentryDataCollection,
      environment: config.environment,
      ...(config.release ? { release: config.release } : {}),
      beforeSend(event) {
        try {
          return scrubBrowserEvent(event);
        } catch {
          return null;
        }
      },
      beforeBreadcrumb(breadcrumb) {
        try {
          return scrubBrowserBreadcrumb(breadcrumb);
        } catch {
          return null;
        }
      },
    });
    reporting = true;
  } catch {
    reporting = false;
  }
}

export function reportBoundaryError(error: unknown, info: { componentStack?: string | null }): void {
  if (!reporting) return;
  void import('@sentry/react')
    .then((Sentry) => {
      const stack = info.componentStack?.slice(0, 2000);
      Sentry.captureException(error, stack ? { extra: { componentStack: stack } } : undefined);
    })
    .catch(() => undefined);
}
