import assert from 'node:assert/strict';
import test from 'node:test';
import { savedQuotesFor } from '../intelligence/crossbook.js';
import { finishLeg, type DraftLeg } from '../intelligence/resolvers/shape.js';
import type { OddsEvent } from '../odds/cache.js';

const leg = (over: Partial<DraftLeg>): DraftLeg => ({
  selectionRef: 'sel-1',
  sport: 'basketball',
  league: 'NBA',
  oddsKey: 'basketball_nba',
  eventId: null,
  matchup: 'New York Liberty @ Chicago Sky',
  homeTeam: 'Chicago Sky',
  awayTeam: 'New York Liberty',
  kickoff: '2026-07-15T23:00:00Z',
  market: 'moneyline',
  statKey: null,
  selectionLabel: 'Chicago Sky',
  team: 'Chicago Sky',
  player: null,
  side: 'Chicago Sky',
  point: null,
  sharedAmericanPrice: 150,
  liveAmericanPrice: null,
  sides: [],
  status: 'resolved',
  note: null,
  book: 'Hard Rock Bet',
  ...over,
});

const event = (commence: string, price: number, point: number | null = null, marketKey = 'h2h'): OddsEvent => ({
  id: 'evt-1',
  commence_time: commence,
  home_team: 'Chicago Sky',
  away_team: 'New York Liberty',
  bookmakers: [
    {
      key: 'fanduel',
      title: 'FanDuel',
      markets: [
        {
          key: marketKey,
          outcomes: [{ name: 'Chicago Sky', price, point: point ?? undefined }],
        },
      ],
    },
  ],
});

test('a saved game at another kickoff does not quote this leg', () => {
  const events = [event('2026-06-10T23:00:00Z', -240), event('2026-07-15T23:30:00Z', -240)];
  assert.deepEqual(savedQuotesFor(leg({}), events), []);
});

test('a saved event at this kickoff quotes the leg', () => {
  const events = [event('2026-07-15T23:00:00Z', -240)];
  const quotes = savedQuotesFor(leg({}), events);
  assert.deepEqual(quotes, [{ book: 'FanDuel', american: -240 }]);
});

test('a missing point on either side is not the same line', () => {
  const spread = leg({ market: 'spread', point: -3 });
  assert.deepEqual(savedQuotesFor(spread, [event('2026-07-15T23:00:00Z', -240, null, 'spreads')]), []);
  assert.deepEqual(savedQuotesFor(spread, [event('2026-07-15T23:00:00Z', -240, -3.5, 'spreads')]), []);
  assert.deepEqual(savedQuotesFor(spread, [event('2026-07-15T23:00:00Z', -240, -3, 'spreads')]), [
    { book: 'FanDuel', american: -240 },
  ]);
});

test('the share price stays effective and a better saved price only notes itself', () => {
  const events = [event('2026-07-15T23:00:00Z', 180)];
  const resolved = finishLeg(leg({}), savedQuotesFor(leg({}), events));
  assert.equal(resolved.effectiveAmericanPrice, 150);
  assert.equal(resolved.effectiveBook, 'Hard Rock Bet');
  assert.deepEqual(resolved.bestPrice, { american: 180, book: 'FanDuel' });
  assert.match(resolved.note ?? '', /Better price: \+180 at FanDuel/);
});
