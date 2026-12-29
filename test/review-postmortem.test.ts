import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Value } from '@sinclair/typebox/value';
import { resolveDataPaths } from '../core/paths.js';
import { closeReviewHandle, openReviewDb } from '../review/db.js';
import { migrate } from '../review/migrations.js';
import { buildPacket, type PacketLeg } from '../review/postmortem/packet.js';
import { acceptCritique, fakeCritique, storeCritique, templateCritique } from '../review/postmortem/providers.js';
import { upsertRun } from '../review/repo/runs.js';
import { stampIso } from '../review/time.js';
import { PostmortemCritiqueSchema } from '../shared/review-contracts.js';

const leg: PacketLeg = {
  legId: 'leg_aaaaaaaaaaaaaaaaaaaaaaaa',
  selection: 'Chiefs',
  action: 'take',
  result: 'loss',
  price: -150,
  implied: 0.6,
  fair: 0.58,
  confidence: 0.9,
  rationale: 'See https://example.com/secret and apiKey=abc plus a@b.com',
  warning: null,
};

test('the template critique is schema-valid and deterministic, and the packet is scrubbed', () => {
  const packet = buildPacket({ tags: [], legs: [leg] });
  const text = JSON.stringify(packet);
  assert.equal(/https?:/i.test(text), false);
  assert.equal(/apiKey/i.test(text), false);
  assert.equal(text.includes('@'), false);
  const first = templateCritique(packet);
  const second = templateCritique(packet);
  assert.deepEqual(first, second);
  assert.equal(Value.Check(PostmortemCritiqueSchema, first), true);
});

test('the template critique singularizes one diagnostic pattern', () => {
  const packet = buildPacket({
    tags: [
      {
        tag: 'clean_run',
        severity: 'info',
        scope: 'run',
        legIds: [leg.legId],
        parlayIds: [],
        metric: { name: 'n', value: 1, threshold: 1 },
        evidence: 'ok',
        suggestion: 'ok',
      },
    ],
    legs: [leg],
  });
  const critique = templateCritique(packet);
  assert.equal(critique.summary, '1 pattern flagged in this run.');
  assert.equal(critique.summary.includes('pattern(s)'), false);
});

test('an unknown leg id is stripped and invalid JSON is stored without throwing', () => {
  const packet = buildPacket({
    tags: [
      {
        tag: 'clean_run',
        severity: 'info',
        scope: 'run',
        legIds: [leg.legId],
        parlayIds: [],
        metric: { name: 'n', value: 1, threshold: 1 },
        evidence: 'ok',
        suggestion: 'ok',
      },
    ],
    legs: [leg],
  });
  const known = new Set([leg.legId]);
  const stripped = acceptCritique(fakeCritique(packet, 'unknown-leg'), known);
  assert.equal(stripped.invalid, false);
  assert.equal(stripped.stripped, 1);
  if (!('invalid' in stripped.critique)) {
    assert.equal(
      stripped.critique.key_misses.some((row) => row.legId === 'leg_deadbeefdeadbeefdeadbeef'),
      false,
    );
  }
  const invalid = acceptCritique(fakeCritique(packet, 'invalid'), known);
  assert.equal(invalid.invalid, true);
  const previous = process.env.PARLAY_REVIEW_DB;
  process.env.PARLAY_REVIEW_DB = ':memory:';
  const db = openReviewDb(resolveDataPaths());
  assert.ok(db);
  migrate(db);
  const now = stampIso();
  upsertRun(db, {
    run_id: 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    source_path: 'runs/last-run.json',
    source_kind: 'last-run',
    content_hash: 'h',
    schema_version: 1,
    provenance: 'structured',
    status: 'succeeded',
    started_at: now,
    saved_at: now,
    slate_day: null,
    odds_day: null,
    odds_at: null,
    mode: null,
    model: 'jev',
    provider_models: '[]',
    prompt_versions: '[]',
    odds_source: 'books',
    gates_json: '{}',
    risk_level: null,
    policy_version: null,
    weather_on: null,
    config_fingerprint: 'fp',
    sports_json: '[]',
    leg_count: 0,
    parlay_count: 0,
    input_tokens: null,
    output_tokens: null,
    raw_snapshot: null,
    grade_state: 'ungraded',
    graded_at: null,
    imported_at: now,
    updated_at: now,
  });
  assert.doesNotThrow(() => storeCritique(db, 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'fake', 'not json', known));
  const row = db.get<{ critique_json: string }>('SELECT critique_json FROM run_postmortems WHERE layer = ?', [
    'critique',
  ]);
  assert.match(row?.critique_json ?? '', /invalid/);
  closeReviewHandle(db);
  if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
  else process.env.PARLAY_REVIEW_DB = previous;
});
