// User-supplied share links are fetched on the local server. Every hop stays on an allowlisted book host.

import type { LookupAddress } from 'node:dns';
import dnsPromises from 'node:dns/promises';
import https from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { assertNetworkAllowed } from '../core/network.js';
import { extractShareTarget, type SlipBook, stripTracking } from '../shared/share-link.js';
import { fetchHostBook } from './resolvers/hosts.js';

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_HOPS = 5;
const MAX_IN_FLIGHT = 4;
let inFlight = 0;

export class ShareUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ShareUrlError';
  }
}

/** Shown when a paste is not an allowlisted book. BetMGM has no share.betmgm.com host. */
const SHARE_LINK_HINT =
  'Paste a DraftKings, Hard Rock Bet, BetMGM, or FanDuel link. BetMGM links use a state host such as https://www.il.betmgm.com/en/sports?options=...';

export type LookupFn = (hostname: string) => Promise<string[]>;

export function publicLookup(hostname: string): Promise<string[]> {
  return dnsPromises.lookup(hostname, { all: true, verbatim: true }).then((rows) => rows.map((row) => row.address));
}

function normalizeIp(address: string) {
  return (
    address
      .trim()
      .toLowerCase()
      .replace(/^\[|\]$/g, '')
      .split('%')[0] ?? ''
  );
}

/** Eight hextets. A dotted tail (`::ffff:8.8.8.8` or `64:ff9b::8.8.8.8`) is expanded first. */
function parseIpv6(address: string): number[] | null {
  let body = normalizeIp(address);
  if (!body.includes(':')) return null;
  if (body.includes('.')) {
    const colon = body.lastIndexOf(':');
    const dotted = body
      .slice(colon + 1)
      .split('.')
      .map(Number);
    if (dotted.length !== 4 || dotted.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
    const [d0, d1, d2, d3] = dotted;
    if (d0 === undefined || d1 === undefined || d2 === undefined || d3 === undefined) return null;
    const hi = ((d0 << 8) | d1).toString(16);
    const lo = ((d2 << 8) | d3).toString(16);
    body = `${body.slice(0, colon + 1)}${hi}:${lo}`;
  }
  const halves = body.split('::');
  if (halves.length > 2) return null;
  const side = (text: string) => {
    if (text === '') return [] as number[];
    const groups = text.split(':');
    if (groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) return null;
    return groups.map((group) => Number.parseInt(group, 16));
  };
  const left = side(halves[0] ?? '');
  if (!left) return null;
  if (halves.length === 1) return left.length === 8 ? left : null;
  const right = side(halves[1] ?? '');
  if (!right) return null;
  const missing = 8 - left.length - right.length;
  if (missing < 1) return null;
  return [...left, ...Array<number>(missing).fill(0), ...right];
}

function ipv4FromHextets(hi: number, lo: number) {
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

/** `::ffff:0:0/96`, including the hex form Node stores for `[::ffff:8.8.8.8]`. */
function mappedIpv4(groups: number[]) {
  if (
    groups[0] !== 0 ||
    groups[1] !== 0 ||
    groups[2] !== 0 ||
    groups[3] !== 0 ||
    groups[4] !== 0 ||
    groups[5] !== 0xffff
  )
    return null;
  return ipv4FromHextets(groups[6] ?? 0, groups[7] ?? 0);
}

function isNat64(groups: number[]) {
  return groups[0] === 0x64 && groups[1] === 0xff9b;
}

function isPrivateV4(value: string) {
  const parts = value.split('.').map(Number);
  const [a, b, c] = parts;
  if (
    a == null ||
    b == null ||
    c == null ||
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  )
    return true;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && c === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateV6(groups: number[]) {
  const first = groups[0] ?? 0;
  if (groups.every((part) => part === 0) || (groups[7] === 1 && groups.slice(0, 7).every((part) => part === 0)))
    return true;
  const mapped = mappedIpv4(groups);
  if (mapped) return isPrivateV4(mapped);
  if (isNat64(groups)) return true;
  if (first === 0x2002) return isPrivateV4(ipv4FromHextets(groups[1] ?? 0, groups[2] ?? 0));
  if (first >= 0xfe80 && first <= 0xfebf) return true;
  if (first >= 0xfc00 && first <= 0xfdff) return true;
  if (first >= 0xfec0 && first <= 0xfeff) return true;
  if (first >= 0xff00) return true;
  return false;
}

/** Loopback, link-local, unique-local, RFC 1918, or the tailnet range `100.64.0.0/10`. */
function isRealPrivateV4(value: string) {
  const parts = value.split('.').map(Number);
  const [a, b] = parts;
  if (
    a == null ||
    b == null ||
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  )
    return false;
  if (a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function isRealPrivateV6(groups: number[]) {
  const first = groups[0] ?? 0;
  if (groups[7] === 1 && groups.slice(0, 7).every((part) => part === 0)) return true;
  if (first >= 0xfe80 && first <= 0xfebf) return true;
  if (first >= 0xfc00 && first <= 0xfdff) return true;
  return false;
}

export function isPrivateAddress(address: string) {
  const value = normalizeIp(address);
  if (value === '::' || value === '::1' || value === '0.0.0.0') return true;
  if (isIP(value) === 4) return isPrivateV4(value);
  const groups = value.includes(':') ? parseIpv6(value) : null;
  if (groups) return isPrivateV6(groups);
  return true;
}

/**
 * Where `AUTOJEV_API_KEY` may be sent. Not the share-fetch denylist:
 * NAT64 and 6to4 are routes to another address, and an IPv4-mapped
 * address counts only when the embedded IPv4 is a real private range.
 */
export function isTailnetAddress(address: string) {
  const value = normalizeIp(address);
  if (isIP(value) === 4) return isRealPrivateV4(value);
  const groups = value.includes(':') ? parseIpv6(value) : null;
  if (!groups) return false;
  if (isNat64(groups) || (groups[0] ?? 0) === 0x2002) return false;
  const mapped = mappedIpv4(groups);
  if (mapped) return isRealPrivateV4(mapped);
  return isRealPrivateV6(groups);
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
  if (!fetchHostBook(host)) throw new ShareUrlError(SHARE_LINK_HINT);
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
  return addresses;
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

function pinnedLookup(addresses: string[]) {
  return (
    _hostname: string,
    options: { all?: boolean; family?: number | string },
    callback: (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void,
  ) => {
    const familyOf = (address: string) => isIP(address);
    const asked =
      options.family === 6 || options.family === 'IPv6' ? 6 : options.family === 4 || options.family === 'IPv4' ? 4 : 0;
    const wanted = asked === 0 ? addresses : addresses.filter((address) => familyOf(address) === asked);
    const first = wanted[0];
    if (!first) {
      callback(Object.assign(new Error('no address'), { code: 'ENOTFOUND' }), '', 0);
      return;
    }
    if (options.all) {
      callback(
        null,
        wanted.map((address) => ({ address, family: familyOf(address) })),
      );
      return;
    }
    callback(null, first, familyOf(first));
  };
}

/** Connect to the addresses already checked, and stop reading once the body passes 2 MB. */
function pinnedRequest(url: URL, addresses: string[], init: GuardedRequest, timeoutMs: number) {
  return new Promise<{ status: number; location: string | null; type: string; buffer: Buffer }>((resolve, reject) => {
    let settled = false;
    const fail = (error: ShareUrlError) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    const succeed = (value: { status: number; location: string | null; type: string; buffer: Buffer }) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const headers = { ...(init.headers ?? {}), host: url.host };
    const req = https.request(
      {
        protocol: 'https:',
        hostname: url.hostname,
        servername: url.hostname,
        port: 443,
        method: init.method ?? 'GET',
        path: `${url.pathname}${url.search}`,
        headers,
        lookup: pinnedLookup(addresses) as LookupFunction,
        timeout: timeoutMs,
      },
      (res) => {
        const remote = res.socket?.remoteAddress ?? '';
        if (!remote || isPrivateAddress(remote)) {
          res.resume();
          req.destroy();
          fail(new ShareUrlError('That share host is not a public sportsbook address.'));
          return;
        }
        const length = Number(res.headers['content-length'] ?? 0);
        if (length > MAX_BYTES) {
          res.resume();
          req.destroy();
          fail(new ShareUrlError('The sportsbook response was too large.'));
          return;
        }
        const chunks: Buffer[] = [];
        let total = 0;
        res.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total > MAX_BYTES) {
            res.destroy();
            req.destroy();
            fail(new ShareUrlError('The sportsbook response was too large.'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('error', () => fail(new ShareUrlError('That share host did not answer.')));
        res.on('end', () => {
          const location = typeof res.headers.location === 'string' ? res.headers.location : null;
          succeed({
            status: res.statusCode ?? 0,
            location,
            type: typeof res.headers['content-type'] === 'string' ? res.headers['content-type'] : '',
            buffer: Buffer.concat(chunks),
          });
        });
      },
    );
    req.on('timeout', () => {
      req.destroy();
      fail(new ShareUrlError('That share host did not answer.'));
    });
    req.on('error', () => fail(new ShareUrlError('That share host did not answer.')));
    if (init.body) req.write(init.body);
    req.end();
  });
}

/** One HTTPS request. Redirects are not followed. The body stops at 2 MB. */
export async function guardedRequest(
  raw: string,
  init: GuardedRequest = {},
  resolve: LookupFn = publicLookup,
  timeoutMs = 15_000,
): Promise<GuardedResponse> {
  // https.request bypasses the fetch gate, so the production lookup path
  // gates here. An injected lookup is the test seam (loopback servers),
  // the same philosophy as a stubbed fetch in core/network.ts.
  if (resolve === publicLookup) assertNetworkAllowed('odds');
  if (inFlight >= MAX_IN_FLIGHT) throw new ShareUrlError('Too many share reads are already running.');
  inFlight += 1;
  try {
    const url = assertShareUrl(raw);
    const addresses = await assertPublicHost(url.hostname, resolve);
    const response = await pinnedRequest(url, addresses, init, timeoutMs);
    const text = response.buffer.toString('utf8');
    let body: unknown = text;
    if (response.type.includes('json') && text) {
      try {
        body = JSON.parse(text) as unknown;
      } catch {
        body = text.slice(0, 500);
      }
    }
    return {
      url: stripTracking(url.toString()).toString(),
      status: response.status,
      location: response.location,
      body,
    };
  } finally {
    inFlight -= 1;
  }
}

/** Follow Location headers on allowlisted hosts. hardrock:// is returned and not requested. */
export async function unwrapShare(
  start: string,
  request: typeof guardedRequest = guardedRequest,
  resolve: LookupFn = publicLookup,
) {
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
      if (next.protocol === 'hardrock:')
        return {
          url: next.toString(),
          status: response.status,
          location: next.toString(),
          body: null,
        };
      assertShareUrl(next.toString());
      await assertPublicHost(next.hostname, resolve);
      current = next.toString();
      continue;
    }
    return response;
  }
  throw new ShareUrlError('That share link redirected too many times.');
}

export function targetFromPaste(text: string): {
  href: string;
  book: SlipBook;
  deepLink: string | null;
} {
  const target = extractShareTarget(text);
  if (!target) throw new ShareUrlError(SHARE_LINK_HINT);
  if (target.href.toLowerCase().startsWith('hardrock://')) {
    return { href: target.href, book: 'hardrock', deepLink: target.deepLink };
  }
  const url = assertShareUrl(target.href);
  const book = fetchHostBook(url.hostname);
  if (!book) throw new ShareUrlError(SHARE_LINK_HINT);
  return { href: stripTracking(url.toString()).toString(), book, deepLink: target.deepLink };
}
