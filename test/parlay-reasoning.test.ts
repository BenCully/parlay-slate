import assert from 'node:assert/strict';
import test from 'node:test';
import type { LegFacts } from '../intelligence/evidence.js';
import type { LegJudgement } from '../intelligence/judge.js';
import { explainLeg, explainSlip } from '../intelligence/reasoning.js';
import type { ResolvedLegDto } from '../shared/contracts.js';

const base: ResolvedLegDto = {
  legId: 'leg_reason01',
  selectionRef: null,
  sport: 'Basketball',
  league: 'NBA',
  oddsKey: 'basketball_nba',
  eventId: 'game',
  matchup: 'Washington Wizards @ Boston Celtics',
  homeTeam: 'Boston Celtics',
  awayTeam: 'Washington Wizards',
  kickoff: '2026-12-08T00:00:00.000Z',
  kickoffLabel: 'Mon Dec 7, 7:00 PM',
  market: 'prop',
  statKey: 'player_points',
  selectionLabel: 'Jayson Tatum Over 26.5 Points',
  team: 'Boston Celtics',
  player: 'Jayson Tatum',
  side: 'Over',
  point: 26.5,
  sharedAmericanPrice: -110,
  liveAmericanPrice: -110,
  effectiveAmericanPrice: -110,
  effectiveBook: 'FanDuel',
  bestPrice: { american: -106, book: 'FanDuel' },
  rawImpliedProb: 0.524,
  fairWinProb: 0.5,
  probMethod: 'devig-2way',
  status: 'resolved',
  note: null,
};

const facts: LegFacts = {
  covered: true,
  record: null,
  margin: null,
  scored: null,
  allowed: null,
  rest: null,
  injury: 'Jaylen Brown listed Questionable (ankle).',
  opponentRecord: null,
  opponentMargin: null,
  opponentScored: 121.4,
  opponentAllowed: null,
  table: null,
  opponentTable: null,
  playerLine: 'Cleared 26.5 in 4 of the last 5 games (average 29.2).',
  brief: 'Last 5: 31, 28, 24, 30, 33.',
};

const judgement: LegJudgement = {
  grade: 'take',
  verdict: 'supported',
  confidence: 0.84,
  probabilities: { supported: 0.84, contradicted: 0.08, unsupported: 0.08 },
  evidenceStrength: 'strong',
  formFactor: 'helps_pick',
  matchupFactor: 'helps_pick',
  availabilityFactor: 'neutral',
  inputTokens: 10,
  outputTokens: 4,
  problem: null,
};

test('a take headline uses the recent log and keeps the model terms in the bullets', () => {
  const card = explainLeg(base, facts, judgement);
  assert.match(card.headline, /^Good pick —/);
  assert.equal(card.headline.includes('0.84'), false);
  assert.equal(
    card.bullets.some((bullet) => bullet.tone === 'positive' && bullet.text.includes('4 of the last 5')),
    true,
  );
  assert.equal(
    card.bullets.some((bullet) => bullet.label === 'Availability'),
    true,
  );
  const lean = explainLeg(base, facts, { ...judgement, grade: 'lean' });
  assert.match(lean.headline, /^Lean —/);
  const pass = explainLeg(base, facts, { ...judgement, grade: 'pass' });
  assert.match(pass.headline, /Coin flip/);
  const unverified = explainLeg(
    { ...base, league: 'Table tennis', oddsKey: null, sport: null },
    { ...facts, covered: false },
    { ...judgement, grade: 'no-call' },
  );
  assert.match(unverified.headline, /Unverified/);
});

test('a graded mixed-bag headline ends with one period', () => {
  const passLeg: ResolvedLegDto = {
    ...base,
    legId: 'leg_reason03',
    eventId: 'other',
    player: null,
    market: 'moneyline',
    selectionLabel: 'Chicago Bulls ML',
    team: 'Chicago Bulls',
    fairWinProb: 0.3,
    effectiveAmericanPrice: 195,
    rawImpliedProb: 0.34,
    probMethod: 'raw-onesided',
  };
  const mixed = explainSlip(
    [
      { ...base, grade: 'take' },
      { ...passLeg, grade: 'pass' },
    ],
    null,
    new Map(),
    true,
  );
  assert.equal(mixed.overallRating, 'mixed');
  assert.match(mixed.overallHeadline, /^Mixed bag — .*fair chance.*\.$/);
  assert.equal(mixed.overallHeadline.includes('..'), false);
});

test('a longshot underdog and a same-game conflict change the slip rating', () => {
  const dog: ResolvedLegDto = {
    ...base,
    legId: 'leg_reason02',
    eventId: 'other',
    player: null,
    market: 'moneyline',
    selectionLabel: 'Chicago Bulls ML',
    team: 'Chicago Bulls',
    fairWinProb: 0.2,
    effectiveAmericanPrice: 195,
    rawImpliedProb: 0.34,
    probMethod: 'raw-onesided',
  };
  const preview = explainSlip([base, dog], null, new Map(), false);
  assert.equal(preview.overallRating, 'longshot');
  const graded = explainSlip(
    [
      { ...base, grade: 'take' },
      { ...dog, grade: 'fade', eventId: base.eventId, matchup: base.matchup },
    ],
    null,
    new Map([['leg_reason01|leg_reason02', 'conflicting_legs']]),
    true,
  );
  assert.equal(graded.overallRating, 'conflicting');
  assert.match(graded.overallHeadline, /Conflicting legs/);
  assert.equal(graded.sameGameGroups[0]?.relation, 'conflicting_legs');
});
