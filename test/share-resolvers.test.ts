import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { legsFromBetMgm, betMgmTriplets } from '../intelligence/resolvers/betmgm.js';
import { legsFromDraftKings, readDraftKingsPost, draftKingsTarget } from '../intelligence/resolvers/draftkings.js';
import { fanduelPairs, legsFromFanDuelMarkets, readFanDuelMarkets } from '../intelligence/resolvers/fanduel.js';
import { legsFromHardRock } from '../intelligence/resolvers/hardrock.js';
import { hardRockSelectionIds, readHardRockSelections } from '../odds/hardrock.js';
import type { BetMgmFixture } from '../odds/betmgm.js';

const read = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/shares/${name}`, import.meta.url), 'utf8'));

test('FanDuel share codes and indexed ids become legs', () => {
  const fixture = read('fanduel-sharecode.json');
  const pairs = fanduelPairs(fixture.expanded).pairs;
  assert.equal(fanduelPairs(fixture.url).shareCode, 'QDqareU');
  assert.equal(pairs.length, 2);
  const legs = legsFromFanDuelMarkets(pairs, readFanDuelMarkets({ markets: fixture.markets }));
  assert.equal(legs[0]?.selectionLabel.includes('Kansas City Chiefs'), true);
  assert.equal(legs[0]?.league, 'NFL');
  assert.equal(legs[1]?.market, 'total');
  assert.equal(legs[1]?.point, 226.5);
  assert.equal(legs[1]?.sides.length, 2);
});

test('BetMGM option triplets match a fixture view', () => {
  const fixture = read('betmgm-options.json');
  const triplets = betMgmTriplets(fixture.url);
  assert.deepEqual(triplets, [{ fixtureId: '7453040', marketId: '284980932', optionId: '871949695' }]);
  const legs = legsFromBetMgm(triplets, fixture.fixtures as BetMgmFixture[]);
  assert.equal(legs[0]?.market, 'spread');
  assert.equal(legs[0]?.point, -3.5);
  assert.equal(legs[0]?.matchup, 'Las Vegas Raiders @ Kansas City Chiefs');
  assert.equal(legs[0]?.sharedAmericanPrice, -110);
});

test('a DraftKings social post keeps both legs and the parlay price', () => {
  const fixture = read('draftkings-social-post.json');
  const target = draftKingsTarget(fixture.url);
  assert.equal(target.postId, '6f63ed06-4ea0-440c-a1d2-6f6c7115cef7');
  const post = readDraftKingsPost(fixture);
  assert.equal(post?.parlayAmerican, 650);
  const legs = legsFromDraftKings(post!);
  assert.equal(legs[0]?.selectionLabel, 'Chicago Bulls');
  assert.equal(legs[1]?.player, 'Jayson Tatum');
  assert.equal(legs[1]?.point, 26.5);
  assert.equal(legs[1]?.sides.length, 2);
});

test('Hard Rock selection ids stay strings and map all four legs', () => {
  const fixture = read('hardrock-4leg.json');
  const ids = hardRockSelectionIds(fixture.url);
  assert.deepEqual(ids, fixture.selectionIds);
  assert.equal(ids[0], '891421064219984292');
  const legs = legsFromHardRock(ids, readHardRockSelections({ selections: fixture.selections }));
  assert.equal(legs.length, 4);
  assert.equal(legs[0]?.market, 'spread');
  assert.equal(legs[2]?.player, 'Jayson Tatum');
  assert.equal(legs[3]?.market, 'total');
  assert.equal(legs.filter((leg) => leg.status === 'resolved').length, 4);
});
