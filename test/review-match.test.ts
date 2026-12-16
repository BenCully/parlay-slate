import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchLeg, sameTeam } from '../review/match.js';
import type { EventResult } from '../review/outcomes/provider.js';

function event(partial: Partial<EventResult> & Pick<EventResult, 'espnEventId' | 'startAt'>): EventResult {
  return {
    oddsKey: 'americanfootball_nfl',
    state: 'post',
    statusName: 'STATUS_FINAL',
    completed: true,
    home: { espnId: '12', name: 'Kansas City Chiefs', score: 27 },
    away: { espnId: '13', name: 'Las Vegas Raiders', score: 20 },
    periods: null,
    ...partial,
  };
}

test('matching uses ESPN ids, aliases, and refuses an ambiguous pair', () => {
  const game = event({ espnEventId: '1', startAt: '2026-12-13T18:00:00Z' });
  const byId = matchLeg(
    {
      team: 'Kansas City Chiefs',
      opponent: 'Las Vegas Raiders',
      teamEspnId: '12',
      opponentEspnId: '13',
      kickoff: '2026-12-13T18:00:00Z',
    },
    [game],
  );
  assert.equal(byId.method, 'espn-id');
  const nextDay = matchLeg(
    {
      team: 'Kansas City Chiefs',
      opponent: 'Las Vegas Raiders',
      teamEspnId: '12',
      opponentEspnId: '13',
      kickoff: '2026-12-14T18:30:00Z',
    },
    [game],
  );
  assert.equal(nextDay.method, 'espn-id');
  const tooFar = matchLeg(
    {
      team: 'Kansas City Chiefs',
      opponent: 'Las Vegas Raiders',
      teamEspnId: '12',
      opponentEspnId: '13',
      kickoff: '2026-12-15T18:00:00Z',
    },
    [game],
  );
  assert.equal(tooFar.method, null);
  const aliasCases: [string, string, EventResult][] = [
    [
      'Montréal Canadiens',
      'Boston Bruins',
      event({
        espnEventId: 'm',
        startAt: '2026-12-13T18:00:00Z',
        oddsKey: 'icehockey_nhl',
        home: { espnId: null, name: 'Montreal Canadiens', score: 5 },
        away: { espnId: null, name: 'Boston Bruins', score: 2 },
      }),
    ],
    [
      'Los Angeles Clippers',
      'Boston Celtics',
      event({
        espnEventId: 'c',
        startAt: '2026-12-13T18:00:00Z',
        oddsKey: 'basketball_nba',
        home: { espnId: null, name: 'LA Clippers', score: 110 },
        away: { espnId: null, name: 'Boston Celtics', score: 100 },
      }),
    ],
    [
      'Los Angeles FC',
      'Seattle Sounders',
      event({
        espnEventId: 's',
        startAt: '2026-12-13T18:00:00Z',
        oddsKey: 'soccer_usa_mls',
        home: { espnId: null, name: 'LAFC', score: 2 },
        away: { espnId: null, name: 'Seattle Sounders FC', score: 1 },
      }),
    ],
    [
      'New York Red Bulls',
      'DC United',
      event({
        espnEventId: 'r',
        startAt: '2026-12-13T18:00:00Z',
        oddsKey: 'soccer_usa_mls',
        home: { espnId: null, name: 'Red Bull New York', score: 1 },
        away: { espnId: null, name: 'D.C. United', score: 1 },
      }),
    ],
  ];
  for (const [team, opponent, row] of aliasCases) {
    const hit = matchLeg({ team, opponent, kickoff: '2026-12-13T18:00:00Z' }, [row]);
    assert.equal(hit.method, 'name-alias', team);
    assert.equal(sameTeam(team, row.home.name) || sameTeam(team, row.away.name), true);
  }
  const late = event({
    espnEventId: 'late',
    startAt: '2026-12-14T04:00:00Z',
    home: { espnId: null, name: 'Montreal Canadiens', score: 1 },
    away: { espnId: null, name: 'Boston Bruins', score: 1 },
  });
  const outsideSixHours = matchLeg(
    { team: 'Montréal Canadiens', opponent: 'Boston Bruins', kickoff: '2026-12-13T18:00:00Z' },
    [late],
  );
  assert.equal(outsideSixHours.method, null);
  const twin = event({ espnEventId: '2', startAt: '2026-12-13T18:05:00Z' });
  const ambiguous = matchLeg(
    { team: 'Kansas City Chiefs', opponent: 'Las Vegas Raiders', kickoff: '2026-12-13T18:00:00Z' },
    [game, twin],
  );
  assert.equal(ambiguous.method, null);
});
