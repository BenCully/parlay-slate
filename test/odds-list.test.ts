import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { listSavedOdds, setOddsFresh, setOddsReplay } from '../odds/cache.js';
import { oddsStamp } from '../slate/window.js';

function record(request: string, savedAt: string, body: unknown) {
  return { request, savedAt, body, props: 0 };
}

test('saved odds lists a day that lands between two reads', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-odds-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousSource = process.env.ODDS_SOURCE;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_SOURCE = 'the-odds-api';
  setOddsReplay(null);
  setOddsFresh(false);
  const { writeFile } = await import('node:fs/promises');
  const file = (name: string, savedAt: string, body: unknown) =>
    writeFile(
      join(dir, name),
      JSON.stringify(
        record(
          'https://api.the-odds-api.com/v4/sports/americanfootball_nfl/odds?regions=us&markets=h2h&commenceTimeFrom=20261201T000000Z',
          savedAt,
          body,
        ),
      ),
    );
  try {
    const slate = [
      {
        id: 'e1',
        commence_time: oddsStamp('2026-12-02T18:00:00Z'),
        home_team: 'Chiefs',
        away_team: 'Raiders',
        bookmakers: [],
      },
    ];
    await file('first.json', '2026-12-01T15:00:00Z', slate);
    const before = await listSavedOdds();
    assert.equal(before.length, 1);
    // A second save lands in the directory, as the worker would write it.
    const second = [
      {
        id: 'e2',
        commence_time: oddsStamp('2026-12-03T18:00:00Z'),
        home_team: 'Bills',
        away_team: 'Patriots',
        bookmakers: [],
      },
    ];
    await file('second.json', '2026-12-02T15:00:00Z', second);
    const after = await listSavedOdds();
    assert.equal(after.length, 2);
  } finally {
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    if (previousSource == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previousSource;
    setOddsReplay(null);
    setOddsFresh(false);
  }
});
