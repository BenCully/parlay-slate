import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { captureHostAllowed, looksLikeSlip } from '../intelligence/browser-resolver.js';
import { betMgmTriplets, legsFromBetMgm, resolveBetMgm } from '../intelligence/resolvers/betmgm.js';
import { draftKingsTarget, legsFromDraftKings, readDraftKingsPost } from '../intelligence/resolvers/draftkings.js';
import {
  fanduelPairs,
  legsFromFanDuelMarkets,
  mergeFanDuel,
  readFanDuelShare,
  resolveFanDuel,
} from '../intelligence/resolvers/fanduel.js';
import { legsFromHardRock, resolveHardRock } from '../intelligence/resolvers/hardrock.js';
import { classifySelection } from '../intelligence/resolvers/shape.js';
import { pairsFromQuery } from '../intelligence/resolvers/transport.js';
import type { BetMgmFixture } from '../odds/betmgm.js';
import type { DraftKingsBody } from '../odds/draftkings.js';
import { picksFromDraftKings } from '../odds/draftkings.js';
import { fanduelPriceMarketIds } from '../odds/fanduel/index.js';
import {
  hardRockOfferVariables,
  hardRockSelectionIds,
  readHardRockPlace,
  readHardRockSelections,
} from '../odds/hardrock.js';

const read = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/shares/${name}`, import.meta.url), 'utf8'));

test('a FanDuel share code expands to market and selection ids', () => {
  const fixture = read('fanduel-decode.json');
  assert.equal(fanduelPairs(fixture.url).shareCode, 'QDqareU');
  assert.equal(fanduelPairs(fixture.accountUrl).shareCode, 'QDqareU');
  const pairs = readFanDuelShare(fixture.decode);
  assert.equal(pairs.length, 9);
  assert.equal(pairs[0]?.marketId, '42.612227728');
  assert.equal(pairs[0]?.selectionId, '42291178');
  assert.equal(JSON.stringify(fixture.decode).includes('customerId'), false);
});

test('a FanDuel share code prices the sportsbook market', async () => {
  const fixture = read('fanduel-share-external.json');
  const pairs = readFanDuelShare(fixture.decode);
  assert.deepEqual(
    pairs.map((pair) => pair.selectionId),
    ['237494', '7017823'],
  );
  const ids = fanduelPriceMarketIds(
    fixture.facet,
    pairs.map((pair) => pair.marketId),
  );
  assert.deepEqual(ids.sort(), ['717.200254585', '717.200523236']);
  assert.equal(ids.includes('42.629636045'), false);
  const href =
    'https://sportsbook.fanduel.com/addToBetslip?marketId[0]=42.629636045&selectionId[0]=237494&marketId[1]=42.630061444&selectionId[1]=7017823';
  const priced = await resolveFanDuel(
    href,
    async () => {
      throw new Error('skip');
    },
    async () => mergeFanDuel(fixture.prices, fixture.facet),
  );
  assert.equal(priced.notice, null);
  assert.equal(priced.legs.length, 2);
  const bulls = priced.legs.find((leg) => leg.selectionRef === '237494');
  const over = priced.legs.find((leg) => leg.selectionRef === '7017823');
  assert.equal(bulls?.selectionLabel, 'Chicago Bulls');
  assert.equal(bulls?.market, 'moneyline');
  assert.equal(bulls?.point, null);
  assert.equal(bulls?.sharedAmericanPrice, -106);
  assert.equal(bulls?.matchup, 'New York Knicks @ Chicago Bulls');
  assert.equal(bulls?.league, 'NBA');
  assert.equal(bulls?.sides.length, 2);
  assert.equal(over?.market, 'total');
  assert.equal(over?.point, 230.5);
  assert.equal(over?.sharedAmericanPrice, -140);
  assert.equal(over?.sides.length, 2);
  assert.equal(over?.eventId, bulls?.eventId);
  const missed = await resolveFanDuel(
    href,
    async () => {
      throw new Error('skip');
    },
    async () => mergeFanDuel([], fixture.facet),
  );
  assert.equal(missed.legs.length, 2);
  assert.equal(
    missed.legs.every((leg) => leg.status === 'needs-edit'),
    true,
  );
  assert.match(missed.notice ?? '', /0 of 2 selections came back from FanDuel/);
  assert.equal(missed.legs[0]?.selectionLabel, 'Chicago Bulls');
  assert.equal(missed.legs[0]?.matchup, 'New York Knicks @ Chicago Bulls');
});

test('FanDuel indexed ids use the captured price and facet', () => {
  const fixture = read('fanduel-prices.json');
  const pairs = fanduelPairs(fixture.indexed).pairs;
  assert.equal(pairs.length, 1);
  const markets = mergeFanDuel(fixture.prices, fixture.facet);
  const legs = legsFromFanDuelMarkets(pairs, markets);
  assert.equal(legs.length, 1);
  assert.equal(legs[0]?.selectionLabel, 'San Antonio Spurs');
  assert.equal(legs[0]?.matchup, 'San Antonio Spurs @ Dallas Mavericks');
  assert.equal(legs[0]?.league, 'NBA');
  assert.equal(legs[0]?.market, 'moneyline');
  assert.equal(legs[0]?.sharedAmericanPrice, -320);
  assert.equal(legs[0]?.sides.length, 2);
});

test('BetMGM option triplets match the captured fixture view', () => {
  const fixture = read('betmgm-fixture-view.json');
  const triplets = betMgmTriplets(fixture.url);
  assert.deepEqual(triplets, [{ fixtureId: '20132093', marketId: '1583664361', optionId: '2364869887' }]);
  assert.equal(betMgmTriplets(fixture.promo).length, 1);
  const legs = legsFromBetMgm(triplets, [fixture.fixture as BetMgmFixture]);
  assert.equal(legs[0]?.market, 'spread');
  assert.equal(legs[0]?.point, -2.5);
  assert.equal(legs[0]?.matchup, 'Minnesota Timberwolves @ Portland Trail Blazers');
  assert.equal(legs[0]?.sharedAmericanPrice, 145);
  assert.equal(legs[0]?.sides.length, 2);
});

test('indexed FanDuel query pairs keep their original indexes', () => {
  const url = new URL(
    'https://sportsbook.fanduel.com/addToBetslip?marketId[0]=a&marketId[2]=c&selectionId[0]=x&selectionId[1]=y',
  );
  const pairs = pairsFromQuery(url, 'marketId', 'selectionId');
  assert.deepEqual(pairs, [{ marketId: 'a', selectionId: 'x' }]);
  const dense = pairsFromQuery(
    new URL(
      'https://sportsbook.fanduel.com/addToBetslip?marketId[0]=a&marketId[1]=c&selectionId[0]=x&selectionId[1]=y',
    ),
    'marketId',
    'selectionId',
  );
  assert.deepEqual(dense, [
    { marketId: 'a', selectionId: 'x' },
    { marketId: 'c', selectionId: 'y' },
  ]);
});

test('a one-word player prop keeps the player and a bare total stays a total', () => {
  const prop = classifySelection('Player Points O/U', 'Mahomes Over 26.5');
  assert.equal(prop.market, 'prop');
  assert.equal(prop.player, 'Mahomes');
  assert.equal(prop.side, 'Over');
  assert.equal(prop.point, 26.5);
  const game = classifySelection('Total Points', 'Over 45.5');
  assert.equal(game.market, 'total');
  assert.equal(game.player, null);
  assert.equal(game.side, 'Over');
  assert.equal(game.point, 45.5);
  const team = classifySelection('Moneyline', 'Chiefs');
  assert.equal(team.market, 'moneyline');
  assert.equal(team.player, null);
});

test('a BetMGM read where no price lands keeps the editable legs', async () => {
  const fixture = read('betmgm-fixture-view.json');
  const missed = await resolveBetMgm(
    fixture.url,
    async () => ({ status: 200, location: null, body: null }),
    async () => null,
  );
  assert.equal(missed.legs.length, 1);
  assert.equal(missed.legs[0]?.status, 'needs-edit');
  assert.equal(missed.legs[0]?.selectionRef, '2364869887');
  assert.match(missed.notice ?? '', /0 of 1 selections came back from BetMGM/);
});

test('a Hard Rock read where no price lands keeps the editable legs', async () => {
  const fixture = read('hardrock-graphql.json');
  const missed = await resolveHardRock('https://share.hardrock.bet/Pt0T/bet', null, async () => ({
    status: 200,
    location: null,
    body: fixture.graphql,
  }));
  assert.equal(missed.legs.length > 0, true);
  assert.equal(
    missed.legs.every((leg) => leg.status !== 'resolved'),
    true,
  );
  assert.match(missed.notice ?? '', /no current price|0 of \d+ selections came back from Hard Rock Bet/);
});

test('a DraftKings social post does not turn the post id into a leg', () => {
  const fixture = read('draftkings-social-post.json');
  assert.equal(draftKingsTarget(fixture.url).postId, '6f63ed06-4ea0-440c-a1d2-6f6c7115cef7');
  assert.equal(draftKingsTarget(fixture.slipKey).postId, '6f63ed06-4ea0-440c-a1d2-6f6c7115cef7');
  const post = readDraftKingsPost(fixture.comments);
  assert.equal(post, null);
});

test('DraftKings outcome ids resolve from the captured sportscontent body', () => {
  const fixture = read('draftkings-outcomes.json');
  const target = draftKingsTarget(fixture.url);
  assert.deepEqual(target.outcomes, ['0ML87502421_3', '0ML87502421_1']);
  const picks = picksFromDraftKings(fixture.sportscontent as DraftKingsBody, ['0ML87502421_3'], 'NBA');
  const legs = legsFromDraftKings({ legs: picks.map((pick) => ({ ...pick, player: null })) });
  assert.equal(legs.length, 1);
  assert.equal(legs[0]?.selectionRef, '0ML87502421_3');
  assert.notEqual(legs[0]?.selectionRef, '6f63ed06-4ea0-440c-a1d2-6f6c7115cef7');
  assert.equal(legs[0]?.selectionLabel, 'MEM Grizzlies');
  assert.equal(legs[0]?.matchup, 'MEM Grizzlies @ PHI 76ers');
  assert.equal(legs[0]?.market, 'moneyline');
  assert.equal(legs[0]?.sharedAmericanPrice, -125);
  assert.equal(legs[0]?.sides.length, 2);
  assert.equal(legs[0]?.league, 'NBA');
});

test('Hard Rock selection ids stay strings and map the captured markets', () => {
  const fixture = read('hardrock-graphql.json');
  const ids = hardRockSelectionIds(`${fixture.url},1445395385322439065`);
  assert.equal(typeof ids[0], 'string');
  assert.equal(ids[0], '8524803380690944416');
  const selections = readHardRockSelections(fixture.graphql, fixture.ladder);
  const legs = legsFromHardRock(['8524803380690944416', '1445395385322439065'], selections);
  assert.equal(legs.length, 2);
  assert.equal(legs[0]?.selectionRef, '8524803380690944416');
  assert.equal(legs[0]?.selectionLabel, 'New Jersey Devils');
  assert.equal(legs[0]?.market, 'moneyline');
  assert.equal(legs[0]?.sharedAmericanPrice, -1200);
  assert.equal(legs[0]?.sides.length, 2);
  assert.equal(legs[1]?.market, 'total');
  assert.equal(legs[1]?.point, 8.5);
  assert.equal(legs[1]?.sharedAmericanPrice, -200);
  assert.equal(legs.filter((leg) => leg.status === 'resolved').length, 2);
});

test('Hard Rock ids come out of a percent-encoded deep_link_value', () => {
  const encoded =
    'https://share.hardrock.bet/Pt0T/bet?deep_link_value=hardrock%3A%2F%2Fbetslip%2F891421064219984292%2C8524803380690944416%2C2171092886297379214%2C1721086519627874728';
  assert.deepEqual(hardRockSelectionIds(encoded), [
    '891421064219984292',
    '8524803380690944416',
    '2171092886297379214',
    '1721086519627874728',
  ]);
  const location =
    'https://app.hardrock.bet?onelink_id=Pt0T&deep_link_value=hardrock%3A%2F%2Fbetslip%2F891421064219984292%2C8524803380690944416&pid=share_my_bet';
  assert.deepEqual(hardRockSelectionIds(location), ['891421064219984292', '8524803380690944416']);
  assert.deepEqual(hardRockSelectionIds('https://share.hardrock.bet/Pt0T/bet'), []);
});

test('Hard Rock offer ids stay strings and the public segment names the channel', () => {
  const place = readHardRockPlace({
    Result: {
      cmsCode: 'FL',
      channelCode: 'FLORIDA_ONLINE',
      regionCode: 'US',
      defaultLocale: 'en-us',
    },
  });
  assert.equal(place?.segment, 'FL');
  assert.equal(place?.channel, 'FLORIDA_ONLINE');
  assert.equal(place?.region, 'us');
  assert.equal(place?.language, 'en');
  const variables = hardRockOfferVariables(['8524803380690944416'], place!);
  const encoded = JSON.stringify(variables);
  assert.equal(encoded.includes('"8524803380690944416"'), true);
  assert.equal(encoded.includes('8524803380690944400'), false);
  assert.equal(readHardRockPlace({ Result: {} }), null);
});

test('a capture keeps a nested betslip and drops a menu', () => {
  assert.equal(looksLikeSlip({ data: { betslip: { selections: [{ id: '1' }] } } }), true);
  assert.equal(looksLikeSlip({ data: { betSync: { events: { data: [] } } } }), true);
  assert.equal(looksLikeSlip({ tabs: [{ label: 'NFL' }], items: [] }), false);
  assert.equal(captureHostAllowed('api.hardrocksportsbook.com'), true);
  assert.equal(captureHostAllowed('sportsbook.draftkings.com'), true);
  assert.equal(captureHostAllowed('example.com'), false);
  assert.equal(captureHostAllowed('evil.draftkings.com'), false);
  assert.equal(captureHostAllowed('cdn.hardrocksportsbook.com'), false);
});
