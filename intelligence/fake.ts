// Deterministic slips for the offline API and browser tests. No book and no model call.
import type { ParlayAnalysisDto, ParlaySlipDto, ResolvedLegDto } from '../shared/contracts.js';
import type { LegFacts } from './evidence.js';
import type { LegJudgement } from './judge.js';
import { explainLeg, explainSlip, pairKey } from './reasoning.js';
import { finishLeg, type DraftLeg } from './resolvers/shape.js';
import { newSlipId } from './store.js';
import { targetFromPaste } from './url-guard.js';

const CHIEFS: DraftLeg = {
  selectionRef: '891421064219984292',
  sport: 'Football',
  league: 'NFL',
  oddsKey: 'americanfootball_nfl',
  eventId: 'nfl-kc-lv',
  matchup: 'Las Vegas Raiders @ Kansas City Chiefs',
  homeTeam: 'Kansas City Chiefs',
  awayTeam: 'Las Vegas Raiders',
  kickoff: '2026-12-07T21:25:00.000Z',
  market: 'spread',
  statKey: null,
  selectionLabel: 'Kansas City Chiefs -3.5',
  team: 'Kansas City Chiefs',
  player: null,
  side: 'Kansas City Chiefs',
  point: -3.5,
  sharedAmericanPrice: -110,
  liveAmericanPrice: -110,
  sides: [
    { label: 'Kansas City Chiefs -3.5', american: -110 },
    { label: 'Las Vegas Raiders +3.5', american: -110 },
  ],
  status: 'resolved',
  note: null,
  book: 'Hard Rock Bet',
};

const BULLS: DraftLeg = {
  selectionRef: '8524803380690944416',
  sport: 'Basketball',
  league: 'NBA',
  oddsKey: 'basketball_nba',
  eventId: 'nba-chi-mil',
  matchup: 'Chicago Bulls @ Milwaukee Bucks',
  homeTeam: 'Milwaukee Bucks',
  awayTeam: 'Chicago Bulls',
  kickoff: '2026-12-09T00:30:00.000Z',
  market: 'moneyline',
  statKey: null,
  selectionLabel: 'Chicago Bulls ML',
  team: 'Chicago Bulls',
  player: null,
  side: 'Chicago Bulls',
  point: null,
  sharedAmericanPrice: 195,
  liveAmericanPrice: 195,
  sides: [{ label: 'Chicago Bulls', american: 195 }],
  status: 'resolved',
  note: null,
  book: 'Hard Rock Bet',
};

const TATUM: DraftLeg = {
  selectionRef: '2171092886297379214',
  sport: 'Basketball',
  league: 'NBA',
  oddsKey: 'basketball_nba',
  eventId: 'nba-bos-wsh',
  matchup: 'Washington Wizards @ Boston Celtics',
  homeTeam: 'Boston Celtics',
  awayTeam: 'Washington Wizards',
  kickoff: '2026-12-08T00:00:00.000Z',
  market: 'prop',
  statKey: 'player_points',
  selectionLabel: 'Jayson Tatum Over 26.5 Points',
  team: 'Boston Celtics',
  player: 'Jayson Tatum',
  side: 'Over',
  point: 26.5,
  sharedAmericanPrice: -115,
  liveAmericanPrice: -115,
  sides: [
    { label: 'Over 26.5', american: -115 },
    { label: 'Under 26.5', american: -105 },
  ],
  status: 'resolved',
  note: null,
  book: 'Hard Rock Bet',
};

const TOTAL: DraftLeg = {
  selectionRef: '1721086519627874728',
  sport: 'Football',
  league: 'NFL',
  oddsKey: 'americanfootball_nfl',
  eventId: 'nfl-buf-kc',
  matchup: 'Buffalo Bills @ Kansas City Chiefs',
  homeTeam: 'Kansas City Chiefs',
  awayTeam: 'Buffalo Bills',
  kickoff: '2026-12-14T21:20:00.000Z',
  market: 'total',
  statKey: null,
  selectionLabel: 'Over 46.5',
  team: null,
  player: null,
  side: 'Over',
  point: 46.5,
  sharedAmericanPrice: -110,
  liveAmericanPrice: -110,
  sides: [
    { label: 'Over 46.5', american: -110 },
    { label: 'Under 46.5', american: -110 },
  ],
  status: 'resolved',
  note: null,
  book: 'Hard Rock Bet',
};

export function fakeSlip(text: string, bookLabel: string, book: ParlaySlipDto['book']): ParlaySlipDto {
  const legs = [CHIEFS, BULLS, TATUM, TOTAL].map((leg) => finishLeg({ ...leg, book: bookLabel }));
  const now = '2026-12-01T23:00:00.000Z';
  return {
    slipId: newSlipId(),
    book,
    bookLabel,
    sourceUrl: text.startsWith('hardrock:') ? null : text.slice(0, 2000),
    createdAt: now,
    updatedAt: now,
    sharedParlayAmerican: 1140,
    legs,
    summary: explainSlip(legs, 1140, new Map(), false),
    notice: null,
  };
}

export function fakeResolve(text: string): ParlaySlipDto {
  const target = targetFromPaste(text);
  return fakeSlip(target.href, bookName(target.book), target.book);
}

function bookName(book: ParlaySlipDto['book']) {
  if (book === 'draftkings') return 'DraftKings';
  if (book === 'betmgm') return 'BetMGM';
  if (book === 'fanduel') return 'FanDuel';
  if (book === 'hardrock') return 'Hard Rock Bet';
  return 'Manual';
}

export async function fakeAnalyze(slip: ParlaySlipDto, model: 'jev' | 'tail-jev'): Promise<ParlayAnalysisDto> {
  const relations = new Map<string, 'correlated_boost' | 'independent' | 'conflicting_legs' | 'unchecked'>();
  const legs = slip.legs.map((leg) => {
    const facts = factsFor(leg);
    const judgement = judgementFor(leg);
    const explained = explainLeg(leg, facts, judgement);
    return {
      ...leg,
      ...explained,
      verdict: judgement.verdict,
      confidence: judgement.confidence,
      probabilities: judgement.probabilities,
      evidenceStrength: judgement.evidenceStrength,
      rawEvidenceBrief: facts.brief,
    };
  });
  if (legs.length >= 2) relations.set(pairKey(legs[0]!.legId, legs[1]!.legId), 'independent');
  return {
    slipId: slip.slipId,
    model,
    modelLabel: model === 'tail-jev' ? 'Tail-Jev' : 'Jev',
    analyzedAt: '2026-12-01T23:05:00.000Z',
    legs,
    summary: explainSlip(legs, slip.sharedParlayAmerican, relations, true),
    inputTokens: 120,
    outputTokens: 40,
    notice: null,
  };
}

function factsFor(leg: ResolvedLegDto): LegFacts {
  if (leg.player) {
    return covered({
      playerLine: 'Jayson Tatum cleared 26.5 points in 4 of his last 5 games (average 29.2).',
      brief: 'Last 5 games, oldest first: 31, 28, 24, 30, 33 points (average 29.2, 4 of 5 over 26.5).',
    });
  }
  if (/bulls/i.test(leg.selectionLabel)) {
    return covered({
      record: '1-4 in the last 5',
      margin: -7.8,
      opponentMargin: 9.4,
      opponentRecord: '4-1 in the last 5',
      injury: 'no significant injuries listed',
      brief: 'Bulls 1-4 in the last 5. Milwaukee margin +9.4.',
    });
  }
  if (/chiefs/i.test(leg.team ?? leg.selectionLabel)) {
    return covered({
      record: '9-2',
      margin: 8.4,
      opponentScored: 16.8,
      injury: 'no significant injuries listed',
      rest: 'a normal week',
      brief: 'Chiefs 9-2, +8.4 margin. Raiders scored 16.8 over the last 5.',
    });
  }
  return covered({ record: 'even recent form', margin: 0, brief: 'Recent form is level.' });
}

function covered(partial: Partial<LegFacts>): LegFacts {
  return {
    covered: true,
    record: null,
    margin: null,
    scored: null,
    allowed: null,
    rest: null,
    injury: null,
    opponentRecord: null,
    opponentMargin: null,
    opponentScored: null,
    opponentAllowed: null,
    table: null,
    opponentTable: null,
    playerLine: null,
    brief: null,
    ...partial,
  };
}

function judgementFor(leg: ResolvedLegDto): LegJudgement {
  if (/bulls/i.test(leg.selectionLabel)) return verdict('contradicted', 0.86, 'fade', 'hurts_pick');
  if (leg.player || /chiefs/i.test(leg.selectionLabel)) return verdict('supported', 0.91, 'take', 'helps_pick');
  if (leg.market === 'total') return verdict('supported', 0.7, 'lean', 'neutral');
  return verdict('unsupported', 0.55, 'pass', 'neutral');
}

function verdict(name: 'supported' | 'contradicted' | 'unsupported', confidence: number, grade: LegJudgement['grade'], factor: LegJudgement['formFactor']): LegJudgement {
  const probabilities = { supported: 0.2, contradicted: 0.2, unsupported: 0.6, [name]: confidence };
  return {
    grade,
    verdict: name,
    confidence,
    probabilities,
    evidenceStrength: grade === 'take' ? 'strong' : 'moderate',
    formFactor: factor,
    matchupFactor: factor,
    availabilityFactor: 'neutral',
    inputTokens: 30,
    outputTokens: 10,
    problem: null,
  };
}


