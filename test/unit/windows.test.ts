import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Value } from '@sinclair/typebox/value';
import { resolveDataPaths } from '../../core/paths.js';
import { configureRun, type RunNote, resetRun } from '../../core/progress.js';
import { executeSlate } from '../../core/run.js';
import {
  readStartArgs,
  requireRunKeys,
  rerank,
  resetDecisionBreaker,
  selectDecisionModel,
  verify,
} from '../../decisions/judge.js';
import { ESPN_DAY_HOURS, ESPN_INJURY_HOURS, espnCacheFresh, readEspnCache, writeEspnCache } from '../../espn/cache.js';
import {
  aliasTarget,
  clubKey,
  createEvidence,
  type GameBrief,
  matchKey,
  NFL_EVIDENCE,
  nameKey,
} from '../../espn/evidence.js';
import { createPlayers } from '../../espn/players.js';
import { resetEvidenceCaches } from '../../espn/runtime.js';
import {
  attachSpreads,
  betMgmCacheSize,
  betMgmSessionOpen,
  holdBetMgmSport,
  normalizeBetMgm,
} from '../../odds/betmgm.js';
import { bookLabel, postedMarket } from '../../odds/books.js';
import {
  type BookRead,
  buildCoverage,
  listSavedOdds,
  oddsCacheName,
  oddsGet,
  oddsReplayCommand,
  oddsRequestKey,
  oddsRequestSource,
  oddsSlateFamily,
  oddsSourceLabel,
  parseOddsBody,
  preferFreshRecord,
  recordMergedBook,
  resetMergedBooks,
  setOddsReplay,
} from '../../odds/cache.js';
import { caesarsDataUrl, caesarsFetch, hardEmptyCaesars, normalizeCaesars } from '../../odds/caesars.js';
import {
  bookCacheSize,
  bookEventId,
  booksFetch,
  compositeId,
  eventKeyOf,
  mergeBookEvents,
  mergePropEvent,
  placeholderEvent,
  resetBookReads,
  splitBookId,
} from '../../odds/direct.js';
import {
  draftKingsCacheSize,
  draftkingsFetch,
  hardEmptyDraftKings,
  normalizeDraftKings,
} from '../../odds/draftkings.js';
import {
  buildTeamIndex,
  chooseDriverBets,
  classifyProp,
  eventSides,
  fanduelFetch,
  hardEmptyFanDuel,
  marketOutcomes,
  pickBalanced,
  propOutcomes,
  resolvePostedName,
  resolveTeamName,
  sidesFromName,
  teamResolver,
} from '../../odds/fanduel/index.js';
import { balancedSpreads } from '../../odds/lines.js';
import { appendQuota, easternClock, quotaEntry, quotaLogFile } from '../../odds/quota.js';
import { loadPropBoard, type PropProfile, pickLayeredExtra } from '../../props/board.js';
import { acquireRunLock, releaseOwnedLock } from '../../scripts/lock.js';
import { scrubError, scrubText } from '../../scripts/scrub.js';
import { archiveStamp, saveDecisionSnapshot } from '../../scripts/snapshot.js';
import { readSavedSlateFile } from '../../scripts/view.js';
import { type JobRecord, JobSupervisor } from '../../server/jobs.js';
import { ProgressSchema } from '../../shared/contracts.js';
import { mapPool } from '../../slate/pool.js';
import { realExtra as mlbRealExtra } from '../../sports/baseball/index.js';
import { basketball, realExtra as nbaRealExtra } from '../../sports/basketball/index.js';
import { ncaaLeague } from '../../sports/football/ncaa.js';
import { nflLeague } from '../../sports/football/nfl.js';
import { realExtra as footballRealExtra } from '../../sports/football/props.js';
import { describeDriver, driverLine, driverLines, matchDriver, standingsSeason } from '../../sports/formula1/brief.js';
import { hockey, realExtra as nhlRealExtra } from '../../sports/hockey/index.js';
import {
  absenceText,
  applyFotmob,
  createFotmob,
  type FotmobLeague,
  matchClub,
  openAbsences,
  parseLeague,
  pickFixture,
} from '../../sports/soccer/fotmob.js';
import { soccer } from '../../sports/soccer/index.js';
import { headerText, type ScreenPage } from '../../ui/table.js';

process.env.QUOTA_LOG ??= '0';

import { DECISION_PROMPT_VERSION } from '../../decisions/judge.js';
import { compareSlates } from '../../shared/compare-rows.js';
import type { RowDto, SlateDto } from '../../shared/contracts.js';
import { loadSavedSlate, slateDto } from '../../shared/legacy.js';
import type { SavedBoard, SavedDecision } from '../../shared/saved-slate.js';
import {
  droppedCall,
  implied,
  type Judgment,
  moneylineSlip,
  spreadSlip,
  toDecimal,
  totalSlip,
} from '../../slate/board/index.js';
import { decisionRecord } from '../../slate/records.js';
import {
  easternDay,
  easternRange,
  kickoffCell,
  oddsStamp,
  scoreboardEvents,
  upcomingWindow,
} from '../../slate/window.js';
import { comparisonPages } from '../../ui/compare.js';
import {
  oddsDayOf,
  renderBoard,
  type SavedSlate,
  savedOddsLabel,
  slateHeaders,
  slatePages,
  statusLines,
} from '../../ui/screen.js';

import {
  collegeTeam,
  fixture,
  oddsGame,
  outcomes,
  progressRun,
  same,
  sampleLeague,
  withEnv,
  writeOdds,
} from './helpers.js';

test('implied price and decimal payout', () => {
  assert.equal(implied(-150), 0.6);
  assert.equal(implied(150), 0.4);
  assert.ok(Math.abs((implied(-110) ?? 0) - 110 / 210) < 1e-12);
  assert.equal(toDecimal(-150), 1 + 100 / 150);
  assert.equal(toDecimal(150), 2.5);
});

test('eastern day keeps Sunday night and drops Monday night', () => {
  assert.deepEqual(easternRange('2026-11-15'), {
    from: '2026-11-15T05:00:00Z',
    to: '2026-11-16T05:00:00Z',
  });
  assert.deepEqual(easternRange('2026-07-15'), {
    from: '2026-07-15T04:00:00Z',
    to: '2026-07-16T04:00:00Z',
  });
  assert.equal(oddsStamp('2026-11-15T05:00:00.123Z'), '2026-11-15T05:00:00Z');
  assert.equal(oddsStamp('2026-11-15T05:00:00.000Z'), '2026-11-15T05:00:00Z');
  assert.throws(() => easternRange('11/15/2026'), /YYYY-MM-DD/);
});

test('a printed error hides the odds api key', () => {
  const error = new Error(
    'Odds API 401 from https://api.the-odds-api.com/v4/sports/x/odds?apiKey=super-secret&regions=us',
  );
  const safe = scrubError(error, 'The slate failed.');
  assert.equal(safe.includes('super-secret'), false);
  assert.match(safe, /apiKey=\*\*\*/);
  assert.equal(scrubError('not an error', 'The slate failed.'), 'The slate failed.');
});

test('a second start exits while the lock is held, and a dead lock is taken over', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-lock-`);
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  try {
    const release = await acquireRunLock(dir);
    await assert.rejects(acquireRunLock(dir), new RegExp(`pid ${process.pid}`));
    await release();
    const dead = await new Promise<number>((resolve, reject) => {
      const finished = spawn(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore' });
      finished.once('exit', () => (finished.pid == null ? reject(new Error('no pid')) : resolve(finished.pid)));
    });
    await writeFile(`${dir}/slate.lock`, `${dead}\n`);
    const taken = await acquireRunLock(dir);
    assert.match(await readFile(`${dir}/slate.lock`, 'utf8'), new RegExp(`^${process.pid}\\n`));
    await taken();
    assert.equal(child.pid == null, false);
    await writeFile(`${dir}/slate.lock`, `${child.pid}\n`);
    await assert.rejects(acquireRunLock(dir), new RegExp(`pid ${child.pid}`));
    assert.match(await readFile(`${dir}/slate.lock`, 'utf8'), new RegExp(`^${child.pid}\\n`));
    await writeFile(`${dir}/slate.lock`, 'nope\n');
    await assert.rejects(acquireRunLock(dir), /runs\/slate\.lock/);
    assert.equal(await readFile(`${dir}/slate.lock`, 'utf8'), 'nope\n');
  } finally {
    child.kill();
    await rm(dir, { recursive: true, force: true });
  }
});

test('racing acquisitions, non-owner cleanup, write failure, and restart stay safe (R21)', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-lock-race-`);
  try {
    // Two acquisitions at once: exactly one owner wins, and the loser leaves
    // the winner's lock untouched.
    const race = await Promise.allSettled([acquireRunLock(dir), acquireRunLock(dir)]);
    const winners = race.filter((entry) => entry.status === 'fulfilled');
    const losers = race.filter((entry) => entry.status === 'rejected');
    assert.equal(winners.length, 1);
    assert.equal(losers.length, 1);
    for (const entry of winners as PromiseFulfilledResult<Awaited<ReturnType<typeof acquireRunLock>>>[]) {
      await entry.value();
    }
    // Restart after release: the same directory acquires again.
    const restart = await acquireRunLock(dir);
    // An owned release with a matching token removes the file.
    releaseOwnedLock(dir);
    await assert.rejects(readFile(`${dir}/slate.lock`, 'utf8'), /ENOENT/);
    // Non-owner cleanup: a lock whose token is not ours is left in place by
    // releaseOwnedLock, and a missing ownership entry is a no-op.
    await writeFile(`${dir}/slate.lock`, `${process.pid}\n${new Date().toISOString()}\nforeign-token\n\n`);
    releaseOwnedLock(dir);
    assert.equal(await readFile(`${dir}/slate.lock`, 'utf8').then((text) => text.includes('foreign-token')), true);
    // The restart's own release no longer matches the overwritten file, so it
    // leaves the foreign bytes alone too.
    await restart();
    assert.equal(await readFile(`${dir}/slate.lock`, 'utf8').then((text) => text.includes('foreign-token')), true);
    await rm(`${dir}/slate.lock`, { force: true });
    // A write failure into a read-only directory rejects with the filesystem
    // error and leaves no partial lock behind.
    await chmod(dir, 0o555);
    try {
      await assert.rejects(acquireRunLock(dir), /EACCES|EACCES: permission denied/);
    } finally {
      await chmod(dir, 0o755);
    }
    assert.equal(await readdir(dir).then((names) => names.includes('slate.lock')), false);
  } finally {
    releaseOwnedLock(dir);
    await chmod(dir, 0o755).catch(() => {});
    await rm(dir, { recursive: true, force: true });
  }
});

test('a game table shows the kickoff, and an old save keeps its columns', () => {
  assert.equal(kickoffCell('2026-11-21T23:00:00Z'), 'Sat Nov 21, 6:00 PM');
  assert.equal(kickoffCell('not-a-date'), '');
  const dated = renderBoard(
    {
      title: 'NFL',
      groups: [[['Chiefs', 'Sat Nov 21, 6:00 PM', '-150', '60.0%', 'Ready 0.82', 'Take Chiefs -150', 'note']]],
    },
    140,
  );
  assert.ok(dated.some((line) => line.includes('Date')));
  assert.ok(dated.some((line) => line.includes('Sat Nov 21, 6:00 PM')));
  const old = renderBoard(
    {
      title: 'NFL',
      groups: [[['Chiefs', '-150', '60.0%', 'Ready 0.82', 'Take Chiefs -150', 'note']]],
    },
    120,
  );
  assert.equal(
    old.some((line) => /\bDate\b/.test(line)),
    false,
  );
  assert.ok(old.some((line) => line.includes('-150')));
});

test('the header names the odds source beside the model', () => {
  assert.equal(oddsSourceLabel('fanduel'), 'FanDuel');
  assert.equal(oddsSourceLabel('the-odds-api'), 'The Odds API');
  assert.equal(oddsSourceLabel(undefined), '');
  assert.equal(savedOddsLabel('fanduel', 'fanduel'), 'FanDuel');
  assert.equal(savedOddsLabel('fanduel', 'the-odds-api'), 'FanDuel · The Odds API');
  assert.equal(savedOddsLabel(undefined), '');

  const board = { title: 'NFL', groups: [] as string[][][] };
  const saved: SavedSlate = {
    savedAt: '2026-11-19T02:00:24.234Z',
    model: 'jev',
    oddsSource: 'fanduel',
    title: 'NFL',
    groups: [],
    sports: [
      {
        label: 'Football',
        leagues: [{ label: 'NFL', short: 'NFL', games: board, props: { title: 'Props', groups: [] } }],
      },
    ],
  };
  assert.equal(oddsDayOf(saved), '2026-11-18');
  assert.equal(oddsDayOf({ ...saved, oddsDay: '2026-11-15' }), '2026-11-15');
  assert.equal(oddsDayOf({ ...saved, oddsAt: '2026-11-20T18:00:00Z' }), '2026-11-20');
  const wide = slateHeaders(saved, 100, [0, 0, 0]);
  assert.match(wide[0] ?? '', /Model: Jev {2}Odds Source: FanDuel {2}Odds: 2026-11-18 {3}x $/);
  assert.equal((wide[0] ?? '').length, 100);
  const oddsApi = slateHeaders({ ...saved, oddsSource: 'the-odds-api' }, 120, [0, 0, 0]);
  assert.match(oddsApi[0] ?? '', /Model: Jev {2}Odds Source: The Odds API {2}Odds: 2026-11-18 {3}x $/);
  const replay = slateHeaders({ ...saved, oddsDay: '2026-11-15' }, 120, [0, 0, 0]);
  assert.match(replay[0] ?? '', /Odds: 2026-11-15 {3}x $/);
  const blank = slateHeaders({ ...saved, oddsSource: undefined }, 100, [0, 0, 0]);
  assert.equal((blank[0] ?? '').includes('Odds Source'), false);
  assert.match(blank[0] ?? '', /Model: Jev {2}Odds: 2026-11-18 {3}x $/);
  const narrow = slateHeaders(saved, 30, [0, 0, 0]);
  assert.equal((narrow[0] ?? '').includes('Odds Source'), false);
  assert.equal((narrow[0] ?? '').includes('Odds:'), false);
  assert.match(narrow[0] ?? '', /Model: Jev {3}x $/);
  const squeezed = slateHeaders(saved, 40, [0, 0, 0]);
  assert.match(squeezed[0] ?? '', /^ FB /);
  assert.match(squeezed[0] ?? '', /Odds: 2026-11-18/);
  assert.equal((squeezed[0] ?? '').includes('Odds Source'), false);
  assert.equal((squeezed[0] ?? '').includes('Football'), false);
  for (const width of [30, 40, 60, 80, 120]) {
    for (const line of slateHeaders(saved, width, [0, 0, 0])) {
      assert.equal(line.length <= width, true, `${line.length} > ${width}`);
    }
    for (const line of slateHeaders({ ...saved, model: 'tail-jev', oddsSource: 'the-odds-api' }, width, [0, 0, 0])) {
      assert.equal(line.length <= width, true, `${line.length} > ${width}`);
    }
  }
});

test('scrubText replaces a key, a bearer token, and a tailnet address', () => {
  const previousUrl = process.env.AUTOJEV_URL;
  const previousKey = process.env.TYPESAFE_API_KEY;
  process.env.AUTOJEV_URL = 'http://tailnet.example.test/v1';
  process.env.TYPESAFE_API_KEY = 'typesafe-secret-value';
  try {
    const text = scrubText(
      'failed http://tailnet.example.test/v1 key typesafe-secret-value Bearer other-token-value and apiKey=abcd1234 x-bwin-accessid=access-secret client_secret=cognito-secret',
    );
    assert.equal(text.includes('tailnet.example'), false);
    assert.equal(text.includes('typesafe-secret'), false);
    assert.equal(text.includes('other-token-value'), false);
    assert.equal(text.includes('abcd1234'), false);
    assert.equal(text.includes('access-secret'), false);
    assert.equal(text.includes('cognito-secret'), false);
    assert.match(text, /AUTOJEV_URL/);
    assert.match(text, /TYPESAFE_API_KEY/);
    assert.match(text, /Bearer \*\*\*/);
    assert.match(text, /apiKey=\*\*\*/);
    assert.match(text, /x-bwin-accessid=\*\*\*/);
    assert.match(text, /client_secret=\*\*\*/);
  } finally {
    if (previousUrl == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previousUrl;
    if (previousKey == null) delete process.env.TYPESAFE_API_KEY;
    else process.env.TYPESAFE_API_KEY = previousKey;
  }
});

test('mapPool keeps order and limits how many run at once', async () => {
  let active = 0;
  let max = 0;
  const result = await mapPool([1, 2, 3, 4, 5], 2, async (item) => {
    active += 1;
    max = Math.max(max, active);
    await new Promise((resolve) => setTimeout(resolve, 15));
    active -= 1;
    return item * 10;
  });
  assert.deepEqual(result, [10, 20, 30, 40, 50]);
  assert.equal(max, 2);
});

test('upcomingWindow starts at the first game still ahead', async () => {
  const original = globalThis.fetch;
  const now = Date.now();
  const old = new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString();
  const soon = new Date(now + 2 * 60 * 60 * 1000).toISOString();
  const later = new Date(now + 26 * 60 * 60 * 1000).toISOString();
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        week: { number: 12 },
        events: [{ date: old }, { date: soon }, { date: later }],
      }),
      { status: 200 },
    );
  try {
    const window = await upcomingWindow(
      'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard',
      'NFL',
      undefined,
      (status) => `scoreboard ${status}`,
      {
        tailMs: 4 * 60 * 60 * 1000,
        label: (board) => `NFL week ${board.week?.number}`,
      },
    );
    assert.equal(window.label, 'NFL week 12');
    assert.ok(Math.abs(Date.parse(window.from) - (Date.parse(soon) - 60 * 60 * 1000)) < 2000);
    assert.ok(Math.abs(Date.parse(window.to) - (Date.parse(later) + 4 * 60 * 60 * 1000)) < 2000);
  } finally {
    globalThis.fetch = original;
  }
});

test('a lock older than 12 hours is taken over', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-lock-stale-`);
  try {
    const old = new Date(Date.now() - 13 * 60 * 60 * 1000).toISOString();
    await writeFile(`${dir}/slate.lock`, `${process.pid}\n${old}\n`);
    const release = await acquireRunLock(dir);
    assert.match(await readFile(`${dir}/slate.lock`, 'utf8'), new RegExp(`^${process.pid}\\n`));
    await release();
    const fresh = new Date().toISOString();
    await writeFile(`${dir}/slate.lock`, `${process.pid}\n${fresh}\n`);
    await assert.rejects(acquireRunLock(dir), new RegExp(`pid ${process.pid}`));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('mapPool stops starting work after a failure', async () => {
  let started = 0;
  const run = mapPool([0, 1, 2, 3, 4, 5], 2, async (item) => {
    started += 1;
    if (item === 1) throw new Error('fail');
    await new Promise((resolve) => setTimeout(resolve, 40));
    return item;
  });
  await assert.rejects(run, /fail/);
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.ok(started <= 3);
});

test('basketball and hockey include the college leagues', () => {
  assert.equal(basketball.kind, 'leagues');
  assert.equal(hockey.kind, 'leagues');
  if (basketball.kind !== 'leagues' || hockey.kind !== 'leagues') return;
  assert.deepEqual(
    basketball.leagues.map((league) => league.label),
    ['NBA', 'NCAA Men', 'NCAA Women'],
  );
  assert.deepEqual(
    hockey.leagues.map((league) => league.label),
    ['NHL', 'NCAA Men', 'NCAA Women'],
  );
  const men = basketball.leagues[1]?.source;
  const women = basketball.leagues[2]?.source;
  assert.equal(men?.oddsKey, 'basketball_ncaab');
  assert.equal(women?.oddsKey, 'basketball_wncaab');
  assert.equal(men?.shortNames, true);
  assert.equal(women?.shortNames, true);
  assert.equal(men?.threeWay, false);
  assert.equal(men?.unit, 'points');
  assert.equal(men?.query, "Which NCAA men's basketball team is very likely to win this game?");
  assert.equal(women?.query, "Which NCAA women's basketball team is very likely to win this game?");
  assert.deepEqual(men?.profile?.markets, women?.profile?.markets);
  assert.equal(men?.profile?.logLabel, 'NCAA Men');
  assert.equal(basketball.leagues[2]?.short, 'Women');
  const hockeyMen = hockey.leagues[1]?.source;
  const hockeyWomen = hockey.leagues[2]?.source;
  assert.equal(hockeyMen?.oddsKey, 'icehockey_ncaah');
  assert.equal(hockeyWomen?.oddsKey, 'icehockey_wncaah');
  assert.equal(hockeyMen?.profile, null);
  assert.equal(hockeyWomen?.profile, null);
  assert.match(hockeyMen?.propsNote ?? '', /college hockey player props/);
  assert.equal(hockeyMen?.unit, 'goals');
  assert.equal(hockeyMen?.shortNames, true);
  assert.equal(hockeyMen?.threeWay, false);
  assert.equal(hockey.leagues[1]?.short, 'Men');
  assert.equal(hockeyMen?.query, "Which NCAA men's hockey team is very likely to win this game?");
});

test('mls is the last soccer league and uses the domestic prop list', () => {
  assert.equal(soccer.kind, 'leagues');
  if (soccer.kind !== 'leagues') return;
  const mls = soccer.leagues.at(-1);
  assert.equal(mls?.label, 'MLS');
  assert.equal(mls?.short, 'MLS');
  assert.equal(mls?.source.oddsKey, 'soccer_usa_mls');
  assert.equal(mls?.source.threeWay, true);
  assert.equal(mls?.source.unit, 'goals');
  assert.equal(mls?.source.shortNames, true);
  assert.equal(mls?.source.query, 'Which team is very likely to win this match?');
  assert.equal(mls?.source.propsNote, '');
  assert.deepEqual(mls?.source.profile?.markets, [
    'player_goal_scorer_anytime',
    'player_shots',
    'player_shots_on_target',
    'player_assists',
    'player_to_receive_card',
  ]);
  assert.equal(mls?.source.profile?.logLabel, 'MLS');
});

test('the soccer league row keeps mls inside the width', () => {
  const labels = ['Premier League', 'Champions League', 'La Liga', 'Serie A', 'Bundesliga', 'Ligue 1', 'MLS'];
  const shorts = ['EPL', 'UCL', 'La Liga', 'Serie A', 'Bund', 'Ligue 1', 'MLS'];
  const pages: ScreenPage[] = [
    {
      label: 'Soccer',
      short: 'Soc',
      children: labels.map((label, index) => ({
        label,
        short: shorts[index],
        children: [
          { label: 'Games', render: () => [''] },
          { label: 'Props', render: () => [''] },
        ],
      })),
    },
  ];
  for (const width of [100, 80, 70]) {
    const lines = headerText(pages, width, [0, labels.length - 1, 0], 'jev', 'FanDuel · DraftKings · BetMGM · Caesars');
    for (const line of lines) assert.ok(line.length <= width, `${width} ${line.length}`);
    assert.match(lines[1] ?? '', /\bMLS\b/);
  }
});

test('nfl, ncaa, and soccer windows start at the first game still ahead', async () => {
  const original = globalThis.fetch;
  const now = Date.now();
  const old = new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString();
  const soon = new Date(now + 2 * 60 * 60 * 1000).toISOString();
  const later = new Date(now + 26 * 60 * 60 * 1000).toISOString();
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        events: [{ date: old }, { date: soon }, { date: later }],
      }),
      { status: 200 },
    );
  try {
    const premier = soccer.kind === 'leagues' ? soccer.leagues[0]?.source : undefined;
    const sources = [nflLeague.source, ncaaLeague.source, premier];
    for (const source of sources) {
      assert.ok(source);
      const window = await source.window(undefined);
      assert.ok(Math.abs(Date.parse(window.from) - (Date.parse(soon) - 60 * 60 * 1000)) < 2000);
    }
  } finally {
    globalThis.fetch = original;
  }
});

test('a bad slate date prints one line', async () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const child = spawn(process.execPath, ['--import', 'tsx', 'scripts/parlays.ts', '11/20'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let err = '';
  child.stderr.on('data', (chunk: Buffer) => {
    err += chunk.toString('utf8');
  });
  const code = await new Promise<number | null>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('slate date check hung'));
    }, 10_000);
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('close', (status) => {
      clearTimeout(timer);
      resolve(status);
    });
  });
  assert.equal(code, 1);
  assert.match(err, /Date must be a real YYYY-MM-DD day\./);
  assert.equal(err.includes('at readStartArgs'), false);
});

test('alias spellings, swapped sides, and dates keep one canonical event identity (R07)', () => {
  const game = (id: string, home: string, away: string, time: string, book: string) => ({
    id,
    commence_time: time,
    home_team: home,
    away_team: away,
    bookmakers: [
      {
        key: book,
        markets: [
          {
            key: 'h2h',
            outcomes: [
              { name: home, price: -150 },
              { name: away, price: 130 },
            ],
          },
        ],
      },
    ],
  });
  const wednesday = '2026-11-18T01:00:00Z';
  const saturday = '2026-11-21T01:00:00Z';
  // One game spelled two ways merges into one event that keeps both books.
  const aliases = mergeBookEvents([
    {
      source: 'fanduel',
      events: [game('fd1', 'LA Clippers', 'Sacramento Kings', wednesday, 'fanduel')],
    },
    {
      source: 'draftkings',
      events: [game('dk1', 'Los Angeles Clippers', 'Sacramento Kings', wednesday, 'draftkings')],
    },
  ]);
  assert.equal(aliases.length, 1);
  assert.deepEqual(aliases[0]?.bookmakers.map((book) => book.key).sort(), ['draftkings', 'fanduel']);
  // Swapped home/away ordering is still the same event.
  const swapped = mergeBookEvents([
    {
      source: 'fanduel',
      events: [game('fd2', 'Sacramento Kings', 'LA Clippers', wednesday, 'fanduel')],
    },
    {
      source: 'draftkings',
      events: [game('dk2', 'Los Angeles Clippers', 'Sacramento Kings', wednesday, 'draftkings')],
    },
  ]);
  assert.equal(swapped.length, 1);
  // The same two teams on two dates are two events, never one bucket.
  const twoDays = mergeBookEvents([
    {
      source: 'fanduel',
      events: [game('fd3', 'LA Clippers', 'Sacramento Kings', wednesday, 'fanduel')],
    },
    {
      source: 'draftkings',
      events: [game('dk3', 'Los Angeles Clippers', 'Sacramento Kings', saturday, 'draftkings')],
    },
  ]);
  assert.equal(twoDays.length, 2);
  // The identity is order-independent and alias-folded.
  assert.equal(
    eventKeyOf('basketball_nba', {
      home_team: 'LA Clippers',
      away_team: 'Sacramento Kings',
      commence_time: wednesday,
    }),
    eventKeyOf('basketball_nba', {
      home_team: 'Sacramento Kings',
      away_team: 'Los Angeles Clippers',
      commence_time: wednesday,
    }),
  );
  assert.notEqual(
    eventKeyOf('basketball_nba', {
      home_team: 'LA Clippers',
      away_team: 'Sacramento Kings',
      commence_time: wednesday,
    }),
    eventKeyOf('basketball_nhl', {
      home_team: 'LA Clippers',
      away_team: 'Sacramento Kings',
      commence_time: wednesday,
    }),
  );
});
