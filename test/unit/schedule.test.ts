import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readStartArgs, selectDecisionModel } from '../../decisions/judge.js';
import { clearLoadedScoreboards, noteLoadedScoreboard } from '../../espn/loaded-board.js';
import { loadScheduleEvents } from '../../espn/schedule.js';
import { oddsRequestKey, setOddsFresh, setOddsReplay } from '../../odds/cache.js';
import { isSlateArg } from '../../scripts/route.js';
import { resolveRiskPolicy } from '../../shared/risk.js';
import {
  eventsFromScoreboard,
  type ScheduleSpot,
  scheduleLine,
  scheduleSentence,
  scheduleSpot,
} from '../../shared/schedule.js';
import { buildBoard } from '../../slate/board/index.js';
import { addDays, easternDay, easternRange } from '../../slate/window.js';
import type { BoardSource } from '../../sports/types.js';
import { defaultForm, formFromSettings, settingsFromForm } from '../../ui/tui/commands.js';

const KICKOFF = '2026-12-16T00:00:00Z';
const HOME = 'Boston Celtics';
const AWAY = 'New York Knicks';
const SCOREBOARD = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard';
const ADVICE = /favor|edge|lock|advantage|should|lean|bet|fade|tired|fatigue/i;

const b2bBody = JSON.parse(
  await readFile(new URL('../fixtures/espn/schedule-b2b.json', import.meta.url), 'utf8'),
) as unknown;
const threeBody = JSON.parse(
  await readFile(new URL('../fixtures/espn/schedule-three-in-four.json', import.meta.url), 'utf8'),
) as unknown;
const weekBody = JSON.parse(
  await readFile(new URL('../fixtures/espn/schedule-week-off.json', import.meta.url), 'utf8'),
) as unknown;

function spot(body: unknown, covered = true) {
  return scheduleSpot(eventsFromScoreboard(body), HOME, KICKOFF, '12-8', covered);
}

test('a back-to-back, a three-in-four, and a week off come from the scoreboard fixture', () => {
  const back = spot(b2bBody);
  assert.ok(back);
  assert.equal(back.backToBack, true);
  assert.equal(back.restDays, 1);
  assert.equal(back.threeInFour, false);
  assert.equal(back.gamesLast7, 1);
  assert.equal(back.gamesNext7, 0);
  assert.equal(back.record, '12-8');

  const dense = spot(threeBody);
  assert.ok(dense);
  assert.equal(dense.threeInFour, true);
  assert.equal(dense.backToBack, false);
  assert.equal(dense.restDays, 2);
  assert.equal(dense.gamesLast7, 2);

  const week = spot(weekBody);
  assert.ok(week);
  assert.equal(week.restDays, 10);
  assert.equal(week.backToBack, false);
  assert.equal(week.threeInFour, false);
  assert.equal(week.gamesLast7, 0);
  assert.equal(week.gamesNext7, 0);

  const shown: ScheduleSpot = {
    restDays: 1,
    backToBack: true,
    threeInFour: false,
    gamesLast7: 3,
    gamesNext7: 2,
    record: '12-8',
  };
  assert.equal(
    scheduleLine(shown),
    'Rest 1 day · back-to-back · 3 games in the last 7 · 2 in the next 7 · record 12-8',
  );
  const sentence = scheduleSentence({ ...shown, gamesNext7: null }, null);
  assert.equal(
    sentence,
    'The home side is on the second night of a back-to-back (1 day of rest, 3 games in the last 7).',
  );
  assert.equal(sentence != null && ADVICE.test(sentence), false);
  assert.equal(
    scheduleLine({ ...shown, restDays: null, gamesLast7: null, record: null }),
    'back-to-back · 2 in the next 7',
  );
});

/** Eastern days from 7 before the first kickoff through 7 after the last. */
function windowDays(kickoffs: string[]) {
  const days = kickoffs
    .map((iso) => easternDay(iso))
    .filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day))
    .sort();
  const first = days[0];
  const last = days[days.length - 1];
  if (!first || !last) return [];
  const out: string[] = [];
  for (let day = addDays(first, -7); day <= addDays(last, 7); day = addDays(day, 1)) out.push(day);
  return out;
}

function stampOf(day: string) {
  return day.replaceAll('-', '');
}

/** Events whose Eastern day is `stamp`. A hyphenated dates value is not a board. */
function eventsOnStamp(body: unknown, stamp: string) {
  const events =
    body && typeof body === 'object' && Array.isArray((body as { events?: unknown }).events)
      ? ((body as { events: { date?: string }[] }).events ?? [])
      : [];
  if (!/^\d{8}$/.test(stamp)) return { events: [] };
  const day = `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6)}`;
  return {
    events: events.filter((event) => {
      const at = Date.parse(event.date ?? '');
      return Number.isFinite(at) && new Date(at).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) === day;
    }),
  };
}

function datesParam(input: Parameters<typeof fetch>[0]) {
  return new URL(String(input)).searchParams.get('dates') ?? '';
}

test('a missing scoreboard does not throw, and other leagues do not fetch days', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-schedule-cache-`);
  const previousCache = process.env.ESPN_CACHE_DIR;
  const previousFetch = globalThis.fetch;
  process.env.ESPN_CACHE_DIR = dir;
  clearLoadedScoreboards();
  try {
    globalThis.fetch = async () => {
      throw new Error('scoreboard down');
    };
    const missed = await loadScheduleEvents({
      oddsKey: 'basketball_nba',
      scoreboard: SCOREBOARD,
      kickoffs: [KICKOFF],
    });
    assert.equal(missed, null);
    globalThis.fetch = async () => new Response('no', { status: 500 });
    const httpMiss = await loadScheduleEvents({
      oddsKey: 'icehockey_nhl',
      scoreboard: SCOREBOARD,
      kickoffs: [KICKOFF],
    });
    assert.equal(httpMiss, null);

    noteLoadedScoreboard(SCOREBOARD, b2bBody);
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      throw new Error('other leagues must not fetch');
    };
    const partial = await loadScheduleEvents({
      oddsKey: 'americanfootball_nfl',
      scoreboard: SCOREBOARD,
      kickoffs: [KICKOFF],
    });
    assert.equal(calls, 0);
    assert.equal(partial?.covered, false);
    const rested = scheduleSpot(partial?.events ?? [], HOME, KICKOFF, '12-8', false);
    assert.equal(rested?.restDays, 1);
    assert.equal(rested?.backToBack, true);
    assert.equal(rested?.gamesLast7, null);
    assert.equal(rested?.gamesNext7, null);

    const kickoffs = Array.from({ length: 15 }, (_, index) =>
      new Date(Date.parse(KICKOFF) + index * 86_400_000).toISOString(),
    );
    const days = windowDays(kickoffs);
    const expected = days.map(stampOf);
    assert.ok(days.length >= 15);
    const played = days.slice(8, 10);
    const missing = days.at(-1) ?? '';
    const partialBoard = 'https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/scoreboard';
    const partialDates: string[] = [];
    globalThis.fetch = async (input) => {
      const dates = datesParam(input);
      partialDates.push(dates);
      // A hyphenated dates range is an ESPN 400. It is not a successful read.
      if (dates.includes('-') || !/^\d{8}$/.test(dates)) return new Response('bad range', { status: 400 });
      if (dates === stampOf(missing)) return new Response('no', { status: 400 });
      if (!played.some((day) => stampOf(day) === dates)) return Response.json({ events: [] });
      const day = `${dates.slice(0, 4)}-${dates.slice(4, 6)}-${dates.slice(6)}`;
      return Response.json({
        events: [
          {
            date: `${day}T22:00:00Z`,
            competitions: [
              {
                competitors: [
                  { homeAway: 'home', team: { displayName: HOME } },
                  { homeAway: 'away', team: { displayName: AWAY } },
                ],
              },
            ],
          },
        ],
      });
    };
    const partialRead = await loadScheduleEvents({
      oddsKey: 'baseball_mlb',
      scoreboard: partialBoard,
      kickoffs,
    });
    assert.deepEqual([...partialDates].sort(), [...expected].sort());
    assert.equal(partialDates.length, days.length);
    assert.equal(partialRead?.covered, false);
    assert.deepEqual(
      partialRead?.events.map((event) => event.day),
      played,
    );
    const partialSpot = scheduleSpot(partialRead?.events ?? [], HOME, `${played[1]}T22:00:00Z`, '12-8', false);
    assert.equal(partialSpot?.backToBack, true);
    assert.equal(partialSpot?.restDays, 1);
    assert.equal(partialSpot?.gamesLast7, null);
    assert.equal(partialSpot?.gamesNext7, null);

    const requested: string[] = [];
    let okReads = 0;
    globalThis.fetch = async (input) => {
      const url = String(input);
      const dates = datesParam(input);
      requested.push(dates);
      assert.equal(url.includes('site.api.espn.com'), true);
      // A hyphenated dates range is an ESPN 400. It must not count as a read.
      if (dates.includes('-') || !/^\d{8}$/.test(dates)) return new Response('bad range', { status: 400 });
      okReads += 1;
      return Response.json(eventsOnStamp(b2bBody, dates));
    };
    const first = await loadScheduleEvents({ oddsKey: 'baseball_mlb', scoreboard: SCOREBOARD, kickoffs });
    const fetched = requested.length;
    const second = await loadScheduleEvents({ oddsKey: 'baseball_mlb', scoreboard: SCOREBOARD, kickoffs });
    assert.deepEqual([...requested].sort(), [...expected].sort());
    assert.equal(requested.length, fetched);
    assert.equal(okReads, days.length);
    for (const dates of requested) assert.match(dates, /^\d{8}$/);
    assert.equal(first?.covered, true);
    assert.equal(second?.covered, true);
    assert.deepEqual(first?.events, eventsFromScoreboard(b2bBody));
    assert.deepEqual(second?.events, first?.events);
  } finally {
    globalThis.fetch = previousFetch;
    clearLoadedScoreboards();
    if (previousCache == null) delete process.env.ESPN_CACHE_DIR;
    else process.env.ESPN_CACHE_DIR = previousCache;
    await rm(dir, { recursive: true, force: true });
  }
});

test('schedule=on is opt-in and is not remembered', () => {
  assert.equal(isSlateArg('schedule=on'), true);
  assert.deepEqual(readStartArgs(['schedule=on']), {
    day: undefined,
    model: 'jev',
    odds: undefined,
    fresh: false,
    schedule: true,
  });
  assert.throws(() => readStartArgs(['schedule=off']), /schedule=on/);
  const saved = settingsFromForm({ ...defaultForm('2026-12-15', 'books'), schedule: true });
  assert.equal('schedule' in saved, false);
  assert.equal(formFromSettings(saved, '2026-12-15').schedule, false);
});

function shiftScoreboard(body: unknown, shiftMs: number) {
  const cloned = JSON.parse(JSON.stringify(body)) as { events?: { date?: string }[] };
  for (const event of cloned.events ?? []) {
    const at = Date.parse(event.date ?? '');
    if (Number.isFinite(at)) event.date = new Date(at + shiftMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
  }
  return cloned;
}

test('schedule off matches omitted evidence, and schedule on appends one sentence', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-schedule-board-`);
  const cacheDir = await mkdtemp(`${tmpdir()}/parlay-schedule-espn-`);
  const previous = {
    oddsDir: process.env.ODDS_CACHE_DIR,
    odds: process.env.ODDS_CACHE,
    source: process.env.ODDS_SOURCE,
    hours: process.env.ODDS_CACHE_HOURS,
    url: process.env.AUTOJEV_URL,
    key: process.env.AUTOJEV_API_KEY,
    espn: process.env.ESPN_CACHE_DIR,
    fetch: globalThis.fetch,
  };
  const future = new Date();
  future.setUTCDate(future.getUTCDate() + 10);
  future.setUTCHours(0, 0, 0, 0);
  const kickoff = future.toISOString().replace(/\.\d{3}Z$/, 'Z');
  const boardBody = shiftScoreboard(b2bBody, Date.parse(kickoff) - Date.parse(KICKOFF));
  const day = new Date(kickoff).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const { from, to } = easternRange(day);
  const oddsKey = 'basketball_nba';
  const url = `https://api.the-odds-api.com/v4/sports/${oddsKey}/odds?regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=${from}&commenceTimeTo=${to}`;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  process.env.ODDS_CACHE_HOURS = '87600';
  process.env.AUTOJEV_URL = 'http://stub/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  process.env.ESPN_CACHE_DIR = cacheDir;
  setOddsReplay(null);
  setOddsFresh(false);
  selectDecisionModel('tail-jev');
  clearLoadedScoreboards();
  const key = oddsRequestKey(url);
  await writeFile(
    join(dir, `${key.hash}.json`),
    `${JSON.stringify({
      savedAt: '2026-12-15T12:00:00Z',
      remaining: null,
      request: key.request,
      source: 'the-odds-api',
      body: [
        {
          id: 'bos-nyk',
          commence_time: kickoff,
          home_team: HOME,
          away_team: AWAY,
          bookmakers: [
            {
              key: 'fanduel',
              markets: [
                {
                  key: 'h2h',
                  outcomes: [
                    { name: HOME, price: -200 },
                    { name: AWAY, price: 170 },
                  ],
                },
              ],
            },
          ],
        },
      ],
    })}\n`,
  );
  const source: BoardSource = {
    oddsKey,
    unit: 'points',
    query: 'Which NBA team is very likely to win this game?',
    threeWay: false,
    shortNames: false,
    scoreboard: SCOREBOARD,
    window: async () => ({ from, to, label: `NBA ${day} (Eastern)` }),
    getBrief: async (leg) => ({
      text: `rel=0.95 ${leg.team} brief`,
      pick: {
        name: leg.team,
        short: leg.team,
        record: leg.team === HOME ? '12-8' : '10-12',
        rest: '1 day rest',
        injury: 'no significant injuries listed',
        margin: null,
        scored: null,
        allowed: null,
      },
      opponent: {
        name: leg.opponent,
        short: leg.opponent,
        record: leg.opponent === HOME ? '12-8' : '10-12',
        rest: '1 day rest',
        injury: 'no significant injuries listed',
        margin: null,
        scored: null,
        allowed: null,
      },
    }),
    profile: null,
    propsNote: '',
  };
  const run = async (mode: 'omit' | 'off' | 'on' | 'miss') => {
    const texts: string[] = [];
    globalThis.fetch = async (input, init) => {
      const target = String(input);
      if (target.includes('site.api.espn.com')) {
        if (mode === 'miss') throw new Error('scoreboard down');
        const dates = new URL(target).searchParams.get('dates') ?? '';
        if (dates.includes('-') || !/^\d{8}$/.test(dates)) return new Response('bad range', { status: 400 });
        return Response.json(eventsOnStamp(boardBody, dates));
      }
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        state?: {
          item?: string;
          evidence?: string;
          items?: { text?: string }[];
          claims?: { evidence?: string }[];
        };
        questions?: { answer?: { type?: string } };
      };
      if (body.state?.item) texts.push(body.state.item);
      if (body.state?.evidence) texts.push(body.state.evidence);
      for (const item of body.state?.items ?? []) if (item.text) texts.push(item.text);
      for (const claim of body.state?.claims ?? []) if (claim.evidence) texts.push(claim.evidence);
      if (body.questions?.answer?.type === 'noul') return Response.json({ answers: { answer: { noul: 0.95 } } });
      return Response.json({
        answers: {
          answer: {
            choice: 'supported',
            probabilities: { supported: 0.85, contradicted: 0.1, unsupported: 0.05 },
          },
        },
      });
    };
    const board = await buildBoard(source, day, {
      includeProps: false,
      policy: resolveRiskPolicy(50),
      ...(mode === 'off' ? { schedule: false } : {}),
      ...(mode === 'on' ? { schedule: true } : {}),
    });
    const moneyline = (board.decisions ?? []).find(
      (decision) => decision.market === 'moneyline' && decision.team === HOME,
    );
    return { texts: texts.filter((text) => text.includes('brief')), moneyline };
  };
  try {
    const missed = await run('miss');
    const omitted = await run('omit');
    const off = await run('off');
    const on = await run('on');
    assert.deepEqual(off.texts, omitted.texts);
    assert.equal(off.moneyline?.evidenceHash, omitted.moneyline?.evidenceHash);
    assert.equal(off.moneyline?.schedule?.backToBack, true);
    assert.equal(off.moneyline?.schedule?.threeInFour, false);
    assert.equal(off.moneyline?.schedule?.restDays, 1);
    assert.equal(off.moneyline?.schedule?.gamesLast7, 1);
    assert.equal(off.moneyline?.schedule?.gamesNext7, 0);
    assert.equal(off.moneyline?.schedule?.record, '12-8');
    assert.deepEqual(off.moneyline?.schedule, omitted.moneyline?.schedule);
    assert.equal(on.texts.length, off.texts.length);
    assert.ok(on.texts.length > 0);
    for (const [index, text] of on.texts.entries()) {
      const base = off.texts[index] ?? '';
      assert.equal(text.startsWith(base), true);
      const added = text.slice(base.length).trim();
      assert.equal(added.length > 0, true);
      assert.equal(added.endsWith('.'), true);
      assert.equal(added.slice(0, -1).includes('.'), false);
      assert.match(added, /second night of a back-to-back/);
      assert.equal(ADVICE.test(added), false);
    }
    assert.notEqual(on.moneyline?.evidenceHash, off.moneyline?.evidenceHash);
    assert.deepEqual(on.moneyline?.schedule, off.moneyline?.schedule);
    assert.equal(missed.moneyline?.schedule, undefined);
    assert.deepEqual(missed.texts, off.texts);
  } finally {
    selectDecisionModel('jev');
    setOddsReplay(null);
    setOddsFresh(false);
    clearLoadedScoreboards();
    globalThis.fetch = previous.fetch;
    if (previous.oddsDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previous.oddsDir;
    if (previous.odds == null) delete process.env.ODDS_CACHE;
    else process.env.ODDS_CACHE = previous.odds;
    if (previous.source == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previous.source;
    if (previous.hours == null) delete process.env.ODDS_CACHE_HOURS;
    else process.env.ODDS_CACHE_HOURS = previous.hours;
    if (previous.url == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previous.url;
    if (previous.key == null) delete process.env.AUTOJEV_API_KEY;
    else process.env.AUTOJEV_API_KEY = previous.key;
    if (previous.espn == null) delete process.env.ESPN_CACHE_DIR;
    else process.env.ESPN_CACHE_DIR = previous.espn;
    await rm(dir, { recursive: true, force: true });
    await rm(cacheDir, { recursive: true, force: true });
  }
});
