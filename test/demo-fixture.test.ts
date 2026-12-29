import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { resolveDataPaths } from '../core/paths.js';
import { closeReviewHandle } from '../review/db.js';
import { importAll, openReview } from '../review/import.js';
import { STRUCTURED_ID, structuredSlateFixture } from '../scripts/demo-fixtures.js';
import { decimalToAmerican, implied, toDecimal } from '../shared/parlay-math.js';
import { LEGACY_POLICY } from '../shared/risk.js';
import { kickoffLabel } from '../shared/time.js';

test('structured demo ticket math matches its legs and every ticket leg clears the favorite floor', () => {
  const football = structuredSlateFixture.sports?.[0];
  assert.ok(football);
  const nfl = football.leagues?.find((league) => league.label === 'NFL');
  assert.ok(nfl);
  const decisions = nfl.games.decisions ?? [];
  const ticket = nfl.games.tickets?.[0];
  assert.ok(ticket);
  const byId = new Map(decisions.map((decision) => [decision.id, decision]));
  const products = ticket.legs.map((leg) => {
    const decision = leg.decisionId ? byId.get(leg.decisionId) : undefined;
    assert.ok(decision, `ticket leg ${leg.team} must point at a board decision`);
    assert.ok(leg.americanPrice != null);
    const chance = implied(leg.americanPrice);
    assert.ok(chance != null);
    assert.ok(chance >= LEGACY_POLICY.minImplied, `${leg.team} implied ${chance} below the favorite floor`);
    return {
      market: chance,
      decimal: toDecimal(leg.americanPrice) ?? 0,
    };
  });
  const marketProduct = products.reduce((product, leg) => product * leg.market, 1);
  const decimalProduct = products.reduce((product, leg) => product * leg.decimal, 1);
  assert.ok(Math.abs(ticket.marketProduct - marketProduct) < 1e-9);
  assert.ok(Math.abs(ticket.decimalProduct - decimalProduct) < 1e-9);
  assert.equal(decimalToAmerican(ticket.decimalProduct), 178);
});

test('structured demo soccer prop shares the game row kickoff', () => {
  const soccer = structuredSlateFixture.sports?.[1];
  assert.ok(soccer);
  const epl = soccer.leagues?.find((league) => league.label === 'Premier League');
  assert.ok(epl);
  const take = epl.games.decisions?.find((decision) => decision.id === 'e2e-epl-take');
  const prop = epl.props.decisions?.find((decision) => decision.id === 'e2e-epl-prop');
  assert.ok(take && prop);
  assert.equal(take.kickoff, '2026-11-23T17:30:00Z');
  assert.equal(prop.kickoff, take.kickoff);
  assert.equal(kickoffLabel(prop.kickoff), 'Mon Nov 23, 12:30 PM');
});

test('Review import derives the demo ticket combined price from its legs, not +500', async () => {
  const root = await mkdtemp(join(tmpdir(), 'parlay-demo-review-'));
  await mkdir(join(root, 'runs', 'history', STRUCTURED_ID), { recursive: true });
  await writeFile(
    join(root, 'runs', 'history', STRUCTURED_ID, 'slate.json'),
    `${JSON.stringify(structuredSlateFixture, null, 2)}\n`,
  );
  const paths = resolveDataPaths(root);
  const db = openReview(paths);
  assert.ok(db);
  try {
    const report = await importAll(paths, db);
    assert.equal(report.imported, 1);
    const parlay = db.get<{ combined_american: number; decimal_product: number }>(
      'SELECT combined_american, decimal_product FROM predicted_parlays WHERE run_id = ?',
      [STRUCTURED_ID],
    );
    assert.ok(parlay);
    assert.equal(
      parlay.combined_american,
      decimalToAmerican(structuredSlateFixture.sports?.[0]?.leagues?.[0]?.games.tickets?.[0]?.decimalProduct ?? 0),
    );
    assert.equal(parlay.combined_american, 178);
  } finally {
    closeReviewHandle(db);
    await rm(root, { recursive: true, force: true });
  }
});
