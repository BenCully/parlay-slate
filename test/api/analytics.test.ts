import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Value } from '@sinclair/typebox/value';
import { resolveDataPaths } from '../../core/paths.js';
import { refreshRun } from '../../review/analytics/facts.js';
import { openReview } from '../../review/import.js';
import { createApp } from '../../server/app.js';
import {
  AnalyticsFiltersSchema,
  AnalyticsOverviewSchema,
  AnalyticsSportSchema,
  AnalyticsTrendSchema,
} from '../../shared/analytics-contracts.js';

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
  db.run(
    `INSERT INTO leg_outcomes (leg_id, result, source, auto_result, grader_version, updated_at) VALUES ('leg_aaaaaaaaaaaaaaaaaaaaaaaa', 'win', 'auto_api', 'win', 'grade-v1', '2026-06-02T00:00:00Z')`,
  );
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
    const body = (await overview.json()) as {
      cross: { empty: boolean; label: string };
      sports: unknown[];
    };
    assert.equal(
      Value.Check(AnalyticsOverviewSchema, body),
      true,
      JSON.stringify([...Value.Errors(AnalyticsOverviewSchema, body)].slice(0, 3)).slice(0, 800),
    );
    assert.equal(body.cross.empty, true);
    assert.equal(body.cross.label, 'Cross-sport');
    const cached = await fetch(`${base}/api/v1/analytics/overview?from=2026-01-01&to=2026-12-31`, {
      headers: { ...headers, 'if-none-match': etag ?? '' },
    });
    assert.equal(cached.status, 304);
    const unknown = await fetch(`${base}/api/v1/analytics/overview?color=blue`, { headers });
    assert.equal(unknown.status, 400);
    const sport = await fetch(`${base}/api/v1/analytics/sports/curling`, { headers });
    assert.equal(sport.status, 404);
    const hockey = await fetch(`${base}/api/v1/analytics/sports/hockey?from=2026-01-01&to=2026-12-31`, { headers });
    assert.equal(hockey.status, 200, await hockey.clone().text());
    const csv = await fetch(`${base}/api/v1/analytics/export.csv?from=2026-01-01&to=2026-12-31`, {
      headers,
    });
    const sheet = await csv.text();
    assert.equal(csv.status, 200);
    assert.doesNotMatch(sheet, /https?:\/\//);
    assert.doesNotMatch(sheet, /apiKey=/);
    const gate = await fetch(`${base}/api/v1/analytics/gate-lens?from=2026-01-01&to=2026-12-31`, { headers });
    const lens = (await gate.json()) as {
      banner: string;
      recordedGates: number[];
      flipTakes: { key: string };
      actions: unknown[];
    };
    assert.equal(gate.status, 200);
    assert.equal(
      lens.banner,
      'Simulation only. No verify gates were recorded in these runs, so cutoffs below are illustrative only.',
    );
    assert.deepEqual(lens.recordedGates, []);
    assert.equal(lens.flipTakes.key, 'spread-flip');
    const filtered = await fetch(`${base}/api/v1/analytics/overview?from=2026-01-01&to=2026-12-31&risk=pre-risk`, {
      headers,
    });
    assert.equal(filtered.status, 200);
    const filteredBody = await filtered.json();
    assert.equal(Value.Check(AnalyticsOverviewSchema, filteredBody), true);
    const merged = await fetch(
      `${base}/api/v1/analytics/overview?from=2026-01-01&to=2026-12-31&risk=balanced&mergePreRisk=1`,
      { headers },
    );
    assert.equal(merged.status, 200);
    const badRisk = await fetch(`${base}/api/v1/analytics/overview?risk=unknown`, { headers });
    assert.equal(badRisk.status, 400);
    const badMerge = await fetch(`${base}/api/v1/analytics/overview?mergePreRisk=maybe`, {
      headers,
    });
    assert.equal(badMerge.status, 400);
    const filters = await fetch(`${base}/api/v1/analytics/filters?from=2026-01-01&to=2026-12-31`, {
      headers,
    });
    assert.equal(filters.status, 200);
    const filterBody = (await filters.json()) as { riskTiers: string[] };
    assert.equal(Value.Check(AnalyticsFiltersSchema, filterBody), true);
    assert.deepEqual(filterBody.riskTiers, ['pre-risk']);
  } finally {
    await app.close();
    if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
    else process.env.PARLAY_REVIEW_DB = previous;
    await rm(root, { recursive: true, force: true });
  }
});

test('analytics sport summary is sport-scoped and trend points carry a wilson ci', async () => {
  const previous = process.env.PARLAY_REVIEW_DB;
  delete process.env.PARLAY_REVIEW_DB;
  const root = await mkdtemp(join(tmpdir(), 'parlay-analytics-sport-api-'));
  await mkdir(join(root, 'runs'), { recursive: true });
  const app = await createApp({ dataRoot: root, engine: 'fake' });
  const db = openReview(resolveDataPaths(root));
  assert.ok(db);
  const runId = 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
  db.run(
    `INSERT INTO runs (
      run_id, source_path, source_kind, content_hash, provenance, status, saved_at, slate_day,
      model, config_fingerprint, sports_json, imported_at, updated_at
    ) VALUES (?, 'h', 'history', 'h', 'structured', 'succeeded', '2026-06-02T00:00:00Z', '2026-06-01', 'jev', 'fp', '[]', '2026-06-02T00:00:00Z', '2026-06-02T00:00:00Z')`,
    [runId],
  );
  const seed = (
    legId: string,
    sport: string,
    league: string,
    kickoff: string,
    result: 'win' | 'loss' | 'push',
    american: number,
  ) => {
    db.run(
      `INSERT INTO predicted_legs (
        leg_id, run_id, decision_id, board_kind, sport, league, event_id, kickoff, matchup, team, opponent,
        market, selection, action, confidence_tier, slip, rationale, eligibility, gradeable, implied_prob, american_price, confidence
      ) VALUES (?, ?, ?, 'games', ?, ?, 'e', ?, 'm', 'Home', 'Away', 'moneyline', 'Home', 'take', 'ge90', 'Take', '', '', 1, 0.62, ?, 0.91)`,
      [legId, runId, `d-${legId}`, sport, league, kickoff, american],
    );
    db.run(
      `INSERT INTO leg_outcomes (leg_id, result, source, auto_result, grader_version, updated_at) VALUES (?, ?, 'auto_api', ?, 'grade-v1', '2026-06-02T00:00:00Z')`,
      [legId, result, result],
    );
  };
  // Hockey: 13 wins and 12 losses over 25 graded legs (win on even indices), plus one push.
  for (let index = 0; index < 25; index += 1) {
    seed(
      `leg_${index.toString(16).padStart(24, 'a')}`,
      'Hockey',
      'NHL',
      `2026-06-${String(index + 1).padStart(2, '0')}T18:00:00Z`,
      index % 2 === 0 ? 'win' : 'loss',
      -150,
    );
  }
  seed(`leg_${(99).toString(16).padStart(24, 'e')}`, 'Hockey', 'NHL', '2026-06-26T18:00:00Z', 'push', -150);
  // Football: 1 win and 3 losses, so all-sports totals differ from hockey-only totals.
  (['win', 'loss', 'loss', 'loss'] as const).forEach((result, index) => {
    seed(
      `leg_${index.toString(16).padStart(24, 'f')}`,
      'Football',
      'NFL',
      `2026-06-${String(index + 1).padStart(2, '0')}T19:00:00Z`,
      result,
      -110,
    );
  });
  refreshRun(db, runId);
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  const port = address && typeof address === 'object' ? address.port : 0;
  const base = `http://127.0.0.1:${port}`;
  const headers = { host: new URL(base).host };
  type SliceLike = {
    key: string;
    label: string;
    w: number;
    l: number;
    p: number;
    v: number;
    pending: number;
    hit: number | null;
    netUnits: number;
    n: number;
  };
  try {
    const range = 'from=2026-01-01&to=2026-12-31';
    const overview = await fetch(`${base}/api/v1/analytics/overview?${range}`, { headers });
    assert.equal(overview.status, 200);
    const overviewBody = (await overview.json()) as { totals: SliceLike; sports: SliceLike[] };
    assert.equal(
      Value.Check(AnalyticsOverviewSchema, overviewBody),
      true,
      JSON.stringify([...Value.Errors(AnalyticsOverviewSchema, overviewBody)].slice(0, 3)).slice(0, 800),
    );
    const hockeyNet = 13 * (100 / 150) - 12;
    const footballNet = 100 / 110 - 3;
    assert.equal(overviewBody.totals.key, 'all');
    assert.equal(overviewBody.totals.label, 'All sports');
    assert.equal(overviewBody.totals.w, 14);
    assert.equal(overviewBody.totals.l, 15);
    assert.equal(overviewBody.totals.p, 1);
    assert.equal(overviewBody.totals.n, 29);
    assert.equal(overviewBody.totals.hit, 14 / 29);
    assert.ok(Math.abs(overviewBody.totals.netUnits - (hockeyNet + footballNet)) < 1e-9);

    const hockey = await fetch(`${base}/api/v1/analytics/sports/hockey?${range}`, { headers });
    assert.equal(hockey.status, 200);
    const hockeyBody = (await hockey.json()) as { label: string; summary: SliceLike };
    assert.equal(
      Value.Check(AnalyticsSportSchema, hockeyBody),
      true,
      JSON.stringify([...Value.Errors(AnalyticsSportSchema, hockeyBody)].slice(0, 3)).slice(0, 800),
    );
    assert.equal(hockeyBody.label, 'Hockey');
    assert.equal(hockeyBody.summary.key, 'hockey');
    assert.equal(hockeyBody.summary.label, 'Hockey');
    assert.equal(hockeyBody.summary.w, 13);
    assert.equal(hockeyBody.summary.l, 12);
    assert.equal(hockeyBody.summary.p, 1);
    assert.equal(hockeyBody.summary.n, 25);
    assert.equal(hockeyBody.summary.hit, 13 / 25);
    assert.ok(Math.abs(hockeyBody.summary.netUnits - hockeyNet) < 1e-9);
    assert.notEqual(hockeyBody.summary.w, overviewBody.totals.w);
    assert.notEqual(hockeyBody.summary.netUnits, overviewBody.totals.netUnits);
    const hockeyRow = overviewBody.sports.find((row) => row.key === 'hockey');
    assert.ok(hockeyRow);
    assert.equal(hockeyBody.summary.w, hockeyRow.w);
    assert.equal(hockeyBody.summary.l, hockeyRow.l);
    assert.ok(Math.abs(hockeyBody.summary.netUnits - hockeyRow.netUnits) < 1e-9);

    const trendResponse = await fetch(`${base}/api/v1/analytics/sports/hockey/trend?${range}`, {
      headers,
    });
    assert.equal(trendResponse.status, 200, await trendResponse.clone().text());
    const trendBody = (await trendResponse.json()) as {
      points: {
        idx: number;
        day: string;
        rollingHit: number;
        ci: [number, number] | null;
        windowN: number;
        cumUnits: number;
        warming: boolean;
      }[];
      downsampled: boolean;
    };
    assert.equal(
      Value.Check(AnalyticsTrendSchema, trendBody),
      true,
      JSON.stringify([...Value.Errors(AnalyticsTrendSchema, trendBody)].slice(0, 3)).slice(0, 800),
    );
    assert.equal(trendBody.downsampled, false);
    assert.equal(trendBody.points.length, 25);
    for (const point of trendBody.points) {
      if (point.warming) {
        assert.equal(point.ci, null, `warming idx ${point.idx} carries no ci`);
      } else {
        assert.ok(point.ci, `idx ${point.idx} carries a ci`);
        assert.ok(
          point.ci[0] >= 0 && point.ci[1] <= 1 && point.ci[0] <= point.ci[1],
          `idx ${point.idx} ci within [0, 1]`,
        );
        assert.ok(
          point.ci[0] - 1e-9 <= point.rollingHit && point.rollingHit <= point.ci[1] + 1e-9,
          `idx ${point.idx} ci covers rollingHit`,
        );
      }
    }
    const first = trendBody.points.find((point) => point.idx === 1);
    assert.ok(first);
    assert.equal(first.warming, true);
    assert.equal(first.windowN, 1);
    assert.equal(first.ci, null);
    const fullWindow = trendBody.points.find((point) => point.idx === 20);
    assert.ok(fullWindow);
    assert.equal(fullWindow.warming, false);
    assert.equal(fullWindow.windowN, 20);
    assert.ok(Math.abs(fullWindow.rollingHit - 0.5) < 1e-12);
    assert.ok(fullWindow.ci);

    const empty = await fetch(`${base}/api/v1/analytics/sports/baseball/trend?${range}`, {
      headers,
    });
    assert.equal(empty.status, 200);
    const emptyBody = (await empty.json()) as { points: unknown[]; downsampled: boolean };
    assert.equal(Value.Check(AnalyticsTrendSchema, emptyBody), true);
    assert.equal(emptyBody.points.length, 0);
  } finally {
    await app.close();
    if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
    else process.env.PARLAY_REVIEW_DB = previous;
    await rm(root, { recursive: true, force: true });
  }
});
