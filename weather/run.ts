// One board's weather. A venue miss, a timeout, or a provider error marks that
// game unavailable and never fails the run. Indoor and retractable roofs add no sentence.
import { OfflineError } from '../core/network.js';
import type { SavedWeatherGame, WeatherReason, WeatherValues } from '../shared/saved-slate.js';
import { readForecast } from './forecast.js';
import { weatherSentence } from './sentence.js';
import { hoursInWindow, summarizeWindow, windowHours } from './summary.js';
import type { ForecastRead, WeatherGameRef } from './types.js';
import { geocodeCity, loadScoreboard, matchVenues, placesFromFailure, type ResolvedPlace } from './venue.js';

const INDOOR_KEYS = new Set([
  'basketball_nba',
  'basketball_ncaab',
  'basketball_wncaab',
  'icehockey_nhl',
  'icehockey_ncaah',
  'icehockey_wncaah',
]);

function baseGame(game: WeatherGameRef, league: string, status: SavedWeatherGame['status']): SavedWeatherGame {
  return {
    eventId: game.eventId,
    league,
    venueId: null,
    venueName: null,
    coordsSource: null,
    status,
    sentence: null,
  };
}

function withReason(game: SavedWeatherGame, reason: WeatherReason, sentence: string | null): SavedWeatherGame {
  return { ...game, reason, sentence };
}

function formatSunset(iso: string, tz: string) {
  const when = new Date(iso);
  if (!Number.isFinite(when.getTime())) return null;
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(when);
  } catch {
    return null;
  }
}

function pickSunset(sunsets: string[], kickoffMs: number): string | null {
  let best: string | null = null;
  let bestDelta = Number.POSITIVE_INFINITY;
  for (const iso of sunsets) {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) continue;
    const delta = Math.abs(ms - kickoffMs);
    if (delta < bestDelta) {
      best = iso;
      bestDelta = delta;
    }
  }
  if (best == null || bestDelta > 18 * 60 * 60 * 1000) return null;
  return best;
}

function valuesFrom(read: ForecastRead, kickoffMs: number, hours: number, tz: string | null): WeatherValues | null {
  const window = hoursInWindow(read.hours, kickoffMs, hours);
  // A 6-hour step (MET Norway, later in the forecast) can sit just outside the window.
  const sample = window.length ? window : hoursInWindow(read.hours, kickoffMs - 3 * 3_600_000, hours + 6);
  const summary = summarizeWindow(sample);
  if (!summary) return null;
  const sunsetIso = pickSunset(read.sunsets, kickoffMs);
  const sunset = sunsetIso && tz ? formatSunset(sunsetIso, tz) : null;
  const sunsetMs = sunsetIso ? Date.parse(sunsetIso) : Number.NaN;
  const during = Number.isFinite(sunsetMs) && sunsetMs >= kickoffMs && sunsetMs <= kickoffMs + hours * 3_600_000;
  return {
    tempF: summary.tempF,
    tempFMin: summary.tempFMin,
    tempFMax: summary.tempFMax,
    windMphMax: summary.windMphMax,
    gustMphMax: summary.gustMphMax,
    windDirDeg: summary.windDirDeg,
    precipInTotal: summary.precipInTotal,
    precipProbMax: summary.precipProbMax,
    snowInTotal: summary.snowInTotal,
    humidityPct: summary.humidityPct,
    feelsLikeFMin: summary.feelsLikeFMin,
    feelsLikeFMax: summary.feelsLikeFMax,
    cloudCoverPct: summary.cloudCoverPct,
    conditions: summary.conditions,
    sunset,
    sunsetDuringGame: sunset ? during : null,
  };
}

async function placeWithCoords(place: ResolvedPlace): Promise<ResolvedPlace> {
  if (place.reason || place.entry || place.lat != null) return place;
  if (place.indoor) return place;
  if (!place.address) return { ...place, reason: 'no-coordinates' };
  try {
    const city = await geocodeCity(place.address);
    if (!city) return { ...place, reason: 'no-coordinates' };
    return {
      ...place,
      coordsSource: 'city',
      lat: city.lat,
      lon: city.lon,
      tz: city.tz,
      country: city.country,
      reason: null,
    };
  } catch {
    return { ...place, reason: 'no-coordinates' };
  }
}

function roofReason(place: ResolvedPlace): WeatherReason | null {
  if (place.entry?.roof === 'retractable') return 'retractable-roof';
  if (place.entry?.roof === 'dome') return 'indoor';
  if (place.entry?.roof === 'open') return null;
  if (place.indoor) return 'indoor';
  return null;
}

async function oneGame(
  game: WeatherGameRef,
  place: ResolvedPlace,
  league: string,
  oddsKey: string,
  now: number,
): Promise<SavedWeatherGame> {
  const row = baseGame(game, league, 'unavailable');
  row.venueId = place.venueId;
  row.venueName = place.venueName ?? place.entry?.name ?? null;
  row.coordsSource = place.coordsSource;
  if (place.reason) return withReason(row, place.reason, weatherSentence({ ...row, status: 'unavailable' }, oddsKey));
  const roof = roofReason(place);
  if (roof) {
    return { ...row, status: 'not-applicable', reason: roof, sentence: null };
  }
  if (place.lat == null || place.lon == null) {
    return withReason(row, 'no-coordinates', weatherSentence({ ...row, status: 'unavailable' }, oddsKey));
  }
  const kickoffMs = Date.parse(game.commence);
  try {
    const read = await readForecast({
      lat: place.lat,
      lon: place.lon,
      country: place.country,
      kickoffMs,
      now,
    });
    const values = valuesFrom(read, kickoffMs, windowHours(oddsKey), place.tz);
    if (!values) {
      const reason: WeatherReason = beyond(kickoffMs, now) ? 'beyond-horizon' : 'fetch-failed';
      return withReason(row, reason, weatherSentence({ ...row, status: 'unavailable' }, oddsKey));
    }
    const used: SavedWeatherGame = {
      ...row,
      status: 'used',
      kind: read.kind,
      provider: read.provider,
      fetchedAt: read.fetchedAt,
      timezone: place.tz,
      values,
      sentence: null,
    };
    used.sentence = weatherSentence(used, oddsKey);
    return used;
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    const reason: WeatherReason =
      message === 'beyond-horizon' ? 'beyond-horizon' : error instanceof OfflineError ? 'offline' : 'fetch-failed';
    return withReason(row, reason, weatherSentence({ ...row, status: 'unavailable' }, oddsKey));
  }
}

function beyond(kickoffMs: number, now: number) {
  return kickoffMs > now + 16 * 24 * 60 * 60 * 1000;
}

/**
 * Weather for every game on one board. Returns one row per game. Does not throw.
 */
export async function collectWeather(input: {
  oddsKey: string;
  league: string;
  scoreboard?: string;
  day?: string;
  games: WeatherGameRef[];
  now?: number;
}): Promise<SavedWeatherGame[]> {
  const now = input.now ?? Date.now();
  const games = input.games.filter((game) => game.eventId);
  try {
    if (input.oddsKey === 'motorsport_f1') {
      return games.map((game) =>
        withReason(
          baseGame(game, input.league, 'unavailable'),
          'no-venue',
          weatherSentence({ status: 'unavailable', venueName: null }, input.oddsKey),
        ),
      );
    }
    if (INDOOR_KEYS.has(input.oddsKey)) {
      return games.map((game) => ({
        ...baseGame(game, input.league, 'not-applicable'),
        reason: 'indoor' as const,
      }));
    }
    let places: ResolvedPlace[];
    if (!input.scoreboard) {
      places = games.map((game) => ({
        eventId: game.eventId,
        venueId: null,
        venueName: null,
        address: null,
        indoor: false,
        neutralSite: false,
        entry: null,
        coordsSource: null,
        lat: null,
        lon: null,
        tz: null,
        country: null,
        reason: 'venue-not-found' as const,
      }));
    } else {
      try {
        const body = await loadScoreboard(input.scoreboard, input.day);
        places = matchVenues(body, games);
      } catch (error) {
        places = placesFromFailure(games, error);
      }
    }
    const located = await Promise.all(places.map((place) => placeWithCoords(place)));
    const byId = new Map(located.map((place) => [place.eventId, place]));
    const rows = await Promise.all(
      games.map(async (game) => {
        const place = byId.get(game.eventId);
        if (!place) return null;
        try {
          return await oneGame(game, place, input.league, input.oddsKey, now);
        } catch {
          return withReason(
            baseGame(game, input.league, 'unavailable'),
            'fetch-failed',
            weatherSentence({ status: 'unavailable', venueName: null, values: undefined }, input.oddsKey),
          );
        }
      }),
    );
    return rows.filter((row): row is SavedWeatherGame => row != null);
  } catch {
    return games.map((game) =>
      withReason(
        baseGame(game, input.league, 'unavailable'),
        'fetch-failed',
        weatherSentence({ status: 'unavailable', venueName: null, values: undefined }, input.oddsKey),
      ),
    );
  }
}

export function weatherCounts(games: SavedWeatherGame[]) {
  const counts = { used: 0, notApplicable: 0, unavailable: 0 };
  for (const game of games) {
    if (game.status === 'used') counts.used += 1;
    else if (game.status === 'not-applicable') counts.notApplicable += 1;
    else counts.unavailable += 1;
  }
  return counts;
}
