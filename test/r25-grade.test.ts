import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { type CollectedDecision, collectDecisions } from '../grading/collect.js';
import { gradeDecisions, mergeGradeFile } from '../grading/grade-run.js';
import type { ResultsProvider } from '../grading/provider.js';
import { createFixtureProvider } from '../grading/provider.js';
import { runGrade } from '../scripts/grade.js';
import type { SavedSlate } from '../shared/saved-slate.js';

const exec = promisify(execFile);
const fixtureDir = join(process.cwd(), 'test', 'fixtures', 'espn', 'r25');
const signal = new AbortController().signal;

function decision(partial: Partial<CollectedDecision>): CollectedDecision {
  return {
    id: 'x',
    eventId: 'evt',
    market: 'moneyline',
    marketKey: null,
    matchup: '',
    team: 'Kansas City Chiefs',
    opponent: 'Las Vegas Raiders',
    player: null,
    side: null,
    point: null,
    kickoff: '2026-12-20T18:00:00Z',
    book: 'FanDuel',
    americanPrice: -150,
    implied: 0.6,
    slip: 'Take',
    action: 'take',
    comment: '',
    confidence: 0.85,
    verdict: 'supported',
    quoteAt: '2026-12-20T17:00:00Z',
    inputHash: 'h1',
    provider: 'jev',
    promptVersion: null,
    derivedFrom: null,
    sport: 'Football',
    league: 'NFL',
    teamEspnId: '12',
    opponentEspnId: '13',
    sportLabel: 'Football',
    leagueLabel: 'NFL',
    raw: {},
    ...partial,
  };
}

test('r25 fixtures: provider parses the synthetic ESPN scoreboards and summary', async () => {
  const provider = await createFixtureProvider(fixtureDir);
  const nfl = await provider.scoreboard('americanfootball_nfl', '20261220', signal);
  assert.equal(nfl.length, 1);
  assert.equal(nfl[0]?.away.score, 27);
  const dayBefore = await provider.scoreboard('americanfootball_nfl', '20261219', signal);
  assert.equal(dayBefore.length, 0);
  const box = await provider.boxScore('americanfootball_nfl', 'r25nfl1', signal);
  assert.ok(box?.some((line) => line.name === 'Travis Kelce' && line.stats.receptions === 6));
  assert.ok(box?.some((line) => line.name === 'Isiah Pacheco' && line.played === false));
  assert.equal(await provider.boxScore('americanfootball_nfl', 'nope', signal), null);
});

test('gradeDecisions over fixtures: every market, draw, F1, states, doubleheader', async () => {
  const provider = await createFixtureProvider(fixtureDir);
  const decisions: CollectedDecision[] = [
    decision({ id: 'ml-win' }),
    decision({
      id: 'ml-loss',
      team: 'Las Vegas Raiders',
      opponent: 'Kansas City Chiefs',
      teamEspnId: '13',
      opponentEspnId: '12',
    }),
    decision({ id: 'spread-push', market: 'spread', side: 'Kansas City Chiefs', point: -7 }),
    decision({ id: 'total-push', market: 'total', side: 'Over', point: 47 }),
    decision({
      id: 'prop-win',
      market: 'prop',
      marketKey: 'player_receptions',
      player: 'Travis Kelce',
      side: 'Over',
      point: 5.5,
      sportLabel: 'Football',
    }),
    decision({
      id: 'prop-dnp',
      market: 'prop',
      marketKey: 'player_anytime_td',
      player: 'Isiah Pacheco',
      side: 'Yes',
      point: null,
    }),
    // A prop on the soccer game has no summary in the manifest: missing box score -> unknown.
    decision({
      id: 'prop-unknown',
      market: 'prop',
      marketKey: 'player_goal_scorer_anytime',
      player: 'Bukayo Saka',
      side: 'Yes',
      point: null,
      team: 'Arsenal',
      opponent: 'Chelsea',
      teamEspnId: '359',
      opponentEspnId: '631',
      sport: 'Soccer',
      league: 'Premier League',
      kickoff: '2026-12-20T15:00:00Z',
      sportLabel: 'Soccer',
      leagueLabel: 'Premier League',
    }),
    decision({
      id: 'soccer-draw',
      team: 'Arsenal',
      opponent: 'Chelsea',
      teamEspnId: '359',
      opponentEspnId: '631',
      sport: 'Soccer',
      league: 'Premier League',
      kickoff: '2026-12-20T15:00:00Z',
      sportLabel: 'Soccer',
      leagueLabel: 'Premier League',
    }),
    decision({
      id: 'f1-win',
      market: 'moneyline',
      marketKey: 'win',
      team: 'Max Verstappen',
      opponent: '',
      teamEspnId: null,
      opponentEspnId: null,
      sport: 'Formula 1',
      league: 'F1',
      kickoff: '2026-12-06T13:00:00Z',
      sportLabel: 'Formula 1',
      leagueLabel: 'F1',
    }),
    decision({
      id: 'f1-top2',
      market: 'moneyline',
      marketKey: 'top2',
      team: 'Charles Leclerc',
      opponent: '',
      teamEspnId: null,
      opponentEspnId: null,
      sport: 'Formula 1',
      league: 'F1',
      kickoff: '2026-12-06T13:00:00Z',
      sportLabel: 'Formula 1',
      leagueLabel: 'F1',
    }),
    decision({
      id: 'f1-podium-miss',
      market: 'moneyline',
      marketKey: 'podium',
      team: 'Lando Norris',
      opponent: '',
      teamEspnId: null,
      opponentEspnId: null,
      sport: 'Formula 1',
      league: 'F1',
      kickoff: '2026-12-06T13:00:00Z',
      sportLabel: 'Formula 1',
      leagueLabel: 'F1',
    }),
    // Doubleheader: same teams, two events on one Eastern day (8 hours apart).
    decision({
      id: 'dh1',
      team: 'New York Yankees',
      opponent: 'Boston Red Sox',
      teamEspnId: '10',
      opponentEspnId: '2',
      sport: 'Baseball',
      league: 'MLB',
      kickoff: '2026-05-24T17:00:00Z',
      sportLabel: 'Baseball',
      leagueLabel: 'MLB',
    }),
    decision({
      id: 'dh2',
      team: 'New York Yankees',
      opponent: 'Boston Red Sox',
      teamEspnId: '10',
      opponentEspnId: '2',
      sport: 'Baseball',
      league: 'MLB',
      kickoff: '2026-05-25T01:00:00Z',
      sportLabel: 'Baseball',
      leagueLabel: 'MLB',
    }),
    decision({
      id: 'postponed',
      team: 'New York Yankees',
      opponent: 'Boston Red Sox',
      teamEspnId: '10',
      opponentEspnId: '2',
      sport: 'Baseball',
      league: 'MLB',
      kickoff: '2026-05-26T17:00:00Z',
      sportLabel: 'Baseball',
      leagueLabel: 'MLB',
    }),
    decision({
      id: 'cancelled',
      team: 'New York Yankees',
      opponent: 'Boston Red Sox',
      teamEspnId: '10',
      opponentEspnId: '2',
      sport: 'Baseball',
      league: 'MLB',
      kickoff: '2026-05-27T17:00:00Z',
      sportLabel: 'Baseball',
      leagueLabel: 'MLB',
    }),
    decision({
      id: 'pending',
      team: 'New York Yankees',
      opponent: 'Boston Red Sox',
      teamEspnId: '10',
      opponentEspnId: '2',
      sport: 'Baseball',
      league: 'MLB',
      kickoff: '2026-05-28T17:00:00Z',
      sportLabel: 'Baseball',
      leagueLabel: 'MLB',
    }),
  ];
  const graded = await gradeDecisions(decisions, [], provider, { now: Date.parse('2026-12-21T00:00:00Z') });
  const byId = new Map(graded.picks.map((pick) => [pick.id, pick.result]));
  assert.equal(byId.get('ml-win'), 'win');
  assert.equal(byId.get('ml-loss'), 'loss');
  assert.equal(byId.get('spread-push'), 'push');
  assert.equal(byId.get('total-push'), 'push');
  assert.equal(byId.get('prop-win'), 'win');
  assert.equal(byId.get('prop-dnp'), 'void');
  assert.equal(byId.get('prop-unknown'), 'unknown');
  assert.equal(byId.get('soccer-draw'), 'loss');
  assert.equal(byId.get('f1-win'), 'win');
  assert.equal(byId.get('f1-top2'), 'win');
  assert.equal(byId.get('f1-podium-miss'), 'loss');
  assert.equal(byId.get('dh1'), 'win');
  assert.equal(byId.get('dh2'), 'loss');
  assert.equal(byId.get('postponed'), 'postponed');
  assert.equal(byId.get('cancelled'), 'cancelled');
  assert.equal(byId.get('pending'), 'pending');
  const mlWin = graded.picks.find((pick) => pick.id === 'ml-win');
  assert.equal(mlWin?.provenance.espnEventId, 'r25nfl1');
  assert.equal(mlWin?.provenance.source, 'fixtures');
});

test('gradeDecisions: an ambiguous same-teams doubleheader is unknown, not conflated', async () => {
  const mk = (id: string, startAt: string, homeScore: number, awayScore: number) => ({
    espnEventId: id,
    oddsKey: 'baseball_mlb',
    startAt,
    state: 'post' as const,
    statusName: 'STATUS_FINAL',
    completed: true,
    home: { espnId: '10', name: 'New York Yankees', score: homeScore },
    away: { espnId: '2', name: 'Boston Red Sox', score: awayScore },
    periods: null,
  });
  const provider: ResultsProvider = {
    id: 'test',
    async scoreboard() {
      return [mk('g1', '2026-05-24T17:00:00Z', 3, 2), mk('g2', '2026-05-24T20:00:00Z', 1, 5)];
    },
    async boxScore() {
      return null;
    },
  };
  const row = decision({
    id: 'dh',
    team: 'New York Yankees',
    opponent: 'Boston Red Sox',
    teamEspnId: null,
    opponentEspnId: null,
    sport: 'Baseball',
    league: 'MLB',
    kickoff: '2026-05-24T18:30:00Z',
    sportLabel: 'Baseball',
    leagueLabel: 'MLB',
  });
  const graded = await gradeDecisions([row], [], provider, { now: Date.parse('2026-05-25T00:00:00Z') });
  assert.equal(graded.picks[0]?.result, 'unknown');
});

function slateFixture(): SavedSlate {
  const row = (id: string, slip: string) => ({
    id,
    eventId: 'r25nfl1',
    market: 'moneyline' as const,
    matchup: 'Kansas City Chiefs vs Las Vegas Raiders',
    team: 'Kansas City Chiefs',
    opponent: 'Las Vegas Raiders',
    player: null,
    side: null,
    point: null,
    kickoff: '2026-12-20T18:00:00Z',
    book: 'FanDuel',
    americanPrice: -150,
    implied: 0.6,
    action: slip === 'Take' ? ('take' as const) : ('lean' as const),
    actionLabel: slip.toLowerCase(),
    slip,
    comment: 'note',
    relevance: null,
    verdict: 'supported' as const,
    confidence: 0.85,
    eligibility: 'ready',
    evidenceHash: 'h',
    warning: null,
    sport: 'Football',
    league: 'NFL',
    inputHash: 'h1',
  });
  return {
    savedAt: '2026-12-20T17:00:00Z',
    schemaVersion: 1,
    model: 'jev',
    risk: {
      level: 50,
      policyVersion: 'v1',
      gates: {
        minImplied: 0.6,
        rerankMin: 0.6,
        rerankTopK: 8,
        verifyMin: 0.8,
        ticketSizes: [2, 3],
        maxTickets: 10,
        propMinSampleGames: 3,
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
            games: { title: 'NFL', groups: [], decisions: [row('r25nfl1:ml', 'Take'), row('r25nfl1:ml2', 'Lean')] },
            props: { title: 'Props', groups: [] },
          },
        ],
      },
    ],
  };
}

test('mergeGradeFile: idempotent rerun preserves settled rows, force applies corrections', () => {
  const fresh = {
    picks: [
      {
        id: 'a',
        result: 'win' as const,
        actualValue: 1,
        actualText: 'x',
        provenance: { espnEventId: 'e', matchMethod: 'n', statusName: 's', source: 'fixtures', reason: null },
      },
    ],
    tickets: [],
  };
  const existing = {
    day: '2026-12-20',
    model: 'jev',
    gradedAt: '2026-12-21T00:00:00Z',
    graderVersion: 'grade-v1',
    picks: [
      {
        id: 'a',
        result: 'loss' as const,
        actualValue: 0,
        actualText: 'correction',
        provenance: { espnEventId: 'e', matchMethod: 'manual', statusName: 's', source: 'manual', reason: null },
      },
    ],
    tickets: [],
  };
  const kept = mergeGradeFile(existing, fresh, { day: '2026-12-20', model: 'jev', gradedAt: '2026-12-22T00:00:00Z' });
  assert.equal(kept.picks[0]?.result, 'loss');
  const forced = mergeGradeFile(existing, fresh, {
    day: '2026-12-20',
    model: 'jev',
    gradedAt: '2026-12-22T00:00:00Z',
    force: true,
  });
  assert.equal(forced.picks[0]?.result, 'win');
  // Pending rows do update without force.
  const pendingExisting = { ...existing, picks: [{ ...existing.picks[0]!, result: 'pending' as const }] };
  const updated = mergeGradeFile(pendingExisting, fresh, {
    day: '2026-12-20',
    model: 'jev',
    gradedAt: '2026-12-22T00:00:00Z',
  });
  assert.equal(updated.picks[0]?.result, 'win');
});

test('runGrade over fixtures: writes grades file, rerun preserves a correction, force restores', async () => {
  const root = await mkdtemp(join(tmpdir(), 'r25-grade-'));
  try {
    const snapshotsDir = join(root, 'snapshots');
    const gradesDir = join(root, 'grades');
    await mkdir(snapshotsDir, { recursive: true });
    await writeFile(join(snapshotsDir, '2026-12-20-jev.json'), JSON.stringify(slateFixture()));
    await writeFile(
      join(snapshotsDir, '2026-12-20-tail-jev.json'),
      JSON.stringify({ ...slateFixture(), groups: [], sports: [] }),
    );
    const provider = await createFixtureProvider(fixtureDir);
    const first = await runGrade({ day: '2026-12-20', snapshotsDir, gradesDir, fixturesDir: fixtureDir, provider });
    const file = JSON.parse(await readFile(join(gradesDir, '2026-12-20-jev.json'), 'utf8')) as {
      picks: { id: string; result: string }[];
    };
    assert.equal(file.picks.find((pick) => pick.id === 'r25nfl1:ml')?.result, 'win');
    assert.ok(first.lines.some((line) => line.includes('Take:')));
    // A save without structured decisions is skipped and named, not fatal.
    assert.ok(first.lines.some((line) => line.includes('Skipped 2026-12-20-tail-jev.json')));
    // Correction stands on rerun without force.
    const corrected = {
      ...file,
      picks: file.picks.map((pick) => (pick.id === 'r25nfl1:ml' ? { ...pick, result: 'loss' } : pick)),
    };
    await writeFile(join(gradesDir, '2026-12-20-jev.json'), JSON.stringify(corrected));
    await runGrade({ day: '2026-12-20', model: 'jev', snapshotsDir, gradesDir, fixturesDir: fixtureDir, provider });
    const after = JSON.parse(await readFile(join(gradesDir, '2026-12-20-jev.json'), 'utf8')) as {
      picks: { id: string; result: string }[];
    };
    assert.equal(after.picks.find((pick) => pick.id === 'r25nfl1:ml')?.result, 'loss');
    await runGrade({
      day: '2026-12-20',
      model: 'jev',
      snapshotsDir,
      gradesDir,
      fixturesDir: fixtureDir,
      provider,
      force: true,
    });
    const forced = JSON.parse(await readFile(join(gradesDir, '2026-12-20-jev.json'), 'utf8')) as {
      picks: { id: string; result: string }[];
    };
    assert.equal(forced.picks.find((pick) => pick.id === 'r25nfl1:ml')?.result, 'win');
    void first;
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('grade CLI subprocess with --fixtures writes a grade file offline', async () => {
  const root = await mkdtemp(join(tmpdir(), 'r25-grade-cli-'));
  try {
    const snapshotsDir = join(root, 'snapshots');
    await mkdir(snapshotsDir, { recursive: true });
    await writeFile(join(snapshotsDir, '2026-12-20-jev.json'), JSON.stringify(slateFixture()));
    const { stdout } = await exec(
      process.execPath,
      ['--import', 'tsx', 'scripts/grade.ts', '2026-12-20', `model=jev`, '--fixtures', fixtureDir],
      {
        cwd: process.cwd(),
        env: { ...process.env, PARLAY_DATA_ROOT: root, PARLAY_OFFLINE: '1', PARLAY_OFFLINE_ESPN: '1' },
      },
    );
    assert.match(stdout, /Take:/);
    const file = JSON.parse(await readFile(join(root, 'grades', '2026-12-20-jev.json'), 'utf8')) as {
      picks: { id: string; result: string }[];
    };
    assert.equal(file.picks.find((pick) => pick.id === 'r25nfl1:ml')?.result, 'win');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('runGrade prints average CLV by slip when closing records are supplied', async () => {
  const root = await mkdtemp(join(tmpdir(), 'r25-grade-clv-'));
  try {
    const snapshotsDir = join(root, 'snapshots');
    const gradesDir = join(root, 'grades');
    await mkdir(snapshotsDir, { recursive: true });
    await writeFile(join(snapshotsDir, '2026-12-20-jev.json'), JSON.stringify(slateFixture()));
    const provider = await createFixtureProvider(fixtureDir);
    const result = await runGrade({
      day: '2026-12-20',
      model: 'jev',
      snapshotsDir,
      gradesDir,
      fixturesDir: fixtureDir,
      provider,
      closingRecords: [
        {
          savedAt: '2026-12-20T17:45:00Z',
          request: '/v4/sports/americanfootball_nfl/events/?regions=us&markets=h2h',
          source: 'books',
          body: [
            {
              id: 'book-event-1',
              commence_time: '2026-12-20T18:00:00Z',
              home_team: 'Las Vegas Raiders',
              away_team: 'Kansas City Chiefs',
              bookmakers: [
                {
                  key: 'fanduel',
                  title: 'FanDuel',
                  markets: [{ key: 'h2h', outcomes: [{ name: 'Kansas City Chiefs', price: -160 }] }],
                },
              ],
            },
          ],
        },
      ],
    });
    assert.ok(result.lines.some((line) => line.includes('Closing line value: 2 with a closing line')));
    assert.ok(result.lines.some((line) => line.includes('CLV Take: avg move +0.0154 on 1')));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('collectDecisions reads structured rows and tickets without parsing slip text', () => {
  const slate = slateFixture();
  const collected = collectDecisions(slate);
  assert.equal(collected.decisions.length, 2);
  assert.equal(collected.decisions[0]?.sportLabel, 'Football');
  assert.equal(collected.decisions[0]?.leagueLabel, 'NFL');
});
