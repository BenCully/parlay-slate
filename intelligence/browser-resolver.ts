// Headless capture for a share page whose JSON is not in the first response.
// The browser only opens allowlisted sportsbook hosts, blocks downloads and service workers, and stops at 12 seconds.
import { access } from 'node:fs/promises';
import { bookFromHostname } from '../shared/share-link.js';

const TIMEOUT_MS = 12_000;

export async function playwrightState(): Promise<'present' | 'missing'> {
  try {
    const playwright = await import('playwright');
    await access(playwright.chromium.executablePath());
    return 'present';
  } catch {
    return 'missing';
  }
}

export async function captureShareJson(href: string): Promise<unknown | null> {
  const url = new URL(href);
  if (url.protocol !== 'https:' || !bookFromHostname(url.hostname)) return null;
  const playwright = await import('playwright');
  const browser = await playwright.chromium.launch({ headless: true });
  const found: unknown[] = [];
  try {
    const context = await browser.newContext({
      acceptDownloads: false,
      serviceWorkers: 'block',
    });
    const page = await context.newPage();
    await page.route('**/*', (route) => {
      try {
        const target = new URL(route.request().url());
        if (target.protocol === 'https:' && bookFromHostname(target.hostname)) return route.continue();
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
        if (!bookFromHostname(host)) return;
        const body = await response.json();
        if (looksLikeSlip(body)) found.push(body);
      } catch {
        // A failed JSON read is not the slip.
      }
    });
    await page.goto(href, { waitUntil: 'domcontentloaded', timeout: TIMEOUT_MS });
    await page.waitForTimeout(1500);
    return found.at(-1) ?? null;
  } finally {
    await browser.close();
  }
}

function looksLikeSlip(body: unknown) {
  if (!body || typeof body !== 'object') return false;
  const record = body as { legs?: unknown; selections?: unknown; data?: { legs?: unknown; selections?: unknown } };
  return Array.isArray(record.legs) || Array.isArray(record.selections) || Array.isArray(record.data?.legs) || Array.isArray(record.data?.selections);
}
