// Chip text and the browser contract for a saved weather block. Gate numbers
// do not live here. Display text is derived; it is not stored as a second copy
// of the decision.
import { type Static, type TSchema, Type } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import type { SavedWeather, SavedWeatherGame } from './saved-slate.js';

const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'] as const;
const COMPASS_ABBR = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

function compassIndex(degrees: number) {
  return Math.round((((degrees % 360) + 360) % 360) / 45) % 8;
}

export function compassWord(degrees: number | null): string | null {
  if (degrees == null || !Number.isFinite(degrees)) return null;
  return COMPASS[compassIndex(degrees)] ?? null;
}

function compassAbbr(degrees: number | null): string | null {
  if (degrees == null || !Number.isFinite(degrees)) return null;
  return COMPASS_ABBR[compassIndex(degrees)] ?? null;
}

const nul = <T extends TSchema>(schema: T) => Type.Union([schema, Type.Null()]);

const WeatherValuesSchema = Type.Object(
  {
    tempF: nul(Type.Number()),
    tempFMin: nul(Type.Number()),
    tempFMax: nul(Type.Number()),
    windMphMax: nul(Type.Number()),
    gustMphMax: nul(Type.Number()),
    windDirDeg: nul(Type.Number()),
    precipInTotal: nul(Type.Number()),
    precipProbMax: nul(Type.Number()),
    snowInTotal: nul(Type.Number()),
    humidityPct: nul(Type.Number()),
    feelsLikeFMin: nul(Type.Number()),
    feelsLikeFMax: nul(Type.Number()),
    cloudCoverPct: nul(Type.Number()),
    conditions: nul(Type.String({ maxLength: 40 })),
    sunset: nul(Type.String({ maxLength: 40 })),
    sunsetDuringGame: nul(Type.Boolean()),
  },
  { additionalProperties: false },
);

const WeatherGameSchema = Type.Object(
  {
    eventId: Type.String({ maxLength: 160 }),
    league: Type.String({ maxLength: 40 }),
    venueId: nul(Type.String({ maxLength: 24 })),
    venueName: nul(Type.String({ maxLength: 120 })),
    coordsSource: nul(Type.Union([Type.Literal('table'), Type.Literal('city')])),
    status: Type.Union([Type.Literal('used'), Type.Literal('not-applicable'), Type.Literal('unavailable')]),
    reason: Type.Optional(
      Type.Union([
        Type.Literal('indoor'),
        Type.Literal('retractable-roof'),
        Type.Literal('venue-not-found'),
        Type.Literal('no-coordinates'),
        Type.Literal('beyond-horizon'),
        Type.Literal('fetch-failed'),
        Type.Literal('no-venue'),
        Type.Literal('offline'),
      ]),
    ),
    kind: Type.Optional(Type.Union([Type.Literal('forecast'), Type.Literal('archived')])),
    provider: Type.Optional(Type.Union([Type.Literal('open-meteo'), Type.Literal('nws'), Type.Literal('met-norway')])),
    fetchedAt: Type.Optional(Type.String({ maxLength: 40 })),
    timezone: Type.Optional(nul(Type.String({ maxLength: 64 }))),
    values: Type.Optional(WeatherValuesSchema),
    sentence: nul(Type.String({ maxLength: 400 })),
  },
  { additionalProperties: false },
);

export const WeatherBlockSchema = Type.Object(
  {
    enabled: Type.Boolean(),
    version: Type.Literal('weather-v1'),
    counts: Type.Object(
      {
        used: Type.Integer({ minimum: 0 }),
        notApplicable: Type.Integer({ minimum: 0 }),
        unavailable: Type.Integer({ minimum: 0 }),
      },
      { additionalProperties: false },
    ),
    games: Type.Array(WeatherGameSchema, { maxItems: 400 }),
  },
  { additionalProperties: false },
);

export const WeatherSummarySchema = Type.Object(
  {
    state: Type.Union([
      Type.Literal('used'),
      Type.Literal('partial'),
      Type.Literal('unavailable'),
      Type.Literal('indoor-only'),
    ]),
    label: Type.String({ maxLength: 80 }),
    detail: nul(Type.String({ maxLength: 80 })),
    used: Type.Integer({ minimum: 0 }),
    notApplicable: Type.Integer({ minimum: 0 }),
    unavailable: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

export type WeatherSummaryDto = Static<typeof WeatherSummarySchema>;

/** Runs list chip. Null when weather was off or the save has no weather block. */
export function weatherSummary(weather: SavedWeather | undefined | null): WeatherSummaryDto | null {
  if (!weather?.enabled) return null;
  const { used, notApplicable, unavailable } = weather.counts;
  const outdoor = used + unavailable;
  if (used > 0 && unavailable === 0) {
    return { state: 'used', label: 'Weather used', detail: null, used, notApplicable, unavailable };
  }
  if (used > 0 && unavailable > 0) {
    return {
      state: 'partial',
      label: 'Weather used · partial',
      detail: `${used} of ${outdoor} outdoor games`,
      used,
      notApplicable,
      unavailable,
    };
  }
  if (unavailable > 0) {
    return { state: 'unavailable', label: 'Weather unavailable', detail: null, used, notApplicable, unavailable };
  }
  if (notApplicable > 0) {
    return {
      state: 'indoor-only',
      label: 'Weather on · no outdoor games',
      detail: null,
      used,
      notApplicable,
      unavailable,
    };
  }
  // Nothing was classified. That is not "no outdoor games": the games may have been dropped.
  return { state: 'unavailable', label: 'Weather unavailable', detail: null, used, notApplicable, unavailable };
}

/**
 * A scoped merge can keep one league from a weather-off run and another from a weather-on run.
 * The league with no rows was built with weather off. An enabled block that classified nothing
 * is not off: the slate still asked for weather.
 */
export function weatherOffForLeague(games: readonly SavedWeatherGame[] | undefined, league: string): boolean {
  if (!games) return true;
  if (!league || games.length === 0) return false;
  return !games.some((game) => game.league === league);
}

/** Compact matchup-header line. Indoor and unavailable have fixed wording. */
export function weatherHeaderText(game: SavedWeatherGame): string {
  if (game.status === 'not-applicable') return 'Indoor';
  if (game.status !== 'used' || !game.values) return 'Weather unavailable';
  const values = game.values;
  const bits: string[] = [];
  if (values.tempF != null) bits.push(`${values.tempF}°F`);
  if (values.windMphMax != null) {
    const dir = compassAbbr(values.windDirDeg);
    bits.push(dir ? `Wind ${values.windMphMax} mph ${dir}` : `Wind ${values.windMphMax} mph`);
  }
  if (values.precipProbMax != null) bits.push(`Precip ${values.precipProbMax}%`);
  if (values.sunset) bits.push(`Sunset ${values.sunset}`);
  return bits.length ? bits.join(' · ') : 'Weather unavailable';
}

/** Drop a weather block the response contract would reject, instead of failing the slate. */
export function weatherBlockForDto(weather: SavedWeather | undefined): SavedWeather | undefined {
  if (!weather?.enabled) return undefined;
  return Value.Check(WeatherBlockSchema, weather) ? weather : undefined;
}
