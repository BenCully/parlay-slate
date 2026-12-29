import { loadTelemetryConfig, telemetryMetaOn } from './config.js';
import { startErrorReporting } from './errors.js';
import { markUsageOff, startUsageTracking } from './usage.js';

/** Fire-and-forget. A down collector must not block the first paint. */
export function startTelemetry(): void {
  void loadTelemetryConfig()
    .then(async (config) => {
      if (!config.enabled) {
        markUsageOff();
        return;
      }
      await startErrorReporting(config);
      startUsageTracking(config);
    })
    .catch(() => {
      markUsageOff();
    });
}

export { telemetryMetaOn };
