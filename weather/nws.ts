// US fallback. No key. An identifying User-Agent is required. Hourly forecasts
// cover about 7 days and are not an archive, so past games do not use this.

import { WEATHER_USER_AGENT, weatherGet } from './http.js';
import type { ForecastRead, HourPoint } from './types.js';

const DIRECTION: Record<string, number> = {
  N: 0,
  NNE: 22,
  NE: 45,
  ENE: 67,
  E: 90,
  ESE: 112,
  SE: 135,
  SSE: 157,
  S: 180,
  SSW: 202,
  SW: 225,
  WSW: 247,
  W: 270,
  WNW: 292,
  NW: 315,
  NNW: 337,
};

export function withinNwsHorizon(kickoffMs: number, now: number) {
  return kickoffMs > now && kickoffMs <= now + 7 * 24 * 60 * 60 * 1000;
}

function windMph(text: unknown): number | null {
  if (typeof text !== 'string') return null;
  const nums = [...text.matchAll(/(\d+(?:\.\d+)?)/g)].map((match) => Number(match[1]));
  const finite = nums.filter((value) => Number.isFinite(value));
  return finite.length ? Math.max(...finite) : null;
}

function skyCode(text: unknown): number | null {
  if (typeof text !== 'string') return null;
  const lower = text.toLowerCase();
  if (lower.includes('thunder')) return 95;
  if (lower.includes('snow')) return 73;
  if (lower.includes('rain') || lower.includes('shower') || lower.includes('drizzle')) return 61;
  if (lower.includes('fog')) return 45;
  if (lower.includes('cloud') || lower.includes('overcast')) return 3;
  if (lower.includes('clear') || lower.includes('sunny')) return 0;
  return null;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined;
}

export async function nwsForecast(lat: number, lon: number, now: number): Promise<ForecastRead> {
  const headers = { 'user-agent': WEATHER_USER_AGENT };
  const points = asRecord(
    await weatherGet(`https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`, { headers }),
  );
  const properties = asRecord(points?.properties);
  const hourlyUrl = properties?.forecastHourly;
  if (typeof hourlyUrl !== 'string' || !hourlyUrl.startsWith('https://api.weather.gov/')) {
    throw new Error('NWS did not return an hourly forecast.');
  }
  const hourly = asRecord(await weatherGet(hourlyUrl, { headers }));
  const periods = asRecord(hourly?.properties)?.periods;
  if (!Array.isArray(periods)) throw new Error('NWS hourly forecast had no periods.');
  const hours: HourPoint[] = [];
  for (const period of periods) {
    const row = asRecord(period);
    if (!row) continue;
    const timeMs = Date.parse(typeof row.startTime === 'string' ? row.startTime : '');
    if (!Number.isFinite(timeMs)) continue;
    const unit = row.temperatureUnit === 'C' ? 'C' : 'F';
    const raw = typeof row.temperature === 'number' ? row.temperature : null;
    const tempF = raw == null ? null : unit === 'C' ? (raw * 9) / 5 + 32 : raw;
    const pop = asRecord(row.probabilityOfPrecipitation)?.value;
    const humidity = asRecord(row.relativeHumidity)?.value;
    const direction = typeof row.windDirection === 'string' ? DIRECTION[row.windDirection.toUpperCase()] : undefined;
    hours.push({
      timeMs,
      tempF,
      feelsF: null,
      windMph: windMph(row.windSpeed),
      gustMph: null,
      windDirDeg: direction ?? null,
      precipIn: null,
      precipProb: typeof pop === 'number' ? pop : null,
      snowIn: null,
      humidityPct: typeof humidity === 'number' ? humidity : null,
      cloudPct: null,
      code: skyCode(row.shortForecast),
    });
  }
  if (!hours.length) throw new Error('NWS hourly forecast had no periods.');
  const zone = properties?.timeZone;
  return {
    provider: 'nws',
    kind: 'forecast',
    fetchedAt: new Date(now).toISOString(),
    timezone: typeof zone === 'string' ? zone : null,
    hours,
    sunsets: [],
  };
}
