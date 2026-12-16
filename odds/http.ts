import { assertNetworkAllowed } from '../core/network.js';
import { linkedTimeout, rethrowIfStopped } from '../core/progress.js';

// Shared HTTP for the direct sportsbook clients. Illinois only.
// A network failure before any response is retried once. A priced response is not retried.
// Errors name the book and the status. They do not include the request URL.

export const BROWSER =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
export const DIRECT_TIMEOUT_MS = 30_000;

export class BookError extends Error {
  readonly status: number | null;
  readonly answered: boolean;

  constructor(book: string, status: number | null, answered: boolean) {
    super(status == null ? `${book} did not answer.` : `${book} ${status}`);
    this.name = 'BookError';
    this.status = status;
    this.answered = answered;
  }
}

/** American price. A unicode minus (U+2212) counts as a hyphen. A plus sign is dropped.
 *  American odds are never below 100 in magnitude, so anything else is a
 *  malformed display value and reads as no price (R08). */
export function americanPrice(raw: unknown): number | null {
  let value: number | null = null;
  if (typeof raw === 'number' && Number.isFinite(raw)) value = raw;
  if (typeof raw === 'string') {
    const text = raw
      .trim()
      .replace(/\u2212/g, '-')
      .replace(/^\+/, '');
    if (text && text !== '-') {
      const parsed = Number(text);
      if (Number.isFinite(parsed)) value = parsed;
    }
  }
  if (value == null) return null;
  const rounded = Math.round(value);
  return Math.abs(rounded) >= 100 ? rounded : null;
}

/** True when a kickoff is inside the Odds API window: from <= kickoff < to.
 *  An empty bound does not limit that side. */
export function inWindow(iso: string, from: string, to: string) {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return false;
  if (from && time < Date.parse(from)) return false;
  if (to && time >= Date.parse(to)) return false;
  return true;
}

/** DraftKings stamps fractional seconds with more than three digits. oddsStamp needs three or none. */
export function trimStamp(iso: string) {
  return iso.replace(/(\.\d{3})\d+(?=Z$)/, '$1');
}

export function textValue(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (value && typeof value === 'object' && 'value' in value) return textValue((value as { value: unknown }).value);
  return '';
}

export { mapPool } from '../slate/pool.js';

type JsonInit = { method?: string; body?: string };

async function once(url: string, headers: Record<string, string>, book: string, init?: JsonInit): Promise<unknown> {
  assertNetworkAllowed('odds');
  let res: Response;
  try {
    res = await fetch(url, {
      method: init?.method,
      body: init?.body,
      headers,
      redirect: 'error',
      signal: linkedTimeout(DIRECT_TIMEOUT_MS),
    });
  } catch (error) {
    rethrowIfStopped(error);
    throw new BookError(book, null, false);
  }
  if (!res.ok) throw new BookError(book, res.status, true);
  try {
    return (await res.json()) as unknown;
  } catch {
    throw new BookError(book, res.status, true);
  }
}

/** JSON request. One retry when the network fails before a response. The error is the book and the status. */
export async function fetchJson(
  url: string,
  headers: Record<string, string>,
  book: string,
  init?: JsonInit,
): Promise<unknown> {
  try {
    return await once(url, headers, book, init);
  } catch (error) {
    if (!(error instanceof BookError) || error.answered) throw error;
    return once(url, headers, book, init);
  }
}
