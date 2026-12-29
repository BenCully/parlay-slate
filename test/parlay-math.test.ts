import assert from 'node:assert/strict';
import test from 'node:test';
import { bestQuote, devig, fairFromSides, implied, quoteSlip, toDecimal } from '../shared/parlay-math.js';

test('the best price is another book at the same line, and a higher American number wins', () => {
  const row = {
    book: 'FanDuel',
    americanPrice: -150,
    point: 24.5,
    market: 'prop' as const,
    quotedAlternatives: [
      { market: 'prop', book: 'FanDuel', americanPrice: -150, point: 24.5 },
      { market: 'prop', book: 'DraftKings', americanPrice: -135, point: 24.5 },
      { market: 'prop', book: 'BetMGM', americanPrice: -160, point: 24.5 },
      { market: 'prop', book: 'Caesars', americanPrice: -120, point: 25.5 },
    ],
  };
  assert.deepEqual(bestQuote(row), { book: 'DraftKings', americanPrice: -135, point: 24.5 });
  assert.equal(
    bestQuote({ ...row, americanPrice: -110, quotedAlternatives: row.quotedAlternatives.slice(0, 1) }),
    null,
  );
  assert.equal(
    bestQuote({
      book: 'FanDuel',
      americanPrice: -110,
      point: -6.5,
      market: 'spread',
      quotedAlternatives: [{ market: 'spread', book: 'DraftKings', americanPrice: -100, point: -7 }],
    }),
    null,
  );
});

test('an opposite side at the same point does not win, and a spread quote keeps the team', () => {
  assert.deepEqual(
    bestQuote({
      book: 'FanDuel',
      americanPrice: -150,
      point: 24.5,
      market: 'prop',
      side: 'Over',
      quotedAlternatives: [
        { market: 'prop', side: 'Under', book: 'DraftKings', americanPrice: 110, point: 24.5 },
        { market: 'prop', side: 'Over', book: 'BetMGM', americanPrice: -140, point: 24.5 },
      ],
    }),
    { book: 'BetMGM', americanPrice: -140, point: 24.5 },
  );
  assert.deepEqual(
    bestQuote({
      book: 'FanDuel',
      americanPrice: -110,
      point: -6.5,
      market: 'spread',
      side: 'favorite',
      team: 'TakeClub',
      quotedAlternatives: [
        { market: 'spread', side: 'OtherClub', book: 'BetMGM', americanPrice: 150, point: -6.5 },
        { market: 'spread', side: 'TakeClub', book: 'DraftKings', americanPrice: -100, point: -6.5 },
      ],
    }),
    { book: 'DraftKings', americanPrice: -100, point: -6.5 },
  );
});

test('a two-way -110 market devigs to 50 percent', () => {
  const fair = fairFromSides(-110, [-110, -110]);
  assert.equal(fair.probMethod, 'devig-2way');
  assert.ok(Math.abs((fair.rawImpliedProb ?? 0) - 0.5238095238) < 0.0001);
  assert.ok(Math.abs((fair.fairWinProb ?? 0) - 0.5) < 0.0001);
  assert.ok(Math.abs((devig([implied(-110)!, implied(-110)!])?.[0] ?? 0) - 0.5) < 0.0001);
});

test('a one-sided price does not invent a hold', () => {
  const fair = fairFromSides(185, [185]);
  assert.equal(fair.probMethod, 'raw-onesided');
  assert.equal(fair.fairWinProb, null);
  assert.ok((fair.rawImpliedProb ?? 0) > 0.3);
});

test('three soccer prices devig together', () => {
  const fair = fairFromSides(-120, [-120, 280, 240]);
  assert.equal(fair.probMethod, 'devig-3way');
  assert.ok(fair.fairWinProb != null && fair.fairWinProb < (fair.rawImpliedProb ?? 1));
});

test('the parlay product and the drop-one preview use the fair chances', () => {
  const quote = quoteSlip([
    {
      legId: 'leg_aaa1',
      label: 'Chiefs -3.5',
      american: -110,
      fairWinProb: 0.5,
      rawImpliedProb: 0.524,
      included: true,
    },
    {
      legId: 'leg_aaa2',
      label: 'Bulls ML',
      american: 195,
      fairWinProb: null,
      rawImpliedProb: implied(195),
      included: true,
      gradeRank: 3,
    },
  ]);
  assert.equal(quote.activeLegCount, 2);
  assert.ok((quote.fairCombinedWinProb ?? 0) < 0.2);
  assert.equal(quote.weakestLegId, 'leg_aaa2');
  assert.ok((quote.dropWeakest?.newFairWinProb ?? 0) > (quote.fairCombinedWinProb ?? 1));
  assert.equal(toDecimal(-110)! > 1.9, true);
  assert.equal(quote.tenPayout != null, true);
});
