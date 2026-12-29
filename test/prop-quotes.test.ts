import assert from 'node:assert/strict';
import test from 'node:test';
import type { OddsBook } from '../odds/cache.js';
import { otherPropQuotes, teamMarketLines, withPropQuotes } from '../props/lines.js';
import type { SingleRow } from '../props/types.js';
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

function pointsBook(key: string, rows: { price: number; point: number; side?: 'Over' | 'Under' }[]): OddsBook {
  return {
    key,
    title: key,
    markets: rows.map((row) => ({
      key: 'player_points',
      outcomes: [
        { name: row.side ?? 'Over', description: 'Pat Player', price: row.price, point: row.point },
        ...(row.side == null
          ? [{ name: 'Under' as const, description: 'Pat Player', price: row.price + 10, point: row.point }]
          : []),
      ],
    })),
  };
}

test('a later market row at the same point is the candidate, and the other point is not', () => {
  const quotes = otherPropQuotes(
    [
      pointsBook('fanduel', [{ price: -150, point: 24.5 }]),
      pointsBook('draftkings', [
        { price: -110, point: 25.5 },
        { price: -135, point: 24.5 },
      ]),
      pointsBook('betmgm', [{ price: -145, point: 24.5 }]),
    ],
    'player_points',
    'Pat Player',
    24.5,
    'FanDuel',
  );
  const over = quotes.filter((quote) => quote.side === 'Over');
  assert.deepEqual(
    over.map((quote) => [quote.book, quote.americanPrice, quote.point]),
    [
      ['DraftKings', -135, 24.5],
      ['BetMGM', -145, 24.5],
    ],
  );
  assert.equal(
    quotes.some((quote) => quote.point === 25.5),
    false,
  );
  assert.deepEqual(
    bestQuote({
      book: 'FanDuel',
      americanPrice: -150,
      point: 24.5,
      market: 'prop',
      side: 'Over',
      quotedAlternatives: over,
    }),
    { book: 'DraftKings', americanPrice: -135, point: 24.5 },
  );
});

test('seven books at one point keep the best Over when Unders would fill a cap of 12', () => {
  const others = ['draftkings', 'betmgm', 'williamhill_us', 'b1', 'b2', 'b3', 'b4'];
  const books: OddsBook[] = [
    pointsBook('fanduel', [{ price: -150, point: 24.5 }]),
    ...others.map((key, index) => pointsBook(key, [{ price: index === others.length - 1 ? -110 : -140, point: 24.5 }])),
  ];
  const quotes = otherPropQuotes(books, 'player_points', 'Pat Player', 24.5, 'FanDuel');
  const over = quotes.filter((quote) => quote.side === 'Over');
  assert.equal(over.length, 7);
  assert.equal(quotes.filter((quote) => quote.side === 'Under').length, 7);
  assert.deepEqual(
    bestQuote({
      book: 'FanDuel',
      americanPrice: -150,
      point: 24.5,
      market: 'prop',
      side: 'Over',
      quotedAlternatives: over,
    }),
    { book: 'b4', americanPrice: -110, point: 24.5 },
  );
});

test('the saved Over slice still includes the best price when more than 12 books post it', () => {
  const books: OddsBook[] = [{ key: 'fanduel', markets: [] }];
  for (let index = 0; index < 13; index += 1) {
    books.push({
      key: `b${index}`,
      title: `B${index}`,
      markets: [
        {
          key: 'player_points',
          outcomes: [{ name: 'Over', description: 'Pat Player', price: index === 12 ? -110 : -160, point: 24.5 }],
        },
      ],
    });
  }
  const over = otherPropQuotes(books, 'player_points', 'Pat Player', 24.5, 'FanDuel');
  assert.equal(over.length, 12);
  assert.equal(
    over.some((quote) => quote.book === 'B12' && quote.americanPrice === -110),
    true,
  );
  assert.deepEqual(
    bestQuote({
      book: 'FanDuel',
      americanPrice: -150,
      point: 24.5,
      market: 'prop',
      side: 'Over',
      quotedAlternatives: over,
    }),
    { book: 'B12', americanPrice: -110, point: 24.5 },
  );
});

function yesRow(): SingleRow {
  return {
    kind: 'single',
    eventId: 'e',
    team: 'Home',
    opponent: 'Away',
    home: true,
    commence: '2026-12-01T17:30:00Z',
    player: { id: 'pat', name: 'Pat Player', pos: 'G', team: 'Home' },
    info: { market: 'player_anytime_td', label: 'Anytime TD', phrase: 'touchdowns', stat: 'touchdowns' },
    side: 'Yes',
    point: null,
    price: -150,
    implied: 0.6,
    id: 'e:yes',
    extra: false,
    brief: {
      evidence: '',
      blurb: '',
      observedAt: '2026-12-01T00:00:00Z',
      injury: { state: 'notListed', text: null, reason: null },
      sampleGames: null,
    },
    book: 'FanDuel',
    quote: { at: null, state: 'cached' },
  };
}

test('a yes row taken from Over 0.5 sees another book Over 0.5 and not a different number', () => {
  const books: OddsBook[] = [
    {
      key: 'fanduel',
      markets: [
        {
          key: 'player_anytime_td',
          outcomes: [{ name: 'Over', description: 'Pat Player', price: -150, point: 0.5 }],
        },
      ],
    },
    {
      key: 'draftkings',
      markets: [
        {
          key: 'player_anytime_td',
          outcomes: [{ name: 'Over', description: 'Pat Player', price: -135, point: 0.5 }],
        },
      ],
    },
    {
      key: 'betmgm',
      markets: [
        {
          key: 'player_anytime_td',
          outcomes: [{ name: 'Over', description: 'Pat Player', price: -120, point: 1.5 }],
        },
      ],
    },
    {
      key: 'williamhill_us',
      markets: [
        {
          key: 'player_anytime_td',
          outcomes: [{ name: 'Yes', description: 'Pat Player', price: -145 }],
        },
      ],
    },
  ];
  const shopped = otherPropQuotes(books, 'player_anytime_td', 'Pat Player', null, 'FanDuel');
  assert.deepEqual(
    shopped.map((quote) => [quote.book, quote.side, quote.americanPrice, quote.point]),
    [
      ['DraftKings', 'Over', -135, 0.5],
      ['Caesars', 'Yes', -145, null],
    ],
  );
  const row = withPropQuotes(yesRow(), books);
  assert.equal(row.kind === 'single' ? row.point : null, null);
  const quotes = row.kind === 'single' ? (row.quotes ?? []) : [];
  assert.deepEqual(
    quotes.map((quote) => [quote.book, quote.side, quote.americanPrice, quote.point]),
    [
      ['DraftKings', 'Yes', -135, 0.5],
      ['Caesars', 'Yes', -145, null],
    ],
  );
  assert.deepEqual(
    bestQuote({
      book: 'FanDuel',
      americanPrice: -150,
      point: null,
      market: 'prop',
      side: 'Yes',
      quotedAlternatives: quotes,
    }),
    { book: 'DraftKings', americanPrice: -135, point: 0.5 },
  );
});
