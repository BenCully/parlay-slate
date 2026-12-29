import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { decisionCacheKey } from '../../decisions/cache.js';
import { selectDecisionModel } from '../../decisions/judge.js';
import type { SideBrief } from '../../espn/evidence.js';
import { resetEvidenceCaches } from '../../espn/runtime.js';
import { collectStarters, type StarterGameRef } from '../../espn/starters.js';
import { oddsRequestKey, setOddsFresh, setOddsReplay } from '../../odds/cache.js';
import { resolveRiskPolicy } from '../../shared/risk.js';
import type { SavedStartersGame } from '../../shared/saved-slate.js';
import { starterDetailText, starterHeaderText, starterSentence } from '../../shared/starters.js';
import { buildBoard } from '../../slate/board/index.js';
import { easternDay, easternRange, oddsStamp } from '../../slate/window.js';
import type { BoardSource } from '../../sports/types.js';

const NHL_SENTENCE =
  'Probable starters: Filip Gustavsson (confirmed, .912 save percentage) for Minnesota, Carter Hart (confirmed, .901) for Vegas.';
const MLB_SENTENCE =
  'Probable pitchers: Jonah Tong (3.80 ERA) for the Mets, Cristopher Sánchez (3.10 ERA) for the Phillies.';
const SCOREBOARD = 'https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard';
const MLB_SCOREBOARD = 'https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/scoreboard';

function fixture(name: string) {
  return readFile(new URL(`../fixtures/starters/${name}`, import.meta.url), 'utf8').then((text) => JSON.parse(text));
}

function json(body: unknown) {
  return Response.json(body);
}

const wild: StarterGameRef = {
  eventId: 'min-vgk',
  away: 'Minnesota Wild',
  home: 'Vegas Golden Knights',
  commence: '2026-12-28T00:30:00Z',
};
const bruins: StarterGameRef = {
  eventId: 'bos-buf',
  away: 'Boston Bruins',
  home: 'Buffalo Sabres',
  commence: '2026-12-28T03:00:00Z',
};
const mets: StarterGameRef = {
  eventId: 'nym-phi',
  away: 'New York Mets',
  home: 'Philadelphia Phillies',
  commence: '2026-04-15T23:10:00Z',
};
const cubs: StarterGameRef = {
  eventId: 'chc-mil',
  away: 'Chicago Cubs',
  home: 'Milwaukee Brewers',
  commence: '2026-04-15T23:40:00Z',
};

async function withCache(run: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'parlay-starters-'));
  const previous = process.env.ESPN_CACHE_DIR;
  process.env.ESPN_CACHE_DIR = dir;
  resetEvidenceCaches();
  try {
    await run(dir);
  } finally {
    resetEvidenceCaches();
    if (previous == null) delete process.env.ESPN_CACHE_DIR;
    else process.env.ESPN_CACHE_DIR = previous;
    await rm(dir, { recursive: true, force: true });
  }
}

test('NHL scoreboard reads confirmed and expected goalies', async () => {
  const body = await fixture('nhl-scoreboard-goalies.json');
  await withCache(async () => {
    const calls: string[] = [];
    globalThis.fetch = async (input) => {
      calls.push(String(input));
      return json(body);
    };
    const games = await collectStarters({
      oddsKey: 'icehockey_nhl',
      league: 'NHL',
      scoreboard: SCOREBOARD,
      day: '2026-12-28',
      games: [wild, bruins],
      evidence: true,
    });
    assert.ok(games);
    assert.equal(games[0]?.status, 'used');
    assert.equal(games[0]?.sentence, NHL_SENTENCE);
    assert.equal(starterHeaderText(games[0]!), 'G: Gustavsson (confirmed) vs Hart (confirmed)');
    assert.match(starterDetailText(games[0]!) ?? '', /20 wins, 12 losses/);
    assert.equal(games[0]?.starters?.find((starter) => starter.side === 'home')?.savePct, 0.901);
    assert.equal(games[1]?.starters?.find((starter) => starter.side === 'away')?.status, 'expected');
    assert.equal(games[1]?.starters?.find((starter) => starter.side === 'home')?.status, 'confirmed');
    assert.equal(calls.length, 1);
    resetEvidenceCaches();
    const again = await collectStarters({
      oddsKey: 'icehockey_nhl',
      league: 'NHL',
      scoreboard: SCOREBOARD,
      day: '2026-12-28',
      games: [wild],
      evidence: false,
    });
    assert.equal(again?.[0]?.sentence, null);
    assert.equal(calls.length, 1);
  });
});

test('MLB prefers ESPN probables and otherwise reads the schedule once', async () => {
  const schedule = await fixture('mlb-schedule-probable-pitchers.json');
  const empty = await fixture('mlb-espn-scoreboard-empty.json');
  const posted = await fixture('mlb-espn-scoreboard-pitchers.json');
  await withCache(async () => {
    const calls: string[] = [];
    globalThis.fetch = async (input) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('statsapi.mlb.com')) return json(schedule);
      return json(empty);
    };
    const games = await collectStarters({
      oddsKey: 'baseball_mlb',
      league: 'MLB',
      scoreboard: MLB_SCOREBOARD,
      day: '2026-04-15',
      games: [mets, cubs],
      evidence: true,
    });
    assert.equal(games?.[0]?.sentence, MLB_SENTENCE);
    assert.equal(games?.[0]?.starters?.[0]?.wins, 4);
    assert.equal(games?.[1]?.starters?.length, 1);
    assert.equal(games?.[1]?.starters?.[0]?.name, 'Shota Imanaga');
    assert.equal(games?.[1]?.starters?.[0]?.era, null);
    assert.equal(calls.filter((url) => url.includes('statsapi.mlb.com')).length, 1);
    assert.match(calls.find((url) => url.includes('statsapi.mlb.com')) ?? '', /date=2026-04-15/);
    resetEvidenceCaches();
    await collectStarters({
      oddsKey: 'baseball_mlb',
      league: 'MLB',
      scoreboard: MLB_SCOREBOARD,
      day: '2026-04-15',
      games: [mets, cubs],
      evidence: false,
    });
    assert.equal(calls.filter((url) => url.includes('statsapi.mlb.com')).length, 1);
  });
  await withCache(async () => {
    const calls: string[] = [];
    globalThis.fetch = async (input) => {
      calls.push(String(input));
      return json(posted);
    };
    const games = await collectStarters({
      oddsKey: 'baseball_mlb',
      league: 'MLB',
      scoreboard: MLB_SCOREBOARD,
      day: '2026-04-15',
      games: [mets],
      evidence: true,
    });
    assert.equal(games?.[0]?.sentence, MLB_SENTENCE);
    assert.equal(
      calls.some((url) => url.includes('statsapi.mlb.com')),
      false,
    );
  });
});

test('a missed starter lookup records unavailable and does not throw', async () => {
  await withCache(async () => {
    globalThis.fetch = async () => {
      throw new Error('down');
    };
    const games = await collectStarters({
      oddsKey: 'icehockey_nhl',
      league: 'NHL',
      scoreboard: SCOREBOARD,
      day: '2026-12-28',
      games: [wild],
      evidence: false,
    });
    assert.equal(games?.[0]?.status, 'unavailable');
    assert.equal(games?.[0]?.reason, 'fetch-failed');
    assert.equal(games?.[0]?.sentence, null);
    assert.equal(starterHeaderText(games![0]!), 'Goalies unavailable');
    const told = await collectStarters({
      oddsKey: 'icehockey_nhl',
      league: 'NHL',
      scoreboard: SCOREBOARD,
      day: '2026-12-28',
      games: [wild],
      evidence: true,
    });
    assert.equal(told?.[0]?.sentence, 'Probable starters were unavailable for this game.');
    const previous = process.env.PARLAY_OFFLINE_ESPN;
    process.env.PARLAY_OFFLINE_ESPN = '1';
    try {
      const offline = await collectStarters({
        oddsKey: 'icehockey_nhl',
        league: 'NHL',
        scoreboard: SCOREBOARD,
        games: [wild],
        evidence: false,
      });
      assert.equal(offline?.[0]?.reason, 'offline');
    } finally {
      if (previous == null) delete process.env.PARLAY_OFFLINE_ESPN;
      else process.env.PARLAY_OFFLINE_ESPN = previous;
    }
  });
});

test('PARLAY_STARTERS=0 skips the reads', async () => {
  const previous = process.env.PARLAY_STARTERS;
  process.env.PARLAY_STARTERS = '0';
  const calls: string[] = [];
  globalThis.fetch = async (input) => {
    calls.push(String(input));
    return json({});
  };
  try {
    const games = await collectStarters({
      oddsKey: 'icehockey_nhl',
      league: 'NHL',
      scoreboard: SCOREBOARD,
      games: [wild],
      evidence: true,
    });
    assert.equal(games, undefined);
    assert.equal(calls.length, 0);
    assert.equal(
      await collectStarters({ oddsKey: 'americanfootball_nfl', league: 'NFL', games: [wild], evidence: true }),
      undefined,
    );
  } finally {
    if (previous == null) delete process.env.PARLAY_STARTERS;
    else process.env.PARLAY_STARTERS = previous;
  }
});

test('the starters sentence omits a stat that was not stored and gives no advice', () => {
  const sentence = starterSentence(
    [
      { side: 'away', name: 'Jonah Tong', status: 'probable', era: null },
      { side: 'home', name: 'Cristopher Sánchez', status: 'probable', era: 3.1 },
    ],
    { away: 'the Mets', home: 'the Phillies' },
    'pitcher',
  );
  assert.equal(sentence, 'Probable pitchers: Jonah Tong for the Mets, Cristopher Sánchez (3.10 ERA) for the Phillies.');
  assert.equal(/\b(favors|edge|lock|lean|should|recommend)\b/i.test(`${NHL_SENTENCE} ${MLB_SENTENCE}`), false);
});

function side(name: string): SideBrief {
  return {
    name,
    short: name,
    record: '1-0',
    rest: '3 days of rest',
    injury: 'no significant injuries listed',
    margin: null,
    scored: null,
    allowed: null,
  };
}

function evidenceText(board: { decisions?: Array<{ comment?: string }>; groups: string[][][] }) {
  return {
    comments: (board.decisions ?? []).map((decision) => decision.comment),
    groups: board.groups,
  };
}

test('starters off and omitted leave the same evidence, and on saves one sentence', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'parlay-starters-board-'));
  const cache = await mkdtemp(join(tmpdir(), 'parlay-starters-espn-'));
  const previous = {
    dir: process.env.ODDS_CACHE_DIR,
    cache: process.env.ODDS_CACHE,
    source: process.env.ODDS_SOURCE,
    hours: process.env.ODDS_CACHE_HOURS,
    url: process.env.AUTOJEV_URL,
    key: process.env.AUTOJEV_API_KEY,
    espn: process.env.ESPN_CACHE_DIR,
    starters: process.env.PARLAY_STARTERS,
    fetch: globalThis.fetch,
  };
  const kickoff = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const day = easternDay(kickoff);
  const { from, to } = easternRange(day);
  const commence = oddsStamp(kickoff.toISOString());
  const nhl = await fixture('nhl-scoreboard-goalies.json');
  nhl.events[0].date = commence;
  const oddsKey = 'icehockey_nhl';
  const url = `https://api.the-odds-api.com/v4/sports/${oddsKey}/odds?regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=${from}&commenceTimeTo=${to}`;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  process.env.ODDS_CACHE_HOURS = '87600';
  process.env.AUTOJEV_URL = 'http://stub/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  process.env.ESPN_CACHE_DIR = cache;
  delete process.env.PARLAY_STARTERS;
  setOddsReplay(null);
  setOddsFresh(false);
  selectDecisionModel('tail-jev');
  resetEvidenceCaches();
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
          id: 'min-vgk',
          commence_time: commence,
          home_team: 'Vegas Golden Knights',
          away_team: 'Minnesota Wild',
          bookmakers: [
            {
              key: 'fanduel',
              markets: [
                {
                  key: 'h2h',
                  outcomes: [
                    { name: 'Minnesota Wild', price: -200 },
                    { name: 'Vegas Golden Knights', price: 170 },
                  ],
                },
              ],
            },
          ],
        },
      ],
    })}\n`,
  );
  const seen: string[] = [];
  globalThis.fetch = async (input, init) => {
    const urlText = String(input);
    if (urlText.includes('site.api.espn.com')) return json(nhl);
    if (urlText.includes('statsapi.mlb.com')) throw new Error('MLB schedule is not used for NHL');
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      state?: {
        item?: string;
        evidence?: string;
        items?: Array<{ text?: string }>;
        claims?: Array<{ evidence?: string }>;
      };
      questions?: { answer?: { type?: string } };
    };
    const state = body.state;
    if (state?.item) seen.push(state.item);
    if (state?.evidence) seen.push(state.evidence);
    for (const item of state?.items ?? []) if (item.text) seen.push(item.text);
    for (const claim of state?.claims ?? []) if (claim.evidence) seen.push(claim.evidence);
    if (body.questions?.answer?.type === 'noul') {
      return json({ answers: { answer: { noul: 0.99 } } });
    }
    return json({
      answers: {
        answer: {
          choice: 'supported',
          probabilities: { supported: 0.9, contradicted: 0.05, unsupported: 0.05 },
        },
      },
    });
  };
  const source: BoardSource = {
    oddsKey,
    unit: 'goals',
    query: 'Which NHL team is very likely to win this game?',
    threeWay: false,
    shortNames: false,
    scoreboard: SCOREBOARD,
    window: async () => ({ from, to, label: 'NHL' }),
    getBrief: async (leg) => ({
      text: `${leg.team} brief.`,
      pick: side(leg.team),
      opponent: side(leg.opponent),
    }),
    profile: null,
    propsNote: 'No props in this test.',
  };
  try {
    const omitted = await buildBoard(source, day, { includeProps: false, policy: resolveRiskPolicy(50) });
    const omittedSeen = [...seen];
    seen.length = 0;
    const off = await buildBoard(source, day, { includeProps: false, policy: resolveRiskPolicy(50), starters: false });
    assert.deepEqual(seen, omittedSeen);
    assert.deepEqual(evidenceText(off), evidenceText(omitted));
    assert.equal(
      seen.some((text) => text.includes('Probable starters')),
      false,
    );
    assert.equal(omitted.starterGames?.[0]?.sentence, null);
    assert.equal(off.starterGames?.[0]?.sentence, null);
    assert.equal(off.decisions?.[0]?.evidenceHash, omitted.decisions?.[0]?.evidenceHash);
    const header = starterHeaderText(omitted.starterGames?.[0] as SavedStartersGame);
    assert.equal(header, 'G: Gustavsson (confirmed) vs Hart (confirmed)');
    seen.length = 0;
    const on = await buildBoard(source, day, { includeProps: false, policy: resolveRiskPolicy(50), starters: true });
    assert.equal(on.starterGames?.[0]?.sentence, NHL_SENTENCE);
    const attached = seen.filter((text) => text.includes(NHL_SENTENCE));
    assert.ok(attached.length >= 1);
    assert.equal(
      attached.some((text) => text.split(NHL_SENTENCE).length !== 2),
      false,
    );
    assert.notEqual(on.decisions?.[0]?.evidenceHash, omitted.decisions?.[0]?.evidenceHash);
    const plain = decisionCacheKey({
      provider: 'tail-jev',
      promptVersion: '3',
      kind: 'rerank',
      question: 'Which NHL team is very likely to win this game?',
      state: { items: [{ id: 'min-vgk', text: 'Minnesota Wild brief.' }] },
    });
    const withSentence = decisionCacheKey({
      provider: 'tail-jev',
      promptVersion: '3',
      kind: 'rerank',
      question: 'Which NHL team is very likely to win this game?',
      state: { items: [{ id: 'min-vgk', text: `Minnesota Wild brief. ${NHL_SENTENCE}` }] },
    });
    assert.notEqual(plain.hash, withSentence.hash);
    process.env.PARLAY_STARTERS = '0';
    resetEvidenceCaches();
    const skipped = await buildBoard(source, day, { includeProps: false, policy: resolveRiskPolicy(50) });
    assert.equal(skipped.starterGames, undefined);
    assert.deepEqual(evidenceText(skipped), evidenceText(omitted));
  } finally {
    selectDecisionModel('jev');
    setOddsReplay(null);
    setOddsFresh(false);
    resetEvidenceCaches();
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
    if (previous.espn == null) delete process.env.ESPN_CACHE_DIR;
    else process.env.ESPN_CACHE_DIR = previous.espn;
    if (previous.starters == null) delete process.env.PARLAY_STARTERS;
    else process.env.PARLAY_STARTERS = previous.starters;
    await rm(dir, { recursive: true, force: true });
    await rm(cache, { recursive: true, force: true });
  }
});
