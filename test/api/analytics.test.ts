import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Value } from '@sinclair/typebox/value';
import { createApp } from '../../server/app.js';
import { resolveDataPaths } from '../../core/paths.js';
import { openReview } from '../../review/import.js';
import { refreshRun } from '../../review/analytics/facts.js';
import { AnalyticsFiltersSchema, AnalyticsOverviewSchema } from '../../shared/analytics-contracts.js';

test('analytics overview honors the etag and rejects a bad sport or query', async () => {
  const previous = process.env.PARLAY_REVIEW_DB;
  delete process.env.PARLAY_REVIEW_DB;
  const root = await mkdtemp(join(tmpdir(), 'parlay-analytics-api-'));
  await mkdir(join(root, 'runs'), { recursive: true });
  const app = await createApp({ dataRoot: root, engine: 'fake' });
  const db = openReview(resolveDataPaths(root));
  assert.ok(db);
  const runId = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  db.run(
    `INSERT INTO runs (
      run_id, source_path, source_kind, content_hash, provenance, status, saved_at, slate_day,
      model, config_fingerprint, sports_json, imported_at, updated_at
    ) VALUES (?, 'h', 'history', 'h', 'structured', 'succeeded', '2026-06-02T00:00:00Z', '2026-06-01', 'jev', 'fp', '[]', '2026-06-02T00:00:00Z', '2026-06-02T00:00:00Z')`,
    [runId],
  );
  db.run(
    `INSERT INTO predicted_legs (
      leg_id, run_id, decision_id, board_kind, sport, league, event_id, kickoff, matchup, team, opponent,
      market, selection, action, confidence_tier, slip, rationale, eligibility, gradeable, implied_prob, american_price, confidence
    ) VALUES ('leg_aaaaaaaaaaaaaaaaaaaaaaaa', ?, 'd', 'games', 'Hockey', 'NHL', 'e', '2026-06-01T18:00:00Z', 'm', 'Home', 'Away', 'moneyline', 'Home', 'take', 'ge90', 'Take', '', '', 1, 0.62, -150, 0.91)`,
    [runId],
  );
  db.run(`INSERT INTO leg_outcomes (leg_id, result, source, auto_result, grader_version, updated_at) VALUES ('leg_aaaaaaaaaaaaaaaaaaaaaaaa', 'win', 'auto_api', 'win', 'grade-v1', '2026-06-02T00:00:00Z')`);
  refreshRun(db, runId);
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  const port = address && typeof address === 'object' ? address.port : 0;
  const base = `http://127.0.0.1:${port}`;
  const headers = { host: new URL(base).host };
  try {
    const overview = await fetch(`${base}/api/v1/analytics/overview?from=2026-01-01&to=2026-12-31`, { headers });
    assert.equal(overview.status, 200);
    assert.match(overview.headers.get('cache-control') ?? '', /private, max-age=0, must-revalidate/);
    const etag = overview.headers.get('etag');
    assert.ok(etag);
    const body = await overview.json() as {
      cross: { empty: boolean; label: string };
      sports: unknown[];
    };
    assert.equal(Value.Check(AnalyticsOverviewSchema, body), true, JSON.stringify([...Value.Errors(AnalyticsOverviewSchema, body)].slice(0, 3)).slice(0, 800));
    assert.equal(body.cross.empty, true);
    assert.equal(body.cross.label, 'Cross-sport');
    const cached = await fetch(`${base}/api/v1/analytics/overview?from=2026-01-01&to=2026-12-31`, { headers: { ...headers, 'if-none-match': etag ?? '' } });
    assert.equal(cached.status, 304);
    const unknown = await fetch(`${base}/api/v1/analytics/overview?color=blue`, { headers });
    assert.equal(unknown.status, 400);
    const sport = await fetch(`${base}/api/v1/analytics/sports/curling`, { headers });
    assert.equal(sport.status, 404);
    const hockey = await fetch(`${base}/api/v1/analytics/sports/hockey?from=2026-01-01&to=2026-12-31`, { headers });
    assert.equal(hockey.status, 200, await hockey.clone().text());
    const csv = await fetch(`${base}/api/v1/analytics/export.csv?from=2026-01-01&to=2026-12-31`, { headers });
    const sheet = await csv.text();
    assert.equal(csv.status, 200);
    assert.doesNotMatch(sheet, /https?:\/\//);
    assert.doesNotMatch(sheet, /apiKey=/);
    const gate = await fetch(`${base}/api/v1/analytics/gate-lens?from=2026-01-01&to=2026-12-31`, { headers });
    const lens = await gate.json() as { banner: string; flipTakes: { key: string }; actions: unknown[] };
    assert.equal(gate.status, 200);
    assert.equal(lens.banner, 'Simulation only. No verify gates recorded in these runs.');
    assert.equal(lens.flipTakes.key, 'spread-flip');
    const filtered = await fetch(`${base}/api/v1/analytics/overview?from=2026-01-01&to=2026-12-31&risk=pre-risk`, { headers });
    assert.equal(filtered.status, 200);
    const filteredBody = await filtered.json();
    assert.equal(Value.Check(AnalyticsOverviewSchema, filteredBody), true);
    const merged = await fetch(`${base}/api/v1/analytics/overview?from=2026-01-01&to=2026-12-31&risk=balanced&mergePreRisk=1`, { headers });
    assert.equal(merged.status, 200);
    const badRisk = await fetch(`${base}/api/v1/analytics/overview?risk=unknown`, { headers });
    assert.equal(badRisk.status, 400);
    const badMerge = await fetch(`${base}/api/v1/analytics/overview?mergePreRisk=maybe`, { headers });
    assert.equal(badMerge.status, 400);
    const filters = await fetch(`${base}/api/v1/analytics/filters?from=2026-01-01&to=2026-12-31`, { headers });
    assert.equal(filters.status, 200);
    const filterBody = await filters.json() as { riskTiers: string[] };
    assert.equal(Value.Check(AnalyticsFiltersSchema, filterBody), true);
    assert.deepEqual(filterBody.riskTiers, ['pre-risk']);
  } finally {
    await app.close();
    if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
    else process.env.PARLAY_REVIEW_DB = previous;
    await rm(root, { recursive: true, force: true });
  }
});
