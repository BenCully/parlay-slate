import assert from 'node:assert/strict';
import test from 'node:test';
import { fakeAnalyze } from '../intelligence/fake.js';
import { applyEdits, moneylinePaceSide } from '../intelligence/service.js';
import type { ResolvedLegDto } from '../shared/contracts.js';

const leg = (over: Partial<ResolvedLegDto>): ResolvedLegDto => ({
  legId: 'leg_aaaaaaaa',
  selectionRef: 'sel-1',
  sport: 'Football',
  league: 'NFL',
  oddsKey: 'americanfootball_nfl',
  eventId: null,
  matchup: 'Las Vegas Raiders @ Kansas City Chiefs',
  homeTeam: 'Kansas City Chiefs',
  awayTeam: 'Las Vegas Raiders',
  kickoff: null,
  kickoffLabel: null,
  market: 'spread',
  statKey: null,
  selectionLabel: 'Kansas City Chiefs -3.5',
  team: 'Kansas City Chiefs',
  player: null,
  side: 'Kansas City Chiefs',
  point: -3.5,
  sharedAmericanPrice: -110,
  liveAmericanPrice: null,
  effectiveAmericanPrice: -110,
  effectiveBook: 'Hard Rock Bet',
  bestPrice: null,
  rawImpliedProb: 0.524,
  fairWinProb: 0.5,
  probMethod: 'devig-2way',
  status: 'resolved',
  note: null,
  ...over,
});

test('a pasted moneyline is paced only for the side the selection names', () => {
  const named = (team: string, home: string, away: string) =>
    leg({
      market: 'moneyline',
      team,
      side: team,
      homeTeam: home,
      awayTeam: away,
      point: null,
    });
  assert.equal(moneylinePaceSide(named('Kansas City Chiefs', 'Kansas City Chiefs', 'Las Vegas Raiders')), 'home');
  assert.equal(moneylinePaceSide(named('Las Vegas Raiders', 'Kansas City Chiefs', 'Las Vegas Raiders')), 'away');
  assert.equal(moneylinePaceSide(named('Los Angeles Clippers', 'LA Clippers', 'Boston Celtics')), 'home');
  assert.equal(moneylinePaceSide(named('Montreal Canadiens', 'Montréal Canadiens', 'Toronto Maple Leafs')), 'home');
  assert.equal(moneylinePaceSide(named('Chicago Bears', 'Kansas City Chiefs', 'Las Vegas Raiders')), null);
  assert.equal(moneylinePaceSide(leg({ market: 'moneyline', team: null, side: null, point: null })), null);
});

test('editing one side of a two-sided market devigs both posted prices', () => {
  const twoSided = leg({
    sides: [
      { label: 'Kansas City Chiefs -3.5', american: -110 },
      { label: 'Las Vegas Raiders +3.5', american: -110 },
    ],
  });
  const [repriced] = applyEdits([twoSided], [{ legId: 'leg_aaaaaaaa', americanPrice: -120 }]);
  assert.equal(repriced?.effectiveAmericanPrice, -120);
  assert.equal(repriced?.probMethod, 'devig-2way');
  assert.ok(
    repriced?.fairWinProb != null && repriced.fairWinProb > 0.5 && repriced.fairWinProb < 0.6,
    `fair ${repriced?.fairWinProb}`,
  );
  assert.match(repriced?.note ?? '', /both posted sides/);
});

test('an edit with no other posted side stays raw and says so', () => {
  const oneSided = leg({ sides: undefined });
  const [repriced] = applyEdits([oneSided], [{ legId: 'leg_aaaaaaaa', americanPrice: -150 }]);
  assert.equal(repriced?.effectiveAmericanPrice, -150);
  assert.equal(repriced?.probMethod, 'raw-onesided');
  assert.equal(repriced?.fairWinProb, null);
  assert.ok(
    repriced?.rawImpliedProb != null && repriced.rawImpliedProb > 0.5 && repriced.rawImpliedProb < 0.7,
    `raw ${repriced?.rawImpliedProb}`,
  );
  assert.match(repriced?.note ?? '', /One-sided market/);
});

test('three same-game legs are judged on the outer pair too', async () => {
  const slip = {
    slipId: 'slip_0123456789abcdef',
    sharedParlayAmerican: null,
    legs: [
      leg({
        legId: 'leg_aaaaaaaa',
        eventId: 'same',
        market: 'total',
        side: 'Over',
        selectionLabel: 'Over 46.5',
        point: 46.5,
        team: null,
      }),
      leg({
        legId: 'leg_bbbbbbbb',
        eventId: 'same',
        market: 'moneyline',
        side: 'Kansas City Chiefs',
        selectionLabel: 'Kansas City Chiefs ML',
        point: null,
      }),
      leg({
        legId: 'leg_cccccccc',
        eventId: 'same',
        market: 'total',
        side: 'Under',
        selectionLabel: 'Under 46.5',
        point: 46.5,
        team: null,
      }),
    ],
  } as unknown as Parameters<typeof fakeAnalyze>[0];
  const analysis = await fakeAnalyze(slip, 'jev');
  assert.equal(analysis.summary.sameGameGroups[0]?.relation, 'conflicting_legs');
  assert.equal(analysis.summary.overallRating, 'conflicting');
  assert.match(analysis.summary.overallHeadline, /Conflicting legs/);
});
