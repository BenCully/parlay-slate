// Primary forecast. No key. Hourly, imperial units, UTC so the kickoff hour
// does not move with DST. Past kickoffs use the historical forecast API.

import { weatherGet } from './http.js';
import type { ForecastRead, HourPoint } from './types.js';

const HOURLY = [
  'temperature_2m',
  'apparent_temperature',
  'relative_humidity_2m',
  'precipitation',
  'precipitation_probability',
  'snowfall',
  'weather_code',
  'cloud_cover',
  'wind_speed_10m',
  'wind_gusts_10m',
  'wind_direction_10m',
].join(',');

const HORIZON_MS = 16 * 24 * 60 * 60 * 1000;

export function beyondOpenMeteoHorizon(kickoffMs: number, now: number) {
  return kickoffMs > now + HORIZON_MS;
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function at(list: unknown, index: number): number | null {
  if (!Array.isArray(list)) return null;
  return num(list[index]);
}

function utcMs(stamp: unknown): number | null {
  if (typeof stamp !== 'string' || !stamp) return null;
  const parsed = Date.parse(stamp.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(stamp) ? stamp : `${stamp}Z`);
  return Number.isFinite(parsed) ? parsed : null;
}

function forecastUrl(lat: number, lon: number, past: boolean, kickoffMs: number) {
  const params = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    hourly: HOURLY,
    daily: 'sunset',
    temperature_unit: 'fahrenheit',
    wind_speed_unit: 'mph',
    precipitation_unit: 'inch',
    timezone: 'UTC',
  });
  if (past) {
    const day = new Date(kickoffMs).toISOString().slice(0, 10);
    params.set('start_date', day);
    params.set('end_date', day);
    return `https://historical-forecast-api.open-meteo.com/v1/forecast?${params}`;
  }
  params.set('forecast_days', '16');
  return `https://api.open-meteo.com/v1/forecast?${params}`;
}

function readBody(body: unknown, kind: ForecastRead['kind'], fetchedAt: string): ForecastRead | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const record = body as {
    timezone?: unknown;
    hourly?: Record<string, unknown>;
    daily?: { sunset?: unknown };
  };
  const hourly = record.hourly;
  const times = hourly?.time;
  if (!Array.isArray(times)) return undefined;
  const hours: HourPoint[] = [];
  for (let index = 0; index < times.length; index += 1) {
    const timeMs = utcMs(times[index]);
    if (timeMs == null) continue;
    hours.push({
      timeMs,
      tempF: at(hourly?.temperature_2m, index),
      feelsF: at(hourly?.apparent_temperature, index),
      humidityPct: at(hourly?.relative_humidity_2m, index),
      precipIn: at(hourly?.precipitation, index),
      precipProb: at(hourly?.precipitation_probability, index),
      snowIn: at(hourly?.snowfall, index),
      code: at(hourly?.weather_code, index),
      cloudPct: at(hourly?.cloud_cover, index),
      windMph: at(hourly?.wind_speed_10m, index),
      gustMph: at(hourly?.wind_gusts_10m, index),
      windDirDeg: at(hourly?.wind_direction_10m, index),
    });
  }
  const sunsets = Array.isArray(record.daily?.sunset)
    ? record.daily.sunset.flatMap((stamp) => {
        const ms = utcMs(stamp);
        return ms == null ? [] : [new Date(ms).toISOString()];
      })
    : [];
  return {
    provider: 'open-meteo',
    kind,
    fetchedAt,
    timezone: typeof record.timezone === 'string' ? record.timezone : null,
    hours,
    sunsets,
  };
}

export async function openMeteoForecast(
  lat: number,
  lon: number,
  kickoffMs: number,
  now: number,
): Promise<ForecastRead> {
  const past = kickoffMs <= now;
  const body = await weatherGet(forecastUrl(lat, lon, past, kickoffMs));
  const read = readBody(body, past ? 'archived' : 'forecast', new Date(now).toISOString());
  if (!read?.hours.length) throw new Error('Open-Meteo returned no hourly weather.');
  return read;
}
