// Deterministic slips for the offline API and browser tests. No book and no model call.
// Legs come from the captured share fixtures, through the same readers the live resolvers use.
import { readFileSync } from 'node:fs';
import type { ParlayAnalysisDto, ParlaySlipDto, ResolvedLegDto } from '../shared/contracts.js';
import { picksFromDraftKings } from '../odds/draftkings.js';
import { hardRockSelectionIds, readHardRockSelections } from '../odds/hardrock.js';
import type { BetMgmFixture } from '../odds/betmgm.js';
import type { LegFacts } from './evidence.js';
import type { LegJudgement } from './judge.js';
import { explainLeg, explainSlip, pairKey } from './reasoning.js';
import { legsFromBetMgm } from './resolvers/betmgm.js';
import { legsFromDraftKings } from './resolvers/draftkings.js';
import { legsFromFanDuelMarkets, mergeFanDuel } from './resolvers/fanduel.js';
import { legsFromHardRock } from './resolvers/hardrock.js';
import { finishLeg, type DraftLeg } from './resolvers/shape.js';
import { newSlipId } from './store.js';
import { targetFromPaste } from './url-guard.js';

function fixture(name: string) {
  return JSON.parse(readFileSync(new URL(`../test/fixtures/shares/${name}`, import.meta.url), 'utf8')) as Record<
    string,
    unknown
  >;
}

function slipFrom(
  book: ParlaySlipDto['book'],
  href: string,
  drafts: DraftLeg[],
  notice: string | null,
  parlay: number | null,
): ParlaySlipDto {
  const legs = drafts.map((leg) => finishLeg(leg));
  return {
    slipId: newSlipId(),
    book,
    bookLabel: bookName(book),
    sourceUrl: href.startsWith('hardrock:') ? null : href.slice(0, 2000),
    createdAt: '2026-12-01T23:00:00.000Z',
    updatedAt: '2026-12-01T23:00:00.000Z',
    sharedParlayAmerican: parlay,
    legs,
    summary: explainSlip(legs, parlay, new Map(), false),
    notice,
  };
}

export function fakeResolve(text: string): ParlaySlipDto {
  const target = targetFromPaste(text);
  if (target.book === 'hardrock') {
    const saved = fixture('hardrock-graphql.json');
    // The ids come from the pasted link, as the DraftKings fake does.
    const ids = hardRockSelectionIds(target.deepLink ?? target.href);
    const selections = readHardRockSelections(
      saved.graphql,
      saved.ladder as { rootIndex: number; moneyline: string }[],
    );
    return slipFrom('hardrock', target.href, legsFromHardRock(ids, selections), null, null);
  }
  if (target.book === 'draftkings') {
    const outcomes = new URL(target.href).searchParams.get('outcomes');
    if (!outcomes)
      return slipFrom('draftkings', target.href, [], 'The DraftKings link was seen and the slip was not read.', null);
    const saved = fixture('draftkings-outcomes.json');
    const picks = picksFromDraftKings(saved.sportscontent as never, outcomes.split(','), 'NBA');
    return slipFrom(
      'draftkings',
      target.href,
      legsFromDraftKings({ legs: picks.map((pick) => ({ ...pick, player: null })) }),
      null,
      null,
    );
  }
  if (target.book === 'fanduel') {
    const saved = fixture('fanduel-prices.json');
    const markets = mergeFanDuel(saved.prices, saved.facet);
    const pairs = markets.flatMap((market) =>
      market.runners.slice(0, 1).map((runner) => ({ marketId: market.marketId, selectionId: runner.selectionId })),
    );
    return slipFrom('fanduel', target.href, legsFromFanDuelMarkets(pairs, markets), null, null);
  }
  if (target.book === 'betmgm') {
    const saved = fixture('betmgm-fixture-view.json');
    const fixtureUrl = String(saved.url);
    const triplets = [{ fixtureId: '20132093', marketId: '1583664361', optionId: '2364869887' }];
    return slipFrom('betmgm', fixtureUrl, legsFromBetMgm(triplets, [saved.fixture as BetMgmFixture]), null, null);
  }
  return slipFrom(target.book, target.href, [], 'That link did not include a readable line.', null);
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
  for (let left = 0; left < legs.length; left += 1) {
    for (let right = left + 1; right < legs.length; right += 1) {
      relations.set(pairKey(legs[left]!.legId, legs[right]!.legId), fakePair(legs[left]!, legs[right]!));
    }
  }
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

function verdict(
  name: 'supported' | 'contradicted' | 'unsupported',
  confidence: number,
  grade: LegJudgement['grade'],
  factor: LegJudgement['formFactor'],
): LegJudgement {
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

/** Opposite totals in one game conflict; everything else is independent. */
function fakePair(a: ResolvedLegDto, b: ResolvedLegDto): 'conflicting_legs' | 'independent' {
  const side = (leg: ResolvedLegDto) => (leg.side ?? leg.selectionLabel).toLowerCase();
  if (a.eventId && a.eventId === b.eventId && a.market === 'total' && b.market === 'total') {
    if (side(a).includes('over') && side(b).includes('under')) return 'conflicting_legs';
    if (side(a).includes('under') && side(b).includes('over')) return 'conflicting_legs';
  }
  return 'independent';
}
