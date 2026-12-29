import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { decisionCacheKey } from '../../decisions/cache.js';
import { readStartArgs } from '../../decisions/judge.js';
import { writeEspnCache } from '../../espn/cache.js';
import { createPlayers } from '../../espn/players.js';
import { finishBoard } from '../../props/decisions.js';
import { coreRow } from '../../props/rows.js';
import type { MarketInfo, PropProfile } from '../../props/types.js';
import {
  contextSentence,
  evidenceWithPropContext,
  hitRates,
  type LogGame,
  type PropContext,
  propContextLine,
  savedPropContext,
} from '../../shared/prop-context.js';

const EXAMPLE: PropContext = {
  l5: { hits: 3, games: 5, average: 24.2 },
  l10: { hits: 6, games: 10, average: 25.1 },
  season: { hits: 28, games: 50, average: 26 },
  vsOpponent: { hits: 1, games: 2, average: 20 },
  homeSplit: { hits: 12, games: 20, average: 24 },
  roadSplit: { hits: 9, games: 18, average: 22 },
  minutesL5: 33.4,
  minutesSeason: 32.1,
};

const SENTENCE =
  'Last 10: 6 of 10 over 24.5 (average 25.1). Season: 28 of 50. Against Denver: 1 of 2. Home games: 12 of 20. Minutes last 5: 33.4.';

const COMPACT = 'L5 3/5 · L10 6/10 · Season 28/50 · vs DEN 1/2 · Home 12/20 · Road 9/18 · Minutes L5 33.4';

function game(value: number, over: Partial<LogGame> = {}): LogGame {
  return { value, opponentAbbr: null, opponentName: null, atVs: null, minutes: null, ...over };
}

test('hit rates cover over, under, and yes, and a short sample stays short', () => {
  const games = [
    game(0, { atVs: 'vs', opponentAbbr: 'DEN', opponentName: 'Denver Nuggets', minutes: 10 }),
    game(30, { atVs: '@', opponentAbbr: 'BOS', opponentName: 'Boston Celtics', minutes: 30 }),
    game(22, { atVs: 'vs', opponentAbbr: 'DEN', opponentName: 'Denver Nuggets', minutes: 32 }),
    game(28, { atVs: '@', opponentName: 'Miami Heat', minutes: 34 }),
    game(26, { atVs: 'vs', opponentName: 'Philadelphia 76ers', minutes: 36 }),
    game(18, { atVs: '@', opponentAbbr: 'DEN', opponentName: 'Denver Nuggets', minutes: 38 }),
  ];
  const over = hitRates(games, 'over', 24.5, 'Denver Nuggets');
  assert.deepEqual(over.l5, { hits: 3, games: 5, average: 24.8 });
  assert.deepEqual(over.l10, { hits: 3, games: 6, average: 20.7 });
  assert.deepEqual(over.season, over.l10);
  assert.deepEqual(over.vsOpponent, { hits: 0, games: 3, average: 13.3 });
  assert.deepEqual(over.homeSplit, { hits: 1, games: 3, average: 16 });
  assert.deepEqual(over.roadSplit, { hits: 2, games: 3, average: 25.3 });
  assert.equal(over.minutesL5, 34);
  assert.equal(over.minutesSeason, 30);
  assert.deepEqual(hitRates(games, 'over', 24.5, 'DEN').vsOpponent, over.vsOpponent);
  assert.deepEqual(hitRates(games, 'over', 24.5, 'Nuggets').vsOpponent, over.vsOpponent);

  const under = hitRates(games, 'under', 24.5, 'Denver Nuggets');
  assert.equal(under.l10?.hits, 3);
  assert.equal(under.vsOpponent?.hits, 3);
  assert.equal(under.homeSplit?.hits, 2);

  const yes = hitRates(games, 'yes', null, 'Denver Nuggets');
  assert.equal(yes.season?.hits, 5);
  assert.equal(yes.season?.games, 6);
  assert.equal(yes.vsOpponent?.hits, 2);
  assert.equal(
    contextSentence(yes, 'yes', null, 'Denver Nuggets', 'points'),
    'Last 10: 5 of 6 with a score (average 20.7). Season: 5 of 6. Against Denver Nuggets: 2 of 3. Home games: 2 of 3. Minutes last 5: 34.0.',
  );
  assert.match(contextSentence(yes, 'yes', null, 'Denver Nuggets', 'cards') ?? '', /with a card/);

  const early = hitRates(games.slice(0, 2), 'over', 24.5, 'Boston Celtics');
  assert.equal(early.l10?.games, 2);
  assert.equal(early.l5?.games, 2);
  assert.equal(hitRates([], 'over', 24.5, 'Denver').l10, null);
});

test('a shared suffix or a dropped fc prefix is not the same opponent', () => {
  const games = [
    game(11, { opponentAbbr: 'HUL', opponentName: 'Hull City' }),
    game(21, { opponentAbbr: 'MCI', opponentName: 'Manchester City' }),
    game(12, { opponentAbbr: 'LEE', opponentName: 'Leeds United' }),
    game(22, { opponentAbbr: 'MAN', opponentName: 'Manchester United' }),
    game(13, { opponentAbbr: 'RMA', opponentName: 'Real Madrid' }),
    game(23, { opponentAbbr: 'ATM', opponentName: 'Atlético Madrid' }),
    game(14, { opponentAbbr: 'LAG', opponentName: 'Los Angeles Galaxy' }),
    game(24, { opponentAbbr: 'LAFC', opponentName: 'Los Angeles FC' }),
    game(15, { opponentAbbr: 'DUKE', opponentName: 'Duke Blue Devils' }),
    game(25, { opponentAbbr: 'ASU', opponentName: 'Arizona State Sun Devils' }),
    game(31, { opponentAbbr: 'DEN', opponentName: 'Denver Nuggets' }),
    game(32, { opponentAbbr: 'INT', opponentName: 'Internazionale' }),
    game(42, { opponentAbbr: 'IMI', opponentName: 'Inter Miami' }),
  ];
  const versus = (opponent: string) => hitRates(games, 'over', 0.5, opponent).vsOpponent;
  const only = (average: number) => ({ hits: 1, games: 1, average });

  assert.deepEqual(versus('Hull City'), only(11));
  assert.deepEqual(versus('Manchester City'), only(21));
  assert.deepEqual(versus('Leeds United'), only(12));
  assert.deepEqual(versus('Manchester United'), only(22));
  assert.deepEqual(versus('Real Madrid'), only(13));
  assert.deepEqual(versus('Atlético Madrid'), only(23));
  assert.deepEqual(versus('Los Angeles Galaxy'), only(14));
  assert.deepEqual(versus('Los Angeles FC'), only(24));
  assert.deepEqual(versus('Duke Blue Devils'), only(15));
  assert.deepEqual(versus('Arizona State Sun Devils'), only(25));
  assert.deepEqual(versus('Nuggets'), only(31));
  assert.deepEqual(versus('Denver Nuggets'), only(31));
  assert.deepEqual(versus('DEN'), only(31));
  assert.deepEqual(versus('Inter'), only(32));
  assert.deepEqual(versus('Internazionale'), only(32));
  assert.deepEqual(versus('Inter Milan'), only(32));
  assert.deepEqual(versus('Inter Miami'), only(42));

  const city = hitRates(games, 'over', 0.5, 'Manchester City');
  assert.match(
    contextSentence(city, 'over', 0.5, 'Manchester City', 'points') ?? '',
    /Against Manchester City: 1 of 1/,
  );
  assert.match(propContextLine(city, 'MCI') ?? '', /vs MCI 1\/1/);
});

test('the evidence sentence is factual and the compact line drops empty splits', () => {
  assert.equal(contextSentence(EXAMPLE, 'over', 24.5, 'Denver', 'points'), SENTENCE);
  assert.equal(SENTENCE.includes('Road'), false);
  assert.equal(/\b(favors|edge|lock)\b/i.test(SENTENCE), false);
  assert.equal(propContextLine(EXAMPLE, 'DEN'), COMPACT);
  assert.equal(
    contextSentence(EXAMPLE, 'under', 24.5, 'Denver', 'points'),
    'Last 10: 6 of 10 under 24.5 (average 25.1). Season: 28 of 50. Against Denver: 1 of 2. Home games: 12 of 20. Minutes last 5: 33.4.',
  );
  const partial: PropContext = { ...EXAMPLE, homeSplit: null, minutesL5: null, vsOpponent: null, roadSplit: null };
  assert.equal(
    contextSentence(partial, 'over', 24.5, 'Denver', 'points'),
    'Last 10: 6 of 10 over 24.5 (average 25.1). Season: 28 of 50.',
  );
  assert.equal(propContextLine(partial, 'DEN'), 'L5 3/5 · L10 6/10 · Season 28/50');
  assert.equal(contextSentence(null, 'over', 24.5, 'Denver', 'points'), null);
  assert.equal(propContextLine(null, 'DEN'), null);
});

test('omitted and false leave the evidence and the saved block unchanged', () => {
  const base = 'Last 5 games. 3 of 5 over 24.5.';
  assert.equal(evidenceWithPropContext(base, SENTENCE, undefined), base);
  assert.equal(evidenceWithPropContext(base, SENTENCE, false), evidenceWithPropContext(base, SENTENCE, undefined));
  assert.equal(evidenceWithPropContext(base, SENTENCE, true), `${base} ${SENTENCE}`);
  assert.equal(evidenceWithPropContext(base, null, true), base);
  assert.equal(savedPropContext(undefined, true), undefined);
  assert.deepEqual(savedPropContext(false, true), savedPropContext(undefined, false));
  assert.deepEqual(savedPropContext(true, true), {
    enabled: true,
    version: 'prop-context-v1',
    sentenceAppended: true,
  });
  assert.equal(savedPropContext(true, false)?.sentenceAppended, false);
  const off = decisionCacheKey({
    provider: 'tail-jev',
    promptVersion: '2',
    kind: 'choice',
    question: 'verify',
    state: { claim: 'over', evidence: base },
    id: 'row',
  });
  const on = decisionCacheKey({
    provider: 'tail-jev',
    promptVersion: '2',
    kind: 'choice',
    question: 'verify',
    state: { claim: 'over', evidence: `${base} ${SENTENCE}` },
    id: 'row',
  });
  assert.notEqual(off.hash, on.hash);
  assert.equal(readStartArgs([]).propContext, undefined);
  assert.equal(readStartArgs(['propContext=on']).propContext, true);
  assert.throws(() => readStartArgs(['propContext=off']), /propContext=on/);
  assert.throws(() => readStartArgs(['propContext=false']), /propContext=on/);
});

function profile(context: PropContext | null): PropProfile {
  return {
    sport: 'basketball_nba',
    markets: ['player_points'],
    core: [],
    extra: [],
    title: 'Props',
    note: 'Props.',
    loadRosters: async () => ({ match: () => null, failed: [] }),
    injuryFor: async () => ({ state: 'notListed', text: null, reason: null }),
    recentStat: async () => () => ({
      text: 'Last 5 2026 Regular Season games, oldest first: 30, 22 points (average 26.0, 1 of 2 over 24.5).',
      games: context ? 5 : null,
      context,
    }),
    realExtra: () => false,
    featureExtra: () => false,
  };
}

const INFO: MarketInfo = { market: 'player_points', label: 'Points', phrase: 'points', stat: 'points' };

async function priced(append?: boolean) {
  return coreRow(
    {
      eventId: 'e1',
      home: 'Home',
      away: 'Away',
      commence: '2026-12-20T00:00:00Z',
      homeImplied: 0.6,
      awayImplied: 0.4,
    },
    { name: 'Home', home: true, opponent: 'Denver' },
    INFO,
    {
      posted: true,
      lines: [
        { playerName: 'Pat Player', point: 24.5, overPrice: -110, underPrice: -110, yesPrice: null, book: 'FanDuel' },
      ],
    },
    () => ({ id: 'pat', name: 'Pat Player', pos: 'G', team: 'Home' }),
    profile(EXAMPLE),
    (name) => name,
    { at: null, state: 'cached' },
    false,
    append,
  );
}

test('the toggle appends one sentence and the display field is saved either way', async () => {
  const omitted = await priced();
  const off = await priced(false);
  const on = await priced(true);
  assert.equal(omitted.kind, 'yard');
  assert.equal(off.kind, 'yard');
  assert.equal(on.kind, 'yard');
  if (omitted.kind !== 'yard' || off.kind !== 'yard' || on.kind !== 'yard') return;
  assert.equal(off.overBrief.evidence, omitted.overBrief.evidence);
  assert.equal(off.overBrief.evidence.includes('Last 10:'), false);
  assert.equal(off.overBrief.blurb, on.overBrief.blurb);
  assert.equal(on.overBrief.blurb.includes('Last 10:'), false);
  assert.equal(on.overBrief.evidence, `${off.overBrief.evidence} ${SENTENCE}`);
  assert.equal(on.overBrief.appended, true);
  assert.equal(off.overBrief.appended, false);
  assert.deepEqual(off.overBrief.propContext, EXAMPLE);
  assert.deepEqual(on.overBrief.propContext, EXAMPLE);
  const savedOff = await finishBoard([[off]], new Map(), [], profile(EXAMPLE), new Map(), new Map());
  const savedOn = await finishBoard([[on]], new Map(), [], profile(EXAMPLE), new Map(), new Map());
  assert.deepEqual(savedOff.decisions?.[0]?.propContext, EXAMPLE);
  assert.deepEqual(savedOn.decisions?.[0]?.propContext, EXAMPLE);
  assert.equal(savedOff.decisions?.[0]?.comment.includes('Last 10:'), false);
  assert.notEqual(savedOff.decisions?.[0]?.evidenceHash, savedOn.decisions?.[0]?.evidenceHash);
});

test('a gamelog keeps opponent, site, and minutes, and the kickoff row is excluded', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-prop-context-`);
  const previous = process.env.ESPN_CACHE_DIR;
  const original = globalThis.fetch;
  process.env.ESPN_CACHE_DIR = dir;
  try {
    const body = JSON.parse(
      await readFile(new URL('../fixtures/espn/gamelog-prop-context.json', import.meta.url), 'utf8'),
    ) as unknown;
    const gamelog = 'https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/ctx/gamelog';
    await writeEspnCache(gamelog, body);
    const players = createPlayers({
      rosterBase: 'https://stub/ctx',
      gamelogBase: 'https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes',
      teamPath: async () => 'ctx',
      seasonLabel: '2026 regular-season',
    });
    const player = { id: 'ctx', name: 'Test Player', pos: 'G', team: 'Home' };
    const kickoff = Date.parse('2026-12-20T00:00:00Z');
    const line = await players.recentStat(player, 'points', 'points', kickoff, 'Denver Nuggets');
    const over = line('over', 24.5);
    assert.match(
      over.text,
      /Last 5 2026 Regular Season games, oldest first: 30, 22, 28, 26, 18 points \(average 24\.8, 3 of 5 over 24\.5\)/,
    );
    assert.equal(over.text.includes('Last 10:'), false);
    assert.equal(over.games, 5);
    assert.equal(over.context?.season?.games, 6);
    assert.equal(over.context?.l10?.games, 6);
    assert.equal(over.context?.l10?.hits, 3);
    assert.deepEqual(over.context?.vsOpponent, { hits: 0, games: 3, average: 13.3 });
    assert.equal(over.context?.homeSplit?.hits, 1);
    assert.equal(over.context?.roadSplit?.hits, 2);
    assert.equal(over.context?.minutesL5, 34);
    assert.equal(over.context?.minutesSeason, 30);
    assert.equal(line('under', 24.5).context?.l10?.hits, 3);
    assert.equal(line('yes', null).context?.season?.hits, 5);
    const byAbbr = await players.recentStat(player, 'points', 'points', kickoff, 'DEN');
    assert.equal(byAbbr('over', 24.5).context?.vsOpponent?.games, 3);

    globalThis.fetch = async () => {
      throw new Error('gamelog down');
    };
    const missed = await players.recentStat(
      { id: 'missing', name: 'Missing Player', pos: 'G', team: 'Home' },
      'points',
      'points',
      kickoff,
      'Denver Nuggets',
    );
    const empty = missed('over', 24.5);
    assert.match(empty.text, /ESPN has no/);
    assert.equal(empty.games, null);
    assert.equal(empty.context, null);
  } finally {
    globalThis.fetch = original;
    if (previous == null) delete process.env.ESPN_CACHE_DIR;
    else process.env.ESPN_CACHE_DIR = previous;
    await rm(dir, { recursive: true, force: true });
  }
});
