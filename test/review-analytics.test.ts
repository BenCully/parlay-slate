import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveDataPaths } from '../core/paths.js';
import { rebuildAll, refreshParlayFacts, refreshRun } from '../review/analytics/facts.js';
import type { ReviewDb } from '../review/db.js';
import { closeReviewHandle, openReviewDb } from '../review/db.js';
import { confidenceTier, downsampleLttb, oddsBucket, wilsonInterval } from '../review/metrics.js';
import { migrate } from '../review/migrations.js';
import {
  breakdownBy,
  cutoffRecord,
  exportFactCsv,
  filterCatalog,
  flipRecord,
  gateBanner,
  headline,
  parlayMatrix,
  recordedGates,
  sparklines,
  sportMatrix,
  trend,
} from '../review/repo/analytics.js';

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

function run(
  handle: ReviewDb,
  id: string,
  model = 'jev',
  options: {
    riskLevel?: number | null;
    policyVersion?: string | null;
    gatesJson?: string | null;
    weatherOn?: number | null;
  } = {},
) {
  handle.run(
    `INSERT INTO runs (
      run_id, source_path, source_kind, content_hash, provenance, status, saved_at, slate_day,
      model, gates_json, risk_level, policy_version, config_fingerprint, sports_json, imported_at, updated_at,
      weather_on
    ) VALUES (?, 'history/x', 'history', ?, 'structured', 'succeeded', '2026-06-02T00:00:00Z', '2026-06-01', ?, ?, ?, ?, 'fp', '[]', '2026-06-02T00:00:00Z', '2026-06-02T00:00:00Z', ?)`,
    [
      id,
      id,
      model,
      options.gatesJson ?? null,
      options.riskLevel ?? null,
      options.policyVersion ?? null,
      options.weatherOn ?? null,
    ],
  );
}

function leg(
  handle: ReviewDb,
  input: {
    id: string;
    runId: string;
    sport?: string;
    league?: string;
    market?: string;
    action?: string;
    confidence?: number | null;
    implied?: number | null;
    fair?: number | null;
    fairMethod?: string | null;
    modelProb?: number | null;
    american?: number | null;
    result?: string | null;
    kickoff?: string;
    decision?: string;
    derivedFrom?: string | null;
    favoriteMin?: number | null;
    verifyMin?: number | null;
    book?: string | null;
    clvPct?: number | null;
    contextOn?: number | null;
    backToBack?: number | null;
  },
) {
  handle.run(
    `INSERT INTO predicted_legs (
      leg_id, run_id, decision_id, board_kind, sport, league, event_id, kickoff, matchup, team, opponent,
      market, selection, action, confidence_tier, slip, rationale, eligibility, gradeable,
      american_price, implied_prob, fair_prob, fair_method, model_prob, confidence, derived_from, favorite_min, verify_min,
      book, clv_pct, context_on, back_to_back
    ) VALUES (?, ?, ?, 'games', ?, ?, 'e', ?, 'm', 'Home', 'Away', ?, 'Home', ?, 'ge90', 'Take', '', '', 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.id,
      input.runId,
      input.decision ?? input.id,
      input.sport ?? 'Football',
      input.league ?? 'NFL',
      input.kickoff ?? '2026-06-01T18:00:00Z',
      input.market ?? 'moneyline',
      input.action ?? 'take',
      input.american ?? -110,
      input.implied ?? 0.6,
      input.fair ?? null,
      input.fairMethod ?? null,
      input.modelProb ?? null,
      input.confidence ?? 0.9,
      input.derivedFrom ?? null,
      input.favoriteMin ?? null,
      input.verifyMin ?? null,
      input.book ?? null,
      input.clvPct ?? null,
      input.contextOn ?? null,
      input.backToBack ?? null,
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
    leg(opened.handle, {
      id: 'leg_bbbbbbbbbbbbbbbbbbbbbbbb',
      runId: 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      result: 'win',
      decision: 'a',
    });
    leg(opened.handle, {
      id: 'leg_ccccccccccccccdddddddddd',
      runId: 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      sport: 'Hockey',
      league: 'NHL',
      result: 'loss',
      decision: 'b',
    });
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
    opened.handle.run(
      `INSERT INTO parlay_legs (parlay_id, position, leg_id, team) VALUES ('par_bbbbbbbbbbbbbbbbbbbbbbbb', 1, 'leg_bbbbbbbbbbbbbbbbbbbbbbbb', 'Home')`,
    );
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
    const sampled = downsampleLttb(
      many,
      240,
      (point) => point.x,
      (point) => point.y,
    );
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

test('risk tiers keep pre-risk apart from Balanced unless merged, and split counts by tier', () => {
  const opened = db();
  try {
    const gates = (verifyMin: number) =>
      JSON.stringify({
        favoriteMin: 0.6,
        rerankMin: 0.6,
        topK: 8,
        verifyMin,
        ticketSizes: [2, 3],
        maxTickets: 10,
        propMinSampleGames: 3,
      });
    const runs: Array<{
      id: string;
      risk: number | null;
      policy: string | null;
      verify: number;
      win: boolean;
    }> = [
      {
        id: 'run_c0000000000000000000000000000001',
        risk: 25,
        policy: '1',
        verify: 0.85,
        win: true,
      },
      {
        id: 'run_c0000000000000000000000000000002',
        risk: 50,
        policy: '1',
        verify: 0.8,
        win: false,
      },
      {
        id: 'run_c0000000000000000000000000000003',
        risk: 75,
        policy: '1',
        verify: 0.75,
        win: true,
      },
      {
        id: 'run_c0000000000000000000000000000004',
        risk: null,
        policy: null,
        verify: 0.8,
        win: false,
      },
    ];
    runs.forEach((item, index) => {
      run(opened.handle, item.id, 'jev', {
        riskLevel: item.risk,
        policyVersion: item.policy,
        gatesJson: gates(item.verify),
      });
      leg(opened.handle, {
        id: `leg_${index.toString(16).padStart(24, 'c')}`,
        runId: item.id,
        result: item.win ? 'win' : 'loss',
        decision: `risk-${index}`,
        implied: 0.62,
        confidence: 0.9,
      });
      refreshRun(opened.handle, item.id);
    });
    const base = { ...FILTER, actions: ['take'] };
    const balanced = headline(opened.handle, { ...base, risk: 'balanced' });
    assert.equal(balanced.w, 0);
    assert.equal(balanced.l, 1);
    assert.equal(balanced.n, 1);
    const merged = headline(opened.handle, { ...base, risk: 'balanced', mergePreRisk: true });
    assert.equal(merged.w, 0);
    assert.equal(merged.l, 2);
    assert.equal(merged.n, 2);
    const preRisk = headline(opened.handle, { ...base, risk: 'pre-risk' });
    assert.equal(preRisk.w, 0);
    assert.equal(preRisk.l, 1);
    assert.equal(preRisk.n, 1);
    const conservative = headline(opened.handle, { ...base, risk: 'conservative' });
    assert.equal(conservative.w, 1);
    assert.equal(conservative.l, 0);
    const aggressive = headline(opened.handle, { ...base, risk: 'aggressive' });
    assert.equal(aggressive.w, 1);
    assert.equal(aggressive.l, 0);
    const tiers = breakdownBy(opened.handle, base, 'risk_tier');
    assert.deepEqual(
      new Map(tiers.map((row) => [row.key, row.n])),
      new Map([
        ['conservative', 1],
        ['balanced', 1],
        ['aggressive', 1],
        ['pre-risk', 1],
      ]),
    );
    const catalog = filterCatalog(opened.handle);
    assert.deepEqual(catalog.riskTiers, ['pre-risk', 'conservative', 'balanced', 'aggressive']);
  } finally {
    opened.restore();
  }
});

test('cutoff lens reads each run saved verify gate, and banner follows the data', () => {
  const opened = db();
  try {
    const gates = (verifyMin: number) =>
      JSON.stringify({
        favoriteMin: 0.6,
        rerankMin: 0.6,
        topK: 8,
        verifyMin,
        ticketSizes: [2, 3],
        maxTickets: 10,
        propMinSampleGames: 3,
      });
    const r25 = 'run_d0000000000000000000000000000001';
    const r50 = 'run_d0000000000000000000000000000002';
    run(opened.handle, r25, 'jev', { riskLevel: 25, policyVersion: '1', gatesJson: gates(0.85) });
    run(opened.handle, r50, 'jev', { riskLevel: 50, policyVersion: '1', gatesJson: gates(0.8) });
    leg(opened.handle, {
      id: 'leg_d100000000000000000000000',
      runId: r25,
      action: 'take',
      confidence: 0.86,
      result: 'win',
      decision: 'r25-take',
    });
    leg(opened.handle, {
      id: 'leg_d200000000000000000000000',
      runId: r25,
      action: 'lean',
      confidence: 0.82,
      result: 'loss',
      decision: 'r25-lean',
    });
    leg(opened.handle, {
      id: 'leg_d300000000000000000000000',
      runId: r50,
      action: 'take',
      confidence: 0.85,
      result: 'win',
      decision: 'r50-take',
    });
    leg(opened.handle, {
      id: 'leg_d400000000000000000000000',
      runId: r50,
      action: 'lean',
      confidence: 0.75,
      result: 'loss',
      decision: 'r50-lean',
    });
    refreshRun(opened.handle, r25);
    refreshRun(opened.handle, r50);
    const wide = { ...FILTER, actions: ['take', 'lean', 'pass', 'dropped'] };
    const at80Conservative = cutoffRecord(opened.handle, { ...wide, risk: 'conservative' }, 0.8);
    assert.equal(at80Conservative.w, 1);
    assert.equal(at80Conservative.l, 1);
    assert.equal(at80Conservative.n, 2);
    const at90Conservative = cutoffRecord(opened.handle, { ...wide, risk: 'conservative' }, 0.9);
    assert.equal(at90Conservative.n, 0);
    const at80Balanced = cutoffRecord(opened.handle, { ...wide, risk: 'balanced' }, 0.8);
    assert.equal(at80Balanced.w, 1);
    assert.equal(at80Balanced.l, 0);
    assert.equal(at80Balanced.n, 1);
    const at75Balanced = cutoffRecord(opened.handle, { ...wide, risk: 'balanced' }, 0.75);
    assert.equal(at75Balanced.w, 1);
    assert.equal(at75Balanced.l, 1);
    assert.equal(at75Balanced.n, 2);
    const banner = gateBanner(opened.handle, wide);
    assert.deepEqual(recordedGates(opened.handle, wide), [0.8, 0.85]);
    assert.match(
      banner,
      /These runs recorded verify gates of 0\.80, 0\.85\. Each cutoff below re-scores the same picks against that run's own recorded gate/,
    );
    assert.equal(banner.includes('0.80 gate is unchanged'), false);
    assert.match(
      gateBanner(opened.handle, { ...wide, risk: 'balanced' }),
      /These runs recorded a verify gate of 0\.80\. Each cutoff below re-scores/,
    );
    assert.equal(
      gateBanner(opened.handle, { ...wide, from: '2030-01-01', to: '2030-12-31' }),
      'Simulation only. No verify gates were recorded in these runs, so cutoffs below are illustrative only.',
    );
  } finally {
    opened.restore();
  }
});

test('gate banner lists every recorded gate when more than three runs gates are present', () => {
  const opened = db();
  try {
    const gates = (verifyMin: number) =>
      JSON.stringify({
        favoriteMin: 0.6,
        rerankMin: 0.6,
        topK: 8,
        verifyMin,
        ticketSizes: [2, 3],
        maxTickets: 10,
        propMinSampleGames: 3,
      });
    const seeds: Array<[string, number, number]> = [
      ['run_f0000000000000000000000000000001', 0, 0.9],
      ['run_f0000000000000000000000000000002', 25, 0.85],
      ['run_f0000000000000000000000000000003', 50, 0.8],
      ['run_f0000000000000000000000000000004', 75, 0.75],
    ];
    for (const [runId, riskLevel, verifyMin] of seeds) {
      run(opened.handle, runId, 'jev', { riskLevel, policyVersion: '1', gatesJson: gates(verifyMin) });
      leg(opened.handle, {
        id: `leg_${runId.slice(4)}a`,
        runId,
        action: 'take',
        confidence: 0.9,
        result: 'win',
        decision: `${runId}-take`,
      });
      refreshRun(opened.handle, runId);
    }
    const wide = { ...FILTER, actions: ['take', 'lean', 'pass', 'dropped'] };
    assert.deepEqual(recordedGates(opened.handle, wide), [0.75, 0.8, 0.85, 0.9]);
    assert.match(
      gateBanner(opened.handle, wide),
      /These runs recorded verify gates of 0\.75, 0\.80, 0\.85, 0\.90\. Each cutoff below re-scores/,
    );
  } finally {
    opened.restore();
  }
});

test('recorded gates dedupe repeated and non-hundredth legacy values to hundredths', () => {
  const opened = db();
  try {
    const gates = (verifyMin: number) =>
      JSON.stringify({
        favoriteMin: 0.6,
        rerankMin: 0.6,
        topK: 8,
        verifyMin,
        ticketSizes: [2, 3],
        maxTickets: 10,
        propMinSampleGames: 3,
      });
    const seeds: Array<[string, number]> = [
      ['run_g0000000000000000000000000000001', 0.8],
      ['run_g0000000000000000000000000000002', 0.8],
      ['run_g0000000000000000000000000000003', 0.804],
      ['run_g0000000000000000000000000000004', 0.85],
    ];
    for (const [runId, verifyMin] of seeds) {
      run(opened.handle, runId, 'jev', { riskLevel: 50, policyVersion: '1', gatesJson: gates(verifyMin) });
      leg(opened.handle, {
        id: `leg_${runId.slice(4)}a`,
        runId,
        action: 'take',
        confidence: 0.9,
        result: 'win',
        decision: `${runId}-take`,
      });
      refreshRun(opened.handle, runId);
    }
    const wide = { ...FILTER, actions: ['take', 'lean', 'pass', 'dropped'] };
    assert.deepEqual(recordedGates(opened.handle, wide), [0.8, 0.85]);
    const banner = gateBanner(opened.handle, wide);
    assert.match(banner, /These runs recorded verify gates of 0\.80, 0\.85\. Each cutoff below re-scores/);
    assert.equal(banner.includes('0.80, 0.80'), false);
  } finally {
    opened.restore();
  }
});

test('sparklines use the ordinary scope, exclude derived flips, and singularize one week', () => {
  const opened = db();
  try {
    const runId = 'run_jjjjjjjjjjjjjjjjjjjjjjjjjjjjjjjj';
    run(opened.handle, runId);
    leg(opened.handle, {
      id: 'leg_j100000000000000000000000',
      runId,
      result: 'loss',
      decision: 'ordinary-loss',
      kickoff: '2026-06-01T18:00:00Z',
      implied: 0.6,
    });
    leg(opened.handle, {
      id: 'leg_j200000000000000000000000',
      runId,
      result: 'win',
      decision: 'flip-win',
      kickoff: '2026-06-01T18:00:00Z',
      implied: 0.6,
      derivedFrom: 'spread-flip',
    });
    refreshRun(opened.handle, runId);
    const filter = { ...FILTER, from: '2026-06-01', to: '2026-06-01', actions: ['take'], markets: ['moneyline'] };
    const football = sparklines(opened.handle, filter).find((row) => row.sportId === 'football');
    assert.ok(football);
    assert.equal(football.net, -1);
    assert.equal(football.summary, 'Units trend: down 1.0 over 1 week');
  } finally {
    opened.restore();
  }
});

test('the CSV export carries derived flips with their derived_from label', () => {
  const opened = db();
  try {
    const runId = 'run_kkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkk';
    run(opened.handle, runId);
    leg(opened.handle, {
      id: 'leg_k100000000000000000000000',
      runId,
      result: 'win',
      decision: 'ordinary-win',
      kickoff: '2026-06-01T18:00:00Z',
      implied: 0.6,
    });
    leg(opened.handle, {
      id: 'leg_k200000000000000000000000',
      runId,
      result: 'win',
      decision: 'flip-win',
      kickoff: '2026-06-01T18:00:00Z',
      implied: 0.6,
      derivedFrom: 'spread-flip',
    });
    refreshRun(opened.handle, runId);
    const csv = exportFactCsv(opened.handle, {
      ...FILTER,
      from: '2026-06-01',
      to: '2026-06-01',
      actions: ['take'],
      markets: ['moneyline'],
    });
    assert.match(csv, /derived_from/);
    assert.match(csv, /spread-flip/);
    assert.equal(csv.trim().split('\n').length, 3);
  } finally {
    opened.restore();
  }
});

test('a raw-onesided price is labelled vig-included, not fair', () => {
  const opened = db();
  try {
    const runId = 'run_llllllllllllllllllllllllllllllll';
    run(opened.handle, runId);
    leg(opened.handle, {
      id: 'leg_l100000000000000000000000',
      runId,
      result: 'win',
      decision: 'raw-win',
      implied: 0.6,
      fair: 0.6,
      fairMethod: 'raw-onesided',
    });
    refreshRun(opened.handle, runId);
    const fact = opened.handle.get<{ market_prob_kind: string }>(
      'SELECT market_prob_kind FROM analytics_leg_facts WHERE leg_id = ?',
      ['leg_l100000000000000000000000'],
    );
    assert.equal(fact?.market_prob_kind, 'vig-included');
    const summary = headline(opened.handle, FILTER);
    assert.equal(summary.expectedKind, 'vig-included');
  } finally {
    opened.restore();
  }
});

test('spread flips stay out of ordinary Take counts and appear in their own slice', () => {
  const opened = db();
  try {
    const runId = 'run_e0000000000000000000000000000001';
    run(opened.handle, runId, 'jev', {
      riskLevel: 50,
      policyVersion: '1',
      gatesJson: JSON.stringify({
        favoriteMin: 0.6,
        rerankMin: 0.6,
        topK: 8,
        verifyMin: 0.8,
        ticketSizes: [2, 3],
        maxTickets: 10,
        propMinSampleGames: 3,
      }),
    });
    leg(opened.handle, {
      id: 'leg_e100000000000000000000000',
      runId,
      action: 'take',
      confidence: 0.85,
      result: 'win',
      decision: 'ordinary-take',
    });
    leg(opened.handle, {
      id: 'leg_e200000000000000000000000',
      runId,
      action: 'take',
      confidence: 0.85,
      result: 'win',
      decision: 'flip-take',
      derivedFrom: 'spread-flip',
    });
    refreshRun(opened.handle, runId);
    const ordinary = headline(opened.handle, FILTER);
    assert.equal(ordinary.w, 1);
    assert.equal(ordinary.n, 1);
    const flip = flipRecord(opened.handle, FILTER);
    assert.equal(flip.w, 1);
    assert.equal(flip.n, 1);
    assert.equal(flip.key, 'spread-flip');
    const actions = breakdownBy(opened.handle, { ...FILTER, actions: ['take'] }, 'action');
    assert.equal(actions.find((row) => row.key === 'take')?.n, 1);
    const cutoff = cutoffRecord(opened.handle, { ...FILTER, actions: ['take'] }, 0.8);
    assert.equal(cutoff.n, 1);
  } finally {
    opened.restore();
  }
});

test('book, CLV sign, weather, context, and back-to-back breakdowns return rows', () => {
  const opened = db();
  try {
    const on = 'run_b1000000000000000000000000000001';
    const off = 'run_b2000000000000000000000000000002';
    const missing = 'run_b3000000000000000000000000000003';
    run(opened.handle, on, 'jev', { weatherOn: 1 });
    run(opened.handle, off, 'jev', { weatherOn: 0 });
    run(opened.handle, missing);
    const add = (
      index: number,
      runId: string,
      extra: { book?: string | null; clvPct?: number | null; contextOn?: number | null; backToBack?: number | null },
    ) => {
      leg(opened.handle, {
        id: `leg_${index.toString(16).padStart(24, 'b')}`,
        runId,
        result: 'win',
        decision: `ctx-${index}`,
        implied: 0.6,
        ...extra,
      });
    };
    for (let index = 0; index < 4; index += 1) {
      add(index, on, { book: 'FanDuel', clvPct: 1.2, contextOn: 1, backToBack: 1 });
    }
    for (let index = 4; index < 9; index += 1) {
      add(index, on, { book: 'DraftKings', clvPct: -0.4, contextOn: 0, backToBack: 0 });
    }
    add(9, off, { clvPct: 0 });
    add(10, missing, { book: 'Caesars', contextOn: 1, backToBack: 1 });
    for (const runId of [on, off, missing]) refreshRun(opened.handle, runId);
    const filter = { ...FILTER, minSample: 5 };
    const keys = (dimension: string) =>
      breakdownBy(opened.handle, filter, dimension)
        .map((row) => row.key)
        .sort();
    assert.deepEqual(keys('book'), ['', 'Caesars', 'DraftKings', 'FanDuel']);
    assert.deepEqual(keys('clv_sign'), ['flat', 'negative', 'positive', 'unavailable']);
    assert.deepEqual(keys('weather'), ['off', 'on']);
    const weather = breakdownBy(opened.handle, filter, 'weather');
    assert.equal(weather.find((row) => row.key === 'on')?.n, 9);
    assert.equal(weather.find((row) => row.key === 'off')?.n, 2);
    assert.deepEqual(keys('context'), ['not recorded', 'off', 'on']);
    assert.deepEqual(keys('back_to_back'), ['no', 'not recorded', 'yes']);
    assert.deepEqual(keys('market'), ['moneyline']);
    assert.deepEqual(keys('odds_bucket'), ['fav']);
    assert.deepEqual(keys('action'), ['take']);
    const books = breakdownBy(opened.handle, filter, 'book');
    assert.equal(books.find((row) => row.key === 'FanDuel')?.n, 4);
    assert.equal(books.find((row) => row.key === 'FanDuel')?.lowSample, true);
    assert.equal(books.find((row) => row.key === 'DraftKings')?.n, 5);
    assert.equal(books.find((row) => row.key === 'DraftKings')?.lowSample, false);
    assert.throws(() => breakdownBy(opened.handle, filter, 'not-a-dimension'), /Unknown breakdown dimension/);
  } finally {
    opened.restore();
  }
});
