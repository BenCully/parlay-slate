import assert from 'node:assert/strict';
import test from 'node:test';
import {
  devig,
  fairFromSides,
  fractionalKelly,
  fractionalKellyFromAmerican,
  implied,
  quoteSlip,
  toDecimal,
} from '../shared/parlay-math.js';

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

test('fractional Kelly is positive only above the implied price', () => {
  const decimal = toDecimal(-110);
  const posted = implied(-110);
  assert.ok(decimal != null && posted != null);
  const stake = fractionalKellyFromAmerican(0.6, -110, 0.25);
  assert.ok(stake != null && stake > 0);
  assert.ok(Math.abs(stake - 0.04) < 1e-9);
  assert.equal(fractionalKelly(0.6, decimal, 0.25), stake);
  // Equal to the posted implied price is not an edge, so the suggestion is hidden.
  assert.equal(fractionalKelly(posted, decimal, 0.25), null);
  assert.equal(fractionalKellyFromAmerican(posted, -110, 0.25), null);
  assert.equal(fractionalKelly(posted - 0.01, decimal, 0.25), null);
  assert.equal(fractionalKelly(0.6, 1, 0.25), null);
  assert.equal(fractionalKelly(0.6, 0.5, 0.25), null);
  assert.equal(fractionalKellyFromAmerican(0.6, 0, 0.25), null);
});

test('fractional Kelly rejects a probability outside (0, 1]', () => {
  // p > 1 makes q negative, so the stake can exceed the bankroll.
  assert.equal(fractionalKelly(2, 1.2, 0.25), null);
  assert.equal(fractionalKelly(1.0000001, 1.2, 0.25), null);
  assert.equal(fractionalKelly(0, 1.2, 0.25), null);
  assert.equal(fractionalKelly(-0.2, 2, 0.25), null);
  assert.equal(fractionalKelly(Number.POSITIVE_INFINITY, 1.2, 0.25), null);
  assert.equal(fractionalKelly(Number.NaN, 1.2, 0.25), null);
  assert.equal(fractionalKellyFromAmerican(2, -110, 0.25), null);
  // p = 1 is legal. Full Kelly is 1, so quarter-Kelly is the fraction itself.
  assert.equal(fractionalKelly(1, 1.2, 0.25), 0.25);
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
