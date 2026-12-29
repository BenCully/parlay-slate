import assert from 'node:assert/strict';
import test from 'node:test';
import {
  devig,
  fairFields,
  fairFromSides,
  fairProduct,
  implied,
  marketFair,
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

test('a two-way -150/+130 market reports no-vig chance and hold', () => {
  const fair = marketFair(-150, [-150, 130]);
  assert.equal(fair.fairMethod, 'devig-2way');
  assert.ok(Math.abs((fair.fairProb ?? 0) - 0.57983193) < 0.0001);
  assert.ok(Math.abs((fair.holdPct ?? 0) - 0.03478261) < 0.0001);
  assert.ok((fair.fairProb ?? 1) < (implied(-150) ?? 0));
});

test('a three-way market with a draw devigs all three prices', () => {
  const fair = marketFair(-120, [-120, 280, 240]);
  assert.equal(fair.fairMethod, 'devig-3way');
  assert.ok(fair.fairProb != null && fair.holdPct != null && fair.holdPct > 0);
  assert.ok(fair.fairProb < (implied(-120) ?? 1));
});

test('a missing opposite side does not invent a fair chance', () => {
  const fair = marketFair(-150, [-150]);
  assert.equal(fair.fairMethod, 'raw-onesided');
  assert.equal(fair.fairProb, null);
  assert.equal(fair.holdPct, null);
  assert.deepEqual(fairFields(null, [-150, 130]), {});
});

test('a heavy favorite still devigs against the other side', () => {
  const fair = marketFair(-1000, [-1000, 700]);
  assert.equal(fair.fairMethod, 'devig-2way');
  const raw = implied(-1000) ?? 1;
  assert.ok((fair.fairProb ?? 0) > 0.8);
  assert.ok((fair.fairProb ?? 1) < raw);
  assert.ok((fair.holdPct ?? 0) > 0);
});

test('the fair product stays off when any leg has no fair chance', () => {
  assert.equal(fairProduct([0.5, null]), null);
  assert.equal(fairProduct([]), null);
  assert.ok(Math.abs((fairProduct([0.5, 0.5]) ?? 0) - 0.25) < 1e-12);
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
