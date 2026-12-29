import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import {
  buildCalibrationReport,
  type CalibrationRow,
  confidenceBand,
  formatCalibrationReport,
  summarizeRows,
} from '../grading/calibration.js';
import { closingLinesFor, findClosingLine } from '../grading/clv.js';
import { collectDecisions } from '../grading/collect.js';
import { buildCsvExport, buildMarkdownExport } from '../grading/export-sheet.js';
import { buildModelHistory, formatModelHistory } from '../grading/model-history.js';
import { runCalibration } from '../scripts/calibration.js';
import { runExport } from '../scripts/export.js';
import type { SavedSlate } from '../shared/saved-slate.js';

const exec = promisify(execFile);

function row(partial: Partial<CalibrationRow>): CalibrationRow {
  return {
    day: '2026-12-20',
    model: 'jev',
    sport: 'Football',
    league: 'NFL',
    market: 'moneyline',
    slip: 'Take',
    verdict: 'supported',
    confidence: 0.85,
    provider: 'jev',
    promptVersion: 'p1',
    implied: 0.6,
    americanPrice: -150,
    riskLevel: 50,
    result: 'win',
    inputHash: 'h',
    ...partial,
  };
}

test('calibration math on a fixed set: hit rate, implied, Brier (market implied), flat stakes', () => {
  const rows: CalibrationRow[] = [
    row({ confidence: 0.85, implied: 0.6, americanPrice: -150, result: 'win' }),
    row({ confidence: 0.85, implied: 0.5, americanPrice: 100, result: 'loss' }),
    row({ confidence: 0.55, implied: 0.7, americanPrice: -233, result: 'win' }),
    row({ confidence: 0.55, implied: 0.7, americanPrice: -233, result: 'loss' }),
    row({ confidence: 0.9, implied: 0.9, americanPrice: null, result: 'push' }),
    row({ confidence: null, implied: null, americanPrice: null, result: 'unknown' }),
  ];
  const all = summarizeRows('all', rows);
  assert.equal(all.wins, 2);
  assert.equal(all.losses, 2);
  assert.equal(all.hitRate, 0.5);
  assert.equal(all.avgImplied, 0.625);
  // Brier with market implied as forecast: ((0.6-1)^2 + (0.5-0)^2 + (0.7-1)^2 + (0.7-0)^2)/4
  assert.ok(Math.abs((all.brierImplied ?? 0) - 0.2475) < 1e-12);
  // Flat stakes: +0.6667 -1 +0.4292 -1 = -0.9041 (approx, decimal 100/233)
  assert.equal(all.flatStaked, 4);
  assert.ok(Math.abs((all.flatNetUnits ?? 0) - (100 / 150 + 100 / 233 - 2)) < 1e-9);
  assert.equal(all.tooFewToRead, true);
  assert.equal(confidenceBand(0.85), '0.80-0.90');
  assert.equal(confidenceBand(0.55), '0.50-0.60');
  assert.equal(confidenceBand(0.9), '0.90-1.00');
  assert.equal(confidenceBand(null), 'no confidence recorded');

  const report = buildCalibrationReport(rows);
  const bands = report.cohorts.confidenceBand ?? [];
  const band85 = bands.find((band) => band.key === '0.80-0.90');
  assert.equal(band85?.hitRate, 0.5);
  assert.equal(band85?.avgConfidence, 0.85);
  const slips = report.cohorts.slip ?? [];
  assert.equal(slips.find((group) => group.key === 'Take')?.picks, 6);
  const text = formatCalibrationReport(report);
  assert.match(text, /confidence in a support verdict, not a win probability/);
  assert.match(text, /Brier \(market implied\)/);
  assert.match(text, /too few to read/);
  assert.match(text, /never changes a gate/);
});

test('model history pairs identical evidence and counts both/only/both-pass', () => {
  const pairRow = (input: {
    id: string;
    model: string;
    slip: string;
    result: CalibrationRow['result'];
    hash?: string;
  }) => ({
    ...row({ model: input.model, slip: input.slip, result: input.result, inputHash: input.hash ?? 'same' }),
    decision: {
      id: input.id,
      eventId: 'e1',
      market: 'moneyline',
      player: null,
      side: input.id,
      point: null,
      team: 'A',
    },
  });
  const rows = [
    pairRow({ id: 'p1', model: 'jev', slip: 'Take', result: 'win' }),
    pairRow({ id: 'p1', model: 'tail-jev', slip: 'Take', result: 'win' }),
    pairRow({ id: 'p2', model: 'jev', slip: 'Take', result: 'loss' }),
    pairRow({ id: 'p2', model: 'tail-jev', slip: 'Pass', result: 'loss' }),
    pairRow({ id: 'p3', model: 'jev', slip: 'Pass', result: 'win' }),
    pairRow({ id: 'p3', model: 'tail-jev', slip: 'Take', result: 'win' }),
    pairRow({ id: 'p4', model: 'jev', slip: 'Pass', result: 'loss' }),
    pairRow({ id: 'p4', model: 'tail-jev', slip: 'Pass', result: 'loss' }),
    // Same decision key but different inputHash: not identical evidence, not paired.
    pairRow({ id: 'p5', model: 'jev', slip: 'Take', result: 'win', hash: 'h-jev' }),
    pairRow({ id: 'p5', model: 'tail-jev', slip: 'Take', result: 'win', hash: 'h-tail' }),
  ];
  const history = buildModelHistory(rows);
  assert.deepEqual(history.days, ['2026-12-20']);
  assert.equal(history.total.pairs, 4);
  assert.equal(history.total.bothTake, 1);
  assert.equal(history.total.bothTakeHits, 1);
  assert.equal(history.total.onlyJevTake, 1);
  assert.equal(history.total.onlyTailTake, 1);
  assert.equal(history.total.onlyTailTakeHits, 1);
  assert.equal(history.total.bothPass, 1);
  assert.equal(history.total.disagreements, 2);
  assert.equal(history.incompatibleEvidence, 1);
  assert.equal(history.bySport.Football?.pairs, 4);
  assert.match(formatModelHistory(history), /only Jev Take 1 \(0 hit\)/);
});

function slateForExport(withDecisions: boolean): SavedSlate {
  const decision = {
    id: 'evt1:Kansas City Chiefs',
    eventId: 'evt1',
    market: 'moneyline' as const,
    marketKey: null,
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
    action: 'take' as const,
    actionLabel: 'take',
    slip: 'Take',
    comment: 'Strong matchup, "quoted" reason',
    relevance: null,
    verdict: 'supported' as const,
    confidence: 0.85,
    eligibility: 'ready',
    evidenceHash: 'ev1',
    warning: null,
    sport: 'Football',
    league: 'NFL',
    quoteAt: '2026-12-20T16:00:00Z',
    inputHash: 'hash1',
    provider: 'jev',
    promptVersion: 'p1',
  };
  return {
    savedAt: '2026-12-20T17:00:00Z',
    schemaVersion: 1,
    model: 'jev',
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
              decisions: withDecisions ? [decision] : [],
              tickets: withDecisions
                ? [
                    {
                      id: 'ticket1',
                      legs: [
                        {
                          decisionId: decision.id,
                          eventId: 'evt1',
                          team: 'Kansas City Chiefs',
                          book: 'FanDuel',
                          americanPrice: -150,
                          kickoff: '2026-12-20T18:00:00Z',
                        },
                      ],
                      marketProduct: 0.6,
                      decimalProduct: 1.6667,
                      assumptions: ['Product of individual prices.'],
                      comment: '',
                    },
                  ]
                : [],
            },
            props: { title: 'Props', groups: [] },
          },
        ],
      },
    ],
  };
}

test('export MD and CSV are exact and round-trip ids and quotes', () => {
  const slate = slateForExport(true);
  const collected = collectDecisions(slate);
  const csv = buildCsvExport(collected, { day: '2026-12-20', model: 'jev', savedAt: slate.savedAt });
  const lines = csv.trimEnd().split('\n');
  assert.equal(lines.length, 2);
  assert.match(lines[0] ?? '', /^id,sport,league,eventId,/);
  // CSV quoting: the reason carries a comma and quotes.
  assert.match(lines[1] ?? '', /"Strong matchup, ""quoted"" reason"/);
  const cells = (lines[1] ?? '').split(',');
  assert.ok(cells[0] === 'evt1:Kansas City Chiefs');
  assert.match(csv, /-150,1\.666667,0\.6,2026-12-20T18:00:00Z,2026-12-20T16:00:00Z,3600000,0\.85,supported,take,Take/);
  assert.match(csv, /hash1,jev,p1/);

  const md = buildMarkdownExport(collected, { day: '2026-12-20', model: 'jev', savedAt: slate.savedAt });
  assert.match(md, /^# 2026-12-20 - jev/m);
  assert.match(md, /^## Football/m);
  assert.match(
    md,
    /Kansas City Chiefs vs Las Vegas Raiders \| Kansas City Chiefs \| moneyline \| {2}\| -150 \| FanDuel \| 0\.85/,
  );
  assert.match(md, /Market product: 0\.6/);
  assert.match(md, /Decimal product: 1\.6667/);
  assert.match(md, /not a sportsbook parlay quote/);
});

test('runExport errors clearly without decisions and writes --out under runs/exports', async () => {
  const root = await mkdtemp(join(tmpdir(), 'r25-export-'));
  try {
    const snapshotsDir = join(root, 'snapshots');
    const runsDir = join(root, 'runs');
    await mkdir(snapshotsDir, { recursive: true });
    await writeFile(join(snapshotsDir, '2026-12-20-jev.json'), JSON.stringify(slateForExport(false)));
    await assert.rejects(
      runExport({ day: '2026-12-20', model: 'jev', snapshotsDir, runsDir }),
      /no structured decisions/,
    );
    await writeFile(join(snapshotsDir, '2026-12-20-jev.json'), JSON.stringify(slateForExport(true)));
    const result = await runExport({ day: '2026-12-20', snapshotsDir, runsDir, out: true, format: 'csv' });
    assert.equal(result.path, join(runsDir, 'exports', '2026-12-20-jev.csv'));
    assert.match(await readFile(join(runsDir, 'exports', '2026-12-20-jev.csv'), 'utf8'), /evt1:Kansas City Chiefs/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('export CLI subprocess prints MD to stdout', async () => {
  const root = await mkdtemp(join(tmpdir(), 'r25-export-cli-'));
  try {
    const snapshotsDir = join(root, 'snapshots');
    await mkdir(snapshotsDir, { recursive: true });
    await writeFile(join(snapshotsDir, '2026-12-20-jev.json'), JSON.stringify(slateForExport(true)));
    const { stdout } = await exec(
      process.execPath,
      ['--import', 'tsx', 'scripts/export.ts', '2026-12-20', 'model=jev', 'format=md'],
      { cwd: process.cwd(), env: { ...process.env, PARLAY_DATA_ROOT: root, PARLAY_OFFLINE: '1' } },
    );
    assert.match(stdout, /^# 2026-12-20 - jev/m);
    assert.match(stdout, /Market product:/);
    const failing = await exec(process.execPath, ['--import', 'tsx', 'scripts/export.ts', '2026-12-21', 'model=jev'], {
      cwd: process.cwd(),
      env: { ...process.env, PARLAY_DATA_ROOT: root, PARLAY_OFFLINE: '1' },
    }).catch((error: unknown) => error as { stderr: string; code: number });
    assert.ok('stderr' in failing);
    assert.match(failing.stderr, /No snapshot/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

function oddsRecord(savedAt: string, price: number, bookKey = 'fanduel', bookTitle = 'FanDuel') {
  return {
    savedAt,
    remaining: null,
    request: '/v4/sports/americanfootball_nfl/events/?regions=us&markets=h2h',
    source: 'books',
    body: [
      {
        id: 'evt1',
        commence_time: '2026-12-20T18:00:00Z',
        home_team: 'Las Vegas Raiders',
        away_team: 'Kansas City Chiefs',
        bookmakers: [
          {
            key: bookKey,
            title: bookTitle,
            markets: [{ key: 'h2h', outcomes: [{ name: 'Kansas City Chiefs', price }] }],
          },
        ],
      },
    ],
  };
}

const clvPick = {
  id: 'evt1:Kansas City Chiefs',
  eventId: 'evt1',
  market: 'moneyline',
  team: 'Kansas City Chiefs',
  opponent: 'Las Vegas Raiders',
  sport: 'Football',
  league: 'NFL',
  kickoff: '2026-12-20T18:00:00Z',
  book: 'FanDuel',
  americanPrice: -150,
  implied: 0.6,
  side: null,
  point: null,
  player: null,
  marketKey: null,
};

test('CLV: newest same-book record before kickoff moves implied; other book never substitutes', () => {
  const records = [oddsRecord('2026-12-20T17:00:00Z', -140), oddsRecord('2026-12-20T17:45:00Z', -160)];
  const closing = findClosingLine(clvPick, records, { source: 'books', oddsKey: 'americanfootball_nfl' });
  assert.equal(closing.status, 'ok');
  assert.equal(closing.americanPrice, -160);
  assert.equal(closing.savedAt, '2026-12-20T17:45:00Z');
  assert.ok(closing.move != null && Math.abs(closing.move - (160 / 260 - 0.6)) < 1e-12);
  // Only another book's record: no closing line, never substituted.
  const otherBook = findClosingLine(clvPick, [oddsRecord('2026-12-20T17:45:00Z', -160, 'draftkings', 'DraftKings')], {
    source: 'books',
    oddsKey: 'americanfootball_nfl',
  });
  assert.equal(otherBook.status, 'no closing line');
  assert.equal(otherBook.move, null);
  // Only records at/after kickoff: no closing line.
  const late = findClosingLine(clvPick, [oddsRecord('2026-12-20T18:00:00Z', -160)], {
    source: 'books',
    oddsKey: 'americanfootball_nfl',
  });
  assert.equal(late.status, 'no closing line');
  // Name+day matching when the cached event id differs.
  const renamed = oddsRecord('2026-12-20T17:45:00Z', -160);
  (renamed.body[0] as { id: string }).id = 'some-other-book-id';
  const byName = findClosingLine(clvPick, [renamed], { source: 'books', oddsKey: 'americanfootball_nfl' });
  assert.equal(byName.status, 'ok');
});

test('CLV same-day fallback matches when the commence time string differs', () => {
  const shifted = oddsRecord('2026-12-20T17:45:00Z', -160);
  const event = shifted.body[0] as { id: string; commence_time: string };
  event.id = 'some-other-book-id';
  event.commence_time = '2026-12-20T18:05:00Z';
  const closing = findClosingLine(clvPick, [shifted], { source: 'books', oddsKey: 'americanfootball_nfl' });
  assert.equal(closing.status, 'ok');
  assert.equal(closing.americanPrice, -160);
});

test('CLV same-day fallback matches a commence time with milliseconds', () => {
  const millis = oddsRecord('2026-12-20T17:45:00Z', -155);
  const event = millis.body[0] as { id: string; commence_time: string };
  event.id = 'some-other-book-id';
  event.commence_time = '2026-12-20T18:00:00.000Z';
  const closing = findClosingLine(clvPick, [millis], { source: 'books', oddsKey: 'americanfootball_nfl' });
  assert.equal(closing.status, 'ok');
  assert.equal(closing.americanPrice, -155);
});

test('CLV doubleheader still prefers event id and an exact commence time', () => {
  const early = oddsRecord('2026-12-20T17:30:00Z', -150);
  const late = oddsRecord('2026-12-20T22:00:00Z', -180);
  (early.body[0] as { id: string }).id = 'early-id';
  (early.body[0] as { commence_time: string }).commence_time = '2026-12-20T18:00:00Z';
  (late.body[0] as { id: string }).id = 'late-id';
  (late.body[0] as { commence_time: string }).commence_time = '2026-12-20T23:00:00Z';
  const options = { source: 'books', oddsKey: 'americanfootball_nfl' };

  const byId = findClosingLine(
    { ...clvPick, eventId: 'late-id', kickoff: '2026-12-20T23:00:00Z' },
    [early, late],
    options,
  );
  assert.equal(byId.status, 'ok');
  assert.equal(byId.americanPrice, -180);

  // The 23:00 snapshot is after this kickoff, so it is not a closing candidate.
  // The 18:00 record matches on the exact event key.
  const byExactKey = findClosingLine(
    { ...clvPick, eventId: 'no-such-id', kickoff: '2026-12-20T18:00:00Z' },
    [early, late],
    options,
  );
  assert.equal(byExactKey.status, 'ok');
  assert.equal(byExactKey.americanPrice, -150);
});

test('CLV through a temp ODDS_CACHE_DIR catalog (readCatalog export)', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'r25-clv-'));
  const previous = process.env.ODDS_CACHE_DIR;
  try {
    process.env.ODDS_CACHE_DIR = dir;
    await writeFile(join(dir, 'a.json'), JSON.stringify(oddsRecord('2026-12-20T17:00:00Z', -140)));
    await writeFile(join(dir, 'b.json'), JSON.stringify(oddsRecord('2026-12-20T17:45:00Z', -160)));
    const lines = await closingLinesFor([clvPick], { source: 'books', oddsKeyOf: () => 'americanfootball_nfl' });
    const closing = lines.get('evt1:Kansas City Chiefs');
    assert.equal(closing?.status, 'ok');
    assert.equal(closing?.americanPrice, -160);
  } finally {
    if (previous === undefined) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previous;
    await rm(dir, { recursive: true, force: true });
  }
});

test('runCalibration joins grades and snapshots and prints cohorts plus history', async () => {
  const root = await mkdtemp(join(tmpdir(), 'r25-cal-'));
  try {
    const snapshotsDir = join(root, 'snapshots');
    const gradesDir = join(root, 'grades');
    await mkdir(snapshotsDir, { recursive: true });
    await mkdir(gradesDir, { recursive: true });
    await writeFile(join(snapshotsDir, '2026-12-20-jev.json'), JSON.stringify(slateForExport(true)));
    await writeFile(
      join(gradesDir, '2026-12-20-jev.json'),
      JSON.stringify({
        day: '2026-12-20',
        model: 'jev',
        gradedAt: '2026-12-21T00:00:00Z',
        graderVersion: 'grade-v1',
        picks: [
          {
            id: 'evt1:Kansas City Chiefs',
            result: 'win',
            actualValue: 7,
            actualText: '27-20',
            provenance: {
              espnEventId: 'r25nfl1',
              matchMethod: 'espn-id',
              statusName: 'STATUS_FINAL',
              source: 'fixtures',
              reason: null,
            },
          },
        ],
        tickets: [],
      }),
    );
    const body = await runCalibration({ snapshotsDir, gradesDir });
    assert.match(body, /Calibration - graded picks/);
    assert.match(body, /Take: 1W-0L/);
    assert.match(body, /Model history - Jev vs Tail-Jev/);
    const ranged = await runCalibration({ snapshotsDir, gradesDir, from: '2027-01-01' });
    assert.match(ranged, /0 picks/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
