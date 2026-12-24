// Forecasts stay fresh for an hour. Archived forecasts stay for 30 days.
// A failure is not stored, so the next run tries again.
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { envValue } from '../core/env.js';
import type { ForecastKind, ForecastRead } from './types.js';

const FORECAST_MS = 60 * 60 * 1000;
const ARCHIVED_MS = 30 * 24 * 60 * 60 * 1000;

type Cached = { savedAt: string; kind: ForecastKind; body: ForecastRead };

function cacheDir() {
  const root = envValue('PARLAY_DATA_ROOT');
  if (root) return `${root.replace(/\/$/, '')}/weather-cache`;
  return fileURLToPath(new URL('../weather-cache/', import.meta.url));
}

function cacheFile(key: string) {
  const hash = createHash('sha256').update(key).digest('hex').slice(0, 20);
  return `${cacheDir()}/${hash}.json`;
}

export function weatherCacheKey(parts: {
  provider: string;
  lat: number;
  lon: number;
  day: string;
  kind: ForecastKind;
}) {
  return [parts.provider, parts.lat.toFixed(2), parts.lon.toFixed(2), parts.day, parts.kind].join('|');
}

function weatherCacheFresh(savedAt: string, kind: ForecastKind, now = Date.now()) {
  const saved = Date.parse(savedAt);
  if (!Number.isFinite(saved) || saved > now) return false;
  const limit = kind === 'archived' ? ARCHIVED_MS : FORECAST_MS;
  return now - saved < limit;
}

export async function readWeatherCache(key: string, now = Date.now()): Promise<ForecastRead | undefined> {
  let record: Cached;
  try {
    record = JSON.parse(await readFile(cacheFile(key), 'utf8')) as Cached;
  } catch {
    return undefined;
  }
  if (!record?.body || !weatherCacheFresh(record.savedAt, record.kind, now)) return undefined;
  return record.body;
}

export async function writeWeatherCache(key: string, body: ForecastRead, savedAt = new Date().toISOString()) {
  const file = cacheFile(key);
  try {
    await mkdir(cacheDir(), { recursive: true });
    const temp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
    const record: Cached = { savedAt, kind: body.kind, body };
    await writeFile(temp, `${JSON.stringify(record)}\n`);
    await rename(temp, file);
  } catch {
    console.error('Weather cache was not written.');
  }
}
