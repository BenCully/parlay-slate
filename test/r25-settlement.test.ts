import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  policyFor,
  SETTLEMENT_POLICIES,
  type SettleDecision,
  settleDecision,
  settleTicketOutcome,
} from '../grading/settlement.js';
import type { EventResult } from '../review/outcomes/provider.js';
import type { PlayerStatLine } from '../review/prop-stats.js';

function event(partial: Partial<EventResult> = {}): EventResult {
  return {
    espnEventId: '401',
    oddsKey: 'americanfootball_nfl',
    startAt: '2026-12-20T18:00:00Z',
    state: 'post',
    statusName: 'STATUS_FINAL',
    completed: true,
    home: { espnId: '13', name: 'Las Vegas Raiders', score: 20 },
    away: { espnId: '12', name: 'Kansas City Chiefs', score: 27 },
    periods: null,
    ...partial,
  };
}

const chiefsMl: SettleDecision = {
  market: 'moneyline',
  team: 'Kansas City Chiefs',
  opponent: 'Las Vegas Raiders',
  sport: 'Football',
  teamEspnId: '12',
  opponentEspnId: '13',
};

test('settlement: moneyline win/loss, soccer draw loss, spread and total pushes', () => {
  assert.equal(settleDecision(chiefsMl, event(), null).result, 'win');
  assert.equal(
    settleDecision({ ...chiefsMl, team: 'Las Vegas Raiders', teamEspnId: '13', opponentEspnId: '12' }, event(), null)
      .result,
    'loss',
  );
  // Spread: margin 7 plus point -7 is exactly 0 -> push. Point -3.5 wins.
  assert.equal(
    settleDecision({ ...chiefsMl, market: 'spread', side: 'Kansas City Chiefs', point: -7 }, event(), null).result,
    'push',
  );
  assert.equal(
    settleDecision({ ...chiefsMl, market: 'spread', side: 'Kansas City Chiefs', point: -3.5 }, event(), null).result,
    'win',
  );
  assert.equal(
    settleDecision({ ...chiefsMl, market: 'spread', side: 'Kansas City Chiefs', point: -10 }, event(), null).result,
    'loss',
  );
  // Total: 47 combined vs 47 -> push.
  assert.equal(settleDecision({ ...chiefsMl, market: 'total', side: 'Over', point: 47 }, event(), null).result, 'push');
  assert.equal(
    settleDecision({ ...chiefsMl, market: 'total', side: 'Under', point: 47.5 }, event(), null).result,
    'win',
  );
  assert.equal(
    settleDecision({ ...chiefsMl, market: 'total', side: 'Under', point: 46.5 }, event(), null).result,
    'loss',
  );
  // Soccer three-way: a draw loses for both sides; a win wins.
  const draw = event({
    oddsKey: 'soccer_epl',
    home: { espnId: '1', name: 'Arsenal', score: 2 },
    away: { espnId: '2', name: 'Chelsea', score: 2 },
  });
  const arsenal: SettleDecision = {
    market: 'moneyline',
    team: 'Arsenal',
    opponent: 'Chelsea',
    sport: 'Soccer',
    teamEspnId: '1',
  };
  assert.equal(settleDecision(arsenal, draw, null).result, 'loss');
  const win = event({
    oddsKey: 'soccer_epl',
    home: { espnId: '1', name: 'Arsenal', score: 3 },
    away: { espnId: '2', name: 'Chelsea', score: 1 },
  });
  assert.equal(settleDecision(arsenal, win, null).result, 'win');
  // Non-soccer tie is a push, and OT uses the final ESPN score as posted.
  const tied = event({
    home: { espnId: '13', name: 'Las Vegas Raiders', score: 20 },
    away: { espnId: '12', name: 'Kansas City Chiefs', score: 20 },
  });
  assert.equal(settleDecision(chiefsMl, tied, null).result, 'push');
  const ot = event({
    oddsKey: 'icehockey_nhl',
    home: { espnId: '1', name: 'Home', score: 3 },
    away: { espnId: '2', name: 'Away', score: 2 },
    periods: { home: [1, 1, 0, 1], away: [1, 1, 0, 0] },
  });
  assert.equal(
    settleDecision({ market: 'moneyline', team: 'Home', opponent: 'Away', sport: 'Hockey', teamEspnId: '1' }, ot, null)
      .result,
    'win',
  );
});

test('settlement: props win/loss, DNP void, missing box score and unpublished stat unknown', () => {
  const box: PlayerStatLine[] = [
    { espnId: '1', name: 'Patrick Mahomes', teamEspnId: '12', played: true, stats: { passingYards: 300 } },
    {
      espnId: '2',
      name: 'Travis Kelce',
      teamEspnId: '12',
      played: true,
      stats: { receptions: 6, receivingTouchdowns: 1 },
    },
    { espnId: '3', name: 'Isiah Pacheco', teamEspnId: '12', played: false, stats: {} },
  ];
  const prop = (extra: Partial<SettleDecision>): SettleDecision => ({
    market: 'prop',
    team: 'Kansas City Chiefs',
    opponent: 'Las Vegas Raiders',
    sport: 'Football',
    teamEspnId: '12',
    player: 'Travis Kelce',
    side: 'Over',
    point: 5.5,
    marketKey: 'player_receptions',
    ...extra,
  });
  assert.equal(settleDecision(prop({}), event(), box).result, 'win');
  assert.equal(settleDecision(prop({ point: 6.5 }), event(), box).result, 'loss');
  assert.equal(
    settleDecision(
      prop({ player: 'Isiah Pacheco', marketKey: 'player_rush_attempts', side: 'Over', point: 0.5 }),
      event(),
      box,
    ).result,
    'void',
  );
  // Missing box score is unknown - never void, never loss.
  assert.equal(settleDecision(prop({}), event(), null).result, 'unknown');
  // Played, but the stat key was not published in this box score.
  assert.equal(
    settleDecision(
      prop({ player: 'Patrick Mahomes', marketKey: 'player_rush_yds', side: 'Over', point: 20.5 }),
      event(),
      box,
    ).result,
    'unknown',
  );
  // Unknown prop market key is unknown, never guessed.
  assert.equal(settleDecision(prop({ marketKey: 'player_nope' }), event(), box).result, 'unknown');
  assert.equal(settleDecision(prop({ marketKey: null }), event(), box).result, 'unknown');
  // MLB pitcher policy choice: a pitcher who does not appear voids the prop.
  const mlbBox: PlayerStatLine[] = [{ espnId: '9', name: 'Ryan Weathers', teamEspnId: '10', played: false, stats: {} }];
  const pitcher: SettleDecision = {
    market: 'prop',
    team: 'New York Yankees',
    opponent: 'Boston Red Sox',
    sport: 'Baseball',
    player: 'Ryan Weathers',
    side: 'Over',
    point: 5.5,
    marketKey: 'pitcher_strikeouts',
  };
  assert.equal(settleDecision(pitcher, event({ oddsKey: 'baseball_mlb' }), mlbBox).result, 'void');
  assert.ok(SETTLEMENT_POLICIES.some((policy) => policy.rule.includes('MLB pitcher')));
});

test('settlement: Formula 1 win, top2, podium, miss, DNS void and DNF loss', () => {
  const race = event({
    oddsKey: 'motorsport_f1',
    startAt: '2026-12-06T13:00:00Z',
    home: { espnId: null, name: '', score: null },
    away: { espnId: null, name: '', score: null },
    finishOrder: [
      { driver: 'Max Verstappen', position: 1, status: 'finished' },
      { driver: 'Charles Leclerc', position: 2, status: 'finished' },
      { driver: 'Lewis Hamilton', position: 3, status: 'finished' },
      { driver: 'Lando Norris', position: 4, status: 'finished' },
      { driver: 'Oscar Piastri', position: null, status: 'dns' },
      { driver: 'Carlos Sainz', position: null, status: 'dnf' },
    ],
  });
  const f1 = (team: string, marketKey: string): SettleDecision => ({
    market: 'moneyline',
    marketKey,
    team,
    opponent: '',
    sport: 'Formula 1',
  });
  assert.equal(settleDecision(f1('Max Verstappen', 'win'), race, null).result, 'win');
  assert.equal(settleDecision(f1('Charles Leclerc', 'win'), race, null).result, 'loss');
  assert.equal(settleDecision(f1('Charles Leclerc', 'top2'), race, null).result, 'win');
  assert.equal(settleDecision(f1('Lewis Hamilton', 'podium'), race, null).result, 'win');
  assert.equal(settleDecision(f1('Lando Norris', 'podium'), race, null).result, 'loss');
  assert.equal(settleDecision(f1('Oscar Piastri', 'podium'), race, null).result, 'void');
  assert.equal(settleDecision(f1('Carlos Sainz', 'podium'), race, null).result, 'loss');
  // Phrase form ("to finish top 2") resolves the same way.
  assert.equal(
    settleDecision(
      { market: 'moneyline', team: 'Charles Leclerc', opponent: '', sport: 'Formula 1', phrase: 'to finish top 2' },
      race,
      null,
    ).result,
    'win',
  );
  assert.equal(settleDecision(f1('Nobody Here', 'win'), race, null).result, 'unknown');
});

test('settlement: pending, cancelled, postponed and unknown stay distinct', () => {
  const pre = event({ state: 'pre', statusName: 'STATUS_SCHEDULED', completed: false });
  assert.equal(settleDecision(chiefsMl, pre, null).result, 'pending');
  const live = event({ state: 'in', statusName: 'STATUS_IN_PROGRESS', completed: false });
  assert.equal(settleDecision(chiefsMl, live, null).result, 'pending');
  assert.equal(
    settleDecision(chiefsMl, event({ state: 'post', statusName: 'STATUS_POSTPONED', completed: false }), null).result,
    'postponed',
  );
  assert.equal(
    settleDecision(chiefsMl, event({ state: 'post', statusName: 'STATUS_CANCELED', completed: false }), null).result,
    'cancelled',
  );
  // No matched event at all is unknown.
  assert.equal(settleDecision(chiefsMl, null, null).result, 'unknown');
  // Completed event with no score is unknown, not pending and not a loss.
  const noScore = event({
    home: { espnId: '13', name: 'Las Vegas Raiders', score: null },
    away: { espnId: '12', name: 'Kansas City Chiefs', score: null },
  });
  assert.equal(settleDecision(chiefsMl, noScore, null).result, 'unknown');
  // Unknown sport or market is unknown, never guessed.
  assert.equal(settleDecision({ ...chiefsMl, sport: 'Quidditch' }, event(), null).result, 'unknown');
  assert.equal(settleDecision({ ...chiefsMl, market: 'first-half-moneyline' }, event(), null).result, 'unknown');
  assert.equal(settleDecision({ ...chiefsMl, sport: null }, event(), null).result, 'unknown');
});

test('settlement: ticket void leg drops, one remaining leg voids, unknown leg blocks a win', () => {
  const win = { id: 'a', result: 'win' as const, americanPrice: -150 };
  const win2 = { id: 'b', result: 'win' as const, americanPrice: 100 };
  assert.equal(settleTicketOutcome([win, win2]).result, 'win');
  assert.equal(
    settleTicketOutcome([win, win2, { id: 'c', result: 'void' as const, americanPrice: -110 }]).result,
    'win',
  );
  assert.equal(
    settleTicketOutcome([win, win2, { id: 'c', result: 'cancelled' as const, americanPrice: -110 }]).result,
    'win',
  );
  const oneLeft = settleTicketOutcome([win, { id: 'c', result: 'void' as const, americanPrice: -110 }]);
  assert.equal(oneLeft.result, 'void');
  assert.equal(oneLeft.netUnits, 0);
  assert.equal(settleTicketOutcome([win, { id: 'c', result: 'loss' as const, americanPrice: -110 }]).result, 'loss');
  assert.equal(
    settleTicketOutcome([win, { id: 'c', result: 'unknown' as const, americanPrice: -110 }]).result,
    'unknown',
  );
  assert.equal(
    settleTicketOutcome([win, { id: 'c', result: 'pending' as const, americanPrice: -110 }]).result,
    'pending',
  );
});

test('settlement: policy table names every rule, incl. ticket and pitcher assumptions', () => {
  const texts = SETTLEMENT_POLICIES.map((policy) => `${policy.sport ?? '*'} ${policy.market}: ${policy.rule}`);
  assert.ok(texts.some((text) => text.includes('Soccer moneyline') && text.includes('draw is a loss')));
  assert.ok(texts.some((text) => text.includes('spread') && text.includes('exactly 0 is a push')));
  assert.ok(texts.some((text) => text.includes('total') && text.includes('equal is a push')));
  assert.ok(texts.some((text) => text.includes('MLB pitcher')));
  assert.ok(texts.some((text) => text.includes('Formula 1') && text.includes('podium needs 3rd')));
  assert.ok(texts.some((text) => text.includes('ticket') && text.includes('Fewer than 2 live legs')));
  assert.ok(texts.some((text) => text.includes('ticket') && text.includes('books vary')));
  assert.equal(policyFor('Soccer', 'spread'), policyFor(null, 'spread'));
  assert.equal(policyFor('Quidditch', 'moneyline') !== null, true); // generic moneyline row exists
});
