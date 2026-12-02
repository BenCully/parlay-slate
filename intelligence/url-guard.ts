// User-supplied share links are fetched on the local server. Every hop stays on an allowlisted book host.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { bookFromHostname, extractShareTarget, stripTracking, type SlipBook } from '../shared/share-link.js';

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_HOPS = 5;

export class ShareUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ShareUrlError';
  }
}

export type LookupFn = (hostname: string) => Promise<string[]>;

export function publicLookup(hostname: string): Promise<string[]> {
  return lookup(hostname, { all: true, verbatim: true }).then((rows) => rows.map((row) => row.address));
}

export function isPrivateAddress(address: string) {
  const value = address.toLowerCase();
  if (value === '::1' || value === '0.0.0.0') return true;
  if (value.startsWith('fe80:') || value.startsWith('fc') || value.startsWith('fd')) return true;
  if (value.startsWith('::ffff:')) return isPrivateAddress(value.slice('::ffff:'.length));
  const kind = isIP(value);
  if (kind !== 4) return kind === 0;
  const parts = value.split('.').map(Number);
  const [a, b] = parts;
  if (a == null || b == null || parts.length !== 4) return true;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

export function assertShareUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ShareUrlError('That text does not include a usable share link.');
  }
  if (url.protocol !== 'https:') throw new ShareUrlError('Share links have to start with https.');
  if (url.username || url.password) throw new ShareUrlError('Share links cannot include a username or password.');
  if (url.port && url.port !== '443') throw new ShareUrlError('Share links have to use port 443.');
  const host = url.hostname.toLowerCase();
  if (isIP(host) || host === 'localhost' || host.endsWith('.local') || host.endsWith('.localhost')) {
    throw new ShareUrlError('That host is not a sportsbook share link.');
  }
  if (!bookFromHostname(host)) throw new ShareUrlError('Paste a DraftKings, Hard Rock Bet, BetMGM, or FanDuel link.');
  return url;
}

export async function assertPublicHost(hostname: string, resolve: LookupFn = publicLookup) {
  let addresses: string[];
  try {
    addresses = await resolve(hostname);
  } catch {
    throw new ShareUrlError('That share host did not resolve.');
  }
  if (!addresses.length || addresses.some((address) => isPrivateAddress(address))) {
    throw new ShareUrlError('That share host is not a public sportsbook address.');
  }
}

export type GuardedResponse = {
  url: string;
  status: number;
  location: string | null;
  body: unknown;
};

export type GuardedRequest = {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
};

/** One HTTPS request. Redirects are not followed. The body stops at 2 MB. */
export async function guardedRequest(
  raw: string,
  init: GuardedRequest = {},
  resolve: LookupFn = publicLookup,
  timeoutMs = 15_000,
): Promise<GuardedResponse> {
  const url = assertShareUrl(raw);
  await assertPublicHost(url.hostname, resolve);
  const response = await fetch(url, {
    method: init.method ?? 'GET',
    headers: init.headers,
    body: init.body,
    redirect: 'manual',
    signal: AbortSignal.timeout(timeoutMs),
  });
  const location = response.headers.get('location');
  const length = Number(response.headers.get('content-length') ?? 0);
  if (length > MAX_BYTES) throw new ShareUrlError('The sportsbook response was too large.');
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > MAX_BYTES) throw new ShareUrlError('The sportsbook response was too large.');
  const text = buffer.toString('utf8');
  let body: unknown = text;
  const type = response.headers.get('content-type') ?? '';
  if (type.includes('json') && text) {
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      body = text.slice(0, 500);
    }
  }
  return { url: stripTracking(url.toString()).toString(), status: response.status, location, body };
}

/** Follow Location headers on allowlisted hosts. hardrock:// is returned and not requested. */
export async function unwrapShare(start: string, request: typeof guardedRequest = guardedRequest, resolve: LookupFn = publicLookup) {
  let current = start;
  const seen = new Set<string>();
  for (let hop = 0; hop < MAX_HOPS; hop += 1) {
    if (current.toLowerCase().startsWith('hardrock://')) return { url: current, status: 0, location: null, body: null };
    const url = assertShareUrl(current);
    const clean = stripTracking(url.toString()).toString();
    if (seen.has(clean)) throw new ShareUrlError('That share link redirected in a loop.');
    seen.add(clean);
    const response = await request(clean, {}, resolve);
    if (response.status >= 300 && response.status < 400 && response.location) {
      const next = new URL(response.location, clean);
      if (next.protocol === 'hardrock:') return { url: next.toString(), status: response.status, location: next.toString(), body: null };
      assertShareUrl(next.toString());
      await assertPublicHost(next.hostname, resolve);
      current = next.toString();
      continue;
    }
    return response;
  }
  throw new ShareUrlError('That share link redirected too many times.');
}

export function targetFromPaste(text: string): { href: string; book: SlipBook; deepLink: string | null } {
  const target = extractShareTarget(text);
  if (!target) throw new ShareUrlError('Paste a DraftKings, Hard Rock Bet, BetMGM, or FanDuel link.');
  if (target.href.toLowerCase().startsWith('hardrock://')) {
    return { href: target.href, book: 'hardrock', deepLink: target.deepLink };
  }
  const url = assertShareUrl(target.href);
  const book = bookFromHostname(url.hostname);
  if (!book) throw new ShareUrlError('Paste a DraftKings, Hard Rock Bet, BetMGM, or FanDuel link.');
  return { href: stripTracking(url.toString()).toString(), book, deepLink: target.deepLink };
}
