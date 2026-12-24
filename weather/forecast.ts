// Open-Meteo first. NWS for a future US game when that fails. MET Norway elsewhere.
// Past games stay on the archived forecast. Today's weather is not a stand-in.
import { readWeatherCache, weatherCacheKey, writeWeatherCache } from './cache.js';
import { metForecast } from './met-norway.js';
import { nwsForecast, withinNwsHorizon } from './nws.js';
import { beyondOpenMeteoHorizon, openMeteoForecast } from './open-meteo.js';
import type { ForecastRead } from './types.js';

export async function readForecast(input: {
  lat: number;
  lon: number;
  country: string | null;
  kickoffMs: number;
  now?: number;
}): Promise<ForecastRead> {
  const now = input.now ?? Date.now();
  if (beyondOpenMeteoHorizon(input.kickoffMs, now)) {
    throw new Error('beyond-horizon');
  }
  const past = input.kickoffMs <= now;
  const day = new Date(input.kickoffMs).toISOString().slice(0, 10);
  const primaryKey = weatherCacheKey({
    provider: 'open-meteo',
    lat: input.lat,
    lon: input.lon,
    day,
    kind: past ? 'archived' : 'forecast',
  });
  const cached = await readWeatherCache(primaryKey, now);
  if (cached) return cached;
  try {
    const read = await openMeteoForecast(input.lat, input.lon, input.kickoffMs, now);
    await writeWeatherCache(primaryKey, read, read.fetchedAt);
    return read;
  } catch (error) {
    if (past) throw error;
    // Null means the venue named no country, so the non-US fallback applies.
    // A blank code means the lookup omitted it. That is not evidence the site is abroad.
    const country = input.country == null ? null : input.country.trim().toUpperCase();
    const us = country === 'US';
    if (us && withinNwsHorizon(input.kickoffMs, now)) {
      const key = weatherCacheKey({ provider: 'nws', lat: input.lat, lon: input.lon, day, kind: 'forecast' });
      const saved = await readWeatherCache(key, now);
      if (saved) return saved;
      const read = await nwsForecast(input.lat, input.lon, now);
      await writeWeatherCache(key, read, read.fetchedAt);
      return read;
    }
    if (country == null || (country !== '' && !us)) {
      const key = weatherCacheKey({ provider: 'met-norway', lat: input.lat, lon: input.lon, day, kind: 'forecast' });
      const saved = await readWeatherCache(key, now);
      if (saved) return saved;
      const read = await metForecast(input.lat, input.lon, now);
      await writeWeatherCache(key, read, read.fetchedAt);
      return read;
    }
    throw error;
  }
}
