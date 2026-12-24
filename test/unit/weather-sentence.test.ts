import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SavedWeather, SavedWeatherGame } from '../../shared/saved-slate.js';
import { weatherHeaderText, weatherOffForLeague, weatherSummary } from '../../shared/weather.js';
import { UNAVAILABLE_SENTENCE, weatherSentence } from '../../weather/sentence.js';
import { hoursInWindow, roundStep, summarizeWindow } from '../../weather/summary.js';

function used(over: Partial<SavedWeatherGame> = {}): SavedWeatherGame {
  return {
    eventId: 'e1',
    league: 'NFL',
    venueId: '3933',
    venueName: 'Soldier Field',
    coordsSource: 'table',
    status: 'used',
    kind: 'forecast',
    provider: 'open-meteo',
    sentence: null,
    values: {
      tempF: 31,
      tempFMin: 29,
      tempFMax: 31,
      windMphMax: 18,
      gustMphMax: 29,
      windDirDeg: 225,
      precipInTotal: 0.01,
      precipProbMax: 10,
      snowInTotal: 0,
      humidityPct: 60,
      feelsLikeFMin: 22,
      feelsLikeFMax: 24,
      cloudCoverPct: 80,
      conditions: 'Cloudy',
      sunset: '4:23 PM',
      sunsetDuringGame: false,
    },
    ...over,
  };
}

test('the football sentence is factual and the indoor sentence is empty', () => {
  const game = used();
  assert.equal(
    weatherSentence(game, 'americanfootball_nfl'),
    'Weather forecast for kickoff at Soldier Field: 31°F, wind 18 mph from the southwest gusting to 29 mph, precipitation chance 10%, no snow expected.',
  );
  assert.equal(weatherSentence({ ...game, status: 'not-applicable', values: undefined }, 'americanfootball_nfl'), null);
  assert.equal(
    weatherSentence({ ...game, status: 'unavailable', values: undefined }, 'americanfootball_nfl'),
    UNAVAILABLE_SENTENCE,
  );
});

test('baseball names first pitch and humidity, and an archived game says so', () => {
  const values = used().values;
  if (!values) throw new Error('missing values');
  const game = used({
    venueName: 'Wrigley Field',
    kind: 'archived',
    values: {
      ...values,
      windDirDeg: 225,
      snowInTotal: 0,
      humidityPct: 55,
      tempF: 68,
      tempFMin: 68,
      tempFMax: 68,
      windMphMax: 12,
      gustMphMax: 20,
      precipProbMax: 30,
    },
  });
  const sentence = weatherSentence(game, 'baseball_mlb');
  assert.match(sentence ?? '', /^Archived weather for first pitch at Wrigley Field:/);
  assert.match(sentence ?? '', /humidity 55%/);
  assert.doesNotMatch(sentence ?? '', /snow/);
});

test('rounding and the game window stay stable', () => {
  assert.equal(roundStep(18.4, 1), 18);
  assert.equal(roundStep(12, 10), 10);
  const hours = hoursInWindow(
    [
      {
        timeMs: Date.parse('2026-12-27T17:00:00Z'),
        tempF: 10,
        feelsF: null,
        windMph: 1,
        gustMph: null,
        windDirDeg: null,
        precipIn: null,
        precipProb: null,
        snowIn: null,
        humidityPct: null,
        cloudPct: null,
        code: null,
      },
      {
        timeMs: Date.parse('2026-12-27T18:00:00Z'),
        tempF: 31,
        feelsF: 22,
        windMph: 18,
        gustMph: 29,
        windDirDeg: 225,
        precipIn: 0,
        precipProb: 10,
        snowIn: 0,
        humidityPct: 60,
        cloudPct: 80,
        code: 3,
      },
      {
        timeMs: Date.parse('2026-12-27T22:00:00Z'),
        tempF: 99,
        feelsF: null,
        windMph: 99,
        gustMph: null,
        windDirDeg: null,
        precipIn: null,
        precipProb: null,
        snowIn: null,
        humidityPct: null,
        cloudPct: null,
        code: null,
      },
    ],
    Date.parse('2026-12-27T18:30:00Z'),
    4,
  );
  assert.equal(hours.length, 1);
  assert.equal(summarizeWindow(hours)?.tempF, 31);
});

test('chip text follows used, partial, unavailable, and indoor-only', () => {
  const block = (counts: SavedWeather['counts']): SavedWeather => ({
    enabled: true,
    version: 'weather-v1',
    counts,
    games: [],
  });
  assert.equal(weatherSummary(undefined), null);
  assert.equal(weatherSummary({ ...block({ used: 0, notApplicable: 0, unavailable: 0 }), enabled: false }), null);
  assert.equal(weatherSummary(block({ used: 2, notApplicable: 1, unavailable: 0 }))?.label, 'Weather used');
  assert.equal(weatherSummary(block({ used: 3, notApplicable: 0, unavailable: 2 }))?.label, 'Weather used · partial');
  assert.equal(weatherSummary(block({ used: 3, notApplicable: 0, unavailable: 2 }))?.detail, '3 of 5 outdoor games');
  assert.equal(weatherSummary(block({ used: 0, notApplicable: 0, unavailable: 4 }))?.label, 'Weather unavailable');
  assert.equal(
    weatherSummary(block({ used: 0, notApplicable: 4, unavailable: 0 }))?.label,
    'Weather on · no outdoor games',
  );
  assert.equal(weatherSummary(block({ used: 0, notApplicable: 0, unavailable: 0 }))?.label, 'Weather unavailable');
  const nflOnly = [used()];
  assert.equal(weatherOffForLeague(undefined, 'NFL'), true);
  assert.equal(weatherOffForLeague(nflOnly, 'NFL'), false);
  assert.equal(weatherOffForLeague(nflOnly, 'NBA'), true);
  assert.equal(weatherOffForLeague([], 'NFL'), false);
  assert.match(weatherHeaderText(used()), /31°F · Wind 18 mph SW · Precip 10% · Sunset 4:23 PM/);
  assert.equal(weatherHeaderText({ ...used(), status: 'not-applicable' }), 'Indoor');
});
