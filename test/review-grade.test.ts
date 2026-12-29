import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { resolveDataPaths } from '../core/paths.js';
import { closeReviewHandle, openReviewDb } from '../review/db.js';
import { type GradeInput, gradeLeg } from '../review/grade.js';
import { migrate } from '../review/migrations.js';
import { createFakeProvider } from '../review/outcomes/fake.js';
import { parseBoxScore, parseScoreboard } from '../review/outcomes/parse.js';
import { PROP_STAT_MAP, statFor } from '../review/prop-stats.js';
import { listReviewRuns, loadLegs } from '../review/repo/review-read.js';
import { upsertRun } from '../review/repo/runs.js';
import { fetchOutcomes } from '../review/service.js';
import { stampIso } from '../review/time.js';

const final = (partial: Partial<GradeInput> & Pick<GradeInput, 'market'>): GradeInput => ({
  state: 'post',
  completed: true,
  statusName: 'STATUS_FINAL',
  teamScore: 27,
  opponentScore: 20,
  ...partial,
});

test('grades every market, including draws, ties, extras, props, and Formula 1', () => {
  assert.equal(gradeLeg(final({ market: 'moneyline', teamScore: 27, opponentScore: 20 })).result, 'win');
  assert.equal(gradeLeg(final({ market: 'moneyline', teamScore: 10, opponentScore: 20 })).result, 'loss');
  assert.equal(
    gradeLeg(final({ market: 'moneyline', sport: 'Football', teamScore: 20, opponentScore: 20 })).result,
    'push',
  );
  assert.equal(
    gradeLeg(
      final({
        market: 'moneyline',
        threeWay: true,
        sport: 'Soccer',
        teamScore: 2,
        opponentScore: 2,
        statusName: 'STATUS_FULL_TIME',
      }),
    ).result,
    'loss',
  );
  assert.equal(
    gradeLeg(
      final({
        market: 'moneyline',
        threeWay: true,
        sport: 'Soccer',
        teamScore: 2,
        opponentScore: 1,
        statusName: 'STATUS_FULL_TIME',
      }),
    ).result,
    'win',
  );
  assert.equal(
    gradeLeg(
      final({
        market: 'moneyline',
        threeWay: true,
        sport: 'Soccer',
        teamScore: 2,
        opponentScore: 1,
        statusName: 'STATUS_FINAL_PEN',
        periods: null,
      }),
    ).result,
    'pending',
  );
  assert.equal(gradeLeg(final({ market: 'spread', line: -3.5, teamScore: 24, opponentScore: 20 })).result, 'win');
  assert.equal(gradeLeg(final({ market: 'spread', line: -3, teamScore: 20, opponentScore: 17 })).result, 'push');
  assert.equal(gradeLeg(final({ market: 'spread', line: -7, teamScore: 20, opponentScore: 17 })).result, 'loss');
  assert.equal(
    gradeLeg(final({ market: 'total', side: 'Over', line: 47.5, teamScore: 24, opponentScore: 24 })).result,
    'win',
  );
  assert.equal(
    gradeLeg(final({ market: 'total', side: 'Under', line: 47.5, teamScore: 24, opponentScore: 24 })).result,
    'loss',
  );
  assert.equal(
    gradeLeg(final({ market: 'total', side: 'Over', line: 48, teamScore: 24, opponentScore: 24 })).result,
    'push',
  );
  assert.equal(gradeLeg(final({ market: 'prop', side: 'Over', line: 274.5, stat: 291, played: true })).result, 'win');
  assert.equal(
    gradeLeg(final({ market: 'prop', side: 'Under', line: 274.5, stat: 274.5, played: true })).result,
    'push',
  );
  assert.equal(gradeLeg(final({ market: 'prop', side: 'Yes', stat: 1, played: true })).result, 'win');
  assert.equal(gradeLeg(final({ market: 'prop', side: 'Yes', stat: 0, played: true })).result, 'loss');
  assert.equal(gradeLeg(final({ market: 'prop', side: 'Yes', stat: null, played: false })).result, 'void');
  assert.equal(
    gradeLeg({
      market: 'moneyline',
      state: 'post',
      completed: false,
      statusName: 'STATUS_POSTPONED',
      teamScore: 0,
      opponentScore: 0,
    }).result,
    'void',
  );
  assert.equal(
    gradeLeg({
      market: 'moneyline',
      state: 'in',
      completed: false,
      statusName: 'STATUS_IN_PROGRESS',
    }).result,
    'pending',
  );
  assert.equal(
    gradeLeg(
      final({
        market: 'moneyline',
        marketKey: 'podium',
        sport: 'Formula 1',
        finishPosition: 3,
        starterStatus: 'finished',
      }),
    ).result,
    'win',
  );
  assert.equal(
    gradeLeg(
      final({
        market: 'moneyline',
        marketKey: 'win',
        sport: 'Formula 1',
        finishPosition: 2,
        starterStatus: 'finished',
      }),
    ).result,
    'loss',
  );
  assert.equal(
    gradeLeg(
      final({
        market: 'moneyline',
        marketKey: 'podium',
        sport: 'Formula 1',
        starterStatus: 'dnf',
        finishPosition: null,
      }),
    ).result,
    'loss',
  );
  assert.equal(
    gradeLeg(final({ market: 'moneyline', marketKey: 'podium', sport: 'Formula 1', starterStatus: 'dns' })).result,
    'void',
  );
  assert.equal(
    gradeLeg(
      final({
        market: 'moneyline',
        marketKey: 'win',
        sport: 'Formula 1',
        statusName: 'STATUS_CANCELED',
        starterStatus: 'finished',
      }),
    ).result,
    'void',
  );
});

test('recorded ESPN boards grade the shootout, extra innings, and a draw', () => {
  const root = join(process.cwd(), 'test', 'fixtures', 'espn');
  const nhl = parseScoreboard(JSON.parse(readFileSync(join(root, 'nhl-scoreboard.json'), 'utf8')), 'icehockey_nhl');
  const shootout = nhl.find((event) => event.espnEventId === '401892911');
  assert.ok(shootout);
  const regulationHome = (shootout.periods?.home.slice(0, 3) ?? []).reduce((sum, value) => sum + value, 0);
  const regulationAway = (shootout.periods?.away.slice(0, 3) ?? []).reduce((sum, value) => sum + value, 0);
  assert.equal(regulationHome, regulationAway);
  assert.equal(
    gradeLeg(
      final({
        market: 'moneyline',
        sport: 'Hockey',
        teamScore: shootout.away.score,
        opponentScore: shootout.home.score,
      }),
    ).result,
    'win',
  );
  const mlb = parseScoreboard(JSON.parse(readFileSync(join(root, 'mlb-scoreboard.json'), 'utf8')), 'baseball_mlb');
  const extras = mlb[0];
  assert.ok(extras);
  assert.equal(extras.periods?.home.length, 10);
  const nineHome = (extras.periods?.home.slice(0, 9) ?? []).reduce((sum, value) => sum + value, 0);
  const nineAway = (extras.periods?.away.slice(0, 9) ?? []).reduce((sum, value) => sum + value, 0);
  assert.equal(nineHome, nineAway);
  assert.equal(
    gradeLeg(
      final({
        market: 'moneyline',
        sport: 'Baseball',
        teamScore: extras.away.score,
        opponentScore: extras.home.score,
      }),
    ).result,
    'win',
  );
  const epl = parseScoreboard(JSON.parse(readFileSync(join(root, 'epl-scoreboard.json'), 'utf8')), 'soccer_epl');
  const draw = epl.find((event) => event.home.score === event.away.score);
  assert.ok(draw);
  assert.equal(
    gradeLeg(
      final({
        market: 'moneyline',
        sport: 'Soccer',
        threeWay: true,
        statusName: draw.statusName,
        teamScore: draw.home.score,
        opponentScore: draw.away.score,
      }),
    ).result,
    'loss',
  );
  const postponed = parseScoreboard(
    JSON.parse(readFileSync(join(root, 'mlb-postponed.json'), 'utf8')),
    'baseball_mlb',
  )[0];
  assert.equal(
    gradeLeg({
      market: 'moneyline',
      state: postponed?.state ?? 'pre',
      completed: postponed?.completed ?? false,
      statusName: postponed?.statusName ?? '',
    }).result,
    'void',
  );
});

test('anytime touchdowns ignore passing touchdowns, and every prop key reads the recorded box', () => {
  const root = join(process.cwd(), 'test', 'fixtures', 'espn');
  const nfl = parseBoxScore(JSON.parse(readFileSync(join(root, 'nfl-summary.json'), 'utf8')));
  const published = keysOf(nfl);
  const dak = nfl.find((line) => line.name === 'Dak Prescott');
  const lamb = nfl.find((line) => line.name === 'CeeDee Lamb');
  assert.ok(dak && lamb);
  assert.equal(statFor('player_pass_tds', dak, published).value, 1);
  assert.equal(statFor('player_anytime_td', dak, published).value, 0);
  assert.equal(
    gradeLeg(
      final({
        market: 'prop',
        side: 'Yes',
        stat: statFor('player_anytime_td', dak, published).value,
        played: true,
      }),
    ).result,
    'loss',
  );
  assert.equal(statFor('player_anytime_td', lamb, published).value, 1);
  assert.equal(statFor('player_pass_yds', dak, published).value, 193);
  assert.equal(statFor('player_receptions', lamb, published).value, 5);
  const aubrey = nfl.find((line) => line.name === 'Brandon Aubrey');
  assert.equal(statFor('player_kicking_points', aubrey ?? null, published).value, 4);
  assert.equal(statFor('player_field_goals', aubrey ?? null, published).value, 1);
  const nba = parseBoxScore(JSON.parse(readFileSync(join(root, 'nba-summary.json'), 'utf8')));
  const pete = nba.find((line) => line.name === 'Pete Nance');
  const nbaKeys = keysOf(nba);
  assert.equal(statFor('player_points', pete ?? null, nbaKeys).value, 12);
  assert.equal(statFor('player_threes', pete ?? null, nbaKeys).value, 4);
  assert.equal(statFor('player_rebounds', pete ?? null, nbaKeys).value, 3);
  assert.equal(statFor('player_steals', pete ?? null, nbaKeys).value, 2);
  assert.equal(statFor('player_blocks', pete ?? null, nbaKeys).value, 1);
  const nhl = parseBoxScore(JSON.parse(readFileSync(join(root, 'nhl-summary.json'), 'utf8')));
  const crosby = nhl.find((line) => line.name === 'Sidney Crosby');
  const goalie = nhl.find((line) => line.name === 'Sergei Murashov');
  const nhlKeys = keysOf(nhl);
  assert.equal(statFor('player_goal_scorer_anytime', crosby ?? null, nhlKeys).value, 1);
  assert.equal(statFor('player_points', crosby ?? null, nhlKeys).value, 1);
  assert.equal(statFor('player_shots_on_goal', crosby ?? null, nhlKeys).value, 4);
  assert.equal(statFor('player_total_saves', goalie ?? null, nhlKeys).value, 22);
  assert.equal(statFor('player_power_play_points', crosby ?? null, nhlKeys).known, false);
  const mlb = parseBoxScore(JSON.parse(readFileSync(join(root, 'mlb-summary.json'), 'utf8')));
  const rice = mlb.find((line) => line.name === 'Ben Rice');
  const pitcher = mlb.find((line) => line.name === 'Ryan Weathers');
  const mlbKeys = keysOf(mlb);
  assert.equal(statFor('batter_hits', rice ?? null, mlbKeys).value, 1);
  assert.equal(statFor('batter_home_runs', rice ?? null, mlbKeys).value, 1);
  assert.equal(statFor('batter_rbis', rice ?? null, mlbKeys).value, 2);
  assert.equal(statFor('pitcher_strikeouts', pitcher ?? null, mlbKeys).value, 4);
  assert.equal(statFor('batter_total_bases', rice ?? null, mlbKeys).known, false);
  assert.equal(statFor('batter_stolen_bases', rice ?? null, mlbKeys).known, false);
  const epl = parseBoxScore(JSON.parse(readFileSync(join(root, 'epl-summary.json'), 'utf8')));
  const scorer = epl.find((line) => line.name === 'Kiernan Dewsbury-Hall');
  const eplKeys = keysOf(epl);
  assert.equal(statFor('player_goal_scorer_anytime', scorer ?? null, eplKeys).value, 1);
  assert.equal(statFor('player_shots', scorer ?? null, eplKeys).value, 4);
  assert.equal(statFor('player_shots_on_target', scorer ?? null, eplKeys).value, 4);
  assert.equal(statFor('player_assists', scorer ?? null, eplKeys).value, 0);
  assert.equal(statFor('player_to_receive_card', scorer ?? null, eplKeys).value, 0);
  assert.equal(gradeLeg(final({ market: 'prop', side: 'Over', line: 0.5, played: false, stat: null })).result, 'void');
  for (const key of Object.keys(PROP_STAT_MAP)) assert.equal(typeof key, 'string');
});

test('a completed cached event is not fetched again', async () => {
  const previous = process.env.PARLAY_REVIEW_DB;
  process.env.PARLAY_REVIEW_DB = ':memory:';
  const db = openReviewDb(resolveDataPaths());
  assert.ok(db);
  migrate(db);
  const now = stampIso();
  upsertRun(db, {
    run_id: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    source_path: 'runs/history/run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/slate.json',
    source_kind: 'history',
    content_hash: 'abc',
    schema_version: 1,
    provenance: 'structured',
    status: 'succeeded',
    started_at: now,
    saved_at: now,
    slate_day: '2026-12-07',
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
    sports_json: '["Football"]',
    leg_count: 1,
    parlay_count: 0,
    input_tokens: null,
    output_tokens: null,
    raw_snapshot: null,
    grade_state: 'ungraded',
    graded_at: null,
    imported_at: now,
    updated_at: now,
  });
  db.run(
    `INSERT INTO predicted_legs (
      leg_id, run_id, decision_id, board_kind, sport, league, odds_key, event_id, espn_event_id, kickoff,
      matchup, team, opponent, market, selection, side, action, confidence_tier, slip, rationale, eligibility, gradeable, american_price
    ) VALUES (
      'leg_aaaaaaaaaaaaaaaaaaaaaaaa', 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'e1', 'games', 'Football', 'NFL',
      'americanfootball_nfl', 'e1', '401', '2026-12-07T18:00:00Z', 'A vs B', 'Kansas City Chiefs', 'Raiders',
      'moneyline', 'Kansas City Chiefs', NULL, 'take', 'ge90', 'Take', '', '', 1, -150
    )`,
  );
  db.run(
    `INSERT INTO espn_events (
      espn_event_id, odds_key, scoreboard_day, start_at, state, status_name, completed,
      home_name, away_name, home_score, away_score, fetched_at, final_at, final_refetched
    ) VALUES ('401', 'americanfootball_nfl', '20261207', '2026-12-07T18:00:00Z', 'post', 'STATUS_FINAL', 1,
      'Raiders', 'Kansas City Chiefs', 20, 27, ?, ?, 1)`,
    [now, new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z')],
  );
  let calls = 0;
  const provider = createFakeProvider({
    onScoreboard: () => {
      calls += 1;
    },
    events: [],
  });
  const result = await fetchOutcomes(db, provider, {
    runId: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  });
  assert.equal(calls, 0);
  assert.equal(result.settled, 1);
  const outcome = db.get<{ result: string }>('SELECT result FROM leg_outcomes WHERE leg_id = ?', [
    'leg_aaaaaaaaaaaaaaaaaaaaaaaa',
  ]);
  assert.equal(outcome?.result, 'win');
  closeReviewHandle(db);
  if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
  else process.env.PARLAY_REVIEW_DB = previous;
});

test('Review outcome matching uses the exact-kickoff fallback for a same-team doubleheader', async () => {
  const previous = process.env.PARLAY_REVIEW_DB;
  process.env.PARLAY_REVIEW_DB = ':memory:';
  const db = openReviewDb(resolveDataPaths());
  assert.ok(db);
  migrate(db);
  const now = stampIso();
  const runId = 'run_ffffffffffffffffffffffffffffffff';
  upsertRun(db, {
    run_id: runId,
    source_path: `runs/history/${runId}/slate.json`,
    source_kind: 'history',
    content_hash: 'abc',
    schema_version: 1,
    provenance: 'structured',
    status: 'succeeded',
    started_at: now,
    saved_at: now,
    slate_day: '2026-12-07',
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
    sports_json: '["Baseball"]',
    leg_count: 1,
    parlay_count: 0,
    input_tokens: null,
    output_tokens: null,
    raw_snapshot: null,
    grade_state: 'ungraded',
    graded_at: null,
    imported_at: now,
    updated_at: now,
  });
  db.run(
    `INSERT INTO predicted_legs (
      leg_id, run_id, decision_id, board_kind, sport, league, odds_key, event_id, espn_event_id, kickoff,
      matchup, team, opponent, team_espn_id, opponent_espn_id, market, selection, action, confidence_tier,
      slip, rationale, eligibility, gradeable, american_price
    ) VALUES (
      'leg_ffffffffffffffffffffffff', ?, 'dh', 'games', 'Baseball', 'MLB', 'baseball_mlb', 'dh', NULL,
      '2026-12-07T17:05:00Z', 'New York Yankees @ Boston Red Sox', 'New York Yankees', 'Boston Red Sox',
      '10', '20', 'moneyline', 'New York Yankees', 'take', 'ge90', 'Take', '', '', 1, -150
    )`,
    [runId],
  );
  const events = [
    {
      espnEventId: '501',
      oddsKey: 'baseball_mlb',
      startAt: '2026-12-07T17:05:00Z',
      state: 'post' as const,
      statusName: 'STATUS_FINAL',
      completed: true,
      home: { espnId: '10', name: 'New York Yankees', score: 5 },
      away: { espnId: '20', name: 'Boston Red Sox', score: 3 },
      periods: null,
    },
    {
      espnEventId: '502',
      oddsKey: 'baseball_mlb',
      startAt: '2026-12-07T23:10:00Z',
      state: 'post' as const,
      statusName: 'STATUS_FINAL',
      completed: true,
      home: { espnId: '10', name: 'New York Yankees', score: 7 },
      away: { espnId: '20', name: 'Boston Red Sox', score: 1 },
      periods: null,
    },
  ];
  const provider = createFakeProvider({ events });
  const result = await fetchOutcomes(db, provider, { runId });
  assert.equal(result.settled, 1);
  const outcome = db.get<{ result: string; espn_event_id: string; match_method: string }>(
    'SELECT result, espn_event_id, match_method FROM leg_outcomes WHERE leg_id = ?',
    ['leg_ffffffffffffffffffffffff'],
  );
  assert.equal(outcome?.result, 'win');
  assert.equal(outcome?.espn_event_id, '501');
  assert.equal(outcome?.match_method, 'kickoff-exact');
  closeReviewHandle(db);
  if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
  else process.env.PARLAY_REVIEW_DB = previous;
});

test('the run record counts takes and keeps shadow legs separate', () => {
  const previous = process.env.PARLAY_REVIEW_DB;
  process.env.PARLAY_REVIEW_DB = ':memory:';
  const db = openReviewDb(resolveDataPaths());
  assert.ok(db);
  migrate(db);
  const now = stampIso();
  upsertRun(db, {
    run_id: 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    source_path: 'runs/history/run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/slate.json',
    source_kind: 'history',
    content_hash: 'abc',
    schema_version: 1,
    provenance: 'structured',
    status: 'succeeded',
    started_at: now,
    saved_at: now,
    slate_day: '2026-12-07',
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
    sports_json: '["Football"]',
    leg_count: 2,
    parlay_count: 0,
    input_tokens: null,
    output_tokens: null,
    raw_snapshot: null,
    grade_state: 'graded',
    graded_at: now,
    imported_at: now,
    updated_at: now,
  });
  for (const [id, action, result] of [
    ['leg_bbbbbbbbbbbbbbbbbbbbbbbb', 'take', 'win'],
    ['leg_cccccccccccccccccccccccc', 'lean', 'loss'],
  ] as const) {
    db.run(
      `INSERT INTO predicted_legs (
        leg_id, run_id, decision_id, board_kind, sport, event_id, kickoff, matchup, team, opponent,
        market, selection, action, confidence_tier, slip, rationale, eligibility, gradeable, american_price
      ) VALUES (?, 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', ?, 'games', 'Football', 'e', '2026-12-07T18:00:00Z', 'm', 'Home', 'Away', 'moneyline', 'Home', ?, 'ge90', 'Take', '', '', 1, -110)`,
      [id, id, action],
    );
    db.run(
      `INSERT INTO leg_outcomes (leg_id, result, source, auto_result, grader_version, updated_at) VALUES (?, ?, 'auto_api', ?, 'grade-v1', ?)`,
      [id, result, result, now],
    );
  }
  const card = db.get<{ wins: number; losses: number; shadow_wins: number; shadow_losses: number }>(
    'SELECT wins, losses, shadow_wins, shadow_losses FROM v_run_scorecard WHERE run_id = ?',
    ['run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'],
  );
  assert.equal(card?.wins, 1);
  assert.equal(card?.losses, 0);
  assert.equal(card?.shadow_wins, 0);
  assert.equal(card?.shadow_losses, 1);
  closeReviewHandle(db);
  if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
  else process.env.PARLAY_REVIEW_DB = previous;
});

test('the scorecard keeps derived spread flips separate from ordinary takes', () => {
  const previous = process.env.PARLAY_REVIEW_DB;
  process.env.PARLAY_REVIEW_DB = ':memory:';
  const db = openReviewDb(resolveDataPaths());
  assert.ok(db);
  migrate(db);
  const now = stampIso();
  const runId = 'run_dddddddddddddddddddddddddddddddd';
  upsertRun(db, {
    run_id: runId,
    source_path: `runs/history/${runId}/slate.json`,
    source_kind: 'history',
    content_hash: 'abc',
    schema_version: 1,
    provenance: 'structured',
    status: 'succeeded',
    started_at: now,
    saved_at: now,
    slate_day: '2026-12-07',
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
    sports_json: '["Football"]',
    leg_count: 2,
    parlay_count: 0,
    input_tokens: null,
    output_tokens: null,
    raw_snapshot: null,
    grade_state: 'graded',
    graded_at: now,
    imported_at: now,
    updated_at: now,
  });
  for (const [id, derived] of [
    ['leg_dddddddddddddddddddddddddd', null],
    ['leg_eeeeeeeeeeeeeeeeeeeeeeeeee', 'spread-flip'],
  ] as const) {
    db.run(
      `INSERT INTO predicted_legs (
        leg_id, run_id, decision_id, board_kind, sport, event_id, kickoff, matchup, team, opponent,
        market, selection, action, confidence_tier, slip, rationale, eligibility, gradeable, american_price,
        derived_from
      ) VALUES (?, ?, ?, 'games', 'Football', 'e', '2026-12-07T18:00:00Z', 'm', 'Home', 'Away', 'spread',
        'Home', 'take', 'ge90', 'Take', '', '', 1, -110, ?)`,
      [id, runId, id, derived],
    );
    db.run(
      `INSERT INTO leg_outcomes (leg_id, result, source, auto_result, grader_version, updated_at) VALUES (?, 'win', 'auto_api', 'win', 'grade-v1', ?)`,
      [id, now],
    );
  }
  const card = db.get<{
    wins: number;
    losses: number;
    net_units: number;
    flip_wins: number;
    flip_losses: number;
    flip_net_units: number;
  }>('SELECT wins, losses, net_units, flip_wins, flip_losses, flip_net_units FROM v_run_scorecard WHERE run_id = ?', [
    runId,
  ]);
  assert.equal(card?.wins, 1);
  assert.equal(card?.losses, 0);
  assert.equal(card?.flip_wins, 1);
  assert.equal(card?.flip_losses, 0);
  assert.ok(card && Math.abs(card.net_units - 100 / 110) < 1e-12);
  assert.ok(card && Math.abs(card.flip_net_units - 100 / 110) < 1e-12);
  closeReviewHandle(db);
  if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
  else process.env.PARLAY_REVIEW_DB = previous;
});

test('list unmatched counts taken pending legs with no event, not shadow pending', () => {
  const previous = process.env.PARLAY_REVIEW_DB;
  process.env.PARLAY_REVIEW_DB = ':memory:';
  const db = openReviewDb(resolveDataPaths());
  assert.ok(db);
  migrate(db);
  const now = stampIso();
  const runId = 'run_gggggggggggggggggggggggggggggggg';
  upsertRun(db, {
    run_id: runId,
    source_path: `runs/history/${runId}/slate.json`,
    source_kind: 'history',
    content_hash: 'abc',
    schema_version: 1,
    provenance: 'structured',
    status: 'succeeded',
    started_at: now,
    saved_at: now,
    slate_day: '2026-12-07',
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
    sports_json: '["Football"]',
    leg_count: 2,
    parlay_count: 0,
    input_tokens: null,
    output_tokens: null,
    raw_snapshot: null,
    grade_state: 'ungraded',
    graded_at: null,
    imported_at: now,
    updated_at: now,
  });
  for (const [id, action] of [
    ['leg_gggggggggggggggggggggggg', 'take'],
    ['leg_hhhhhhhhhhhhhhhhhhhhhhhh', 'lean'],
  ] as const) {
    db.run(
      `INSERT INTO predicted_legs (
        leg_id, run_id, decision_id, board_kind, sport, event_id, kickoff, matchup, team, opponent,
        market, selection, action, confidence_tier, slip, rationale, eligibility, gradeable, american_price
      ) VALUES (?, ?, ?, 'games', 'Football', 'e', '2026-12-07T18:00:00Z', 'm', 'Home', 'Away', 'moneyline',
        'Home', ?, 'ge90', 'Take', '', '', 1, -110)`,
      [id, runId, id, action],
    );
  }
  const rows = listReviewRuns(db, {
    cursor: null,
    limit: 20,
    grade: null,
    sport: null,
    model: null,
    from: null,
    to: null,
    tag: null,
  });
  const row = rows.find((item) => item.run_id === runId);
  assert.equal(row?.unmatched, 1);
  closeReviewHandle(db);
  if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
  else process.env.PARLAY_REVIEW_DB = previous;
});

test('detail legs are not silently truncated at 500', () => {
  const previous = process.env.PARLAY_REVIEW_DB;
  process.env.PARLAY_REVIEW_DB = ':memory:';
  const db = openReviewDb(resolveDataPaths());
  assert.ok(db);
  migrate(db);
  const now = stampIso();
  const runId = 'run_iiiiiiiiiiiiiiiiiiiiiiiiiiiiiiii';
  upsertRun(db, {
    run_id: runId,
    source_path: `runs/history/${runId}/slate.json`,
    source_kind: 'history',
    content_hash: 'abc',
    schema_version: 1,
    provenance: 'structured',
    status: 'succeeded',
    started_at: now,
    saved_at: now,
    slate_day: '2026-12-07',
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
    sports_json: '["Football"]',
    leg_count: 600,
    parlay_count: 0,
    input_tokens: null,
    output_tokens: null,
    raw_snapshot: null,
    grade_state: 'ungraded',
    graded_at: null,
    imported_at: now,
    updated_at: now,
  });
  for (let index = 0; index < 600; index += 1) {
    const id = `leg_${index.toString(16).padStart(24, '0')}`;
    db.run(
      `INSERT INTO predicted_legs (
        leg_id, run_id, decision_id, board_kind, sport, event_id, kickoff, matchup, team, opponent,
        market, selection, action, confidence_tier, slip, rationale, eligibility, gradeable, american_price
      ) VALUES (?, ?, ?, 'games', 'Football', ?, '2026-12-07T18:00:00Z', 'm', 'Home', 'Away', 'moneyline',
        'Home', 'take', 'ge90', 'Take', '', '', 1, -110)`,
      [id, runId, id, `e-${index}`],
    );
  }
  const legs = loadLegs(db, runId);
  assert.equal(legs.length, 600);
  closeReviewHandle(db);
  if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
  else process.env.PARLAY_REVIEW_DB = previous;
});

function keysOf(lines: { stats: Record<string, number> }[]) {
  const keys = new Set<string>();
  for (const line of lines) for (const key of Object.keys(line.stats)) keys.add(key);
  return keys;
}
