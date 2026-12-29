import assert from 'node:assert/strict';
import test from 'node:test';
import type { OddsBook } from '../odds/cache.js';
import { otherPropQuotes, teamMarketLines } from '../props/lines.js';
import { bestQuote } from '../shared/parlay-math.js';

const match = () => ({ id: 'pat', name: 'Pat Player', pos: 'G', team: 'Home' });

function books(): OddsBook[] {
  return [
    {
      key: 'draftkings',
      markets: [
        {
          key: 'player_points',
          outcomes: [
            { name: 'Over', description: 'Pat Player', price: -135, point: 24.5 },
            { name: 'Under', description: 'Pat Player', price: -105, point: 24.5 },
            { name: 'Over', description: 'Pat Player', price: -120, point: 25.5 },
          ],
        },
      ],
    },
    {
      key: 'fanduel',
      markets: [
        {
          key: 'player_points',
          outcomes: [
            { name: 'Over', description: 'Pat Player', price: -150, point: 24.5 },
            { name: 'Under', description: 'Pat Player', price: -110, point: 24.5 },
          ],
        },
      ],
    },
  ];
}

test('prop line shopping keeps the book-order gate and names the better price at the same point', () => {
  const posted = teamMarketLines(books(), 'player_points', 'Home', match);
  assert.equal(posted.lines[0]?.book, 'FanDuel');
  assert.equal(posted.lines[0]?.overPrice, -150);
  const quotes = otherPropQuotes(books(), 'player_points', 'Pat Player', 24.5, 'FanDuel');
  assert.deepEqual(
    quotes.map((quote) => [quote.book, quote.side, quote.americanPrice, quote.point]),
    [
      ['DraftKings', 'Over', -135, 24.5],
      ['DraftKings', 'Under', -105, 24.5],
    ],
  );
  const over = quotes.filter((quote) => quote.side === 'Over');
  assert.deepEqual(
    bestQuote({ book: 'FanDuel', americanPrice: -150, point: 24.5, market: 'prop', quotedAlternatives: over }),
    {
      book: 'DraftKings',
      americanPrice: -135,
      point: 24.5,
    },
  );
});
