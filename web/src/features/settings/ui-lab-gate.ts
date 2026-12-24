export const UI_LAB_PATH = '/settings/ui-lab';

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1']);

/**
 * The lab can exist only in a local Vite session. The production bundle drops
 * the route. An automated browser does not see the switch or the link, so the
 * visual freeze stays on the rail that ships.
 */
export function developerModeAvailable(
  host = typeof window === 'undefined' ? '' : window.location.hostname,
  automated = typeof navigator !== 'undefined' && navigator.webdriver,
): boolean {
  if (!import.meta.env.DEV) return false;
  if (automated) return false;
  return LOOPBACK.has(host);
}

/** The sidebar link and the page. Off until this browser turns developer mode on. */
export function showUiLab(
  host = typeof window === 'undefined' ? '' : window.location.hostname,
  automated = typeof navigator !== 'undefined' && navigator.webdriver,
  enabled = false,
): boolean {
  return developerModeAvailable(host, automated) && enabled;
}
