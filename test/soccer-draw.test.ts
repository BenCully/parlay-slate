import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { easternDay, easternRange, oddsStamp } from '../slate/window.js';
import { oddsCacheName, oddsRequestKey, parseOddsBody, setOddsFresh, setOddsReplay } from '../odds/cache.js';
import { postedMarket } from '../odds/books.js';
import { fanduelSlate } from '../odds/fanduel/index.js';
import { buildBoard } from '../slate/board/index.js';
import type { BoardSource } from '../sports/types.js';
import type { GameBrief } from '../espn/evidence.js';

function side(name: string) {
  return {
    name,
    short: name.split(' ').at(-1) ?? name,
    record: '2-0-0',
    rest: 'rested',
    injury: 'no significant injuries listed',
    margin: 1,
    scored: 2,
    allowed: 1,
  } satisfies import('../espn/evidence.js').SideBrief;
}

test('FanDuel keeps the soccer draw in the canonical market and the board still skips it (R05)', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-draw-`);
  await mkdir(join(dir, 'espn-cache'), { recursive: true });
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousEspn = process.env.ESPN_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  const previousUrl = process.env.AUTOJEV_URL;
  const previousKey = process.env.AUTOJEV_API_KEY;
  const original = globalThis.fetch;
  const kickoff = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const { from, to } = easternRange(easternDay(kickoff));
  const commence = oddsStamp(kickoff.toISOString());
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ESPN_CACHE_DIR = join(dir, 'espn-cache');
  process.env.ODDS_SOURCE = 'fanduel';
  process.env.AUTOJEV_URL = 'http://stub/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  setOddsReplay(null);
  setOddsFresh(false);

  const openDate = kickoff.toISOString().replace(/\.\d{3}Z$/, 'Z');
  const layout = {
    attachments: {
      events: {
        '1001': {
          eventId: 1001,
          name: 'Brighton and Hove Albion v Manchester United',
          competitionId: 10932509,
          openDate,
        },
      },
      markets: {
        '2001': {
          marketId: 2001,
          marketType: 'WIN-DRAW-WIN',
          eventId: 1001,
          runners: [
            {
              selectionId: 11,
              runnerName: 'Brighton and Hove Albion',
              runnerStatus: 'ACTIVE',
              homeOrAway: 'HOME',
            },
            {
              selectionId: 12,
              runnerName: 'Manchester United',
              runnerStatus: 'ACTIVE',
              homeOrAway: 'AWAY',
            },
            {
              selectionId: 13,
              runnerName: 'Draw',
              runnerStatus: 'ACTIVE',
              result: { type: 'DRAW' },
            },
          ],
        },
      },
    },
  };
  const prices = [
    {
      marketId: 2001,
      runnerDetails: [
        {
          selectionId: 11,
          runnerStatus: 'ACTIVE',
          winRunnerOdds: { americanDisplayOdds: { americanOdds: '-220' } },
        },
        {
          selectionId: 12,
          runnerStatus: 'ACTIVE',
          winRunnerOdds: { americanDisplayOdds: { americanOdds: '+520' } },
        },
        {
          selectionId: 13,
          runnerStatus: 'ACTIVE',
          winRunnerOdds: { americanDisplayOdds: { americanOdds: '+320' } },
        },
      ],
    },
  ];
  const teams = {
    sports: [
      {
        leagues: [
          {
            teams: [
              {
                team: {
                  displayName: 'Brighton & Hove Albion',
                  abbreviation: 'BHA',
                  id: '100',
                  shortDisplayName: 'Brighton',
                },
              },
              {
                team: {
                  displayName: 'Manchester United',
                  abbreviation: 'MUN',
                  id: '101',
                  shortDisplayName: 'Man United',
                },
              },
            ],
          },
        ],
      },
    ],
  };
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes('content-managed-page')) return Response.json(layout);
    if (url.includes('getMarketPrices')) return Response.json(prices);
    if (url.includes('facet')) return Response.json({ attachments: {} });
    if (url.includes('site.api.espn.com')) return Response.json(teams);
    throw new Error(`unexpected ${url}`);
  };
  try {
    const slate = await fanduelSlate('soccer_epl', from, to);
    const outcomes = slate[0]?.bookmakers[0]?.markets[0]?.outcomes ?? [];
    // The draw survives normalization with its real price.
    assert.deepEqual(outcomes.map((outcome) => outcome.name).sort(), [
      'Brighton & Hove Albion',
      'Draw',
      'Manchester United',
    ]);

    const parsed = parseOddsBody(slate);
    assert.ok(Array.isArray(parsed));
    const first = parsed[0];
    assert.ok(first);
    const market = postedMarket(first.bookmakers, 'h2h', { threeWay: true });
    assert.equal(market?.book, 'FanDuel');
    assert.equal(market?.outcomes.length, 3);

    // The board builds from that normalized slate through the cache.
    const cachedSlate = JSON.parse(JSON.stringify(slate));
    const oddsUrl = `https://api.the-odds-api.com/v4/sports/soccer_epl/odds?regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=${from}&commenceTimeTo=${to}`;
    const key = oddsRequestKey(oddsUrl);
    await writeFile(
      `${dir}/${oddsCacheName(key.hash, 'fanduel')}`,
      `${JSON.stringify({
        savedAt: new Date().toISOString(),
        remaining: null,
        request: key.request,
        source: 'fanduel',
        body: cachedSlate,
      })}\n`,
    );

    const source: BoardSource = {
      oddsKey: 'soccer_epl',
      unit: 'goals',
      query: 'Which team is very likely to win this match?',
      threeWay: true,
      shortNames: false,
      window: async () => ({ from, to, label: 'EPL test' }),
      getBrief: async (leg): Promise<GameBrief> => ({
        text: 'rel=0.99',
        pick: side(leg.team),
        opponent: side(leg.opponent),
      }),
      profile: null,
      propsNote: 'No props in this test.',
    };
    const board = await buildBoard(source, undefined);
    const text = board.groups
      .flat()
      .map((row) => row.join(' | '))
      .join('\n');
    // Brighton -220 clears the 0.60 gate, and Draw is never a leg.
    assert.match(text, /Brighton/);
    assert.doesNotMatch(text, /\| Draw \|/);
  } finally {
    globalThis.fetch = original;
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    if (previousEspn == null) delete process.env.ESPN_CACHE_DIR;
    else process.env.ESPN_CACHE_DIR = previousEspn;
    if (previousSource == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previousSource;
    if (previousUrl == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previousUrl;
    if (previousKey == null) delete process.env.AUTOJEV_API_KEY;
    else process.env.AUTOJEV_API_KEY = previousKey;
    setOddsReplay(null);
    setOddsFresh(false);
    await rm(dir, { recursive: true, force: true });
  }
});
