import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { oddsCacheName, oddsGet, oddsRequestKey, setOddsReplay } from '../../odds/cache.js';
import { resetDraftKings } from '../../odds/draftkings.js';
import {
  historyRetainDays,
  lookupSelection,
  priceEventKey,
  prunePriceHistory,
  staleHours,
  stampDecisions,
} from '../../odds/history.js';
import { loadSavedSlate } from '../../shared/legacy.js';
import type { SavedDecision } from '../../shared/saved-slate.js';
import { quoteAgeLabel, stalePriceLabel } from '../../shared/time.js';
import { addDays, easternDay } from '../../slate/window.js';
import { renderBoard } from '../../ui/screen.js';

const COMMENCE = '2026-12-28T18:00:00Z';

function dkBody(price: string) {
  return {
    events: [
      {
        id: 'evt1',
        name: 'Away Team @ Home Team',
        startEventDate: '2026-12-28T18:00:00.000Z',
        participants: [
          { name: 'Home Team', venueRole: 'Home' },
          { name: 'Away Team', venueRole: 'Away' },
        ],
      },
    ],
    markets: [{ id: 'ml', eventId: 'evt1', name: 'Moneyline', marketType: { name: 'Moneyline' } }],
    selections: [{ marketId: 'ml', label: 'Home Team', outcomeType: 'Home', displayOdds: { american: price } }],
  };
}

function historyFile(dir: string) {
  return join(dir, 'history', 'americanfootball_nfl-2026-12-28.jsonl');
}

test('live reads append history, replay and cache hits do not, and the cache body stays the last read', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-history-`);
  const previous = {
    dir: process.env.ODDS_CACHE_DIR,
    cache: process.env.ODDS_CACHE,
    source: process.env.ODDS_SOURCE,
    espn: process.env.ESPN_CACHE_DIR,
    days: process.env.ODDS_HISTORY_DAYS,
    fetch: globalThis.fetch,
  };
  const url =
    'https://api.the-odds-api.com/v4/sports/americanfootball_nfl/odds?regions=us&markets=h2h' +
    '&commenceTimeFrom=2026-12-28T05:00:00Z&commenceTimeTo=2026-12-29T05:00:00Z';
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '0';
  process.env.ODDS_SOURCE = 'draftkings';
  process.env.ESPN_CACHE_DIR = dir;
  process.env.ODDS_HISTORY_DAYS = '40000';
  setOddsReplay(null);
  let reads = 0;
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0]) => {
    const target = String(input);
    if (target.includes('espn.com')) return Response.json({ sports: [] });
    reads += 1;
    return Response.json(dkBody(reads === 1 ? '-150' : '-165'));
  }) as typeof fetch;
  try {
    resetDraftKings();
    const first = await oddsGet(url);
    assert.equal(first.cached, false);
    resetDraftKings();
    const second = await oddsGet(url);
    assert.equal(second.cached, false);
    const lines = (await readFile(historyFile(dir), 'utf8'))
      .trim()
      .split('\n')
      .map(
        (line) =>
          JSON.parse(line) as {
            price: number;
            book: string;
            market: string;
            side: string;
            point: number | null;
          },
      );
    assert.equal(lines.length, 2);
    assert.equal(lines[0]?.price, -150);
    assert.equal(lines[1]?.price, -165);
    assert.equal(lines[0]?.book, 'DraftKings');
    assert.equal(lines[0]?.market, 'h2h');
    assert.equal(lines[0]?.side, 'Home Team');
    assert.equal(lines[0]?.point, null);

    const { hash } = oddsRequestKey(url);
    const cacheFile = join(dir, oddsCacheName(hash, 'draftkings'));
    const stored = JSON.parse(await readFile(cacheFile, 'utf8')) as {
      body: Array<{ bookmakers: Array<{ markets: Array<{ outcomes: Array<{ price: number }> }> }> }>;
    };
    assert.equal(stored.body[0]?.bookmakers[0]?.markets[0]?.outcomes[0]?.price, -165);

    const found = await lookupSelection({
      sport: 'americanfootball_nfl',
      home: 'Home Team',
      away: 'Away Team',
      commence: COMMENCE,
      book: 'DraftKings',
      market: 'h2h',
      side: 'Home Team',
    });
    assert.equal(found?.firstSeen.americanPrice, -150);
    assert.equal(found?.priceHistory.length, 2);
    assert.equal(found?.priceHistory[1]?.americanPrice, -165);

    const decision = {
      id: 'evt1',
      eventId: 'evt1',
      market: 'moneyline',
      team: 'Home Team',
      opponent: 'Away Team',
      book: 'DraftKings',
      americanPrice: -165,
      point: null,
      kickoff: COMMENCE,
      action: 'take',
      slip: 'Take Home Team -165',
    } as SavedDecision;
    const [stamped] = await stampDecisions([decision], 'americanfootball_nfl');
    assert.equal(stamped?.firstSeen?.americanPrice, -150);
    assert.equal(stamped?.priceHistory?.length, 2);
    assert.equal(stamped?.action, 'take');
    assert.equal(stamped?.slip, decision.slip);

    const beforeReplay = await readFile(historyFile(dir), 'utf8');
    setOddsReplay(easternDay(second.savedAt));
    const replay = await oddsGet(url);
    assert.equal(replay.cached, true);
    assert.equal(await readFile(historyFile(dir), 'utf8'), beforeReplay);

    setOddsReplay(null);
    process.env.ODDS_CACHE = '1';
    const beforeHit = await readFile(cacheFile, 'utf8');
    const hit = await oddsGet(url);
    assert.equal(hit.cached, true);
    assert.ok(Array.isArray(hit.body));
    assert.equal(hit.body[0]?.bookmakers[0]?.markets[0]?.outcomes[0]?.price, -165);
    assert.equal(await readFile(cacheFile, 'utf8'), beforeHit);
    assert.equal(await readFile(historyFile(dir), 'utf8'), beforeReplay);
  } finally {
    globalThis.fetch = previous.fetch;
    resetDraftKings();
    setOddsReplay(null);
    if (previous.dir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previous.dir;
    if (previous.cache == null) delete process.env.ODDS_CACHE;
    else process.env.ODDS_CACHE = previous.cache;
    if (previous.source == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previous.source;
    if (previous.espn == null) delete process.env.ESPN_CACHE_DIR;
    else process.env.ESPN_CACHE_DIR = previous.espn;
    if (previous.days == null) delete process.env.ODDS_HISTORY_DAYS;
    else process.env.ODDS_HISTORY_DAYS = previous.days;
    await rm(dir, { recursive: true, force: true });
  }
});

test('prune drops a day older than the retention window and keeps the cutoff day', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-history-prune-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousDays = process.env.ODDS_HISTORY_DAYS;
  process.env.ODDS_CACHE_DIR = dir;
  delete process.env.ODDS_HISTORY_DAYS;
  const now = new Date('2026-12-28T18:00:00Z');
  const today = easternDay(now);
  const keep = addDays(today, -historyRetainDays());
  const drop = addDays(today, -historyRetainDays() - 1);
  const history = join(dir, 'history');
  try {
    await mkdir(history, { recursive: true });
    await writeFile(join(history, `americanfootball_nfl-${keep}.jsonl`), '{"savedAt":"x"}\n');
    await writeFile(join(history, `americanfootball_nfl-${drop}.jsonl`), '{"savedAt":"x"}\n');
    await writeFile(join(history, `americanfootball_nfl-${today}.jsonl`), '{"savedAt":"x"}\n');
    await prunePriceHistory(now);
    const names = await readdir(history);
    assert.equal(names.includes(`americanfootball_nfl-${drop}.jsonl`), false);
    assert.equal(names.includes(`americanfootball_nfl-${keep}.jsonl`), true);
    assert.equal(names.includes(`americanfootball_nfl-${today}.jsonl`), true);
  } finally {
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    if (previousDays == null) delete process.env.ODDS_HISTORY_DAYS;
    else process.env.ODDS_HISTORY_DAYS = previousDays;
    await rm(dir, { recursive: true, force: true });
  }
});

test('stale labels follow the hour threshold and the board title line shows one when the quote is older', () => {
  const at = '2026-12-28T12:00:00Z';
  const start = Date.parse(at);
  const hour = 3_600_000;
  assert.equal(stalePriceLabel(at, start + 2 * hour, 3), null);
  assert.equal(stalePriceLabel(at, start + 3 * hour, 3), null);
  assert.equal(stalePriceLabel(at, start + 3 * hour + 60_000, 3), 'Prices 3h old');
  assert.equal(stalePriceLabel(at, start + 6 * hour, 3), 'Prices 6h old');
  assert.equal(stalePriceLabel(undefined, start, 3), null);
  assert.equal(quoteAgeLabel(at, start + 6 * hour, 3), '6 hr old · Prices 6h old');
  assert.equal(quoteAgeLabel(at, start + 2 * hour, 3), '2 hr old');

  const previous = process.env.STALE_HOURS;
  process.env.STALE_HOURS = '1';
  assert.equal(staleHours(), 1);
  process.env.STALE_HOURS = 'nope';
  assert.equal(staleHours(), 3);
  if (previous === undefined) delete process.env.STALE_HOURS;
  else process.env.STALE_HOURS = previous;

  const old = new Date(Date.now() - 6 * hour).toISOString();
  const staleBoard = renderBoard({ title: 'NFL', groups: [], oddsAt: old }, 80);
  assert.ok(staleBoard.some((line) => line.includes('Prices 6h old')));
  const fresh = renderBoard({ title: 'NFL', groups: [], oddsAt: new Date().toISOString() }, 80);
  assert.equal(
    fresh.some((line) => line.includes('Prices')),
    false,
  );
  const bare = renderBoard({ title: 'NFL', groups: [] }, 80);
  assert.equal(
    bare.some((line) => line.includes('Prices')),
    false,
  );
});

test('first-seen lookup keeps the earliest price and caps the series at 20', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-history-lookup-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  process.env.ODDS_CACHE_DIR = dir;
  const event = priceEventKey('americanfootball_nfl', 'Home Team', 'Away Team', COMMENCE);
  const lines = Array.from({ length: 25 }, (_, index) =>
    JSON.stringify({
      savedAt: new Date(Date.parse('2026-12-28T12:00:00Z') + index * 60_000).toISOString(),
      event,
      book: 'DraftKings',
      market: 'h2h',
      side: 'Home Team',
      point: null,
      price: -150 - index,
    }),
  );
  try {
    await mkdir(join(dir, 'history'), { recursive: true });
    await writeFile(historyFile(dir), `${lines.join('\n')}\n`);
    const found = await lookupSelection({
      sport: 'americanfootball_nfl',
      home: 'Home Team',
      away: 'Away Team',
      commence: COMMENCE,
      book: 'DraftKings',
      market: 'h2h',
      side: 'Home Team',
    });
    assert.equal(found?.firstSeen.americanPrice, -150);
    assert.equal(found?.priceHistory.length, 20);
    assert.equal(found?.priceHistory[0]?.americanPrice, -150);
    assert.equal(found?.priceHistory.at(-1)?.americanPrice, -174);
  } finally {
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    await rm(dir, { recursive: true, force: true });
  }
});

test('an old save without price history still loads, and a bad point does not', () => {
  const base = {
    savedAt: '2026-12-28T18:00:00Z',
    title: 'NFL',
    groups: [],
    sports: [
      {
        label: 'Football',
        leagues: [
          {
            label: 'NFL',
            games: {
              title: 'NFL',
              groups: [],
              decisions: [
                {
                  id: 'evt',
                  eventId: 'evt',
                  market: 'moneyline',
                  team: 'Home',
                  opponent: 'Away',
                  action: 'take',
                  slip: 'Take Home -150',
                  americanPrice: -150,
                },
              ],
            },
            props: { title: 'Props', groups: [] },
          },
        ],
      },
    ],
  };
  const plain = loadSavedSlate(base);
  assert.equal(plain.ok, true);
  if (plain.ok) assert.equal(plain.slate.sports?.[0]?.leagues?.[0]?.games.decisions?.[0]?.firstSeen, undefined);
  const bad = structuredClone(base) as {
    sports: Array<{ leagues: Array<{ games: { decisions: Array<Record<string, unknown>> } }> }>;
  };
  const row = bad.sports[0]?.leagues[0]?.games.decisions?.[0];
  if (row) row.firstSeen = { americanPrice: 'nope', point: null, at: '2026-12-28T18:00:00Z' };
  assert.equal(loadSavedSlate(bad).ok, false);
});
