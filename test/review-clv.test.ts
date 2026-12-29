import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveDataPaths } from '../core/paths.js';
import type { OddsCacheRecordLike } from '../grading/clv.js';
import { refreshRun } from '../review/analytics/facts.js';
import type { ReviewDb } from '../review/db.js';
import { closeReviewHandle, openReviewDb } from '../review/db.js';
import { migrate, userVersion } from '../review/migrations.js';
import { createFakeProvider } from '../review/outcomes/fake.js';
import { closingLineSummary } from '../review/repo/analytics.js';
import { fetchOutcomes } from '../review/service.js';

const RUN = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const LEG = 'leg_aaaaaaaaaaaaaaaaaaaaaaaa';

function open(through?: number) {
  const previous = process.env.PARLAY_REVIEW_DB;
  process.env.PARLAY_REVIEW_DB = ':memory:';
  const db = openReviewDb(resolveDataPaths());
  assert.ok(db);
  migrate(db, through);
  return {
    db,
    restore() {
      closeReviewHandle(db);
      if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
      else process.env.PARLAY_REVIEW_DB = previous;
    },
  };
}

function insertRun(db: ReviewDb) {
  db.run(
    `INSERT INTO runs (
      run_id, source_path, source_kind, content_hash, provenance, status, saved_at,
      model, odds_source, config_fingerprint, sports_json, imported_at, updated_at
    ) VALUES (?, 'history/x', 'history', 'h', 'structured', 'succeeded', '2026-06-02T00:00:00Z',
      'jev', 'books', 'fp', '[]', '2026-06-02T00:00:00Z', '2026-06-02T00:00:00Z')`,
    [RUN],
  );
}

test('migration 7 keeps rows written at user_version 6 and leaves CLV null', () => {
  const opened = open(6);
  try {
    assert.equal(userVersion(opened.db), 6);
    const before = opened.db.all<{ name: string }>('PRAGMA table_info(predicted_legs)').map((row) => row.name);
    assert.equal(before.includes('clv_pct'), false);
    insertRun(opened.db);
    opened.db.run(
      `INSERT INTO predicted_legs (
        leg_id, run_id, decision_id, board_kind, sport, event_id, kickoff, matchup, team, opponent,
        market, selection, action, confidence_tier, slip, rationale, eligibility, gradeable
      ) VALUES (?, ?, 'd', 'games', 'Football', 'evt1', '2026-06-01T18:00:00Z', 'm', 'Chiefs', 'Raiders',
        'moneyline', 'Chiefs', 'take', 'ge90', 'Take', '', '', 1)`,
      [LEG, RUN],
    );
    opened.db.run(
      `INSERT INTO leg_outcomes (leg_id, result, source, auto_result, grader_version, updated_at)
       VALUES (?, 'win', 'auto_api', 'win', 'grade-v1', '2026-06-02T00:00:00Z')`,
      [LEG],
    );
    opened.db.run(
      `INSERT INTO analytics_leg_facts (
        leg_id, run_id, sport_id, sport, market, action, result, market_prob_kind,
        confidence_tier, odds_bucket, kickoff, kickoff_day
      ) VALUES (?, ?, 'football', 'Football', 'moneyline', 'take', 'win', 'fair', 'ge90', 'fav',
        '2026-06-01T18:00:00Z', '2026-06-01')`,
      [LEG, RUN],
    );
    migrate(opened.db);
    assert.equal(userVersion(opened.db), 7);
    const leg = opened.db.get<{ team: string; clv_pct: number | null; beat_close: number | null }>(
      'SELECT team, clv_pct, beat_close FROM predicted_legs WHERE leg_id = ?',
      [LEG],
    );
    assert.equal(leg?.team, 'Chiefs');
    assert.equal(leg?.clv_pct, null);
    assert.equal(leg?.beat_close, null);
    const fact = opened.db.get<{ sport: string; clv_pct: number | null; beat_close: number | null }>(
      'SELECT sport, clv_pct, beat_close FROM analytics_leg_facts WHERE leg_id = ?',
      [LEG],
    );
    assert.equal(fact?.sport, 'Football');
    assert.equal(fact?.clv_pct, null);
    assert.equal(fact?.beat_close, null);
    const outcome = opened.db.get<{ result: string }>('SELECT result FROM leg_outcomes WHERE leg_id = ?', [LEG]);
    assert.equal(outcome?.result, 'win');
  } finally {
    opened.restore();
  }
});

function closingRecord(price: number): OddsCacheRecordLike {
  return {
    savedAt: '2026-12-20T17:45:00Z',
    request: '/v4/sports/americanfootball_nfl/odds?regions=us&markets=h2h',
    source: 'books',
    body: [
      {
        id: 'evt1',
        commence_time: '2026-12-20T18:00:00Z',
        home_team: 'Las Vegas Raiders',
        away_team: 'Kansas City Chiefs',
        bookmakers: [
          {
            key: 'fanduel',
            title: 'FanDuel',
            markets: [{ key: 'h2h', outcomes: [{ name: 'Kansas City Chiefs', price }] }],
          },
        ],
      },
    ],
  };
}

function gradedLeg(
  db: ReviewDb,
  input: { id: string; eventId: string; espnId: string; team: string; opponent: string },
) {
  db.run(
    `INSERT INTO predicted_legs (
      leg_id, run_id, decision_id, board_kind, sport, league, odds_key, event_id, espn_event_id, kickoff,
      matchup, team, opponent, market, selection, side, action, confidence_tier, slip, rationale, eligibility,
      gradeable, book, american_price, implied_prob
    ) VALUES (
      ?, ?, ?, 'games', 'Football', 'NFL', 'americanfootball_nfl', ?, ?, '2026-12-20T18:00:00Z',
      'm', ?, ?, 'moneyline', ?, NULL, 'take', 'ge90', 'Take', '', '', 1, 'FanDuel', -150, 0.6
    )`,
    [input.id, RUN, input.eventId, input.eventId, input.espnId, input.team, input.opponent, input.team],
  );
  db.run(
    `INSERT INTO espn_events (
      espn_event_id, odds_key, scoreboard_day, start_at, state, status_name, completed,
      home_name, away_name, home_score, away_score, fetched_at, final_at, final_refetched
    ) VALUES (?, 'americanfootball_nfl', '20261220', '2026-12-20T18:00:00Z', 'post', 'STATUS_FINAL', 1,
      ?, ?, 10, 20, '2026-12-21T00:00:00Z', '2026-12-21T00:00:00Z', 1)`,
    [input.espnId, input.opponent, input.team],
  );
}

test('a graded leg stores CLV from the closing price and null when no close exists', async () => {
  const opened = open();
  try {
    insertRun(opened.db);
    gradedLeg(opened.db, {
      id: LEG,
      eventId: 'evt1',
      espnId: '401',
      team: 'Kansas City Chiefs',
      opponent: 'Las Vegas Raiders',
    });
    gradedLeg(opened.db, {
      id: 'leg_bbbbbbbbbbbbbbbbbbbbbbbb',
      eventId: 'evt-missing',
      espnId: '402',
      team: 'Other Club',
      opponent: 'Other Away',
    });
    let calls = 0;
    const result = await fetchOutcomes(
      opened.db,
      createFakeProvider({
        onScoreboard: () => {
          calls += 1;
        },
        events: [],
      }),
      {
        runId: RUN,
        closingRecords: [closingRecord(-160)],
      },
    );
    assert.equal(calls, 0);
    assert.equal(result.settled, 2);
    const priced = opened.db.get<{ result: string; clv_pct: number | null; beat_close: number | null }>(
      `SELECT o.result, l.clv_pct, l.beat_close
       FROM predicted_legs l JOIN leg_outcomes o ON o.leg_id = l.leg_id
       WHERE l.leg_id = ?`,
      [LEG],
    );
    assert.equal(priced?.result, 'win');
    assert.ok(priced?.clv_pct != null && Math.abs(priced.clv_pct - 100 / 65) < 1e-9);
    assert.equal(priced?.beat_close, 1);
    const missing = opened.db.get<{ clv_pct: number | null; beat_close: number | null }>(
      'SELECT clv_pct, beat_close FROM predicted_legs WHERE leg_id = ?',
      ['leg_bbbbbbbbbbbbbbbbbbbbbbbb'],
    );
    assert.equal(missing?.clv_pct, null);
    assert.equal(missing?.beat_close, null);
  } finally {
    opened.restore();
  }
});

function insertLeg(
  db: ReviewDb,
  input: {
    id: string;
    eventId: string;
    espnId: string;
    team: string;
    opponent: string;
    market: 'moneyline' | 'spread' | 'total';
    side: string | null;
    line?: number | null;
    marketKey?: string | null;
    sport?: string;
    league?: string;
    oddsKey?: string;
    price?: number;
    impliedProb?: number;
  },
) {
  const sport = input.sport ?? 'Football';
  const league = input.league ?? 'NFL';
  const oddsKey = input.oddsKey ?? 'americanfootball_nfl';
  db.run(
    `INSERT INTO predicted_legs (
      leg_id, run_id, decision_id, board_kind, sport, league, odds_key, event_id, espn_event_id, kickoff,
      matchup, team, opponent, market, market_key, selection, side, line, action, confidence_tier, slip,
      rationale, eligibility, gradeable, book, american_price, implied_prob
    ) VALUES (
      ?, ?, ?, 'games', ?, ?, ?, ?, ?, '2026-12-20T18:00:00Z',
      'm', ?, ?, ?, ?, ?, ?, ?, 'take', 'ge90', 'Take', '', '', 1, 'FanDuel', ?, ?
    )`,
    [
      input.id,
      RUN,
      input.id,
      sport,
      league,
      oddsKey,
      input.eventId,
      input.espnId,
      input.team,
      input.opponent,
      input.market,
      input.marketKey ?? null,
      input.team,
      input.side,
      input.line ?? null,
      input.price ?? -150,
      input.impliedProb ?? 0.6,
    ],
  );
  db.run(
    `INSERT INTO espn_events (
      espn_event_id, odds_key, scoreboard_day, start_at, state, status_name, completed,
      home_name, away_name, home_score, away_score, fetched_at, final_at, final_refetched
    ) VALUES (?, ?, '20261220', '2026-12-20T18:00:00Z', 'post', 'STATUS_FINAL', 1,
      ?, ?, 10, 20, '2026-12-21T00:00:00Z', '2026-12-21T00:00:00Z', 1)`,
    [input.espnId, oddsKey, input.opponent, input.team],
  );
}

test('a spread favorite stores CLV from the team price at that point', async () => {
  const opened = open();
  try {
    insertRun(opened.db);
    insertLeg(opened.db, {
      id: 'leg_spread_favorite_close',
      eventId: 'evt-spread',
      espnId: '501',
      team: 'Kansas City Chiefs',
      opponent: 'Las Vegas Raiders',
      market: 'spread',
      side: 'favorite',
      line: -3.5,
    });
    insertLeg(opened.db, {
      id: 'leg_spread_other_point',
      eventId: 'evt-spread',
      espnId: '502',
      team: 'Kansas City Chiefs',
      opponent: 'Las Vegas Raiders',
      market: 'spread',
      side: 'favorite',
      line: -7.5,
    });
    const record: OddsCacheRecordLike = {
      savedAt: '2026-12-20T17:45:00Z',
      request: '/v4/sports/americanfootball_nfl/odds?regions=us&markets=spreads',
      source: 'books',
      body: [
        {
          id: 'evt-spread',
          commence_time: '2026-12-20T18:00:00Z',
          home_team: 'Las Vegas Raiders',
          away_team: 'Kansas City Chiefs',
          bookmakers: [
            {
              key: 'fanduel',
              title: 'FanDuel',
              markets: [
                {
                  key: 'spreads',
                  outcomes: [
                    { name: 'Kansas City Chiefs', price: -160, point: -3.5 },
                    { name: 'Las Vegas Raiders', price: -110, point: 3.5 },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
    await fetchOutcomes(opened.db, createFakeProvider({ events: [] }), { runId: RUN, closingRecords: [record] });
    const priced = opened.db.get<{ clv_pct: number | null; beat_close: number | null }>(
      'SELECT clv_pct, beat_close FROM predicted_legs WHERE leg_id = ?',
      ['leg_spread_favorite_close'],
    );
    assert.ok(priced?.clv_pct != null && Math.abs(priced.clv_pct - 100 / 65) < 1e-9);
    assert.equal(priced?.beat_close, 1);
    const other = opened.db.get<{ clv_pct: number | null; beat_close: number | null }>(
      'SELECT clv_pct, beat_close FROM predicted_legs WHERE leg_id = ?',
      ['leg_spread_other_point'],
    );
    assert.equal(other?.clv_pct, null);
    assert.equal(other?.beat_close, null);
  } finally {
    opened.restore();
  }
});

test('a podium pick does not take the race-win price, and the same phrase still closes', async () => {
  const opened = open();
  try {
    insertRun(opened.db);
    const phrase = 'to finish on the podium';
    const driver = 'Max Verstappen';
    const race = 'Monaco Grand Prix';
    const leg = {
      team: driver,
      opponent: race,
      market: 'moneyline' as const,
      side: phrase,
      marketKey: 'podium',
      sport: 'Formula 1',
      league: 'F1',
      oddsKey: 'motorsport_f1',
      price: -300,
      impliedProb: 0.75,
    };
    insertLeg(opened.db, {
      ...leg,
      id: 'leg_f1_podium_close',
      eventId: 'race:podium',
      espnId: '601',
    });
    insertLeg(opened.db, {
      ...leg,
      id: 'leg_f1_podium_win_event',
      eventId: 'race:win',
      espnId: '602',
    });
    const outcome = (price: number, description: string) => ({ name: driver, price, description });
    const event = (id: string, outcomes: { name: string; price: number; description: string }[]) => ({
      id,
      commence_time: '2026-12-20T18:00:00Z',
      home_team: driver,
      away_team: race,
      bookmakers: [{ key: 'fanduel', title: 'FanDuel', markets: [{ key: 'h2h', outcomes }] }],
    });
    const record: OddsCacheRecordLike = {
      savedAt: '2026-12-20T17:45:00Z',
      request: '/v4/sports/motorsport_f1/odds?regions=us&markets=h2h',
      source: 'books',
      body: [
        event('race:win', [outcome(-150, 'to win the race')]),
        event('race:podium', [outcome(-200, 'to win the race'), outcome(-400, phrase)]),
      ],
    };
    await fetchOutcomes(opened.db, createFakeProvider({ events: [] }), { runId: RUN, closingRecords: [record] });
    const priced = opened.db.get<{ clv_pct: number | null; beat_close: number | null }>(
      'SELECT clv_pct, beat_close FROM predicted_legs WHERE leg_id = ?',
      ['leg_f1_podium_close'],
    );
    assert.ok(priced?.clv_pct != null && Math.abs(priced.clv_pct - 5) < 1e-9);
    assert.equal(priced?.beat_close, 1);
    const winEvent = opened.db.get<{ clv_pct: number | null; beat_close: number | null }>(
      'SELECT clv_pct, beat_close FROM predicted_legs WHERE leg_id = ?',
      ['leg_f1_podium_win_event'],
    );
    assert.equal(winEvent?.clv_pct, null);
    assert.equal(winEvent?.beat_close, null);
  } finally {
    opened.restore();
  }
});

const FILTER = {
  from: '2026-06-01',
  to: '2026-06-30',
  model: null,
  prompt: null,
  markets: ['moneyline', 'spread', 'total', 'prop'],
  actions: ['take'],
  league: null,
  minSample: 15,
};

function factLeg(
  db: ReviewDb,
  input: { id: string; sport: string; kickoff: string; action?: string; clv: number | null; beat: 0 | 1 | null },
) {
  db.run(
    `INSERT INTO predicted_legs (
      leg_id, run_id, decision_id, board_kind, sport, league, event_id, kickoff, matchup, team, opponent,
      market, selection, action, confidence_tier, slip, rationale, eligibility, gradeable, clv_pct, beat_close
    ) VALUES (?, ?, ?, 'games', ?, 'NFL', 'e', ?, 'm', 'Home', 'Away', 'moneyline', 'Home', ?, 'ge90', 'Take', '', '', 1, ?, ?)`,
    [input.id, RUN, input.id, input.sport, input.kickoff, input.action ?? 'take', input.clv, input.beat],
  );
  db.run(
    `INSERT INTO leg_outcomes (leg_id, result, source, auto_result, grader_version, updated_at)
     VALUES (?, 'win', 'auto_api', 'win', 'grade-v1', '2026-06-02T00:00:00Z')`,
    [input.id],
  );
}

test('analytics SQL averages CLV and the beat rate for the same sport and window', () => {
  const opened = open();
  try {
    insertRun(opened.db);
    factLeg(opened.db, {
      id: 'leg_aaaaaaaaaaaaaaaaaaaaaaaa',
      sport: 'Football',
      kickoff: '2026-06-01T18:00:00Z',
      clv: 3.2,
      beat: 1,
    });
    factLeg(opened.db, {
      id: 'leg_bbbbbbbbbbbbbbbbbbbbbbbb',
      sport: 'Football',
      kickoff: '2026-06-02T18:00:00Z',
      clv: -1.1,
      beat: 0,
    });
    factLeg(opened.db, {
      id: 'leg_cccccccccccccccccccccccc',
      sport: 'Hockey',
      kickoff: '2026-06-03T18:00:00Z',
      clv: 10,
      beat: 1,
    });
    factLeg(opened.db, {
      id: 'leg_dddddddddddddddddddddddd',
      sport: 'Football',
      kickoff: '2026-01-15T18:00:00Z',
      clv: 8,
      beat: 1,
    });
    factLeg(opened.db, {
      id: 'leg_eeeeeeeeeeeeeeeeeeeeeeee',
      sport: 'Football',
      kickoff: '2026-06-04T18:00:00Z',
      clv: null,
      beat: null,
    });
    factLeg(opened.db, {
      id: 'leg_ffffffffffffffffffffffff',
      sport: 'Football',
      kickoff: '2026-06-05T18:00:00Z',
      action: 'pass',
      clv: 100,
      beat: 1,
    });
    refreshRun(opened.db, RUN);
    const football = closingLineSummary(opened.db, { ...FILTER, sportId: 'football' });
    assert.equal(football.n, 2);
    assert.ok(football.avgPct != null && Math.abs(football.avgPct - 1.05) < 1e-9);
    assert.equal(football.beatRate, 0.5);
    const june = closingLineSummary(opened.db, FILTER);
    assert.equal(june.n, 3);
    assert.ok(june.avgPct != null && Math.abs(june.avgPct - (3.2 - 1.1 + 10) / 3) < 1e-9);
    assert.ok(june.beatRate != null && Math.abs(june.beatRate - 2 / 3) < 1e-9);
    const none = closingLineSummary(opened.db, { ...FILTER, from: '2020-01-01', to: '2020-01-02' });
    assert.deepEqual(none, { avgPct: null, beatRate: null, n: 0 });
  } finally {
    opened.restore();
  }
});
