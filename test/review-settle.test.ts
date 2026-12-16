import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decimalToAmerican, toDecimal } from '../shared/parlay-math.js';
import { settleTicket } from '../review/settle.js';

test('settles the worked example, a single remaining leg, and a near miss', () => {
  const chiefs = toDecimal(-250)!;
  const celtics = toDecimal(-300)!;
  const settled = settleTicket([
    { id: 'chiefs', result: 'win', american: -250 },
    { id: 'celtics', result: 'win', american: -300 },
    { id: 'oilers', result: 'void', american: -160 },
  ]);
  assert.equal(settled.result, 'win');
  assert.ok(Math.abs((settled.settledDecimal ?? 0) - chiefs * celtics) < 1e-9);
  assert.equal(settled.settledAmerican, decimalToAmerican(chiefs * celtics));
  assert.equal(settled.settledAmerican, -115);
  assert.equal(Math.round(settled.netUnits * 10000) / 10000, 0.8667);
  const busted = settleTicket([
    { id: 'chiefs', result: 'win', american: -250 },
    { id: 'celtics', result: 'loss', american: -300 },
    { id: 'oilers', result: 'void', american: -160 },
  ]);
  assert.equal(busted.result, 'loss');
  assert.equal(busted.netUnits, -1);
  assert.equal(busted.nearMiss, true);
  assert.equal(busted.bustingLegId, 'celtics');
  const allVoid = settleTicket([
    { id: 'a', result: 'void', american: -110 },
    { id: 'b', result: 'void', american: -110 },
  ]);
  assert.equal(allVoid.result, 'void');
  assert.equal(allVoid.netUnits, 0);
  const straight = settleTicket(
    [
      { id: 'chiefs', result: 'win', american: -250 },
      { id: 'oilers', result: 'void', american: -160 },
    ],
    1,
    'straight',
  );
  assert.equal(straight.result, 'win');
  assert.ok(Math.abs((straight.settledDecimal ?? 0) - chiefs) < 1e-12);
  const voided = settleTicket(
    [
      { id: 'chiefs', result: 'win', american: -250 },
      { id: 'oilers', result: 'void', american: -160 },
    ],
    1,
    'void',
  );
  assert.equal(voided.result, 'void');
  assert.equal(voided.netUnits, 0);
  const dead = settleTicket([
    { id: 'chiefs', result: 'pending', american: -250 },
    { id: 'celtics', result: 'loss', american: -300 },
  ]);
  assert.equal(dead.result, 'loss');
  assert.equal(dead.nearMiss, false);
  const waiting = settleTicket([
    { id: 'chiefs', result: 'win', american: -250 },
    { id: 'celtics', result: 'pending', american: -300 },
  ]);
  assert.equal(waiting.result, 'pending');
});
