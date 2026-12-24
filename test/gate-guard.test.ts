import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import test from 'node:test';
import { resolveDataPaths } from '../core/paths.js';
import { executeSlate } from '../core/run.js';
import { resetDecisionBreaker, selectDecisionModel } from '../decisions/judge.js';
import { judgementFrom } from '../intelligence/judge.js';
import { oddsRequestKey, setOddsFresh, setOddsReplay } from '../odds/cache.js';
import { runFake } from '../server/fake-engine.js';
import { LEGACY_POLICY, resolveRiskPolicy, riskBlockOf } from '../shared/risk.js';
import { easternDay, easternRange, oddsStamp } from '../slate/window.js';

const root = new URL('..', import.meta.url).pathname;

async function filesUnder(dir: string): Promise<string[]> {
  const out: string[] = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await filesUnder(path)));
    else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.includes('.test.')) out.push(path);
  }
  return out;
}

test('G8 AGENTS.md states the risk rule and drops the old gate sentences', async () => {
  const text = await readFile(join(root, 'AGENTS.md'), 'utf8');
  assert.match(text, /^## Risk level$/m);
  assert.equal(text.includes('Do not lower either gate.'), false);
  assert.equal(text.includes('Do not lower a gate to force a ticket.'), false);
});

test('G4 risk environment variables are read only by core/risk-env.ts', async () => {
  const jobs = await readFile(join(root, 'server/jobs.ts'), 'utf8');
  const worker = jobs.slice(jobs.indexOf('WORKER_ENV'), jobs.indexOf('WORKER_ENV') + 1200);
  assert.equal(worker.includes('PARLAY_RISK_DEFAULT'), false);
  assert.equal(worker.includes('PARLAY_RISK_MAX'), false);
  const reader = await readFile(join(root, 'core/risk-env.ts'), 'utf8');
  assert.match(reader, /PARLAY_RISK_DEFAULT/);
  assert.match(reader, /PARLAY_RISK_MAX/);
  const dirs = ['slate', 'props', 'decisions', 'core', 'scripts', 'server', 'ui', 'web/src', 'shared'];
  for (const dir of dirs) {
    for (const file of await filesUnder(join(root, dir))) {
      if (file.endsWith('/risk-env.ts')) continue;
      const text = await readFile(file, 'utf8');
      assert.equal(
        text.includes('PARLAY_RISK_DEFAULT') || text.includes('PARLAY_RISK_MAX'),
        false,
        relative(root, file),
      );
    }
  }
});

test('G3 gate constants are not hard-coded outside shared/risk.ts', async () => {
  const allow = (await readFile(join(root, 'test/fixtures/gate-literals.allow'), 'utf8'))
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
  const dirs = [
    'slate',
    'props',
    'decisions',
    'core',
    'scripts',
    'server',
    'ui',
    'web/src',
    'review',
    'odds',
    'intelligence',
    'shared',
  ];
  const pattern =
    /minConfidence:\s*0\.8\b|const (MIN_IMPLIED|VERIFY_MIN|RERANK_MIN|RERANK_TOP_K|PROP_MIN_SAMPLE_GAMES)\b|\b(minImplied|rerankMin|verifyMin|favoriteMin|propMinSampleGames)\s*:\s*0\.(?:5|6|7|8|9)\b|< 0\.8\b|>= 0\.6\b|topK:\s*8\b/;
  const hits: string[] = [];
  for (const dir of dirs) {
    for (const file of await filesUnder(join(root, dir))) {
      if (file.endsWith('/shared/risk.ts')) continue;
      const lines = (await readFile(file, 'utf8')).split('\n');
      lines.forEach((line, index) => {
        if (!pattern.test(line)) return;
        const rel = relative(root, file);
        const allowed = allow.some(
          (row) => row.startsWith(`${rel}:`) && line.includes(row.slice(rel.length + 1).trim()),
        );
        if (!allowed) hits.push(`${rel}:${index + 1}: ${line.trim()}`);
      });
    }
  }
  assert.deepEqual(hits, []);
});

test('G7 intelligence stays on the legacy 0.80 take bar', () => {
  assert.equal(LEGACY_POLICY.verifyMin, 0.8);
  const take = judgementFrom({
    answers: {
      verdict: {
        type: 'choice',
        choice: 'supported',
        probabilities: { supported: 0.8, contradicted: 0.1, unsupported: 0.1 },
      },
    },
  } as never);
  const lean = judgementFrom({
    answers: {
      verdict: {
        type: 'choice',
        choice: 'supported',
        probabilities: { supported: 0.799, contradicted: 0.101, unsupported: 0.1 },
      },
    },
  } as never);
  assert.equal(take.grade, 'take');
  assert.equal(lean.grade, 'lean');
});

test('G5 recorded gates match the policy', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-g5-`);
  const paths = resolveDataPaths(dir);
  const runId = `run_${'a'.repeat(32)}`;
  try {
    await runFake(
      {
        mode: 'current',
        model: 'jev',
        source: 'books',
        scope: { type: 'all' },
        includeProps: true,
        fresh: false,
        risk: 90,
      },
      { paths, runId, signal: new AbortController().signal },
    );
    const policy = resolveRiskPolicy(90);
    const saved = JSON.parse(await readFile(paths.lastRun, 'utf8')) as {
      risk: { level: number; policyVersion: string; gates: Record<string, unknown> };
      sports: { leagues: { games: { decisions: { gates: Record<string, unknown> }[] } }[] }[];
    };
    assert.equal(saved.risk.level, policy.riskPct);
    assert.equal(saved.risk.policyVersion, policy.policyVersion);
    assert.deepEqual(saved.risk.gates, {
      minImplied: policy.minImplied,
      rerankMin: policy.rerankMin,
      rerankTopK: policy.rerankTopK,
      verifyMin: policy.verifyMin,
      ticketSizes: policy.ticketSizes,
      maxTickets: policy.maxTickets,
      propMinSampleGames: policy.propMinSampleGames,
    });
    const manifest = JSON.parse(await readFile(join(paths.history, runId, 'manifest.json'), 'utf8')) as {
      options: { risk: number };
      risk: Record<string, unknown>;
    };
    assert.equal(manifest.options.risk, 90);
    assert.deepEqual(manifest.risk, saved.risk);
    const decision = saved.sports[0]?.leagues[0]?.games.decisions[0];
    assert.ok(decision);
    assert.deepEqual(decision.gates, {
      favoriteMin: policy.minImplied,
      rerankMin: policy.rerankMin,
      topK: policy.rerankTopK,
      verifyMin: policy.verifyMin,
      ticketSizes: policy.ticketSizes,
      maxTickets: policy.maxTickets,
      propMinSampleGames: policy.propMinSampleGames,
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('G5 executeSlate records riskBlockOf on the slate, manifest, and decision gates', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-g5-execute-`);
  const paths = resolveDataPaths(dir);
  const runId = `run_${'b'.repeat(32)}`;
  const previous = {
    dir: process.env.ODDS_CACHE_DIR,
    cache: process.env.ODDS_CACHE,
    source: process.env.ODDS_SOURCE,
    url: process.env.AUTOJEV_URL,
    key: process.env.AUTOJEV_API_KEY,
    review: process.env.PARLAY_REVIEW_DB,
    fetch: globalThis.fetch,
  };
  const kickoff = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const day = easternDay(kickoff);
  const { from, to } = easternRange(day);
  const commence = oddsStamp(kickoff.toISOString());
  const oddsKey = 'americanfootball_nfl';
  const url = `https://api.the-odds-api.com/v4/sports/${oddsKey}/odds?regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=${from}&commenceTimeTo=${to}`;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  process.env.AUTOJEV_URL = 'http://stub/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  process.env.PARLAY_REVIEW_DB = '0';
  setOddsReplay(null);
  setOddsFresh(false);
  selectDecisionModel('tail-jev');
  resetDecisionBreaker();
  try {
    const key = oddsRequestKey(url);
    await writeFile(
      join(dir, `${key.hash}.json`),
      `${JSON.stringify({
        savedAt: new Date().toISOString(),
        remaining: null,
        request: key.request,
        source: 'the-odds-api',
        body: [
          {
            id: 'exec-game',
            commence_time: commence,
            home_team: 'ExecuteHome',
            away_team: 'ExecuteAway',
            bookmakers: [
              {
                key: 'fanduel',
                markets: [
                  {
                    key: 'h2h',
                    outcomes: [
                      { name: 'ExecuteHome', price: -300 },
                      { name: 'ExecuteAway', price: 240 },
                    ],
                  },
                  {
                    key: 'spreads',
                    outcomes: [
                      { name: 'ExecuteHome', price: -110, point: -6.5 },
                      { name: 'ExecuteAway', price: -110, point: 6.5 },
                    ],
                  },
                  {
                    key: 'totals',
                    outcomes: [
                      { name: 'Over', price: -110, point: 44.5 },
                      { name: 'Under', price: -115, point: 44.5 },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      })}\n`,
    );
    globalThis.fetch = async (input, init) => {
      const urlText = String(input);
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        state?: { item?: string; claim?: string };
        questions?: { answer?: { type?: string } };
      };
      if (urlText.includes('stub') && body.questions?.answer?.type) {
        if (body.questions.answer.type === 'noul') return Response.json({ answers: { answer: { noul: 0.99 } } });
        return Response.json({
          answers: {
            answer: {
              choice: 'supported',
              probabilities: { supported: 0.85, contradicted: 0.1, unsupported: 0.05 },
            },
          },
        });
      }
      return new Response('', { status: 404 });
    };
    const outcome = await executeSlate(
      {
        mode: 'day',
        day,
        model: 'tail-jev',
        source: 'the-odds-api',
        scope: { type: 'leagues', leagues: [{ sport: 'Football', league: 'NFL' }] },
        includeProps: false,
        fresh: false,
        risk: 90,
      },
      { paths, runId, signal: new AbortController().signal },
    );
    assert.equal(outcome.status, 'succeeded');
    const policy = resolveRiskPolicy(90);
    const block = riskBlockOf(policy);
    const saved = JSON.parse(await readFile(paths.lastRun, 'utf8')) as {
      risk: { level: number; policyVersion: string; gates: Record<string, unknown> };
      sports: { leagues: { games: { decisions: { gates: Record<string, unknown> }[] } }[] }[];
    };
    assert.deepEqual(saved.risk, block);
    const manifest = JSON.parse(await readFile(join(paths.history, runId, 'manifest.json'), 'utf8')) as {
      options: { risk: number };
      risk: { level: number; policyVersion: string; gates: Record<string, unknown> };
    };
    assert.equal(manifest.options.risk, 90);
    assert.deepEqual(manifest.risk, block);
    const decision = saved.sports[0]?.leagues[0]?.games.decisions[0];
    assert.ok(decision);
    assert.deepEqual(decision.gates, {
      favoriteMin: policy.minImplied,
      rerankMin: policy.rerankMin,
      topK: policy.rerankTopK,
      verifyMin: policy.verifyMin,
      ticketSizes: policy.ticketSizes,
      maxTickets: policy.maxTickets,
      propMinSampleGames: policy.propMinSampleGames,
    });
  } finally {
    resetDecisionBreaker();
    selectDecisionModel('jev');
    setOddsReplay(null);
    setOddsFresh(false);
    globalThis.fetch = previous.fetch;
    if (previous.dir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previous.dir;
    if (previous.cache == null) delete process.env.ODDS_CACHE;
    else process.env.ODDS_CACHE = previous.cache;
    if (previous.source == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previous.source;
    if (previous.url == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previous.url;
    if (previous.key == null) delete process.env.AUTOJEV_API_KEY;
    else process.env.AUTOJEV_API_KEY = previous.key;
    if (previous.review == null) delete process.env.PARLAY_REVIEW_DB;
    else process.env.PARLAY_REVIEW_DB = previous.review;
    await rm(dir, { recursive: true, force: true });
  }
});

test('G6 the server never writes the risk level', async () => {
  const app = await readFile(join(root, 'server/app.ts'), 'utf8');
  assert.equal(app.includes('PARLAY_RISK_DEFAULT'), false);
  assert.equal(app.includes('PARLAY_RISK_MAX'), false);
  // normalizeRequest moved to server/routes/runs.ts in the Phase 5 split;
  // the server still only ever writes a risk level through it.
  const runs = await readFile(join(root, 'server/routes/runs.ts'), 'utf8');
  assert.match(runs, /assertRiskAllowed\(body\.risk \?\? defaultRisk\(\)\)/);
  const jobs = await readFile(join(root, 'server/jobs.ts'), 'utf8');
  const worker = jobs.slice(jobs.indexOf('WORKER_ENV'), jobs.indexOf('WORKER_ENV') + 1200);
  assert.equal(worker.includes('PARLAY_RISK'), false);
});
