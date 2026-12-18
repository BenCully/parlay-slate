import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { assertRiskAllowed, defaultRisk, riskCeiling } from '../core/risk-env.js';
import {
  assertPolicyWithinBounds,
  clampRisk,
  type GatePolicy,
  LEGACY_POLICY,
  RISK_ANCHORS,
  RISK_BOUNDS,
  RISK_POLICY_VERSION,
  RISK_PRESETS,
  RISK_TICKET_EDGES,
  RiskBoundsError,
  resolveRiskPolicy,
  riskTier,
  ticketSizesFor,
} from '../shared/risk.js';
import { buildBoard } from '../slate/board/index.js';
import { formatAtGate } from '../slate/gate-copy.js';
import type { BoardSource } from '../sports/types.js';

const rows = JSON.parse(readFileSync(new URL('./fixtures/risk-table.json', import.meta.url), 'utf8')) as Array<{
  risk: number;
  minImplied: number;
  rerankMin: number;
  rerankTopK: number;
  verifyMin: number;
  ticketSizes: number[];
  maxTickets: number;
  propMinSampleGames: number;
}>;

test('the 13-row risk table matches resolveRiskPolicy', () => {
  assert.equal(rows.length, 13);
  for (const row of rows) {
    const policy = resolveRiskPolicy(row.risk);
    assert.equal(policy.riskPct, row.risk);
    assert.equal(policy.minImplied, row.minImplied);
    assert.equal(policy.rerankMin, row.rerankMin);
    assert.equal(policy.rerankTopK, row.rerankTopK);
    assert.equal(policy.verifyMin, row.verifyMin);
    assert.deepEqual(policy.ticketSizes, row.ticketSizes);
    assert.equal(policy.maxTickets, row.maxTickets);
    assert.equal(policy.propMinSampleGames, row.propMinSampleGames);
    assert.equal(policy.policyVersion, RISK_POLICY_VERSION);
  }
});

test('resolveRiskPolicy(50) is the legacy policy', () => {
  assert.deepEqual(resolveRiskPolicy(50), LEGACY_POLICY);
  assert.deepEqual(resolveRiskPolicy(), LEGACY_POLICY);
  assert.equal(RISK_PRESETS.balanced, 50);
  assert.equal(RISK_PRESETS.conservative, 25);
  assert.equal(RISK_PRESETS.aggressive, 75);
});

test('every knob is monotone and every level stays inside the bounds', () => {
  let previous = resolveRiskPolicy(0);
  for (let level = 0; level <= 100; level += 1) {
    const policy = resolveRiskPolicy(level);
    assertPolicyWithinBounds(policy);
    assert.ok(policy.minImplied <= previous.minImplied);
    assert.ok(policy.rerankMin <= previous.rerankMin);
    assert.ok(policy.verifyMin <= previous.verifyMin);
    assert.ok(policy.rerankTopK >= previous.rerankTopK);
    assert.ok(policy.maxTickets >= previous.maxTickets);
    assert.ok(policy.propMinSampleGames <= previous.propMinSampleGames);
    previous = policy;
  }
});

test('clampRisk and the tier and ticket edges', () => {
  assert.equal(clampRisk('abc'), 50);
  assert.equal(clampRisk(''), 50);
  assert.equal(clampRisk(Number.NaN), 50);
  assert.equal(clampRisk(-5), 0);
  assert.equal(clampRisk(150), 100);
  assert.equal(clampRisk(49.6), 50);
  assert.equal(riskTier(null), 'unknown');
  assert.equal(riskTier(34), 'conservative');
  assert.equal(riskTier(35), 'balanced');
  assert.equal(riskTier(64), 'balanced');
  assert.equal(riskTier(65), 'aggressive');
  assert.deepEqual(ticketSizesFor(19), [2]);
  assert.deepEqual(ticketSizesFor(20), [2, 3]);
  assert.deepEqual(ticketSizesFor(69), [2, 3]);
  assert.deepEqual(ticketSizesFor(70), [2, 3, 4]);
});

test('G1 a tampered policy throws RiskBoundsError', () => {
  const bad = { ...LEGACY_POLICY, verifyMin: 0.5 };
  assert.throws(() => assertPolicyWithinBounds(bad), RiskBoundsError);
  assert.throws(() => assertPolicyWithinBounds({ ...LEGACY_POLICY, ticketSizes: [3] }), /ticketSizes/);
  assert.throws(() => assertPolicyWithinBounds({ ...LEGACY_POLICY, ticketSizes: [2, 3, 4] }), /ticketSizes/);
  assert.throws(() => assertPolicyWithinBounds({ ...resolveRiskPolicy(10), ticketSizes: [2, 3] }), /ticketSizes/);
  assert.throws(() => assertPolicyWithinBounds({ ...LEGACY_POLICY, policyVersion: '9' }), /policyVersion/);
});

test('G2 the anchor fingerprint matches the committed hash', () => {
  const body = JSON.stringify({
    anchors: RISK_ANCHORS,
    bounds: RISK_BOUNDS,
    ticketEdges: RISK_TICKET_EDGES,
    version: RISK_POLICY_VERSION,
  });
  const hash = createHash('sha256').update(body).digest('hex');
  const stored = readFileSync(new URL('./fixtures/risk-anchors.sha256', import.meta.url), 'utf8').trim();
  assert.equal(
    hash,
    stored,
    "The risk anchors, bounds or ticket thresholds changed. Bump RISK_POLICY_VERSION, update the AGENTS.md Risk level section and test/fixtures/risk-table.json in the same change, and get the user's approval.",
  );
});

test('the ceiling and the default stay in core/risk-env.ts', () => {
  assert.equal(riskCeiling({}), 100);
  assert.equal(riskCeiling({ PARLAY_RISK_MAX: '80' }), 80);
  assert.equal(riskCeiling({ PARLAY_RISK_MAX: ' ' }), 100);
  assert.throws(() => riskCeiling({ PARLAY_RISK_MAX: 'nope' }), RiskBoundsError);
  assert.throws(() => riskCeiling({ PARLAY_RISK_MAX: '150' }), RiskBoundsError);
  assert.equal(defaultRisk({ PARLAY_RISK_DEFAULT: '70', PARLAY_RISK_MAX: '60' }), 60);
  assert.equal(assertRiskAllowed(40, { PARLAY_RISK_MAX: '60' }), 40);
  assert.throws(() => assertRiskAllowed(70, { PARLAY_RISK_MAX: '60' }), RiskBoundsError);
  assert.throws(() => assertRiskAllowed(-1), RiskBoundsError);
  assert.throws(() => assertRiskAllowed(50.5), RiskBoundsError);
  assert.throws(() => defaultRisk({ PARLAY_RISK_DEFAULT: 'nope' }), RiskBoundsError);
});

test('formatAtGate stays on the raw side of the gate at rounding boundaries', () => {
  assert.equal(formatAtGate(0.799, 0.8), '0.799');
  assert.equal(formatAtGate(0.7995, 0.8), '0.799');
  assert.equal(formatAtGate(0.7996, 0.8), '0.7996');
  assert.equal(formatAtGate(0.5995, 0.6), '0.5995');
  assert.equal(formatAtGate(0.8, 0.8), '0.80');
  assert.equal(formatAtGate(0.804, 0.8), '0.80');
});

test('a policy passed through assertPolicyWithinBounds is the same object', () => {
  const policy: GatePolicy = resolveRiskPolicy(25);
  assert.equal(assertPolicyWithinBounds(policy), policy);
});

test('buildBoard rejects a tampered policy before pricing', async () => {
  let called = false;
  const source: BoardSource = {
    oddsKey: 'americanfootball_nfl',
    unit: 'points',
    query: 'Which NFL team is very likely to win this game?',
    threeWay: false,
    shortNames: false,
    window: async () => {
      called = true;
      return { from: '', to: '', label: 'Never read' };
    },
    getBrief: async () => {
      throw new Error('never called');
    },
    profile: null,
    propsNote: 'No props.',
  };
  await assert.rejects(
    buildBoard(source, undefined, { policy: { ...LEGACY_POLICY, verifyMin: 0.5 } }),
    RiskBoundsError,
  );
  assert.equal(called, false);
});
