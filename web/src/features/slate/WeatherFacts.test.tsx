import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { RowDto } from '../../../../shared/contracts.js';
import type { SavedWeatherGame } from '../../../../shared/saved-slate.js';
import { MotionProvider } from '../../motion/preferences';
import { DecisionList } from './DecisionList';
import { groupRows } from './grouping';
import { WeatherPanel } from './WeatherFacts';

type StructuredRow = Extract<RowDto, { legacy: false }>;

const game: SavedWeatherGame = {
  eventId: 'e1',
  league: 'NFL',
  venueId: '3933',
  venueName: 'Soldier Field',
  coordsSource: 'table',
  status: 'used',
  kind: 'forecast',
  provider: 'open-meteo',
  sentence: 'Weather forecast for kickoff at Soldier Field: 31°F.',
  values: {
    tempF: 31,
    tempFMin: 31,
    tempFMax: 31,
    windMphMax: 18,
    gustMphMax: 29,
    windDirDeg: 225,
    precipInTotal: 0,
    precipProbMax: 10,
    snowInTotal: 0,
    humidityPct: null,
    feelsLikeFMin: 22,
    feelsLikeFMax: 22,
    cloudCoverPct: null,
    conditions: 'Cloudy',
    sunset: '4:23 PM',
    sunsetDuringGame: false,
  },
};

function row(): StructuredRow {
  return {
    legacy: false,
    id: 'r1',
    eventId: 'e1',
    market: 'moneyline',
    matchup: 'Green Bay Packers @ Chicago Bears',
    team: 'Chicago Bears',
    opponent: 'Green Bay Packers',
    player: null,
    side: null,
    point: null,
    kickoff: '2026-12-27T18:30:00Z',
    kickoffLabel: 'Sun Dec 27, 1:30 PM ET',
    book: 'FanDuel',
    americanPrice: -150,
    priceText: '-150',
    implied: 0.6,
    action: 'take',
    actionLabel: 'Take',
    slip: 'Take Chicago Bears -150',
    comment: '',
    relevance: 0.9,
    verdict: 'supported',
    confidence: 0.9,
    confidenceMeaning: 'verification-confidence',
    eligibility: '',
    evidenceHash: null,
    warning: null,
  };
}

afterEach(() => cleanup());

describe('matchup weather', () => {
  it('puts the compact forecast on the matchup header and opens the full block', async () => {
    const user = userEvent.setup();
    const rows = [row()];
    render(
      <MotionProvider>
        <DecisionList
          label="Games"
          rows={rows}
          groups={groupRows(rows, 'Football')}
          selectedId={null}
          staggerKey="weather"
          league="NFL"
          sport="Football"
          query=""
          onOpen={() => {}}
          weatherGames={[game]}
        />
      </MotionProvider>,
    );
    const summary = screen.getByRole('button', { name: /31°F · Wind 18 mph SW/ });
    expect(summary).toBeTruthy();
    await user.click(summary);
    expect(screen.getByRole('region', { name: 'Weather at the game' }).textContent).toContain('Soldier Field');
    expect(screen.getByText('Cloudy')).toBeTruthy();
  });

  it('hides the header summary when the run left weather off', () => {
    const rows = [row()];
    render(
      <MotionProvider>
        <DecisionList
          label="Games"
          rows={rows}
          groups={groupRows(rows, 'Football')}
          selectedId={null}
          staggerKey="off"
          league="NFL"
          sport="Football"
          query=""
          onOpen={() => {}}
        />
      </MotionProvider>,
    );
    expect(screen.queryByRole('button', { name: /31°F/ })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Weather data by Open-Meteo.com' })).toBeNull();
  });

  it('credits Open-Meteo beside the forecast and skips the credit when no game used it', async () => {
    const user = userEvent.setup();
    const rows = [row()];
    const { rerender } = render(
      <MotionProvider>
        <DecisionList
          label="Games"
          rows={rows}
          groups={groupRows(rows, 'Football')}
          selectedId={null}
          staggerKey="credit"
          league="NFL"
          sport="Football"
          query=""
          onOpen={() => {}}
          weatherGames={[game]}
        />
      </MotionProvider>,
    );
    await user.click(screen.getByRole('button', { name: /31°F/ }));
    const credit = screen.getByRole('link', { name: 'Weather data by Open-Meteo.com' });
    expect(credit.getAttribute('href')).toBe('https://open-meteo.com/');
    expect(screen.getByRole('link', { name: 'CC BY 4.0' }).getAttribute('href')).toBe(
      'https://creativecommons.org/licenses/by/4.0/',
    );
    expect(screen.getByText(/Summarized for the game window/)).toBeTruthy();

    rerender(
      <WeatherPanel
        weather={{
          enabled: true,
          version: 'weather-v1',
          counts: { used: 0, notApplicable: 1, unavailable: 0 },
          games: [{ ...game, status: 'not-applicable', provider: undefined, values: undefined, sentence: null }],
        }}
      />,
    );
    expect(screen.queryByRole('link', { name: 'Weather data by Open-Meteo.com' })).toBeNull();
  });
});
