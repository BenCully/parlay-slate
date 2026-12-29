import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveDataPaths } from '../core/paths.js';
import { closeReviewHandle, openReviewDb } from '../review/db.js';
import { breakdown, calibration, logLoss, type MetricLeg, scoreLegs, wilsonInterval } from '../review/metrics.js';
import { migrate } from '../review/migrations.js';

test('Brier, log loss, ECE, and the Wilson interval match a 10-leg hand calculation', () => {
  const probability = 0.8;
  const outcomes = [1, 1, 1, 1, 1, 0, 0, 0, 0, 0] as const;
  const pairs = outcomes.map((y) => ({ p: probability, y }));
  const legs: MetricLeg[] = outcomes.map((y) => ({
    result: y === 1 ? 'win' : 'loss',
    action: 'take',
    american: -110,
    fairProb: probability,
    impliedProb: probability,
    modelProb: probability,
  }));
  const score = scoreLegs(legs, 10);
  const brier = pairs.reduce((sum, pair) => sum + (pair.p - pair.y) ** 2, 0) / pairs.length;
  const loss = -(5 * Math.log(0.8) + 5 * Math.log(0.2)) / 10;
  assert.ok(score.brierModel != null && Math.abs(score.brierModel - brier) < 1e-9);
  assert.ok(score.logLossModel != null && Math.abs(score.logLossModel - loss) < 1e-9);
  assert.ok(Math.abs((logLoss(pairs) ?? 0) - loss) < 1e-9);
  const z = 1.96;
  const n = 10;
  const p = 0.5;
  const z2 = z * z;
  const center = p + z2 / (2 * n);
  const margin = z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n));
  const denom = 1 + z2 / n;
  const low = (center - margin) / denom;
  const high = (center + margin) / denom;
  const wilson = wilsonInterval(5, 10);
  assert.ok(wilson && Math.abs(wilson.low - low) < 1e-9 && Math.abs(wilson.high - high) < 1e-9);
  assert.ok(score.wilson && Math.abs(score.wilson.low - low) < 1e-9);
  const cal = calibration(pairs, 1);
  assert.ok(cal.ece != null && Math.abs(cal.ece - 0.3) < 1e-9);
  assert.ok(cal.mce != null && Math.abs(cal.mce - 0.3) < 1e-9);
  assert.equal(scoreLegs(legs, 15).mceModel, null);
});

test('push and void stay out of the rate, and mixed prices keep their own profit', () => {
  const legs: MetricLeg[] = [
    {
      result: 'win',
      action: 'take',
      american: 150,
      fairProb: 0.4,
      impliedProb: 0.4,
      modelProb: 0.4,
    },
    {
      result: 'loss',
      action: 'take',
      american: -200,
      fairProb: 0.67,
      impliedProb: 0.67,
      modelProb: 0.67,
    },
    {
      result: 'push',
      action: 'take',
      american: -110,
      fairProb: 0.5,
      impliedProb: 0.5,
      modelProb: 0.5,
    },
    {
      result: 'void',
      action: 'take',
      american: -110,
      fairProb: 0.5,
      impliedProb: 0.5,
      modelProb: 0.5,
    },
  ];
  const score = scoreLegs(legs);
  assert.equal(score.wins, 1);
  assert.equal(score.losses, 1);
  assert.equal(score.hitRate, 0.5);
  assert.equal(score.staked, 2);
  assert.ok(Math.abs(score.netUnits - 0.5) < 1e-12);
  assert.ok(score.roi != null && Math.abs(score.roi - 0.25) < 1e-12);
});

test('a raw-onesided fair probability is treated as vig-included in scoreLegs', () => {
  const legs: MetricLeg[] = [
    {
      result: 'win',
      action: 'take',
      american: -150,
      fairProb: 0.6,
      fairMethod: 'raw-onesided',
      impliedProb: 0.6,
      modelProb: 0.6,
    },
  ];
  const score = scoreLegs(legs);
  assert.equal(score.expectedBasis, 'vig-included');
});

test('breakdown rejects a dimension that is not on the list', () => {
  const previous = process.env.PARLAY_REVIEW_DB;
  process.env.PARLAY_REVIEW_DB = ':memory:';
  const db = openReviewDb(resolveDataPaths());
  assert.ok(db);
  migrate(db);
  assert.throws(() => breakdown(db, {}, 'result; drop table predicted_legs'));
  db.run(
    `INSERT INTO runs (
      run_id, source_path, source_kind, content_hash, provenance, status, saved_at,
      config_fingerprint, sports_json, imported_at, updated_at, weather_on
    ) VALUES ('run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'history/x', 'history', 'h', 'structured', 'succeeded',
      '2026-06-02T00:00:00Z', 'fp', '[]', '2026-06-02T00:00:00Z', '2026-06-02T00:00:00Z', 1)`,
  );
  db.run(
    `INSERT INTO predicted_legs (
      leg_id, run_id, decision_id, board_kind, sport, event_id, kickoff, matchup, team, opponent,
      market, selection, action, confidence_tier, slip, rationale, eligibility, book, clv_pct, context_on, back_to_back
    ) VALUES ('leg_bbbbbbbbbbbbbbbbbbbbbbbb', 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'd', 'games', 'Football', 'e',
      '2026-06-01T18:00:00Z', 'm', 'Home', 'Away', 'moneyline', 'Home', 'take', 'ge90', 'Take', '', '',
      'FanDuel', 1.5, 1, 1)`,
  );
  assert.equal(breakdown(db, {}, 'book')[0]?.key, 'FanDuel');
  assert.equal(breakdown(db, {}, 'clv_sign')[0]?.key, 'positive');
  assert.equal(breakdown(db, {}, 'weather')[0]?.key, 'on');
  assert.equal(breakdown(db, {}, 'context')[0]?.key, 'on');
  assert.equal(breakdown(db, {}, 'back_to_back')[0]?.key, 'yes');
  closeReviewHandle(db);
  if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
  else process.env.PARLAY_REVIEW_DB = previous;
});
