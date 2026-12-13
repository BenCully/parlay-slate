import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveDataPaths } from '../core/paths.js';
import { refreshParlayFacts, refreshRun, rebuildAll } from '../review/analytics/facts.js';
import { closeReviewHandle, openReviewDb } from '../review/db.js';
import { migrate } from '../review/migrations.js';
import { confidenceTier, downsampleLttb, oddsBucket, wilsonInterval } from '../review/metrics.js';
import { breakdownBy, headline, parlayMatrix, sportMatrix, trend } from '../review/repo/analytics.js';
import type { ReviewDb } from '../review/db.js';

const FILTER = {
  from: '2026-01-01',
  to: '2026-12-31',
  model: null,
  prompt: null,
  markets: ['moneyline', 'spread', 'total', 'prop'],
  actions: ['take'],
  league: null,
  minSample: 15,
};

function db() {
  const previous = process.env.PARLAY_REVIEW_DB;
  process.env.PARLAY_REVIEW_DB = ':memory:';
  const handle = openReviewDb(resolveDataPaths());
  assert.ok(handle);
  migrate(handle);
  return {
    handle,
    restore() {
      closeReviewHandle(handle);
      if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
      else process.env.PARLAY_REVIEW_DB = previous;
    },
  };
}

function run(handle: ReviewDb, id: string, model = 'jev') {
  handle.run(
    `INSERT INTO runs (
      run_id, source_path, source_kind, content_hash, provenance, status, saved_at, slate_day,
      model, config_fingerprint, sports_json, imported_at, updated_at
    ) VALUES (?, 'history/x', 'history', ?, 'structured', 'succeeded', '2026-06-02T00:00:00Z', '2026-06-01', ?, 'fp', '[]', '2026-06-02T00:00:00Z', '2026-06-02T00:00:00Z')`,
    [id, id, model],
  );
}

function leg(handle: ReviewDb, input: {
  id: string;
  runId: string;
  sport?: string;
  league?: string;
  market?: string;
  action?: string;
  confidence?: number | null;
  implied?: number | null;
  fair?: number | null;
  modelProb?: number | null;
  american?: number | null;
  result?: string | null;
  kickoff?: string;
  decision?: string;
}) {
  handle.run(
    `INSERT INTO predicted_legs (
      leg_id, run_id, decision_id, board_kind, sport, league, event_id, kickoff, matchup, team, opponent,
      market, selection, action, confidence_tier, slip, rationale, eligibility, gradeable,
      american_price, implied_prob, fair_prob, model_prob, confidence
    ) VALUES (?, ?, ?, 'games', ?, ?, 'e', ?, 'm', 'Home', 'Away', ?, 'Home', ?, 'ge90', 'Take', '', '', 1, ?, ?, ?, ?, ?)`,
    [
      input.id, input.runId, input.decision ?? input.id, input.sport ?? 'Football', input.league ?? 'NFL',
      input.kickoff ?? '2026-06-01T18:00:00Z', input.market ?? 'moneyline', input.action ?? 'take',
      input.american ?? -110, input.implied ?? 0.6, input.fair ?? null, input.modelProb ?? null, input.confidence ?? 0.9,
    ],
  );
  if (input.result) {
    handle.run(
      `INSERT INTO leg_outcomes (
        leg_id, result, source, auto_result, grader_version, updated_at, settled_at
      ) VALUES (?, ?, 'auto_api', ?, 'grade-v1', '2026-06-02T00:00:00Z', '2026-06-02T00:00:00Z')`,
      [input.id, input.result, input.result],
    );
  }
}

test('confidence tiers and odds buckets use the closed edges', () => {
  assert.equal(confidenceTier(0.7999), 'lt80');
  assert.equal(confidenceTier(0.8), '80to85');
  assert.equal(confidenceTier(0.85), '85to90');
  assert.equal(confidenceTier(0.9), 'ge90');
  assert.equal(confidenceTier(null), 'none');
  assert.equal(oddsBucket(0.75), 'heavy_fav');
  assert.equal(oddsBucket(0.749), 'fav');
  assert.equal(oddsBucket(0.55), 'fav');
  assert.equal(oddsBucket(0.549), 'even');
  assert.equal(oddsBucket(0.45), 'even');
  assert.equal(oddsBucket(0.449), 'dog');
  assert.equal(oddsBucket(null), 'unpriced');
});

test('hit ratio keeps pushes, voids, and pending out of the denominator', () => {
  const opened = db();
  try {
    run(opened.handle, 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    const results = ['win', 'win', 'loss', 'push', 'void', null];
    results.forEach((result, index) => {
      leg(opened.handle, {
        id: `leg_${index.toString(16).padStart(24, 'a')}`,
        runId: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        result,
        implied: 0.6,
        fair: 0.55,
        american: index === 0 ? 100 : -200,
        modelProb: index === 0 ? 1 : 0,
        confidence: 0.9,
        decision: `d-${index}`,
      });
    });
    refreshRun(opened.handle, 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    const summary = headline(opened.handle, FILTER);
    assert.equal(summary.w, 2);
    assert.equal(summary.l, 1);
    assert.equal(summary.p, 1);
    assert.equal(summary.v, 1);
    assert.equal(summary.pending, 1);
    assert.equal(summary.hit, 2 / 3);
    const wilson = wilsonInterval(2, 3);
    assert.ok(wilson);
    const p = 2 / 3;
    const z = 1.96;
    const z2 = z * z;
    const center = p + z2 / (2 * 3);
    const margin = z * Math.sqrt((p * (1 - p)) / 3 + z2 / (4 * 9));
    const denom = 1 + z2 / 3;
    assert.ok(Math.abs(summary.ci![0] - (center - margin) / denom) < 1e-9);
    assert.ok(Math.abs(summary.ci![1] - (center + margin) / denom) < 1e-9);
    assert.equal(summary.expectedKind, 'fair');
    assert.ok(Math.abs((summary.expected ?? 0) - 0.55) < 1e-9);
    assert.ok(Math.abs((summary.delta ?? 0) - (2 / 3 - 0.55)) < 1e-9);
    const winProfit = 1;
    const lossProfit = -1;
    const otherWin = 100 / 200;
    assert.ok(Math.abs(summary.netUnits - (winProfit + otherWin + lossProfit)) < 1e-9);
    assert.ok(Math.abs((summary.roi ?? 0) - summary.netUnits / 3) < 1e-9);
    const brier = ((1 - 1) ** 2 + (0 - 1) ** 2 + (0 - 0) ** 2) / 3;
    assert.ok(Math.abs((summary.brierModel ?? 0) - brier) < 1e-9);
    assert.equal(summary.lowSample, true);
    const priced = breakdownBy(opened.handle, { ...FILTER, minSample: 5 }, 'odds_bucket');
    assert.equal(priced[0]?.key, 'fav');
  } finally {
    opened.restore();
  }
});

test('single-league tickets stay out of the cross-sport bucket', () => {
  const opened = db();
  try {
    run(opened.handle, 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
    leg(opened.handle, { id: 'leg_bbbbbbbbbbbbbbbbbbbbbbbb', runId: 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', result: 'win', decision: 'a' });
    leg(opened.handle, { id: 'leg_ccccccccccccccdddddddddd', runId: 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', sport: 'Hockey', league: 'NHL', result: 'loss', decision: 'b' });
    opened.handle.run(
      `INSERT INTO predicted_parlays (
        parlay_id, run_id, sport, league, ticket_id, rank, leg_count, market_product, decimal_product, combined_american, strategy_tag, comment, assumptions_json
      ) VALUES ('par_aaaaaaaaaaaaaaaaaaaaaaaa', 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'Football', 'NFL', 't1', 1, 2, 0.4, 2, 100, 'top', '', '[]')`,
    );
    opened.handle.run(
      `INSERT INTO parlay_legs (parlay_id, position, leg_id, team) VALUES
        ('par_aaaaaaaaaaaaaaaaaaaaaaaa', 1, 'leg_bbbbbbbbbbbbbbbbbbbbbbbb', 'Home'),
        ('par_aaaaaaaaaaaaaaaaaaaaaaaa', 2, 'leg_ccccccccccccccdddddddddd', 'Home')`,
    );
    opened.handle.run(
      `INSERT INTO predicted_parlays (
        parlay_id, run_id, sport, league, ticket_id, rank, leg_count, market_product, decimal_product, combined_american, strategy_tag, comment, assumptions_json
      ) VALUES ('par_bbbbbbbbbbbbbbbbbbbbbbbb', 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'Football', 'NFL', 't2', 2, 1, 0.6, 1.5, -200, 'top', '', '[]')`,
    );
    opened.handle.run(`INSERT INTO parlay_legs (parlay_id, position, leg_id, team) VALUES ('par_bbbbbbbbbbbbbbbbbbbbbbbb', 1, 'leg_bbbbbbbbbbbbbbbbbbbbbbbb', 'Home')`);
    refreshParlayFacts(opened.handle, ['par_aaaaaaaaaaaaaaaaaaaaaaaa', 'par_bbbbbbbbbbbbbbbbbbbbbbbb']);
    const rows = parlayMatrix(opened.handle, FILTER);
    assert.equal(rows.find((row) => row.scope === 'cross')?.empty, false);
    assert.equal(rows.find((row) => row.scope === 'single:football')?.sportId, 'football');
    const only = sportMatrix(opened.handle, FILTER, 'sport');
    assert.equal(only.sports.length, 6);
    assert.equal(only.sports.find((sport) => sport.key === 'baseball')?.n, 0);
  } finally {
    opened.restore();
  }
});

test('the rolling window counts twenty graded legs and ignores a push', () => {
  const opened = db();
  try {
    run(opened.handle, 'run_cccccccccccccccccccccccccccccccc');
    for (let index = 0; index < 25; index += 1) {
      leg(opened.handle, {
        id: `leg_${index.toString(16).padStart(24, 'c')}`,
        runId: 'run_cccccccccccccccccccccccccccccccc',
        result: 'win',
        decision: `w-${index}`,
        kickoff: `2026-06-${String(index + 1).padStart(2, '0')}T18:00:00Z`,
      });
    }
    leg(opened.handle, {
      id: 'leg_dddddddddddddddddddddddd',
      runId: 'run_cccccccccccccccccccccccccccccccc',
      result: 'push',
      decision: 'push',
      kickoff: '2026-06-10T18:00:00Z',
    });
    refreshRun(opened.handle, 'run_cccccccccccccccccccccccccccccccc');
    const series = trend(opened.handle, { ...FILTER, actions: ['take'] }, 'football');
    const full = series.points;
    assert.equal(full.find((point) => point.idx === 1)?.windowN, 1);
    assert.equal(full.find((point) => point.idx === 20)?.windowN, 20);
    assert.equal(full.find((point) => point.idx === 21)?.windowN, 20);
    assert.equal(full.find((point) => point.idx === 1)?.warming, true);
    assert.equal(full.find((point) => point.idx === 20)?.warming, false);
    assert.equal(series.total, 25);
    const many = Array.from({ length: 300 }, (_, index) => ({ x: index, y: index % 5 }));
    const sampled = downsampleLttb(many, 240, (point) => point.x, (point) => point.y);
    assert.equal(sampled.length, 240);
    assert.equal(sampled[0]?.x, 0);
    assert.equal(sampled.at(-1)?.x, 299);
    rebuildAll(opened.handle);
    const again = headline(opened.handle, FILTER);
    assert.equal(again.w, 25);
  } finally {
    opened.restore();
  }
});
