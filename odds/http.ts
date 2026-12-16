import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { assertNetworkAllowed } from '../core/network.js';
import { linkedTimeout, rethrowIfStopped } from '../core/progress.js';

// Shared HTTP for the direct sportsbook clients. Illinois only.
// A network failure before any response is retried once. A priced response is not retried.
// Errors name the book and the status. They do not include the request URL.

export const BROWSER =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const DIRECT_TIMEOUT_MS = 30_000;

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

/** Raw-response capture (R26). `scripts/capture.ts` points this at a temp
 *  CAPTURE_DIR and runs one slate + one props read per book through the
 *  clients; `fetchJson` (below) and the BetMGM curl path write each raw
 *  body here before parsing. Off by default. The capture script sanitizes
 *  before anything is saved as a fixture, and capture files live only in
 *  the temp dir. A capture failure never breaks the read that triggered it. */
let captureDirState: string | null = null;

export function setCaptureDir(dir: string | null) {
  captureDirState = dir;
}

export function captureDir() {
  return captureDirState;
}

function captureName(url: string, book: string) {
  let sport = 'sport';
  let kind = 'slate';
  let path = url;
  try {
    const parsed = new URL(url);
    path = parsed.pathname;
    sport = /\/sports\/([^/]+)/.exec(parsed.pathname)?.[1] ?? 'sport';
    kind = parsed.pathname.includes('/events/') ? 'props' : 'slate';
  } catch {
    // A non-URL request string still gets a stable, query-free name.
  }
  const slug = book.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'book';
  const hash = createHash('sha256').update(path).digest('hex').slice(0, 8);
  return `${slug}-${sport}-${kind}-${hash}.json`;
}

/** Write one raw body under the capture dir when capture is enabled. Best effort. */
export async function writeCaptureBody(url: string, book: string, body: string) {
  if (!captureDirState) return;
  try {
    await mkdir(captureDirState, { recursive: true });
    const text = body.endsWith('\n') ? body : `${body}\n`;
    await writeFile(join(captureDirState, captureName(url, book)), text);
  } catch {
    // Capture is tooling for fixtures; a failed write must not fail a read.
  }
}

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
  // Capture the raw body before parsing, so a shape change is diagnosable
  // even when the body no longer parses (R26).
  let parsed: unknown;
  if (typeof res.text === 'function') {
    let text: string;
    try {
      text = await res.text();
    } catch {
      throw new BookError(book, res.status, true);
    }
    await writeCaptureBody(url, book, text);
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      throw new BookError(book, res.status, true);
    }
  } else {
    try {
      parsed = (await res.json()) as unknown;
    } catch {
      throw new BookError(book, res.status, true);
    }
    await writeCaptureBody(url, book, JSON.stringify(parsed));
  }
  return parsed;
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
