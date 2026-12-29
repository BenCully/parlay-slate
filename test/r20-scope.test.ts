import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { resolveDataPaths } from '../core/paths.js';
import { executeSlate } from '../core/run.js';
import { readStartArgs, resetDecisionBreaker, selectDecisionModel } from '../decisions/judge.js';
import { estimateDecisionRequests } from '../decisions/telemetry.js';
import { oddsRequestKey, setOddsFresh, setOddsReplay } from '../odds/cache.js';
import { isSlateArg } from '../scripts/route.js';
import { mergeScopedSnapshot, saveDecisionSnapshot } from '../scripts/snapshot.js';
import { loadSavedSlate } from '../shared/legacy.js';
import type { SavedDecision, SavedSlate, SavedWeatherGame } from '../shared/saved-slate.js';
import { weatherOffForLeague } from '../shared/weather.js';
import { easternDay, easternRange, oddsStamp } from '../slate/window.js';
import {
  allLeagueIds,
  collapsedSportsParam,
  expandSportIds,
  SPORT_SCOPE_IDS,
  SPORT_SCOPE_OPTIONS,
  scopeFromSportIds,
} from '../sports/index.js';
import { slatePages } from '../ui/screen.js';
import {
  applyPrefill,
  commandPreview,
  defaultForm,
  type FormContext,
  formFromSettings,
  type SlateForm,
  settingsFromForm,
} from '../ui/tui/commands.js';
import { createUi, layoutScreen, reduceForm } from '../ui/tui/options.js';
import { loadTuiSettings, saveTuiSettings } from '../ui/tui/settings.js';

const ctx = (partial: Partial<FormContext> = {}): FormContext => ({
  envSource: 'books',
  oddsDays: [],
  snapshots: [],
  compareDays: [],
  today: '2026-11-15',
  lastRun: false,
  lastRunPath: 'runs/last-run.json',
  oddsLines: [],
  riskMax: 100,
  ...partial,
});

test('R20 start args parse sports= and props=off, with case folding and dedupe', () => {
  assert.deepEqual(readStartArgs(['sports=NFL,nba', 'props=off']).sports, ['nfl', 'nba']);
  assert.equal(readStartArgs(['sports=NFL,nba', 'props=off']).props, false);
  assert.deepEqual(readStartArgs(['2026-11-15', 'sports=Football']).sports, ['football']);
  assert.deepEqual(readStartArgs(['sports=nfl,NFL,nfl']).sports, ['nfl']);
  assert.deepEqual(expandSportIds(['football']), [
    { sport: 'Football', league: 'NFL' },
    { sport: 'Football', league: 'NCAA' },
  ]);
  assert.deepEqual(scopeFromSportIds(['nfl']), {
    type: 'leagues',
    leagues: [{ sport: 'Football', league: 'NFL' }],
  });
  // No scope args keep the exact default shape (golden parity starts here).
  assert.deepEqual(readStartArgs([]), { day: undefined, model: 'jev', odds: undefined, fresh: false });
  assert.equal(isSlateArg('sports=nfl'), true);
  assert.equal(isSlateArg('props=off'), true);
});

test('R20 start args reject empty, unknown, and non-off props values naming the valid ids', () => {
  assert.throws(() => readStartArgs(['sports=']), /sports= needs at least one id/);
  assert.throws(() => readStartArgs(['sports=nfl,']), /Valid ids/);
  assert.throws(
    () => readStartArgs(['sports=bogus']),
    (error: unknown) => {
      const message = error instanceof Error ? error.message : '';
      return /Unknown sports id "bogus"/.test(message) && message.includes('nfl') && message.includes('formula1');
    },
  );
  assert.throws(() => readStartArgs(['props=']), /props= needs off/);
  assert.throws(() => readStartArgs(['props=on']), /Use props=off/);
  assert.throws(() => readStartArgs(['props=yes']), /Use props=off/);
  assert.throws(() => scopeFromSportIds([]), /needs at least one id/);
  assert.throws(() => scopeFromSportIds(['quidditch']), /Unknown sports id "quidditch"/);
});

test('R20 every current league has an id and the full set is a full run', () => {
  assert.equal(SPORT_SCOPE_OPTIONS.length, 17);
  assert.equal(new Set(SPORT_SCOPE_IDS).size, SPORT_SCOPE_IDS.length);
  for (const id of [
    'nfl',
    'ncaa',
    'epl',
    'ucl',
    'laliga',
    'seriea',
    'bundesliga',
    'ligue1',
    'mls',
    'nhl',
    'nba',
    'mlb',
    'f1',
  ])
    assert.ok(SPORT_SCOPE_IDS.includes(id), id);
  assert.deepEqual(scopeFromSportIds([...allLeagueIds()]), { type: 'all' });
  assert.deepEqual(
    scopeFromSportIds(
      SPORT_SCOPE_IDS.filter(
        (id) => !['football', 'soccer', 'hockey', 'basketball', 'baseball', 'formula1'].includes(id),
      ),
    ),
    {
      type: 'all',
    },
  );
  assert.equal(collapsedSportsParam(allLeagueIds()), null);
  assert.equal(collapsedSportsParam(['nba']), 'nba');
  assert.equal(
    collapsedSportsParam(SPORT_SCOPE_OPTIONS.filter((o) => o.sport === 'Soccer').map((o) => o.id)),
    'soccer',
  );
  // A Games-only estimate carries no Props verify requests (counts only, no charges implied).
  assert.equal(
    estimateDecisionRequests({ model: 'jev', rerankItems: 2, gamesBatches: 2, propsClaims: 0 }).propsVerifyRequests,
    0,
  );
});

function board(title: string) {
  return { title, groups: [], note: title, availability: 'ready' as const };
}

function leagueSave(label: string) {
  return { label, games: board(`${label} games`), props: board(`${label} props`) };
}

test('R20 snapshot merge keeps skipped sports and leagues with their origin, never re-dated', () => {
  const previous: SavedSlate = {
    schemaVersion: 1,
    runId: 'run_oldoldoldoldoldoldoldoldold1',
    savedAt: '2026-11-15T10:00:00.000Z',
    model: 'jev',
    title: '',
    groups: [],
    sports: [
      {
        label: 'Football',
        leagues: [
          leagueSave('NFL'),
          { ...leagueSave('NCAA'), fromSavedAt: '2026-11-15T08:00:00.000Z', fromRunId: 'run_earlier' },
        ],
      },
      { label: 'Basketball', leagues: [leagueSave('NBA')] },
    ],
  };
  const next: SavedSlate = {
    ...previous,
    runId: 'run_newnewnewnewnewnewnewnewnew1',
    savedAt: '2026-11-15T18:00:00.000Z',
    scope: { type: 'leagues', leagues: [{ sport: 'Football', league: 'NFL' }] },
    sports: [
      {
        label: 'Football',
        leagues: [{ label: 'NFL', games: board('NFL fresh games'), props: board('NFL fresh props') }],
      },
    ],
  };
  const merged = mergeScopedSnapshot(previous, next);
  const football = merged.sports?.find((sport) => sport.label === 'Football');
  const basketball = merged.sports?.find((sport) => sport.label === 'Basketball');
  assert.equal(football?.leagues?.[0]?.games.title, 'NFL fresh games');
  assert.equal(football?.leagues?.[0]?.fromSavedAt, undefined);
  assert.equal(football?.leagues?.[1]?.games.title, 'NCAA games');
  // A retained league that already carries an earlier mark keeps that stamp.
  assert.equal(football?.leagues?.[1]?.fromSavedAt, '2026-11-15T08:00:00.000Z');
  assert.equal(football?.leagues?.[1]?.fromRunId, 'run_earlier');
  assert.equal(basketball?.fromSavedAt, '2026-11-15T10:00:00.000Z');
  assert.equal(basketball?.fromRunId, 'run_oldoldoldoldoldoldoldoldold1');
  assert.equal(basketball?.leagues?.[0]?.games.title, 'NBA games');
  assert.equal(merged.scope?.type, 'leagues');
  // A full save is returned untouched.
  const full: SavedSlate = { ...next, scope: undefined };
  assert.equal(mergeScopedSnapshot(previous, full), full);
});

function weatherDecision(eventId: string, comment: string): SavedDecision {
  return {
    id: eventId,
    eventId,
    market: 'moneyline',
    matchup: eventId,
    team: 'Home',
    opponent: 'Away',
    player: null,
    side: null,
    point: null,
    kickoff: '2026-12-27T18:00:00Z',
    book: null,
    americanPrice: -150,
    implied: 0.6,
    action: 'take',
    actionLabel: 'Take',
    slip: 'Take',
    comment,
    relevance: null,
    verdict: null,
    confidence: null,
    eligibility: '',
    evidenceHash: null,
    warning: null,
  };
}

function forecastRow(eventId: string, league: string, sentence: string): SavedWeatherGame {
  return {
    eventId,
    league,
    venueId: null,
    venueName: 'Soldier Field',
    coordsSource: 'table',
    status: 'used',
    sentence,
  };
}

const FORECAST = 'Weather forecast for kickoff at Soldier Field: 31°F, wind 18 mph from the southwest.';

test('R20 a weather-off scoped merge keeps forecasts on the boards it retained', () => {
  const previous: SavedSlate = {
    schemaVersion: 1,
    runId: 'run_oldoldoldoldoldoldoldoldold1',
    savedAt: '2026-11-15T10:00:00.000Z',
    model: 'jev',
    title: '',
    groups: [],
    weather: {
      enabled: true,
      version: 'weather-v1',
      counts: { used: 2, notApplicable: 0, unavailable: 0 },
      games: [forecastRow('nfl-1', 'NFL', FORECAST), forecastRow('nba-1', 'NBA', FORECAST)],
    },
    sports: [
      {
        label: 'Football',
        leagues: [
          {
            label: 'NFL',
            games: { title: 'NFL', groups: [], decisions: [weatherDecision('nfl-1', FORECAST)] },
            props: { title: 'Props', groups: [] },
          },
        ],
      },
      {
        label: 'Basketball',
        leagues: [
          {
            label: 'NBA',
            games: { title: 'NBA', groups: [], decisions: [weatherDecision('nba-1', FORECAST)] },
            props: { title: 'Props', groups: [] },
          },
        ],
      },
    ],
  };
  const next: SavedSlate = {
    ...previous,
    runId: 'run_newnewnewnewnewnewnewnewnew1',
    savedAt: '2026-11-15T18:00:00.000Z',
    weather: undefined,
    scope: { type: 'leagues', leagues: [{ sport: 'Basketball', league: 'NBA' }] },
    sports: [
      {
        label: 'Basketball',
        leagues: [
          {
            label: 'NBA',
            games: { title: 'NBA fresh', groups: [], decisions: [weatherDecision('nba-1', 'No forecast.')] },
            props: { title: 'Props', groups: [] },
          },
        ],
      },
    ],
  };
  const merged = mergeScopedSnapshot(previous, next);
  assert.deepEqual(
    merged.weather?.games.map((game) => game.eventId),
    ['nfl-1'],
  );
  assert.equal(merged.weather?.counts.used, 1);
  const nfl = merged.sports?.find((sport) => sport.label === 'Football')?.leagues?.[0]?.games.decisions?.[0];
  assert.match(nfl?.comment ?? '', /Soldier Field/);
  assert.equal(weatherOffForLeague(merged.weather?.games, 'NFL'), false);
  assert.equal(weatherOffForLeague(merged.weather?.games, 'NBA'), true);
});

test('R20 a weather-on scoped merge does not call a kept weather-off board a miss', () => {
  const previous: SavedSlate = {
    schemaVersion: 1,
    runId: 'run_oldoldoldoldoldoldoldoldold1',
    savedAt: '2026-11-15T10:00:00.000Z',
    model: 'jev',
    title: '',
    groups: [],
    sports: [
      {
        label: 'Football',
        leagues: [
          {
            label: 'NFL',
            games: { title: 'NFL', groups: [], decisions: [weatherDecision('nfl-1', 'No forecast.')] },
            props: { title: 'Props', groups: [] },
          },
        ],
      },
      {
        label: 'Basketball',
        leagues: [
          {
            label: 'NBA',
            games: { title: 'NBA', groups: [], decisions: [weatherDecision('nba-1', 'No forecast.')] },
            props: { title: 'Props', groups: [] },
          },
        ],
      },
    ],
  };
  const next: SavedSlate = {
    ...previous,
    runId: 'run_newnewnewnewnewnewnewnewnew1',
    savedAt: '2026-11-15T18:00:00.000Z',
    scope: { type: 'leagues', leagues: [{ sport: 'Football', league: 'NFL' }] },
    weather: {
      enabled: true,
      version: 'weather-v1',
      counts: { used: 1, notApplicable: 0, unavailable: 0 },
      games: [forecastRow('nfl-1', 'NFL', FORECAST)],
    },
    sports: [
      {
        label: 'Football',
        leagues: [
          {
            label: 'NFL',
            games: { title: 'NFL fresh', groups: [], decisions: [weatherDecision('nfl-1', FORECAST)] },
            props: { title: 'Props', groups: [] },
          },
        ],
      },
    ],
  };
  const merged = mergeScopedSnapshot(previous, next);
  assert.equal(merged.weather?.enabled, true);
  assert.equal(
    merged.weather?.games.some((game) => game.eventId === 'nba-1'),
    false,
  );
  assert.equal(weatherOffForLeague(merged.weather?.games, 'NBA'), true);
  assert.equal(weatherOffForLeague(merged.weather?.games, 'NFL'), false);
});

test('R20 a prop-context-off scoped merge keeps the block only when a board is retained', () => {
  const block = { enabled: true as const, version: 'prop-context-v1' as const, sentenceAppended: true };
  const sport = (label: string, league: string, eventId: string) => ({
    label,
    leagues: [
      {
        label: league,
        games: { title: league, groups: [], decisions: [weatherDecision(eventId, 'x')] },
        props: { title: 'Props', groups: [] },
      },
    ],
  });
  const previous: SavedSlate = {
    schemaVersion: 1,
    runId: 'run_oldoldoldoldoldoldoldoldold1',
    savedAt: '2026-11-15T10:00:00.000Z',
    model: 'jev',
    title: '',
    groups: [],
    propContext: block,
    sports: [sport('Football', 'NFL', 'nfl-1'), sport('Basketball', 'NBA', 'nba-1')],
  };
  const kept = mergeScopedSnapshot(previous, {
    ...previous,
    runId: 'run_newnewnewnewnewnewnewnewnew1',
    savedAt: '2026-11-15T18:00:00.000Z',
    propContext: undefined,
    scope: { type: 'leagues', leagues: [{ sport: 'Basketball', league: 'NBA' }] },
    sports: [sport('Basketball', 'NBA', 'nba-1')],
  });
  assert.deepEqual(kept.propContext, block);
  const rebuilt = mergeScopedSnapshot(previous, {
    ...previous,
    runId: 'run_newnewnewnewnewnewnewnewnew1',
    savedAt: '2026-11-15T18:00:00.000Z',
    propContext: undefined,
    scope: {
      type: 'leagues',
      leagues: [
        { sport: 'Football', league: 'NFL' },
        { sport: 'Basketball', league: 'NBA' },
      ],
    },
    sports: [sport('Football', 'NFL', 'nfl-1'), sport('Basketball', 'NBA', 'nba-1')],
  });
  assert.equal(rebuilt.propContext, undefined);
  const asked = mergeScopedSnapshot(previous, {
    ...previous,
    runId: 'run_newnewnewnewnewnewnewnewnew1',
    savedAt: '2026-11-15T18:00:00.000Z',
    propContext: { enabled: true, version: 'prop-context-v1', sentenceAppended: false },
    scope: { type: 'leagues', leagues: [{ sport: 'Basketball', league: 'NBA' }] },
    sports: [sport('Basketball', 'NBA', 'nba-1')],
  });
  assert.equal(asked.propContext?.sentenceAppended, false);
});

test('R20 old saves, full saves, and marked scoped saves all load; a bad scope does not', () => {
  const base = {
    savedAt: '2026-11-15T10:00:00.000Z',
    title: 'Old',
    groups: [[['Team', 'Date', 'Price', 'Market', 'Decision', 'Slip', 'Comment']]],
  };
  assert.equal(loadSavedSlate(base).ok, true);
  const scoped = {
    ...base,
    scope: { type: 'leagues', leagues: [{ sport: 'Football', league: 'NFL' }] },
    sports: [
      {
        label: 'Basketball',
        fromSavedAt: '2026-11-15T09:00:00.000Z',
        fromRunId: 'run_old',
        leagues: [
          {
            label: 'NBA',
            fromSavedAt: '2026-11-15T09:00:00.000Z',
            games: { title: 'NBA', groups: [] },
            props: { title: 'Player props', groups: [] },
          },
        ],
      },
    ],
  };
  const loaded = loadSavedSlate(scoped);
  assert.equal(loaded.ok, true);
  if (loaded.ok) assert.equal(loaded.slate.scope?.type, 'leagues');
  assert.equal(loadSavedSlate({ ...scoped, scope: { type: 'weeks', leagues: [] } }).ok, false);
  assert.equal(loadSavedSlate({ ...scoped, sports: [{ label: 'Basketball', fromSavedAt: 42 }] }).ok, false);
});

test('R20 screen names retained sections as from an earlier run', async () => {
  const saved: SavedSlate = {
    schemaVersion: 1,
    savedAt: '2026-11-15T18:00:00.000Z',
    model: 'jev',
    title: '',
    groups: [],
    scope: { type: 'leagues', leagues: [{ sport: 'Football', league: 'NFL' }] },
    sports: [
      { label: 'Football', leagues: [leagueSave('NFL')] },
      {
        label: 'Basketball',
        fromSavedAt: '2026-11-15T10:00:00.000Z',
        leagues: [
          { label: 'NBA', games: { title: 'NBA games', groups: [] }, props: { title: 'Player props', groups: [] } },
        ],
      },
    ],
  };
  const pages = slatePages(saved);
  const basketball = pages.find((page) => page.label === 'Basketball');
  const lines = basketball?.children?.[0]?.children?.[0]?.render?.(80) ?? [];
  assert.ok(lines.some((line) => line.includes('From an earlier run (saved 2026-11-15T10:00:00.000Z)')));
  for (const line of lines) assert.ok(line.length <= 80);
});

test('R20 an NFL Games-only executeSlate calls no other sport and no Props dependency, and merges the snapshot', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-r20-`);
  const paths = resolveDataPaths(dir);
  const runId = `run_${'c'.repeat(32)}`;
  const previousEnv = {
    dir: process.env.ODDS_CACHE_DIR,
    cache: process.env.ODDS_CACHE,
    url: process.env.AUTOJEV_URL,
    key: process.env.AUTOJEV_API_KEY,
    review: process.env.PARLAY_REVIEW_DB,
    fetch: globalThis.fetch,
  };
  const kickoff = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const day = easternDay(kickoff);
  const { from, to } = easternRange(day);
  const commence = oddsStamp(kickoff.toISOString());
  const url = `https://api.the-odds-api.com/v4/sports/americanfootball_nfl/odds?regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=${from}&commenceTimeTo=${to}`;
  const fetched: string[] = [];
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
  // A previous full snapshot for this day and model, with an older Basketball board.
  const previous: SavedSlate = {
    schemaVersion: 1,
    runId: 'run_oldoldoldoldoldoldoldoldold1',
    savedAt: '2026-11-15T10:00:00.000Z',
    model: 'tail-jev',
    title: '',
    groups: [],
    sports: [
      { label: 'Football', leagues: [leagueSave('NFL'), leagueSave('NCAA')] },
      { label: 'Basketball', leagues: [leagueSave('NBA')] },
    ],
  };
  try {
    await mkdir(paths.snapshots, { recursive: true });
    await saveDecisionSnapshot(paths.snapshots, day, 'tail-jev', previous);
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
            id: 'r20-game',
            commence_time: commence,
            home_team: 'R20Home',
            away_team: 'R20Away',
            sport_key: 'americanfootball_nfl',
            bookmakers: [
              {
                key: 'fanduel',
                markets: [
                  {
                    key: 'h2h',
                    outcomes: [
                      { name: 'R20Home', price: -300 },
                      { name: 'R20Away', price: 240 },
                    ],
                  },
                  {
                    key: 'spreads',
                    outcomes: [
                      { name: 'R20Home', price: -110, point: -6.5 },
                      { name: 'R20Away', price: -110, point: 6.5 },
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
      const text = String(input);
      fetched.push(text);
      const body = JSON.parse(String(init?.body ?? '{}')) as { questions?: { answer?: { type?: string } } };
      if (text.includes('stub') && body.questions?.answer?.type) {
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
        scope: scopeFromSportIds(['nfl']),
        includeProps: false,
        fresh: false,
        risk: 50,
      },
      { paths, runId, signal: new AbortController().signal },
    );
    assert.equal(outcome.status, 'succeeded');
    // No other sport's odds and no Props odds were fetched.
    assert.equal(
      fetched.some((u) => u.includes('americanfootball_ncaaf')),
      false,
    );
    assert.equal(
      fetched.some((u) => u.includes('basketball_') || u.includes('icehockey_')),
      false,
    );
    assert.equal(
      fetched.some((u) => u.includes('player_')),
      false,
    );
    assert.equal(
      fetched.some((u) => u.includes('/events/')),
      false,
    );
    assert.equal(
      fetched.some((u) => u.includes('athletes')),
      false,
    );
    const nfl = outcome.slate?.sports?.find((sport) => sport.label === 'Football')?.leagues?.[0];
    assert.equal(nfl?.props.note, 'Props were not requested for this run.');
    assert.equal(outcome.slate?.scope?.type, 'leagues');
    // The snapshot merged: Basketball retained with its origin, NFL replaced.
    const snapshot = JSON.parse(await readFile(join(paths.snapshots, `${day}-tail-jev.json`), 'utf8')) as SavedSlate;
    const basketball = snapshot.sports?.find((sport) => sport.label === 'Basketball');
    assert.equal(basketball?.fromSavedAt, '2026-11-15T10:00:00.000Z');
    assert.equal(basketball?.fromRunId, 'run_oldoldoldoldoldoldoldoldold1');
    assert.equal(basketball?.leagues?.[0]?.games.title, 'NBA games');
    const football = snapshot.sports?.find((sport) => sport.label === 'Football');
    assert.equal(
      football?.leagues?.[0]?.games.title.includes('R20Home') || (football?.leagues?.[0]?.games.groups.length ?? 0) > 0,
      true,
    );
    assert.equal(football?.leagues?.[0]?.fromSavedAt, undefined);
    const ncaa = football?.leagues?.find((league) => league.label === 'NCAA');
    assert.equal(ncaa?.fromSavedAt, '2026-11-15T10:00:00.000Z');
    // The last-run checkpoint stays this run's own boards only.
    const lastRun = JSON.parse(await readFile(paths.lastRun, 'utf8')) as SavedSlate;
    assert.equal(
      lastRun.sports?.some((sport) => sport.label === 'Basketball'),
      false,
    );
  } finally {
    globalThis.fetch = previousEnv.fetch;
    selectDecisionModel('jev');
    resetDecisionBreaker();
    setOddsReplay(null);
    setOddsFresh(false);
    if (previousEnv.dir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousEnv.dir;
    if (previousEnv.cache == null) delete process.env.ODDS_CACHE;
    else process.env.ODDS_CACHE = previousEnv.cache;
    if (previousEnv.url == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previousEnv.url;
    if (previousEnv.key == null) delete process.env.AUTOJEV_API_KEY;
    else process.env.AUTOJEV_API_KEY = previousEnv.key;
    if (previousEnv.review == null) delete process.env.PARLAY_REVIEW_DB;
    else process.env.PARLAY_REVIEW_DB = previousEnv.review;
    delete process.env.ODDS_SOURCE;
    await rm(dir, { recursive: true, force: true });
  }
});

test('R20 an unknown league scope throws in executeSlate before any fetch', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-r20-bad-`);
  const fetched: string[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    fetched.push(String(input));
    return new Response('', { status: 404 });
  };
  const previousKey = process.env.TYPESAFE_API_KEY;
  process.env.TYPESAFE_API_KEY = 'test-key';
  try {
    await assert.rejects(
      executeSlate(
        {
          mode: 'day',
          day: '2026-11-15',
          model: 'jev',
          source: 'books',
          scope: { type: 'leagues', leagues: [{ sport: 'Football', league: 'Quidditch' }] },
          includeProps: true,
          fresh: false,
          risk: 50,
        },
        { paths: resolveDataPaths(dir), runId: `run_${'d'.repeat(32)}`, signal: new AbortController().signal },
      ),
      /Unknown league Football \/ Quidditch/,
    );
    assert.deepEqual(fetched, []);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousKey == null) delete process.env.TYPESAFE_API_KEY;
    else process.env.TYPESAFE_API_KEY = previousKey;
    await rm(dir, { recursive: true, force: true });
  }
});

test('R20 TUI settings round-trip persists sports and props, never risk', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-r20-tui-`);
  try {
    const form: SlateForm = { ...defaultForm('2026-11-15', 'books'), sports: ['nba'], props: false, risk: 90 };
    const file = join(dir, 'tui-settings.json');
    await saveTuiSettings(settingsFromForm(form), file);
    const body = await readFile(file, 'utf8');
    assert.equal(body.includes('"risk"'), false);
    assert.deepEqual(JSON.parse(body).sports, ['nba']);
    assert.equal(JSON.parse(body).props, false);
    const loaded = await loadTuiSettings(file);
    assert.deepEqual(loaded.settings.sports, ['nba']);
    assert.equal(loaded.settings.props, false);
    const round = formFromSettings(loaded.settings, '2026-11-15');
    assert.deepEqual(round.sports, ['nba']);
    assert.equal(round.props, false);
    assert.equal(round.propContext, false);
    assert.equal(body.includes('propContext'), false);
    assert.notEqual(round.risk, 90);
    // Defaults round-trip to every league with Props on.
    const back = formFromSettings((await loadTuiSettings(join(dir, 'missing.json'))).settings, '2026-11-15');
    assert.deepEqual(back.sports, allLeagueIds());
    assert.equal(back.props, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('R20 TUI reducer toggles sport checkboxes and the Props row, and the preview names them', () => {
  const sample = ctx();
  let state = createUi(defaultForm('2026-11-15', 'books'));
  state = reduceForm(state, { type: 'click', id: 'sport:nba' }, sample).state;
  assert.equal(state.sports.includes('nba'), false);
  assert.equal(state.focus, 'sports');
  state = reduceForm(state, { type: 'click', id: 'sport:nba' }, sample).state;
  assert.equal(state.sports.includes('nba'), true);
  // Keyboard: cursor moves with arrows, space toggles, props toggles with space.
  const focused = { ...state, focus: 'sports' as const };
  const moved = reduceForm(focused, { type: 'key', key: '\x1b[C' }, sample).state;
  assert.notEqual(moved.sportCursor, focused.sportCursor);
  const toggled = reduceForm({ ...moved, focus: 'sports' }, { type: 'key', key: ' ' }, sample).state;
  assert.equal(toggled.sports.includes(toggled.sportCursor), false);
  const propsOff = reduceForm({ ...toggled, focus: 'props' as const }, { type: 'key', key: ' ' }, sample).state;
  assert.equal(propsOff.props, false);
  const preview = commandPreview({ ...propsOff, sports: ['nba'] }, 'books');
  assert.match(preview, /sports=nba/);
  assert.match(preview, /props=off/);
  // The last selected league cannot be unchecked.
  const single = createUi({ ...defaultForm('2026-11-15', 'books'), sports: ['mlb'] });
  const kept = reduceForm(single, { type: 'click', id: 'sport:mlb' }, sample).state;
  assert.deepEqual(kept.sports, ['mlb']);
  // Layout stays within the width at narrow sizes with the new rows.
  for (const width of [60, 80, 120]) {
    for (const line of layoutScreen(propsOff, sample, width).lines) assert.ok(line.length <= width, line);
  }
  // Prefill reads the same CLI validation.
  const prefilled = applyPrefill(defaultForm('2026-11-15', 'books'), ['sports=nba,nhl', 'props=off']);
  assert.equal(prefilled.error, undefined);
  assert.deepEqual(prefilled.form.sports, ['nhl', 'nba']);
  assert.equal(prefilled.form.props, false);
  const bad = applyPrefill(defaultForm('2026-11-15', 'books'), ['sports=bogus']);
  assert.match(bad.error ?? '', /Unknown sports id/);
});
