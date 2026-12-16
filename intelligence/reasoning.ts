import type { AnalyzedLegDto, ParlaySummaryDto, ResolvedLegDto } from '../shared/contracts.js';
import { formatAmerican, formatPercent, gradeRank, quoteSlip, type QuoteLeg } from '../shared/parlay-math.js';
import { matchKey } from '../shared/names.js';
import type { LegFacts } from './evidence.js';
import type { Factor, LegJudgement } from './judge.js';
import { paceBulletFor, type PaceBullet } from '../sports/football/pace-copy.js';
import type { PaceMoneylineCall, PaceTotalCall } from '../sports/football/pace.js';

const GRADE_LABEL: Record<AnalyzedLegDto['grade'], string> = {
  take: 'Good pick',
  lean: 'Lean',
  pass: 'Coin flip',
  fade: 'Fade',
  'no-call': 'Unverified',
};

type Bullet = AnalyzedLegDto['bullets'][number];

/** The pace result sits beside the facts, never inside them: it is not a field
 *  on LegFacts and never reaches factsText, so the model is never handed its
 *  own answer. */
export type PaceArgument = PaceTotalCall | PaceMoneylineCall | null;

export function explainLeg(
  leg: ResolvedLegDto,
  facts: LegFacts,
  judgement: LegJudgement,
  pace?: PaceArgument,
): Pick<AnalyzedLegDto, 'grade' | 'gradeLabel' | 'headline' | 'bullets'> {
  const grade = facts.covered ? judgement.grade : 'no-call';
  const gradeLabel = GRADE_LABEL[grade];
  const bullets = bulletsFor(leg, facts, judgement).slice(0, 4);
  // A fifth bullet, labeled Pace, only when a pace result exists. Form and
  // injuries are never dropped to make room.
  const paceBullet: PaceBullet | null = pace ? paceBulletFor(pace) : null;
  return {
    grade,
    gradeLabel,
    headline: headlineFor(leg, facts, grade),
    bullets: paceBullet && paceBullet.text ? [...bullets, paceBullet] : bullets,
  };
}

function headlineFor(leg: ResolvedLegDto, facts: LegFacts, grade: AnalyzedLegDto['grade']) {
  const who = leg.player || leg.team || leg.selectionLabel;
  if (grade === 'no-call') {
    return `Unverified — ${leg.league || leg.sport || 'This sport'} is outside the ESPN evidence used here. The price still counts in the parlay math.`;
  }
  if (grade === 'take' && facts.playerLine) return `Good pick — ${facts.playerLine.replace(/\.$/, '')}.`;
  if (grade === 'take' && facts.margin != null) {
    return `Good pick — ${who} is at a ${signed(facts.margin)} recent margin, and the injury note is ${facts.injury || 'clear'}.`;
  }
  if (grade === 'lean') return `Lean — the recent numbers lean toward ${who}, short of a strong call.`;
  if (grade === 'fade') {
    const opponent =
      facts.opponentMargin != null ? ` The other side's recent margin is ${signed(facts.opponentMargin)}.` : '';
    return `Risky leg — recent form cuts against ${who}.${opponent}`;
  }
  return `Coin flip — recent stats and injuries do not clearly separate either side of ${who}.`;
}

function bulletsFor(leg: ResolvedLegDto, facts: LegFacts, judgement: LegJudgement): Bullet[] {
  const bullets: Bullet[] = [];
  if (facts.playerLine)
    bullets.push({
      tone: tone(judgement.formFactor),
      label: 'Recent form',
      text: facts.playerLine,
    });
  else if (facts.record) {
    const margin = facts.margin == null ? '' : `, ${signed(facts.margin)} average margin`;
    bullets.push({
      tone: tone(judgement.formFactor),
      label: 'Recent form',
      text: `${facts.record}${margin}${facts.rest ? ` on ${facts.rest}` : ''}.`,
    });
  }
  if (facts.opponentScored != null || facts.opponentMargin != null || facts.table || facts.opponentTable) {
    const parts = [
      facts.opponentScored != null ? `Opponent scoring ${facts.opponentScored}` : '',
      facts.opponentMargin != null ? `opponent margin ${signed(facts.opponentMargin)}` : '',
      facts.table ? facts.table : '',
      facts.opponentTable ? `opponent ${facts.opponentTable}` : '',
    ].filter(Boolean);
    bullets.push({
      tone: tone(judgement.matchupFactor),
      label: 'Matchup',
      text: `${parts.join('; ')}.`,
    });
  }
  if (facts.injury)
    bullets.push({
      tone: tone(judgement.availabilityFactor),
      label: 'Availability',
      text: facts.injury,
    });
  const price = oddsBullet(leg);
  if (price) bullets.push(price);
  if (!bullets.length)
    bullets.push({
      tone: 'neutral',
      label: 'Evidence',
      text: facts.covered
        ? 'The brief did not include a recent number.'
        : 'No league evidence is available for this leg.',
    });
  return bullets;
}

function oddsBullet(leg: ResolvedLegDto): Bullet | null {
  const price = leg.effectiveAmericanPrice;
  if (price == null) return null;
  const fair =
    leg.fairWinProb == null
      ? 'the posted price includes the book hold'
      : `${formatPercent(leg.fairWinProb)} fair win chance`;
  const posted = formatAmerican(leg.sharedAmericanPrice ?? price);
  const better =
    leg.bestPrice && leg.bestPrice.american !== price
      ? ` ${leg.bestPrice.book} has ${formatAmerican(leg.bestPrice.american)}.`
      : '';
  const longshot = leg.fairWinProb != null && leg.fairWinProb < 0.4;
  return {
    tone: longshot ? 'negative' : 'positive',
    label: 'Odds value',
    text: `${fair} (${posted} posted).${better}`.trim(),
  };
}

function tone(factor: Factor | null): Bullet['tone'] {
  if (factor === 'helps_pick') return 'positive';
  if (factor === 'hurts_pick') return 'negative';
  return 'neutral';
}

function signed(value: number) {
  const rounded = Math.round(value * 10) / 10;
  return rounded > 0 ? `+${rounded}` : String(rounded);
}

export type Relation = 'correlated_boost' | 'independent' | 'conflicting_legs' | 'unchecked';

export function explainSlip(
  legs: (ResolvedLegDto & { grade?: AnalyzedLegDto['grade'] })[],
  sharedParlayAmerican: number | null,
  relations: Map<string, Relation>,
  graded: boolean,
  paceCost?: string | null,
): ParlaySummaryDto {
  const quote = quoteSlip(legs.map(quoteLeg));
  const groups = sameGameGroups(legs, relations, graded);
  const conflicting = groups.some((group) => group.relation === 'conflicting_legs');
  const longshot = quote.fairCombinedWinProb != null && quote.fairCombinedWinProb < 0.15;
  const grades = legs.map((leg) => leg.grade).filter((grade): grade is AnalyzedLegDto['grade'] => grade != null);
  const strong =
    graded &&
    grades.length === legs.length &&
    grades.every((grade) => grade === 'take' || grade === 'lean') &&
    grades.includes('take');
  const rating: ParlaySummaryDto['overallRating'] = conflicting
    ? 'conflicting'
    : longshot
      ? 'longshot'
      : strong
        ? 'strong'
        : 'mixed';
  const weakest = legs.find((leg) => leg.legId === quote.weakestLegId);
  const headline = summaryHeadline(rating, quote.fairCombinedWinProb, quote.oneInN, weakest, graded, grades);
  return {
    legCount: legs.length,
    activeLegCount: quote.activeLegCount,
    sharedParlayAmerican,
    calculatedAmerican: quote.calculatedAmerican,
    calculatedDecimal: quote.calculatedDecimal,
    rawCombinedImpliedProb: quote.rawCombinedImpliedProb,
    fairCombinedWinProb: quote.fairCombinedWinProb,
    oneInN: quote.oneInN,
    estimatedHoldPct: quote.estimatedHoldPct,
    tenPayout: quote.tenPayout,
    hundredPayout: quote.hundredPayout,
    sameGameGroups: groups,
    overallRating: rating,
    overallHeadline: paceCost ? truncate([headline, paceCost].filter(Boolean).join(' ')) : headline,
    weakestLegId: quote.weakestLegId,
    dropWeakestPreview: quote.dropWeakest
      ? {
          legLabel: quote.dropWeakest.legLabel,
          newFairWinProb: quote.dropWeakest.newFairWinProb,
          newAmericanPrice: quote.dropWeakest.newAmericanPrice,
        }
      : null,
  };
}

function truncate(text: string) {
  return text.length > 400 ? text.slice(0, 400) : text;
}

function quoteLeg(leg: ResolvedLegDto & { grade?: AnalyzedLegDto['grade'] }): QuoteLeg {
  return {
    legId: leg.legId,
    label: leg.selectionLabel,
    american: leg.effectiveAmericanPrice,
    fairWinProb: leg.fairWinProb,
    rawImpliedProb: leg.rawImpliedProb,
    included: leg.status !== 'expired' && leg.effectiveAmericanPrice != null,
    gradeRank: gradeRank(leg.grade),
  };
}

function sameGameGroups(
  legs: ResolvedLegDto[],
  relations: Map<string, Relation>,
  graded: boolean,
): ParlaySummaryDto['sameGameGroups'] {
  const groups = new Map<string, ResolvedLegDto[]>();
  for (const leg of legs) {
    const key = [
      leg.eventId,
      matchKey(leg.awayTeam ?? ''),
      matchKey(leg.homeTeam ?? ''),
      leg.kickoff?.slice(0, 16) ?? '',
    ]
      .filter(Boolean)
      .join('|');
    if (!key) continue;
    const list = groups.get(key) ?? [];
    list.push(leg);
    groups.set(key, list);
  }
  const rows: ParlaySummaryDto['sameGameGroups'] = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const relation = groupRelation(list, relations, graded);
    rows.push({
      matchup: list[0]?.matchup ?? 'Same game',
      legIds: list.map((leg) => leg.legId),
      relation,
      note: relationNote(relation),
    });
  }
  return rows;
}

function groupRelation(list: ResolvedLegDto[], relations: Map<string, Relation>, graded: boolean): Relation {
  if (!graded) return 'unchecked';
  const found: Relation[] = [];
  for (let left = 0; left < list.length; left += 1) {
    for (let right = left + 1; right < list.length; right += 1) {
      const key = pairKey(list[left]!.legId, list[right]!.legId);
      const relation = relations.get(key);
      if (relation) found.push(relation);
    }
  }
  if (found.includes('conflicting_legs')) return 'conflicting_legs';
  if (found.includes('correlated_boost')) return 'correlated_boost';
  if (found.includes('independent')) return 'independent';
  return 'unchecked';
}

export function pairKey(left: string, right: string) {
  return [left, right].sort().join('|');
}

function relationNote(relation: Relation) {
  if (relation === 'conflicting_legs')
    return 'These legs work against each other. The independent hit chance overstates the ticket.';
  if (relation === 'correlated_boost')
    return 'These legs can hit together. The independent hit chance is only a baseline.';
  if (relation === 'independent') return 'These same-game legs do not clearly help or hurt each other.';
  return 'Same game. Correlation is checked when you analyze.';
}

function summaryHeadline(
  rating: ParlaySummaryDto['overallRating'],
  fair: number | null,
  oneInN: number | null,
  weakest: (ResolvedLegDto & { grade?: AnalyzedLegDto['grade'] }) | undefined,
  graded: boolean,
  grades: AnalyzedLegDto['grade'][],
) {
  const chance =
    fair == null
      ? 'The link did not include a readable line.'
      : `${formatPercent(fair)} fair chance${oneInN == null ? '' : ` (~1 in ${oneInN})`}.`;
  if (!graded) return chance;
  if (rating === 'conflicting') return `Conflicting legs — ${chance}.`;
  if (rating === 'longshot') return `Longshot ticket — ${chance}.`;
  if (rating === 'strong') {
    const takes = grades.filter((grade) => grade === 'take').length;
    return `Solid parlay — ${takes} of ${grades.length} legs grade out well. ${chance}.`;
  }
  if (weakest?.grade === 'fade') return `Mixed bag — ${weakest.selectionLabel} is the weak leg. ${chance}.`;
  return `Mixed bag — ${chance}.`;
}
