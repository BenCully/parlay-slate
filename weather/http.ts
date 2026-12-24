// Weather HTTP. Allowed while PARLAY_OFFLINE=1 (same idea as ESPN). Blocked by
// PARLAY_OFFLINE_WEATHER=1. PARLAY_WEATHER_FIXTURE reads a local file instead.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { envValue } from '../core/env.js';
import { assertNetworkAllowed, OfflineError } from '../core/network.js';

export const WEATHER_USER_AGENT = 'ParlaySlate/1.0 (personal; https://github.com/BenCully/parlay-slate)';

const DEFAULT_TIMEOUT_MS = 8_000;

function fixtureFile(url: string): string | undefined {
  let host = '';
  let path = '';
  try {
    const parsed = new URL(url);
    host = parsed.hostname;
    path = parsed.pathname;
  } catch {
    return undefined;
  }
  if (host === 'api.open-meteo.com' || host === 'historical-forecast-api.open-meteo.com')
    return 'open-meteo-soldier-field.json';
  if (host === 'geocoding-api.open-meteo.com') return 'geocode.json';
  if (host === 'api.weather.gov' && path.includes('/points/')) return 'nws-points.json';
  if (host === 'api.weather.gov') return 'nws-hourly.json';
  if (host === 'api.met.no') return 'met-norway.json';
  return undefined;
}

async function readFixture(dir: string, url: string): Promise<unknown> {
  const name = fixtureFile(url);
  if (!name) throw new Error('No weather fixture for that host.');
  const text = await readFile(join(dir, name), 'utf8');
  return JSON.parse(text) as unknown;
}

function retryWait(response: Response): number {
  const header = Number(response.headers.get('retry-after'));
  if (Number.isFinite(header)) return Math.min(Math.max(header, 0) * 1000, 5_000);
  return 1_000;
}

function retryableStatus(status: number) {
  return status === 429 || status >= 500;
}

/** One JSON GET. One retry on 429, 5xx, or a dropped connection. Timeouts abort. */
export async function weatherGet(
  url: string,
  options?: { headers?: Record<string, string>; timeoutMs?: number },
): Promise<unknown> {
  assertNetworkAllowed('weather');
  const fixture = envValue('PARLAY_WEATHER_FIXTURE');
  if (fixture) return readFixture(fixture, url);
  const headers = {
    accept: 'application/json',
    'user-agent': WEATHER_USER_AGENT,
    ...options?.headers,
  };
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const timeout = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    let response: Response;
    try {
      response = await fetch(url, { headers, signal: AbortSignal.timeout(timeout) });
    } catch (error) {
      if (error instanceof OfflineError) throw error;
      lastError = error;
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 200));
        continue;
      }
      break;
    }
    if (response.ok) return (await response.json()) as unknown;
    if (attempt === 0 && retryableStatus(response.status)) {
      await new Promise((resolve) => setTimeout(resolve, retryWait(response)));
      continue;
    }
    throw new Error(`Weather request failed (${response.status}).`);
  }
  throw lastError instanceof Error ? lastError : new Error('Weather request failed.');
}
