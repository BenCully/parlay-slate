import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readForecast } from '../../weather/forecast.js';
import { geocodeCity } from '../../weather/venue.js';

const fixtureDir = new URL('../fixtures/weather/', import.meta.url).pathname;

function json(body: unknown, status = 200, headers?: Record<string, string>) {
  return new Response(JSON.stringify(body), { status, headers });
}

test('Open-Meteo fills a future game and a past game asks for the archive', async () => {
  const calls: string[] = [];
  const previous = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL) => {
    const url = String(input);
    calls.push(url);
    assert.match(url, /temperature_unit=fahrenheit/);
    assert.match(url, /timezone=UTC/);
    const past = url.includes('historical-forecast-api');
    const body = JSON.parse(
      await (await import('node:fs/promises')).readFile(
        new URL('../fixtures/weather/open-meteo-soldier-field.json', import.meta.url),
        'utf8',
      ),
    );
    if (past) assert.match(url, /start_date=2026-12-01/);
    return json(body);
  }) as typeof fetch;
  const root = await mkdtemp(join(tmpdir(), 'parlay-weather-'));
  const previousRoot = process.env.PARLAY_DATA_ROOT;
  process.env.PARLAY_DATA_ROOT = root;
  try {
    const future = await readForecast({
      lat: 41.8623,
      lon: -87.6167,
      country: 'US',
      kickoffMs: Date.parse('2026-12-27T18:30:00Z'),
      now: Date.parse('2026-12-23T12:00:00Z'),
    });
    assert.equal(future.provider, 'open-meteo');
    assert.equal(future.kind, 'forecast');
    assert.equal(future.hours[0]?.tempF, 31.2);
    const again = await readForecast({
      lat: 41.8623,
      lon: -87.6167,
      country: 'US',
      kickoffMs: Date.parse('2026-12-27T18:30:00Z'),
      now: Date.parse('2026-12-23T12:00:00Z'),
    });
    assert.equal(again.kind, 'forecast');
    assert.equal(calls.length, 1);
    await readForecast({
      lat: 41.8623,
      lon: -87.6167,
      country: 'US',
      kickoffMs: Date.parse('2026-12-01T18:00:00Z'),
      now: Date.parse('2026-12-23T12:00:00Z'),
    });
    assert.match(calls.at(-1) ?? '', /historical-forecast-api/);
  } finally {
    globalThis.fetch = previous;
    if (previousRoot == null) delete process.env.PARLAY_DATA_ROOT;
    else process.env.PARLAY_DATA_ROOT = previousRoot;
    await rm(root, { recursive: true, force: true });
  }
});

test('a failed primary falls back to NWS, and a kickoff past 16 days does not fetch', async () => {
  const calls: string[] = [];
  const previous = globalThis.fetch;
  const openMeteo = JSON.parse(
    await (await import('node:fs/promises')).readFile(
      new URL('../fixtures/weather/open-meteo-soldier-field.json', import.meta.url),
      'utf8',
    ),
  );
  const points = JSON.parse(
    await (await import('node:fs/promises')).readFile(
      new URL('../fixtures/weather/nws-points.json', import.meta.url),
      'utf8',
    ),
  );
  const hourly = JSON.parse(
    await (await import('node:fs/promises')).readFile(
      new URL('../fixtures/weather/nws-hourly.json', import.meta.url),
      'utf8',
    ),
  );
  globalThis.fetch = (async (input: string | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.includes('open-meteo.com')) return json({ message: 'no' }, 503, { 'retry-after': '0' });
    if (url.includes('/points/')) return json(points);
    if (url.includes('forecast/hourly')) return json(hourly);
    return json(openMeteo);
  }) as typeof fetch;
  const root = await mkdtemp(join(tmpdir(), 'parlay-weather-'));
  const previousRoot = process.env.PARLAY_DATA_ROOT;
  process.env.PARLAY_DATA_ROOT = root;
  try {
    const read = await readForecast({
      lat: 41.8623,
      lon: -87.6167,
      country: 'US',
      kickoffMs: Date.parse('2026-12-27T18:30:00Z'),
      now: Date.parse('2026-12-23T12:00:00Z'),
    });
    assert.equal(read.provider, 'nws');
    assert.equal(read.hours[0]?.windMph, 18);
    assert.ok(calls.filter((url) => url.includes('open-meteo.com')).length >= 2);
    calls.length = 0;
    await assert.rejects(
      () =>
        readForecast({
          lat: 41.86,
          lon: -87.62,
          country: 'US',
          kickoffMs: Date.parse('2027-02-01T18:00:00Z'),
          now: Date.parse('2026-12-23T12:00:00Z'),
        }),
      /beyond-horizon/,
    );
    assert.equal(calls.length, 0);
  } finally {
    globalThis.fetch = previous;
    if (previousRoot == null) delete process.env.PARLAY_DATA_ROOT;
    else process.env.PARLAY_DATA_ROOT = previousRoot;
    await rm(root, { recursive: true, force: true });
  }
});

test('city geocoding records a city coordinate and a fixture directory skips the network', async () => {
  const previous = globalThis.fetch;
  let called = false;
  globalThis.fetch = (() => {
    called = true;
    throw new Error('network');
  }) as typeof fetch;
  const previousFixture = process.env.PARLAY_WEATHER_FIXTURE;
  process.env.PARLAY_WEATHER_FIXTURE = fixtureDir;
  try {
    const city = await geocodeCity({ city: 'Chicago', state: 'IL', country: 'USA' });
    assert.equal(called, false);
    assert.equal(city?.country, 'US');
    assert.equal(city?.tz, 'America/Chicago');
    assert.ok(city && Math.abs(city.lat - 41.85) < 0.01);
  } finally {
    globalThis.fetch = previous;
    if (previousFixture == null) delete process.env.PARLAY_WEATHER_FIXTURE;
    else process.env.PARLAY_WEATHER_FIXTURE = previousFixture;
  }
});

test('a US city whose geocode omits the country code stays on the US fallback', async () => {
  const hit = {
    name: 'Chicago',
    admin1: 'Illinois',
    latitude: 41.85,
    longitude: -87.65,
    timezone: 'America/Chicago',
  };
  const previous = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (async (input: string | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.includes('geocoding-api.open-meteo.com')) return json({ results: [hit] });
    if (url.includes('api.open-meteo.com')) return json({ message: 'no' }, 503, { 'retry-after': '0' });
    if (url.includes('api.weather.gov')) {
      if (url.includes('/points/')) {
        return json({ properties: { forecastHourly: 'https://api.weather.gov/gridpoints/LOT/75,72/forecast/hourly' } });
      }
      return json({
        properties: {
          periods: [
            {
              startTime: '2026-12-27T18:00:00Z',
              temperature: 31,
              windSpeed: '18 mph',
              windDirection: 'SW',
              probabilityOfPrecipitation: { value: 10 },
              shortForecast: 'Cloudy',
            },
          ],
        },
      });
    }
    return json({ message: 'no' }, 404);
  }) as typeof fetch;
  const root = await mkdtemp(join(tmpdir(), 'parlay-weather-'));
  const previousRoot = process.env.PARLAY_DATA_ROOT;
  process.env.PARLAY_DATA_ROOT = root;
  try {
    const named = await geocodeCity({ city: 'Chicago', state: 'IL', country: 'USA' });
    assert.equal(named?.country, 'US');
    const blank = await geocodeCity({ city: 'Chicago', state: '', country: '' });
    assert.equal(blank?.country, 'US');
    calls.length = 0;
    const read = await readForecast({
      lat: blank?.lat ?? 41.85,
      lon: blank?.lon ?? -87.65,
      country: blank?.country ?? '',
      kickoffMs: Date.parse('2026-12-27T18:30:00Z'),
      now: Date.parse('2026-12-23T12:00:00Z'),
    });
    assert.equal(read.provider, 'nws');
    assert.equal(
      calls.some((url) => url.includes('met.no')),
      false,
    );
    calls.length = 0;
    await assert.rejects(
      () =>
        readForecast({
          lat: 41.85,
          lon: -87.65,
          country: '',
          kickoffMs: Date.parse('2026-12-28T18:30:00Z'),
          now: Date.parse('2026-12-23T12:00:00Z'),
        }),
      /Weather request failed/,
    );
    assert.equal(
      calls.some((url) => url.includes('met.no') || url.includes('weather.gov')),
      false,
    );
  } finally {
    globalThis.fetch = previous;
    if (previousRoot == null) delete process.env.PARLAY_DATA_ROOT;
    else process.env.PARLAY_DATA_ROOT = previousRoot;
    await rm(root, { recursive: true, force: true });
  }
});
