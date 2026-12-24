// Second fallback, for venues outside the US. Forecast only, not an archive.
// Steps become 6 hours after about 60 hours. Metric values are converted here.

import { WEATHER_USER_AGENT, weatherGet } from './http.js';
import type { ForecastRead, HourPoint } from './types.js';

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined;
}

function skyCode(symbol: unknown): number | null {
  if (typeof symbol !== 'string') return null;
  const lower = symbol.toLowerCase();
  if (lower.includes('thunder')) return 95;
  if (lower.includes('snow')) return 73;
  if (lower.includes('rain') || lower.includes('sleet')) return 61;
  if (lower.includes('fog')) return 45;
  if (lower.includes('cloud')) return 3;
  if (lower.includes('clear') || lower.includes('fair')) return 1;
  return null;
}

export async function metForecast(lat: number, lon: number, now: number): Promise<ForecastRead> {
  const url = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`;
  const body = asRecord(await weatherGet(url, { headers: { 'user-agent': WEATHER_USER_AGENT } }));
  const series = asRecord(body?.properties)?.timeseries;
  if (!Array.isArray(series)) throw new Error('MET Norway returned no forecast.');
  const hours: HourPoint[] = [];
  for (const entry of series) {
    const row = asRecord(entry);
    if (!row) continue;
    const timeMs = Date.parse(typeof row.time === 'string' ? row.time : '');
    if (!Number.isFinite(timeMs)) continue;
    const data = asRecord(row.data);
    const instant = asRecord(asRecord(data?.instant)?.details);
    const next = asRecord(data?.next_1_hours) ?? asRecord(data?.next_6_hours);
    const details = asRecord(next?.details);
    const symbol = asRecord(next?.summary)?.symbol_code;
    const tempC = num(instant?.air_temperature);
    const wind = num(instant?.wind_speed);
    const gust = num(instant?.wind_speed_of_gust);
    const precipMm = num(details?.precipitation_amount);
    const snow = typeof symbol === 'string' && symbol.toLowerCase().includes('snow');
    hours.push({
      timeMs,
      tempF: tempC == null ? null : (tempC * 9) / 5 + 32,
      feelsF: null,
      windMph: wind == null ? null : wind * 2.23694,
      gustMph: gust == null ? null : gust * 2.23694,
      windDirDeg: num(instant?.wind_from_direction),
      precipIn: precipMm == null ? null : precipMm / 25.4,
      precipProb: num(details?.probability_of_precipitation),
      snowIn: snow && precipMm != null ? precipMm / 25.4 : snow ? null : 0,
      humidityPct: num(instant?.relative_humidity),
      cloudPct: num(instant?.cloud_area_fraction),
      code: skyCode(symbol),
    });
  }
  if (!hours.length) throw new Error('MET Norway returned no forecast.');
  return {
    provider: 'met-norway',
    kind: 'forecast',
    fetchedAt: new Date(now).toISOString(),
    timezone: null,
    hours,
    sunsets: [],
  };
}
