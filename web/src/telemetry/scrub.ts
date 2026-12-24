import {
  scrubPatternText,
  scrubTelemetryBreadcrumb,
  scrubTelemetryEvent,
  type TelemetryBreadcrumb,
  type TelemetryEventShape,
} from '../../../shared/telemetry-scrub.js';

function scrubBrowserText(text: string): string {
  return scrubPatternText(text);
}

export function scrubBrowserEvent<T extends TelemetryEventShape>(event: T): T {
  return scrubTelemetryEvent(event, scrubBrowserText);
}

export function scrubBrowserBreadcrumb<T extends TelemetryBreadcrumb>(crumb: T): T | null {
  return scrubTelemetryBreadcrumb(crumb, scrubBrowserText);
}
