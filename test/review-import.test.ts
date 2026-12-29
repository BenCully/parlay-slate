import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { resolveDataPaths } from '../core/paths.js';
import { closeReviewDb } from '../review/db.js';
import { importAll, openReview } from '../review/import.js';
import { fairFields, fairFromSides, implied } from '../shared/parlay-math.js';

const FIXTURES = join(process.cwd(), 'test', 'fixtures', 'review');
const RUN = 'run_11111111111111111111111111111111';
const DUP = 'run_22222222222222222222222222222222';

async function stage() {
  const root = await mkdtemp(join(tmpdir(), 'parlay-review-import-'));
  const history = join(root, 'runs', 'history');
  await mkdir(join(history, RUN), { recursive: true });
  await mkdir(join(history, DUP), { recursive: true });
  await mkdir(join(root, 'snapshots'), { recursive: true });
  await writeFile(join(history, RUN, 'slate.json'), await readFile(join(FIXTURES, 'structured.json')));
  await writeFile(join(history, DUP, 'slate.json'), await readFile(join(FIXTURES, 'duplicate-older.json')));
  await writeFile(join(root, 'runs', 'last-run.json'), await readFile(join(FIXTURES, 'duplicate-newer.json')));
  await writeFile(join(root, 'snapshots', 'legacy.json'), await readFile(join(FIXTURES, 'legacy.json')));
  await writeFile(join(root, 'snapshots', 'bad.json'), '{');
  const previous = process.env.PARLAY_REVIEW_DB;
  delete process.env.PARLAY_REVIEW_DB;
  const paths = resolveDataPaths(root);
  const db = openReview(paths);
  assert.ok(db);
  return {
    root,
    paths,
    db,
    restore() {
      closeReviewDb(paths.reviewDb);
      if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
      else process.env.PARLAY_REVIEW_DB = previous;
    },
  };
}

test('import is idempotent, keeps the newest duplicate, and grades the fixture', async () => {
  const staged = await stage();
  try {
    const first = await importAll(staged.paths, staged.db);
    assert.equal(first.imported, 3);
    assert.equal(first.unchanged, 1);
    assert.equal(first.invalid, 1);
    assert.equal(first.legacyOnly, 1);
    const second = await importAll(staged.paths, staged.db);
    assert.equal(second.imported, 0);
    assert.equal(second.unchanged, 4);
    assert.equal(second.invalid, 1);
    const duplicate = staged.db.get<{ saved_at: string; rationale: string }>(
      `SELECT r.saved_at AS saved_at, l.rationale AS rationale
       FROM runs r JOIN predicted_legs l ON l.run_id = r.run_id
       WHERE r.run_id = ?`,
      [DUP],
    );
    assert.equal(duplicate?.saved_at, '2026-12-02T12:00:00Z');
    assert.equal(duplicate?.rationale, 'newer comment');
    const preRisk = staged.db.get<{
      risk_level: number | null;
      policy_version: string | null;
      gates_json: string;
    }>('SELECT risk_level, policy_version, gates_json FROM runs WHERE run_id = ?', [RUN]);
    assert.equal(preRisk?.risk_level, null);
    assert.equal(preRisk?.policy_version, null);
    const preRiskGates = JSON.parse(preRisk?.gates_json ?? '{}') as {
      risk: number | null;
      policyVersion: string | null;
      favoriteMin: number;
      verifyMin: number;
    };
    assert.equal(preRiskGates.risk, null);
    assert.equal(preRiskGates.policyVersion, null);
    assert.equal(preRiskGates.favoriteMin, 0.6);
    assert.equal(preRiskGates.verifyMin, 0.8);
    const preRiskLeg = staged.db.get<{
      favorite_min: number;
      verify_min: number;
      derived_from: string | null;
      risk_level: number | null;
    }>(
      'SELECT favorite_min, verify_min, derived_from, risk_level FROM predicted_legs WHERE run_id = ? AND decision_id = ?',
      [RUN, 'e-nfl:Kansas City Chiefs'],
    );
    assert.equal(preRiskLeg?.favorite_min, 0.6);
    assert.equal(preRiskLeg?.verify_min, 0.8);
    assert.equal(preRiskLeg?.derived_from, null);
    assert.equal(preRiskLeg?.risk_level, null);
    const legacy = staged.db.get<{ provenance: string; grade_state: string; gradeable: number }>(
      `SELECT r.provenance, r.grade_state, COALESCE(SUM(l.gradeable), 0) AS gradeable
       FROM runs r LEFT JOIN predicted_legs l ON l.run_id = r.run_id
       WHERE r.provenance = 'legacy'
       GROUP BY r.run_id`,
    );
    assert.equal(legacy?.provenance, 'legacy');
    assert.equal(legacy?.grade_state, 'not-gradeable');
    assert.equal(Number(legacy?.gradeable), 0);
    const prop = staged.db.get<{ market_key: string }>(
      'SELECT market_key FROM predicted_legs WHERE run_id = ? AND decision_id = ?',
      [RUN, 'e-prop:player_pass_yds:patrickmahomes:over'],
    );
    assert.equal(prop?.market_key, 'player_pass_yds');
    const podium = staged.db.get<{ market_key: string }>(
      'SELECT market_key FROM predicted_legs WHERE run_id = ? AND decision_id = ?',
      [RUN, 'e-f1:Max Verstappen'],
    );
    assert.equal(podium?.market_key, 'podium');
    const top2 = staged.db.get<{ market_key: string }>(
      'SELECT market_key FROM predicted_legs WHERE run_id = ? AND decision_id = ?',
      [RUN, 'e-f1:Charles Leclerc'],
    );
    assert.equal(top2?.market_key, 'top2');
    const win = staged.db.get<{ market_key: string }>(
      'SELECT market_key FROM predicted_legs WHERE run_id = ? AND decision_id = ?',
      [RUN, 'e-f1:Lando Norris'],
    );
    assert.equal(win?.market_key, 'win');
    const unknown = staged.db.get<{
      market_key: string | null;
      gradeable: number;
      not_gradeable_reason: string;
    }>('SELECT market_key, gradeable, not_gradeable_reason FROM predicted_legs WHERE run_id = ? AND decision_id = ?', [
      RUN,
      'e-f1:Logan Sargeant',
    ]);
    assert.equal(unknown?.market_key, null);
    assert.equal(Number(unknown?.gradeable), 0);
    assert.equal(unknown?.not_gradeable_reason, 'f1-market-unknown');
    const missing = staged.db.get<{ gradeable: number; not_gradeable_reason: string }>(
      'SELECT gradeable, not_gradeable_reason FROM predicted_legs WHERE run_id = ? AND decision_id = ?',
      [RUN, 'Chiefs:Pass yds:missing'],
    );
    assert.equal(Number(missing?.gradeable), 0);
    assert.equal(missing?.not_gradeable_reason, 'no-line');
    const chiefs = staged.db.get<{ fair_prob: number; fair_method: string }>(
      'SELECT fair_prob, fair_method FROM predicted_legs WHERE run_id = ? AND decision_id = ?',
      [RUN, 'e-nfl:Kansas City Chiefs'],
    );
    const twoWay = fairFromSides(-150, [-150, 130]);
    assert.equal(chiefs?.fair_method, 'devig-2way');
    assert.ok(chiefs && Math.abs(chiefs.fair_prob - (twoWay.fairWinProb ?? 0)) < 1e-12);
    const arsenal = staged.db.get<{ fair_prob: number; fair_method: string }>(
      'SELECT fair_prob, fair_method FROM predicted_legs WHERE run_id = ? AND decision_id = ?',
      [RUN, 'e-epl:Arsenal'],
    );
    const threeWay = fairFromSides(-110, [-110, 280, 250]);
    assert.equal(arsenal?.fair_method, 'devig-3way');
    assert.ok(arsenal && Math.abs(arsenal.fair_prob - (threeWay.fairWinProb ?? 0)) < 1e-12);
  } finally {
    staged.restore();
  }
});

test('a changed file re-imports and keeps the leg outcome', async () => {
  const staged = await stage();
  try {
    await importAll(staged.paths, staged.db);
    const leg = staged.db.get<{ leg_id: string }>(
      'SELECT leg_id FROM predicted_legs WHERE run_id = ? AND decision_id = ?',
      [RUN, 'e-nfl:Kansas City Chiefs'],
    );
    assert.ok(leg);
    staged.db.run(
      `INSERT INTO leg_outcomes (leg_id, result, source, auto_result, graded_by, grader_version, updated_at)
       VALUES (?, 'win', 'auto_api', 'win', 'engine', 'grade-v1', '2026-12-08T00:00:00Z')`,
      [leg.leg_id],
    );
    const file = join(staged.root, 'runs', 'history', RUN, 'slate.json');
    const slate = JSON.parse(await readFile(file, 'utf8')) as {
      savedAt: string;
      sports: { leagues: { games: { decisions: { comment: string }[] } }[] }[];
    };
    slate.savedAt = '2026-12-08T00:00:00Z';
    slate.sports[0]!.leagues[0]!.games.decisions[0]!.comment = 'rewritten';
    await writeFile(file, JSON.stringify(slate));
    const again = await importAll(staged.paths, staged.db);
    assert.equal(again.imported, 1);
    const outcome = staged.db.get<{ result: string; rationale: string }>(
      `SELECT o.result AS result, l.rationale AS rationale
       FROM leg_outcomes o JOIN predicted_legs l ON l.leg_id = o.leg_id
       WHERE o.leg_id = ?`,
      [leg.leg_id],
    );
    assert.equal(outcome?.result, 'win');
    assert.equal(outcome?.rationale, 'rewritten');
  } finally {
    staged.restore();
  }
});

test('a risk-level slate records its level, policy version, and per-leg gates (H-3a)', async () => {
  const root = await mkdtemp(join(tmpdir(), 'parlay-review-risk-'));
  const history = join(root, 'runs', 'history');
  await mkdir(history, { recursive: true });
  await mkdir(join(root, 'snapshots'), { recursive: true });
  const run = `run_${'d'.repeat(32)}`;
  await mkdir(join(history, run), { recursive: true });
  await writeFile(
    join(history, run, 'slate.json'),
    JSON.stringify({
      savedAt: '2026-12-13T18:00:00Z',
      schemaVersion: 1,
      runId: run,
      status: 'succeeded',
      model: 'jev',
      oddsSource: 'books',
      risk: {
        level: 25,
        policyVersion: '1',
        gates: {
          minImplied: 0.65,
          rerankMin: 0.65,
          rerankTopK: 7,
          verifyMin: 0.85,
          ticketSizes: [2, 3],
          maxTickets: 7,
          propMinSampleGames: 4,
        },
      },
      title: 'NFL',
      groups: [],
      sports: [
        {
          label: 'Football',
          leagues: [
            {
              label: 'NFL',
              short: 'NFL',
              games: {
                title: 'NFL',
                groups: [],
                decisions: [
                  {
                    id: 'risk-game:RiskHome',
                    eventId: 'risk-game',
                    market: 'moneyline',
                    matchup: 'RiskAway @ RiskHome',
                    team: 'RiskHome',
                    opponent: 'RiskAway',
                    player: null,
                    side: null,
                    point: null,
                    kickoff: '2026-12-13T18:00:00Z',
                    book: 'FanDuel',
                    americanPrice: -160,
                    implied: 0.6153846153846154,
                    action: 'take',
                    actionLabel: 'Take 0.86',
                    slip: 'Take RiskHome -160',
                    comment: 'Verify supports the win at 0.86, which clears 0.85.',
                    relevance: 0.9,
                    verdict: 'supported',
                    confidence: 0.86,
                    eligibility: 'Verify supports the win at 0.86, which clears 0.85.',
                    evidenceHash: 'riskhash',
                    warning: null,
                    gates: {
                      favoriteMin: 0.65,
                      rerankMin: 0.65,
                      topK: 7,
                      verifyMin: 0.85,
                      ticketSizes: [2, 3],
                      maxTickets: 7,
                      propMinSampleGames: 4,
                    },
                  },
                ],
              },
              props: { title: 'Props', groups: [] },
            },
          ],
        },
      ],
    }),
  );
  const previous = process.env.PARLAY_REVIEW_DB;
  delete process.env.PARLAY_REVIEW_DB;
  const paths = resolveDataPaths(root);
  const db = openReview(paths);
  assert.ok(db);
  try {
    const report = await importAll(paths, db);
    assert.equal(report.imported, 1);
    const runRow = db.get<{ risk_level: number; policy_version: string; gates_json: string }>(
      'SELECT risk_level, policy_version, gates_json FROM runs WHERE run_id = ?',
      [run],
    );
    assert.equal(runRow?.risk_level, 25);
    assert.equal(runRow?.policy_version, '1');
    const gates = JSON.parse(runRow?.gates_json ?? '{}') as {
      risk: number;
      policyVersion: string;
      favoriteMin: number;
      verifyMin: number;
      topK: number;
      ticketSizes: number[];
      maxTickets: number;
      propMinSampleGames: number;
    };
    assert.equal(gates.risk, 25);
    assert.equal(gates.policyVersion, '1');
    assert.equal(gates.favoriteMin, 0.65);
    assert.equal(gates.verifyMin, 0.85);
    assert.equal(gates.topK, 7);
    assert.deepEqual(gates.ticketSizes, [2, 3]);
    assert.equal(gates.maxTickets, 7);
    assert.equal(gates.propMinSampleGames, 4);
    const leg = db.get<{
      risk_level: number;
      policy_version: string;
      favorite_min: number;
      verify_min: number;
      derived_from: string | null;
    }>(
      'SELECT risk_level, policy_version, favorite_min, verify_min, derived_from FROM predicted_legs WHERE run_id = ? AND decision_id = ?',
      [run, 'risk-game:RiskHome'],
    );
    assert.equal(leg?.risk_level, 25);
    assert.equal(leg?.policy_version, '1');
    assert.equal(leg?.favorite_min, 0.65);
    assert.equal(leg?.verify_min, 0.85);
    assert.equal(leg?.derived_from, null);
  } finally {
    closeReviewDb(paths.reviewDb);
    if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
    else process.env.PARLAY_REVIEW_DB = previous;
    await rm(root, { recursive: true, force: true });
  }
});

test('a derived spread flip is imported and graded as the flipped bet', async () => {
  const root = await mkdtemp(join(tmpdir(), 'parlay-review-flip-'));
  const history = join(root, 'runs', 'history');
  await mkdir(history, { recursive: true });
  await mkdir(join(root, 'snapshots'), { recursive: true });
  const run = `run_${'f'.repeat(32)}`;
  await mkdir(join(history, run), { recursive: true });
  await writeFile(
    join(history, run, 'slate.json'),
    JSON.stringify({
      savedAt: '2026-12-13T18:00:00Z',
      schemaVersion: 1,
      runId: run,
      model: 'jev',
      oddsSource: 'books',
      title: 'NFL',
      groups: [],
      sports: [
        {
          label: 'Football',
          leagues: [
            {
              label: 'NFL',
              short: 'NFL',
              games: {
                title: 'NFL',
                groups: [],
                decisions: [],
                derivedDecisions: [
                  {
                    id: 'flip-game:FlipHome:spread-flip',
                    eventId: 'flip-game',
                    market: 'spread',
                    matchup: 'FlipAway @ FlipHome',
                    team: 'FlipAway',
                    opponent: 'FlipHome',
                    player: null,
                    side: 'underdog',
                    point: 6.5,
                    kickoff: '2026-12-13T18:00:00Z',
                    book: 'FanDuel',
                    americanPrice: -110,
                    implied: 0.5238095238095238,
                    action: 'take',
                    actionLabel: 'Take 0.85',
                    slip: 'Take FlipAway +6.5',
                    comment: 'Verify says the brief cuts against the cover at 0.85.',
                    relevance: null,
                    verdict: 'contradicted',
                    confidence: 0.85,
                    eligibility: 'Verify says the brief cuts against the cover at 0.85.',
                    evidenceHash: null,
                    warning: null,
                    derivedFrom: 'spread-flip',
                    gates: {
                      favoriteMin: 0.6,
                      rerankMin: 0.6,
                      topK: 8,
                      verifyMin: 0.8,
                      ticketSizes: [2, 3],
                      maxTickets: 10,
                      propMinSampleGames: 3,
                    },
                  },
                ],
              },
              props: { title: 'Props', groups: [] },
            },
          ],
        },
      ],
    }),
  );
  const previous = process.env.PARLAY_REVIEW_DB;
  delete process.env.PARLAY_REVIEW_DB;
  const paths = resolveDataPaths(root);
  const db = openReview(paths);
  assert.ok(db);
  try {
    const report = await importAll(paths, db);
    assert.equal(report.imported, 1);
    const leg = db.get<{
      team: string;
      line: number;
      action: string;
      selection: string;
      gradeable: number;
      derived_from: string;
      verify_min: number;
    }>(
      `SELECT team, line, action, selection, gradeable, derived_from, verify_min
       FROM predicted_legs WHERE run_id = ? AND decision_id = ?`,
      [run, 'flip-game:FlipHome:spread-flip'],
    );
    assert.equal(leg?.team, 'FlipAway');
    assert.equal(leg?.line, 6.5);
    assert.equal(leg?.action, 'take');
    assert.equal(leg?.selection, 'FlipAway +6.5');
    assert.equal(Number(leg?.gradeable), 1);
    assert.equal(leg?.derived_from, 'spread-flip');
    assert.equal(leg?.verify_min, 0.8);
  } finally {
    closeReviewDb(paths.reviewDb);
    if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
    else process.env.PARLAY_REVIEW_DB = previous;
    await rm(root, { recursive: true, force: true });
  }
});

test('import keeps a saved devig fair and still recomputes a save that has none', async () => {
  const soccer = fairFields(-120, [-120, 280, 250]);
  const total = fairFields(-110, [-110, -105]);
  assert.equal(soccer.fairMethod, 'devig-3way');
  assert.equal(total.fairMethod, 'devig-2way');
  assert.ok(soccer.fairProb != null && soccer.holdPct != null);
  assert.ok(total.fairProb != null && total.holdPct != null);
  const soccerImplied = implied(-120);
  const totalImplied = implied(-110);
  assert.ok(soccerImplied != null && Math.abs(soccer.fairProb - soccerImplied) > 0.01);
  assert.ok(totalImplied != null && Math.abs(total.fairProb - totalImplied) > 0.01);
  const root = await mkdtemp(join(tmpdir(), 'parlay-review-fair-'));
  const history = join(root, 'runs', 'history');
  const run = `run_${'a'.repeat(32)}`;
  await mkdir(join(history, run), { recursive: true });
  await mkdir(join(root, 'snapshots'), { recursive: true });
  const leg = (over: Record<string, unknown>) => ({
    player: null,
    side: null,
    point: null,
    book: 'FanDuel',
    action: 'pass',
    actionLabel: 'Pass',
    slip: 'Pass',
    comment: 'note',
    relevance: null,
    verdict: null,
    confidence: null,
    eligibility: 'ready',
    evidenceHash: null,
    warning: null,
    kickoff: '2026-12-28T18:00:00Z',
    opponent: 'Other',
    matchup: 'Match',
    ...over,
  });
  await writeFile(
    join(history, run, 'slate.json'),
    JSON.stringify({
      savedAt: '2026-12-28T18:00:00Z',
      schemaVersion: 1,
      runId: run,
      model: 'jev',
      oddsSource: 'books',
      title: 'Fair',
      groups: [],
      sports: [
        {
          label: 'Soccer',
          leagues: [
            {
              label: 'Premier League',
              games: {
                title: 'EPL',
                groups: [],
                decisions: [
                  leg({
                    id: 'epl:Arsenal',
                    eventId: 'epl',
                    market: 'moneyline',
                    team: 'Arsenal',
                    opponent: 'Chelsea',
                    matchup: 'Arsenal vs Chelsea',
                    americanPrice: -120,
                    implied: soccerImplied,
                    fairProb: soccer.fairProb,
                    holdPct: soccer.holdPct,
                    fairMethod: 'devig-3way',
                  }),
                ],
              },
              props: { title: 'Props', groups: [] },
            },
          ],
        },
        {
          label: 'Football',
          leagues: [
            {
              label: 'NFL',
              games: {
                title: 'NFL',
                groups: [],
                decisions: [
                  leg({
                    id: 'nfl-total:Chiefs:total',
                    eventId: 'nfl-total',
                    market: 'total',
                    team: 'Chiefs',
                    opponent: 'Bills',
                    matchup: 'Bills @ Chiefs',
                    side: 'Over',
                    point: 47.5,
                    americanPrice: -110,
                    implied: totalImplied,
                    fairProb: total.fairProb,
                    holdPct: total.holdPct,
                    fairMethod: 'devig-2way',
                    quotedAlternatives: [
                      { market: 'total', side: 'Over', book: 'FanDuel', americanPrice: -110, point: 47.5 },
                    ],
                  }),
                  leg({
                    id: 'nfl-old:Chiefs',
                    eventId: 'nfl-old',
                    market: 'moneyline',
                    team: 'Chiefs',
                    opponent: 'Bills',
                    matchup: 'Bills @ Chiefs',
                    americanPrice: -150,
                    implied: implied(-150),
                  }),
                  leg({
                    id: 'nfl-old:Bills',
                    eventId: 'nfl-old',
                    market: 'moneyline',
                    team: 'Bills',
                    opponent: 'Chiefs',
                    matchup: 'Bills @ Chiefs',
                    americanPrice: 130,
                    implied: implied(130),
                  }),
                  leg({
                    id: 'nfl-raw:Home',
                    eventId: 'nfl-raw',
                    market: 'moneyline',
                    team: 'Home',
                    opponent: 'Away',
                    matchup: 'Away @ Home',
                    americanPrice: -160,
                    implied: implied(-160),
                    fairProb: implied(-160),
                    fairMethod: 'raw-onesided',
                  }),
                  leg({
                    id: 'nfl-raw:Away',
                    eventId: 'nfl-raw',
                    market: 'moneyline',
                    team: 'Away',
                    opponent: 'Home',
                    matchup: 'Away @ Home',
                    americanPrice: 140,
                    implied: implied(140),
                    fairProb: implied(140),
                    fairMethod: 'raw-onesided',
                  }),
                ],
              },
              props: { title: 'Props', groups: [] },
            },
          ],
        },
      ],
    }),
  );
  const previous = process.env.PARLAY_REVIEW_DB;
  delete process.env.PARLAY_REVIEW_DB;
  const paths = resolveDataPaths(root);
  const db = openReview(paths);
  assert.ok(db);
  try {
    const report = await importAll(paths, db);
    assert.equal(report.imported, 1);
    const read = (id: string) =>
      db.get<{ fair_prob: number | null; fair_method: string | null; hold_pct: number | null }>(
        'SELECT fair_prob, fair_method, hold_pct FROM predicted_legs WHERE run_id = ? AND decision_id = ?',
        [run, id],
      );
    const arsenal = read('epl:Arsenal');
    assert.equal(arsenal?.fair_method, 'devig-3way');
    assert.ok(arsenal && Math.abs((arsenal.fair_prob ?? 0) - soccer.fairProb) < 1e-12);
    assert.ok(arsenal && Math.abs((arsenal.hold_pct ?? 0) - soccer.holdPct) < 1e-12);
    const over = read('nfl-total:Chiefs:total');
    assert.equal(over?.fair_method, 'devig-2way');
    assert.ok(over && Math.abs((over.fair_prob ?? 0) - total.fairProb) < 1e-12);
    assert.ok(over && totalImplied != null && Math.abs((over.fair_prob ?? 0) - totalImplied) > 0.01);
    const oldFair = fairFromSides(-150, [-150, 130]);
    const chiefs = read('nfl-old:Chiefs');
    assert.equal(chiefs?.fair_method, 'devig-2way');
    assert.ok(chiefs && Math.abs((chiefs.fair_prob ?? 0) - (oldFair.fairWinProb ?? 0)) < 1e-12);
    const rawFair = fairFromSides(-160, [-160, 140]);
    const home = read('nfl-raw:Home');
    assert.equal(home?.fair_method, 'devig-2way');
    assert.ok(home && Math.abs((home.fair_prob ?? 0) - (rawFair.fairWinProb ?? 0)) < 1e-12);
    assert.ok(home && implied(-160) != null && Math.abs((home.fair_prob ?? 0) - (implied(-160) ?? 0)) > 0.01);
  } finally {
    closeReviewDb(paths.reviewDb);
    if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
    else process.env.PARLAY_REVIEW_DB = previous;
    await rm(root, { recursive: true, force: true });
  }
});
