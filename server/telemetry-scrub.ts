import { scrubText } from '../scripts/scrub.js';
import {
  scrubPatternText,
  scrubTelemetryBreadcrumb,
  scrubTelemetryEvent,
  type TelemetryBreadcrumb,
  type TelemetryEventShape,
} from '../shared/telemetry-scrub.js';

function scrubAll(text: string): string {
  return scrubPatternText(scrubText(text));
}

export function scrubServerEvent<T extends TelemetryEventShape>(event: T): T {
  return scrubTelemetryEvent(event, scrubAll);
}

export function scrubServerBreadcrumb<T extends TelemetryBreadcrumb>(crumb: T): T | null {
  return scrubTelemetryBreadcrumb(crumb, scrubAll);
}
