import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { PROPS_PROMPT_VERSION, selectDecisionModel } from '../decisions/judge.js';
import type { SideBrief } from '../espn/evidence.js';
import { oddsCacheName, oddsRequestKey, setOddsFresh, setOddsReplay } from '../odds/cache.js';
import { loadPropBoard, type PropProfile } from '../props/board.js';
import { resolveRiskPolicy } from '../shared/risk.js';
import { buildBoard } from '../slate/board/index.js';
import type { BoardSource } from '../sports/types.js';

const ROOT = new URL('..', import.meta.url).pathname;
const FIXTURE = join(ROOT, 'test', 'fixtures', 'golden');

/** Fields newer than main's golden output: gates widened, prompt v3 for Games, live timings. */
const ADDITIVE_FIELDS = new Set(['gates', 'inputHash', 'promptVersion', 'executionMs', 'evidenceObservedAt']);

/**
 * Main changed these values after the cc48944 fixtures (slice-0 engine fixes,
 * 2026-12-15T22:17:30Z): chosenProbability now comes from each decision's own
 * check, and quotedAlternatives are filtered to the requested market. Both
 * fields are pinned by the provenance assertions in test/board.test.ts.
 */
const POST_GOLDEN_MAIN_FIELDS = new Set(['chosenProbability', 'quotedAlternatives']);
const COMPARE_FIELDS = new Set([...ADDITIVE_FIELDS, ...POST_GOLDEN_MAIN_FIELDS]);

type VerifyRule = {
  contains: string;
  choice: string;
  probabilities: { supported: number; contradicted: number; unsupported: number };
};
type GoldenCase = {
  name: string;
  oddsKey: string;
  unit: BoardSource['unit'];
  query: string;
  threeWay: boolean;
  outright: boolean;
  shortNames: boolean;
  propsNote: string;
  sourceName: string;
  savedAt: string;
  window: { from: string; to: string; label: string };
  oddsBody: unknown[];
  relevanceByTeam: Record<string, string>;
  verifyRules: VerifyRule[];
  defaultVerify: VerifyRule;
  guardRemovedTeam?: string;
  guardNote?: string;
  expected: {
    title: string;
    groups: string[][][];
    note?: string;
    ticketGroups: string[][][];
    tickets: unknown[];
    decisions: unknown[];
  };
};

type GoldenBoards = { mainCommit: string; generatedAt: string; cases: GoldenCase[] };
type GoldenProps = {
  mainCommit: string;
  profileSport: string;
  markets: string[];
  eventId: string;
  savedAt: string;
  kickoff: string;
  oddsBody: unknown;
  checks: unknown[];
  expected: {
    title: string;
    groups: string[][][];
    note: string;
    availability: string;
    decisions: unknown[];
  };
};

function side(name: string): SideBrief {
  return {
    name,
    short: name,
    record: '1-0',
    rest: 'off a bye',
    injury: 'no significant injuries listed',
    margin: null,
    scored: null,
    allowed: null,
  };
}

function strip(value: unknown, fields: Set<string>): unknown {
  if (Array.isArray(value)) return value.map((item) => strip(item, fields));
  if (!value || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (fields.has(key)) continue;
    out[key] = strip(item, fields);
  }
  return out;
}

function normalizeNote(text: string | undefined, guardNote: string | undefined) {
  const cleaned = guardNote ? (text ?? '').replace(guardNote, '') : (text ?? '');
  return cleaned.replace(/\s+/g, ' ').trim();
}

function fixtureStub(caseInput: GoldenCase) {
  return async (_input: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      state?: { item?: string; claim?: string };
      questions?: { answer?: { type?: string } };
    };
    if (body.questions?.answer?.type === 'noul') {
      const yes = Number(/rel=([0-9.]+)/.exec(body.state?.item ?? '')?.[1] ?? '0');
      return Response.json({ answers: { answer: { noul: yes } } });
    }
    const claim = body.state?.claim ?? '';
    const rule = caseInput.verifyRules.find((row) => claim.includes(row.contains));
    const answer = rule ?? caseInput.defaultVerify;
    return Response.json({
      answers: { answer: { choice: answer.choice, probabilities: answer.probabilities } },
    });
  };
}

function propsProfile(spec: GoldenProps): PropProfile {
  return {
    sport: spec.profileSport,
    markets: spec.markets,
    core: [
      {
        market: spec.markets[0]!,
        label: 'Passing yards',
        phrase: 'passing yards',
        stat: 'passingYds',
      },
    ],
    extra: [],
    title: 'Props',
    note: 'Props.',
    loadRosters: async () => ({
      match: (team, player) =>
        team === 'PropHome' && player === 'Pat Player' ? { id: 'pat', name: player, pos: 'QB', team } : null,
      failed: [],
    }),
    injuryFor: async () => ({ state: 'notListed', text: null, reason: null }),
    recentStat: async () => () => ({ text: 'Last 5 games.', games: 5 }),
    realExtra: () => false,
    featureExtra: () => false,
  };
}

test('golden boards from main cc48944 match head at risk 50, with explicit intended differences', async () => {
  const fixture = JSON.parse(await readFile(join(FIXTURE, 'boards.json'), 'utf8')) as GoldenBoards;
  assert.equal(fixture.mainCommit, 'cc48944');
  assert.deepEqual(
    fixture.cases.map((item) => item.name),
    ['nfl-mixed', 'nba', 'soccer-3way', 'f1', 'implied-tie', 'boundary'],
  );

  const dir = await mkdtemp(`${tmpdir()}/parlay-golden-`);
  const previous = {
    dir: process.env.ODDS_CACHE_DIR,
    cache: process.env.ODDS_CACHE,
    source: process.env.ODDS_SOURCE,
    hours: process.env.ODDS_CACHE_HOURS,
    url: process.env.AUTOJEV_URL,
    key: process.env.AUTOJEV_API_KEY,
    fetch: globalThis.fetch,
  };
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  // Fixture quotes are dated 2026-12-13. The default 168-hour window drops them.
  process.env.ODDS_CACHE_HOURS = '87600';
  process.env.AUTOJEV_URL = 'http://stub/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  setOddsReplay(null);
  setOddsFresh(false);
  selectDecisionModel('tail-jev');
  try {
    for (const caseInput of fixture.cases) {
      const url = `https://api.the-odds-api.com/v4/sports/${caseInput.oddsKey}/odds?regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=${caseInput.window.from}&commenceTimeTo=${caseInput.window.to}`;
      const key = oddsRequestKey(url);
      const fileName = caseInput.sourceName === 'fanduel' ? oddsCacheName(key.hash, 'fanduel') : `${key.hash}.json`;
      await writeFile(
        join(dir, fileName),
        `${JSON.stringify({
          savedAt: caseInput.savedAt,
          remaining: null,
          request: key.request,
          source: caseInput.sourceName,
          body: caseInput.oddsBody,
        })}\n`,
      );
      globalThis.fetch = fixtureStub(caseInput);
      const source: BoardSource = {
        oddsKey: caseInput.oddsKey,
        unit: caseInput.unit,
        query: caseInput.query,
        threeWay: caseInput.threeWay,
        ...(caseInput.outright ? { outright: true } : {}),
        shortNames: caseInput.shortNames,
        window: async () => caseInput.window,
        getBrief: async (leg) => ({
          text: `rel=${caseInput.relevanceByTeam[leg.team] ?? '0.95'}`,
          pick: side(leg.team),
          opponent: side(leg.opponent),
        }),
        profile: null,
        propsNote: caseInput.propsNote,
      } satisfies BoardSource;
      const board = await buildBoard(source, undefined, {
        includeProps: false,
        policy: resolveRiskPolicy(50),
      });
      const head = {
        title: board.title,
        groups: board.groups,
        note: board.note,
        ticketGroups: board.ticketGroups ?? [],
        tickets: board.tickets ?? [],
        decisions: board.decisions ?? [],
      };
      const golden = strip(caseInput.expected, COMPARE_FIELDS) as Record<string, unknown>;
      if (caseInput.name === 'implied-tie') {
        const guardNote = caseInput.guardNote ?? '';
        const removedTeam = caseInput.guardRemovedTeam ?? '';
        const headStripped = strip(head, COMPARE_FIELDS) as Record<string, unknown>;
        // The intended pick'em guard removes only the away leg on this fixture.
        const goldenGroups = golden.groups as string[][][];
        const goldenDecisions = golden.decisions as Array<{ team?: string }>;
        const headGroups = headStripped.groups as string[][][];
        const headDecisions = headStripped.decisions as Array<{ team?: string }>;
        const expectedGroups = goldenGroups.filter((group) => group[0]?.[0] !== removedTeam);
        const expectedDecisions = goldenDecisions.filter((decision) => decision.team !== removedTeam);
        assert.equal(goldenGroups.length, 2);
        assert.equal(goldenDecisions.length, 6);
        assert.equal(headGroups.length, 1);
        assert.equal(headDecisions.length, 3);
        assert.deepEqual(headGroups, expectedGroups);
        assert.deepEqual(headDecisions, expectedDecisions);
        assert.deepEqual(headStripped.title, golden.title);
        assert.deepEqual(headStripped.ticketGroups, golden.ticketGroups);
        assert.deepEqual(headStripped.tickets, golden.tickets);
        const headNote = typeof headStripped.note === 'string' ? headStripped.note : '';
        const goldenNote = typeof golden.note === 'string' ? golden.note : '';
        assert.equal(normalizeNote(headNote, guardNote), normalizeNote(goldenNote, undefined));
        assert.ok(headNote.includes(guardNote));
        continue;
      }
      if (caseInput.name === 'f1') {
        // L-14: F1 decision ids append the bet phrase and ticket legs carry that id.
        // Main slice 8 also added the bet phrase to F1 ticket legs after cc48944.
        const f1Fields = new Set([...COMPARE_FIELDS, 'id', 'decisionId', 'phrase']);
        const f1Head = strip(head, f1Fields) as { tickets: Array<{ assumptions?: string[] }> };
        // Main slice 8 added the same-race assumption sentence after cc48944.
        for (const ticket of f1Head.tickets) {
          ticket.assumptions = ticket.assumptions?.filter(
            (line) => line !== 'More than one leg is from the same race. Those legs are not independent.',
          );
        }
        assert.deepEqual(f1Head, strip(caseInput.expected, f1Fields));
        const ids = (head.decisions as Array<{ id?: string }>).map((decision) => decision.id);
        assert.equal(
          ids.some((id) => id?.includes('to finish on the podium')),
          true,
        );
        assert.equal(
          ids.some((id) => id?.includes('to win the race')),
          true,
        );
        continue;
      }
      assert.deepEqual(strip(head, COMPARE_FIELDS), golden, caseInput.name);
      if (caseInput.name === 'nfl-mixed') {
        assert.ok(
          (board.derivedDecisions ?? []).some(
            (decision) => decision.derivedFrom === 'spread-flip' && decision.id === 'nfl-2:FlipHome:spread-flip',
          ),
        );
        assert.equal(
          (board.decisions ?? []).some((decision) => decision.derivedFrom != null),
          false,
        );
        assert.equal((board.decisions ?? []).length, board.groups.flat().length);
      }
    }
  } finally {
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
    if (previous.hours == null) delete process.env.ODDS_CACHE_HOURS;
    else process.env.ODDS_CACHE_HOURS = previous.hours;
    if (previous.url == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previous.url;
    if (previous.key == null) delete process.env.AUTOJEV_API_KEY;
    else process.env.AUTOJEV_API_KEY = previous.key;
    await rm(dir, { recursive: true, force: true });
  }
});

test('golden props from main cc48944 match head at risk 50', async () => {
  const fixture = JSON.parse(await readFile(join(FIXTURE, 'props.json'), 'utf8')) as GoldenProps;
  assert.equal(fixture.mainCommit, 'cc48944');
  const dir = await mkdtemp(`${tmpdir()}/parlay-golden-props-`);
  const previous = {
    dir: process.env.ODDS_CACHE_DIR,
    cache: process.env.ODDS_CACHE,
    source: process.env.ODDS_SOURCE,
    hours: process.env.ODDS_CACHE_HOURS,
    fetch: globalThis.fetch,
  };
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  // Fixture quotes are dated 2026-12-13. The default 168-hour window drops them.
  process.env.ODDS_CACHE_HOURS = '87600';
  setOddsReplay(null);
  setOddsFresh(false);
  selectDecisionModel('tail-jev');
  try {
    const url = `https://api.the-odds-api.com/v4/sports/${fixture.profileSport}/events/${fixture.eventId}/odds?regions=us&oddsFormat=american&markets=${fixture.markets.join(',')}`;
    const key = oddsRequestKey(url);
    await writeFile(
      join(dir, `${key.hash}.json`),
      `${JSON.stringify({
        savedAt: fixture.savedAt,
        remaining: null,
        request: key.request,
        source: 'the-odds-api',
        body: fixture.oddsBody,
      })}\n`,
    );
    const loaded = await loadPropBoard(
      [
        {
          eventId: fixture.eventId,
          home: 'PropHome',
          away: 'PropAway',
          commence: fixture.kickoff,
          homeImplied: 0.7,
          awayImplied: 0.3,
        },
      ],
      propsProfile(fixture),
      resolveRiskPolicy(50),
    );
    const board = await loaded.finish(fixture.checks as Parameters<typeof loaded.finish>[0]);
    assert.equal(PROPS_PROMPT_VERSION, '2');
    assert.equal(
      (board.decisions ?? []).every((decision) => decision.promptVersion === '2'),
      true,
    );
    const head = {
      title: board.title,
      groups: board.groups,
      note: board.note,
      availability: board.availability,
      decisions: board.decisions ?? [],
    };
    // propContext is a display field on priced prop decisions even when the
    // evidence toggle is off. This fixture's stub log has no splits, so the
    // field is null. Strip only that field. Evidence text still has to match,
    // which is why evidenceHash stays in the compare.
    const propDisplay = new Set([...COMPARE_FIELDS, 'propContext']);
    assert.deepEqual(strip(head, propDisplay), strip(fixture.expected, propDisplay));
  } finally {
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
    if (previous.hours == null) delete process.env.ODDS_CACHE_HOURS;
    else process.env.ODDS_CACHE_HOURS = previous.hours;
    await rm(dir, { recursive: true, force: true });
  }
});
