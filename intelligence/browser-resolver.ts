// Headless capture for a share page whose JSON is not in the first response.
// The browser only opens allowlisted sportsbook hosts, blocks downloads and service workers, and stops at 12 seconds.
import { access } from 'node:fs/promises';
import { isIP } from 'node:net';
import { assertNetworkAllowed } from '../core/network.js';
import { fetchHostBook } from './resolvers/hosts.js';
import { isPrivateAddress, publicLookup, ShareUrlError } from './url-guard.js';

const TIMEOUT_MS = 12_000;
const MAX_RUNNING = 1;
const MAX_WAITING = 1;
let running = 0;
const waiting: Array<(release: () => void) => void> = [];

export function captureHostAllowed(hostname: string) {
  return fetchHostBook(hostname) != null;
}

function takeBrowser(): () => void {
  running += 1;
  return () => {
    running -= 1;
    const next = waiting.shift();
    if (next) next(takeBrowser());
  };
}

function acquireBrowser() {
  if (running < MAX_RUNNING) return Promise.resolve(takeBrowser());
  if (waiting.length >= MAX_WAITING) {
    return Promise.reject(new ShareUrlError('A share page is already open. Try again in a moment.'));
  }
  return new Promise<() => void>((resolve) => {
    waiting.push(resolve);
  });
}

/** One browser at a time. The slot is returned when open() or close() throws. */
export async function withOneBrowser<B extends { close(): Promise<unknown> }, T>(
  open: () => Promise<B>,
  run: (browser: B) => Promise<T>,
): Promise<T> {
  const release = await acquireBrowser();
  let browser: B | null = null;
  try {
    browser = await open();
    return await run(browser);
  } finally {
    try {
      await browser?.close();
    } finally {
      release();
    }
  }
}

export async function playwrightState(): Promise<'present' | 'missing'> {
  try {
    const playwright = await import('playwright');
    await access(playwright.chromium.executablePath());
    return 'present';
  } catch {
    return 'missing';
  }
}

type ShareCapture = { json: unknown | null; text: string };

async function captureSharePage(href: string): Promise<ShareCapture> {
  const url = new URL(href);
  if (url.protocol !== 'https:' || !captureHostAllowed(url.hostname)) return { json: null, text: '' };
  let addresses: string[] = [];
  try {
    addresses = await publicLookup(url.hostname);
  } catch {
    return { json: null, text: '' };
  }
  if (!addresses.length || addresses.some((address) => isPrivateAddress(address))) return { json: null, text: '' };
  const pinned = addresses.find((address) => isIP(address) === 4) ?? addresses[0];
  if (!pinned) return { json: null, text: '' };
  return withOneBrowser(
    async () => {
      const playwright = await import('playwright');
      const mapped = isIP(pinned) === 6 ? `[${pinned}]` : pinned;
      return playwright.chromium.launch({
        headless: true,
        args: [`--host-resolver-rules=MAP ${url.hostname} ${mapped}`],
      });
    },
    async (browser) => {
      const found: unknown[] = [];
      const context = await browser.newContext({
        acceptDownloads: false,
        serviceWorkers: 'block',
      });
      const page = await context.newPage();
      await page.route('**/*', (route) => {
        try {
          const target = new URL(route.request().url());
          if (target.protocol === 'https:' && captureHostAllowed(target.hostname)) return route.continue();
        } catch {
          // Drop a URL the browser could not parse.
        }
        return route.abort();
      });
      page.on('response', async (response) => {
        const type = response.headers()['content-type'] ?? '';
        if (!type.includes('json')) return;
        try {
          const host = new URL(response.url()).hostname;
          if (!captureHostAllowed(host)) return;
          const body = await response.json();
          if (looksLikeSlip(body)) found.push(body);
        } catch {
          // A failed JSON read is not the slip.
        }
      });
      await page.goto(href, { waitUntil: 'domcontentloaded', timeout: TIMEOUT_MS });
      await page.waitForTimeout(1500);
      const text = await page
        .locator('body')
        .innerText()
        .catch(() => '');
      return { json: found.at(-1) ?? null, text };
    },
  );
}

export async function captureShareJson(href: string): Promise<unknown | null> {
  assertNetworkAllowed('odds');
  const page = await captureSharePage(href);
  return page.json ?? (page.text ? page.text : null);
}

export function looksLikeSlip(body: unknown) {
  if (!body || typeof body !== 'object') return false;
  const record = body as {
    legs?: unknown;
    selections?: unknown;
    posts?: unknown;
    content?: unknown;
    fixture?: unknown;
    fixtures?: unknown;
    events?: unknown;
    markets?: unknown;
    data?: {
      legs?: unknown;
      selections?: unknown;
      betslip?: { selections?: unknown };
      betSync?: { events?: unknown };
    };
  };
  if (Array.isArray(record.legs) || Array.isArray(record.selections) || Array.isArray(record.posts)) return true;
  if (Array.isArray(record.fixtures) || record.fixture) return true;
  if (Array.isArray(record.events) && (Array.isArray(record.markets) || Array.isArray(record.selections))) return true;
  if (Array.isArray(record.content) && record.content.some((row) => isPair(row))) return true;
  if (
    Array.isArray(record.data?.legs) ||
    Array.isArray(record.data?.selections) ||
    Array.isArray(record.data?.betslip?.selections)
  )
    return true;
  return !!record.data?.betSync?.events;
}

function isPair(value: unknown) {
  if (!value || typeof value !== 'object') return false;
  const row = value as { marketId?: unknown; selectionId?: unknown };
  return row.marketId != null && row.selectionId != null;
}
