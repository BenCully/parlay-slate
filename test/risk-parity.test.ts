import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { selectDecisionModel } from '../decisions/judge.js';
import type { GameBrief, SideBrief } from '../espn/evidence.js';
import { oddsRequestKey, setOddsFresh, setOddsReplay } from '../odds/cache.js';
import { buildBoard, groupClaimsByBatch } from '../slate/board.js';
import { LEGACY_POLICY, resolveRiskPolicy } from '../shared/risk.js';
import { easternDay, easternRange, oddsStamp } from '../slate/window.js';
import type { BoardSource } from '../sports/types.js';

function side(name: string): SideBrief {
  return { name, short: name, record: '1-0', rest: 'off a bye', injury: 'no significant injuries listed', margin: null, scored: null, allowed: null };
}

function strip(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(strip);
  if (!value || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (key === 'executionMs' || key === 'evidenceObservedAt') continue;
    out[key] = strip(item);
  }
  return out;
}

test('game claims share one verify group and props stay in slices of 50', () => {
  const games = groupClaimsByBatch([
    { id: 'a', claim: 'a', evidence: 'a', batchKey: 'g1' },
    { id: 'b', claim: 'b', evidence: 'b', batchKey: 'g2' },
    { id: 'a:spread', claim: 's', evidence: 's', batchKey: 'g1' },
    { id: 'a:over', claim: 'o', evidence: 'o', batchKey: 'g1' },
    { id: 'a:under', claim: 'u', evidence: 'u', batchKey: 'g1' },
  ]);
  assert.equal(games.length, 2);
  assert.deepEqual(games[0]?.map((claim) => claim.id), ['a', 'a:spread', 'a:over', 'a:under']);
  assert.deepEqual(games[1]?.map((claim) => claim.id), ['b']);
  const props = Array.from({ length: 51 }, (_, index) => ({ id: `p${index}`, claim: 'c', evidence: 'e' }));
  const slices = groupClaimsByBatch(props);
  assert.equal(slices.length, 2);
  assert.equal(slices[0]?.length, 50);
  assert.equal(slices[1]?.length, 1);
});

test('a board with no policy matches risk 50', async () => {
  const dir = await mkdtemp(`${tmpdir()}/parlay-parity-`);
  const previousDir = process.env.ODDS_CACHE_DIR;
  const previousCache = process.env.ODDS_CACHE;
  const previousSource = process.env.ODDS_SOURCE;
  const previousUrl = process.env.AUTOJEV_URL;
  const previousKey = process.env.AUTOJEV_API_KEY;
  const original = globalThis.fetch;
  const kickoff = new Date(Date.now() + 36 * 60 * 60 * 1000);
  const { from, to } = easternRange(easternDay(kickoff));
  const oddsKey = 'basketball_nba';
  const url = `https://api.the-odds-api.com/v4/sports/${oddsKey}/odds?regions=us&markets=h2h,spreads,totals&oddsFormat=american&commenceTimeFrom=${from}&commenceTimeTo=${to}`;
  process.env.ODDS_CACHE_DIR = dir;
  process.env.ODDS_CACHE = '1';
  process.env.ODDS_SOURCE = 'the-odds-api';
  process.env.AUTOJEV_URL = 'http://stub/v1';
  process.env.AUTOJEV_API_KEY = 'test-key';
  setOddsReplay(null);
  setOddsFresh(false);
  selectDecisionModel('tail-jev');
  const key = oddsRequestKey(url);
  await writeFile(`${dir}/${key.hash}.json`, `${JSON.stringify({
    savedAt: '2026-12-13T12:00:00.000Z',
    remaining: null,
    request: key.request,
    body: [{
      id: 'nba-1',
      commence_time: oddsStamp(kickoff.toISOString()),
      home_team: 'Boston Celtics',
      away_team: 'Detroit Pistons',
      bookmakers: [{ key: 'fanduel', markets: [{ key: 'h2h', outcomes: [{ name: 'Boston Celtics', price: -250 }, { name: 'Detroit Pistons', price: 210 }] }] }],
    }],
  })}\n`);
  globalThis.fetch = async () => Response.json({
    answers: { answer: { noul: 0.91, choice: 'supported', probabilities: { supported: 0.91, contradicted: 0.04, unsupported: 0.05 } } },
  });
  const source: BoardSource = {
    oddsKey,
    unit: 'points',
    query: 'Which NBA team is very likely to win this game?',
    threeWay: false,
    shortNames: false,
    window: async () => ({ from, to, label: 'NBA parity' }),
    getBrief: async (leg) => ({ text: 'rel=0.91', pick: side(leg.team), opponent: side(leg.opponent) } satisfies GameBrief),
    profile: null,
    propsNote: 'No props.',
  };
  try {
    const plain = await buildBoard(source, undefined, { includeProps: false });
    const at50 = await buildBoard(source, undefined, { includeProps: false, policy: resolveRiskPolicy(50) });
    assert.deepEqual(strip(plain), strip(at50));
    assert.equal(resolveRiskPolicy(50).verifyMin, LEGACY_POLICY.verifyMin);
    const text = plain.groups.flat().map((row) => row.join(' | ')).join('\n');
    assert.match(text, /which clears 0\.80/);
    assert.match(plain.title, /60% or better/);
    assert.match(plain.note ?? '', /0\.80 or better|Take /);
  } finally {
    selectDecisionModel('jev');
    setOddsReplay(null);
    setOddsFresh(false);
    globalThis.fetch = original;
    if (previousDir == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousDir;
    if (previousCache == null) delete process.env.ODDS_CACHE;
    else process.env.ODDS_CACHE = previousCache;
    if (previousSource == null) delete process.env.ODDS_SOURCE;
    else process.env.ODDS_SOURCE = previousSource;
    if (previousUrl == null) delete process.env.AUTOJEV_URL;
    else process.env.AUTOJEV_URL = previousUrl;
    if (previousKey == null) delete process.env.AUTOJEV_API_KEY;
    else process.env.AUTOJEV_API_KEY = previousKey;
    await rm(dir, { recursive: true, force: true });
  }
});
