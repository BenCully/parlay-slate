import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Value } from '@sinclair/typebox/value';
import { WeatherBlockSchema, weatherSummary } from '../../shared/weather.js';
import { collectWeather, weatherCounts } from '../../weather/run.js';

const nfl = JSON.parse(
  readFileSync(new URL('../fixtures/weather/espn-nfl-scoreboard-venues.json', import.meta.url), 'utf8'),
) as unknown;
const forecast = JSON.parse(
  readFileSync(new URL('../fixtures/weather/open-meteo-soldier-field.json', import.meta.url), 'utf8'),
) as unknown;

test('indoor leagues and Formula 1 do not call the network', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = (() => {
    throw new Error('weather should not fetch');
  }) as typeof fetch;
  try {
    const nba = await collectWeather({
      oddsKey: 'basketball_nba',
      league: 'NBA',
      games: [{ eventId: 'nba-1', home: 'Boston Celtics', away: 'Miami Heat', commence: '2026-12-27T00:00:00Z' }],
    });
    assert.equal(nba[0]?.status, 'not-applicable');
    assert.equal(nba[0]?.reason, 'indoor');
    assert.equal(nba[0]?.sentence, null);
    const f1 = await collectWeather({
      oddsKey: 'motorsport_f1',
      league: 'F1',
      games: [
        { eventId: 'drv', home: 'Max Verstappen', away: 'Las Vegas Grand Prix', commence: '2026-12-27T00:00:00Z' },
      ],
    });
    assert.equal(f1[0]?.status, 'unavailable');
    assert.equal(f1[0]?.reason, 'no-venue');
    assert.match(f1[0]?.sentence ?? '', /unavailable/);
  } finally {
    globalThis.fetch = previous;
  }
});

test('a scoreboard miss and a forecast failure stay on the game and do not throw', async () => {
  const root = await mkdtemp(join(tmpdir(), 'parlay-weather-run-'));
  const previousRoot = process.env.PARLAY_DATA_ROOT;
  process.env.PARLAY_DATA_ROOT = root;
  const previous = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL) => {
    const url = String(input);
    if (url.includes('espn.com')) return new Response(JSON.stringify(nfl), { status: 200 });
    if (url.includes('open-meteo.com')) return new Response('no', { status: 503, headers: { 'retry-after': '0' } });
    if (url.includes('weather.gov')) return new Response('no', { status: 503, headers: { 'retry-after': '0' } });
    return new Response('no', { status: 404 });
  }) as typeof fetch;
  try {
    const games = await collectWeather({
      oddsKey: 'americanfootball_nfl',
      league: 'NFL',
      scoreboard: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard',
      games: [
        { eventId: 'bears', home: 'Chicago Bears', away: 'Green Bay Packers', commence: '2026-12-27T18:30:00Z' },
        { eventId: 'colts', home: 'Indianapolis Colts', away: 'Cincinnati Bengals', commence: '2026-12-27T21:20:00Z' },
        { eventId: 'miss', home: 'Dallas Cowboys', away: 'New York Giants', commence: '2026-12-27T18:30:00Z' },
      ],
      now: Date.parse('2026-12-23T12:00:00Z'),
    });
    const bears = games.find((game) => game.eventId === 'bears');
    const colts = games.find((game) => game.eventId === 'colts');
    const miss = games.find((game) => game.eventId === 'miss');
    assert.equal(bears?.status, 'unavailable');
    assert.equal(bears?.reason, 'fetch-failed');
    assert.equal(colts?.status, 'not-applicable');
    assert.equal(colts?.reason, 'retractable-roof');
    assert.equal(colts?.sentence, null);
    assert.equal(miss?.reason, 'venue-not-found');
  } finally {
    globalThis.fetch = previous;
    if (previousRoot == null) delete process.env.PARLAY_DATA_ROOT;
    else process.env.PARLAY_DATA_ROOT = previousRoot;
    await rm(root, { recursive: true, force: true });
  }
});

test('a forecast sentence is saved and passes the slate contract', async () => {
  const root = await mkdtemp(join(tmpdir(), 'parlay-weather-run-'));
  const previousRoot = process.env.PARLAY_DATA_ROOT;
  process.env.PARLAY_DATA_ROOT = root;
  const previous = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL) => {
    const url = String(input);
    if (url.includes('espn.com')) return new Response(JSON.stringify(nfl), { status: 200 });
    if (url.includes('open-meteo.com')) return new Response(JSON.stringify(forecast), { status: 200 });
    return new Response('no', { status: 404 });
  }) as typeof fetch;
  try {
    const games = await collectWeather({
      oddsKey: 'americanfootball_nfl',
      league: 'NFL',
      scoreboard: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard',
      games: [{ eventId: 'bears', home: 'Chicago Bears', away: 'Green Bay Packers', commence: '2026-12-27T18:30:00Z' }],
      now: Date.parse('2026-12-23T12:00:00Z'),
    });
    const game = games[0];
    assert.ok(game);
    assert.equal(game.status, 'used');
    assert.equal(game.provider, 'open-meteo');
    assert.equal(game.values?.tempF, 31);
    assert.match(game.sentence ?? '', /Soldier Field/);
    assert.match(game.values?.sunset ?? '', /PM/);
    const block = {
      enabled: true,
      version: 'weather-v1' as const,
      counts: { used: 1, notApplicable: 0, unavailable: 0 },
      games,
    };
    assert.equal(
      Value.Check(WeatherBlockSchema, block),
      true,
      [...Value.Errors(WeatherBlockSchema, block)].map((error) => error.message).join('; '),
    );
  } finally {
    globalThis.fetch = previous;
    if (previousRoot == null) delete process.env.PARLAY_DATA_ROOT;
    else process.env.PARLAY_DATA_ROOT = previousRoot;
    await rm(root, { recursive: true, force: true });
  }
});

test('PARLAY_OFFLINE_WEATHER records offline instead of a failed fetch', async () => {
  const root = await mkdtemp(join(tmpdir(), 'parlay-weather-run-'));
  const previousRoot = process.env.PARLAY_DATA_ROOT;
  const previousGate = process.env.PARLAY_OFFLINE_WEATHER;
  process.env.PARLAY_DATA_ROOT = root;
  process.env.PARLAY_OFFLINE_WEATHER = '1';
  const previous = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (async (input: string | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.includes('espn.com')) return new Response(JSON.stringify(nfl), { status: 200 });
    return new Response('no', { status: 503 });
  }) as typeof fetch;
  try {
    const games = await collectWeather({
      oddsKey: 'americanfootball_nfl',
      league: 'NFL',
      scoreboard: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard',
      games: [{ eventId: 'bears', home: 'Chicago Bears', away: 'Green Bay Packers', commence: '2026-12-27T18:30:00Z' }],
      now: Date.parse('2026-12-23T12:00:00Z'),
    });
    assert.equal(games[0]?.status, 'unavailable');
    assert.equal(games[0]?.reason, 'offline');
    assert.equal(games[0]?.sentence, 'Weather forecast unavailable for this game.');
    assert.equal(
      calls.some((url) => url.includes('open-meteo.com') || url.includes('weather.gov') || url.includes('met.no')),
      false,
    );
  } finally {
    globalThis.fetch = previous;
    if (previousRoot == null) delete process.env.PARLAY_DATA_ROOT;
    else process.env.PARLAY_DATA_ROOT = previousRoot;
    if (previousGate == null) delete process.env.PARLAY_OFFLINE_WEATHER;
    else process.env.PARLAY_OFFLINE_WEATHER = previousGate;
    await rm(root, { recursive: true, force: true });
  }
});

test('forecast lookups for several games overlap', async () => {
  const root = await mkdtemp(join(tmpdir(), 'parlay-weather-run-'));
  const previousRoot = process.env.PARLAY_DATA_ROOT;
  process.env.PARLAY_DATA_ROOT = root;
  const previous = globalThis.fetch;
  let inflight = 0;
  let peak = 0;
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  globalThis.fetch = (async (input: string | URL) => {
    const url = String(input);
    if (url.includes('espn.com')) return new Response(JSON.stringify(nfl), { status: 200 });
    inflight += 1;
    peak = Math.max(peak, inflight);
    await gate;
    inflight -= 1;
    return new Response(JSON.stringify(forecast), { status: 200 });
  }) as typeof fetch;
  try {
    const pending = collectWeather({
      oddsKey: 'americanfootball_nfl',
      league: 'NFL',
      scoreboard: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard',
      games: ['a', 'b', 'c', 'd'].map((eventId) => ({
        eventId,
        home: 'Chicago Bears',
        away: 'Green Bay Packers',
        commence: '2026-12-27T18:30:00Z',
      })),
      now: Date.parse('2026-12-23T12:00:00Z'),
    });
    const deadline = Date.now() + 1000;
    while (peak < 2 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.ok(peak >= 2, `peak inflight ${peak}`);
    release();
    const games = await pending;
    assert.equal(games.length, 4);
    assert.equal(
      games.every((game) => game.status === 'used'),
      true,
    );
  } finally {
    release();
    globalThis.fetch = previous;
    if (previousRoot == null) delete process.env.PARLAY_DATA_ROOT;
    else process.env.PARLAY_DATA_ROOT = previousRoot;
    await rm(root, { recursive: true, force: true });
  }
});

test('games with no event id are not labeled as an indoor-only run', async () => {
  const games = await collectWeather({
    oddsKey: 'americanfootball_nfl',
    league: 'NFL',
    games: [
      { eventId: '', home: 'Chicago Bears', away: 'Green Bay Packers', commence: '2026-12-27T18:30:00Z' },
      { eventId: '', home: 'Dallas Cowboys', away: 'New York Giants', commence: '2026-12-27T18:30:00Z' },
    ],
  });
  assert.equal(games.length, 0);
  const counts = weatherCounts(games);
  assert.deepEqual(counts, { used: 0, notApplicable: 0, unavailable: 0 });
  assert.equal(weatherSummary({ enabled: true, version: 'weather-v1', counts, games })?.label, 'Weather unavailable');
});
