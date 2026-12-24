import type { AnalyzedLegDto, ResolvedLegDto } from '../../../../shared/contracts.js';
import { formatPercent, type SlipQuote } from '../../../../shared/parlay-math.js';
import type { BadgeTone } from '../../components/Badge';

export type Leg = ResolvedLegDto | AnalyzedLegDto;

// Unsaved leg edits by slip id, so leaving and returning to a slip in this tab
// restores them. Cleared when analysis saves them, when the slip is deleted, and
// when the same link is loaded afresh.
export const editDrafts = new Map<string, { legs: Leg[]; checked: Record<string, boolean> }>();

// Unsaved paste-box text by route slip id ('' on the bare paste route), for the
// same reason: leaving and returning in this tab must not eat a typed link.
export const pasteDrafts = new Map<string, string>();

export const TONE: Record<string, BadgeTone> = {
  take: 'take',
  lean: 'lean',
  pass: 'pass',
  fade: 'call',
  'no-call': 'call',
};
export const MARKETS = ['moneyline', 'spread', 'total', 'prop', 'other'] as const;

export function slipNotFound(error: unknown) {
  return (
    typeof error === 'object' &&
    error != null &&
    'code' in error &&
    (error as { code?: string }).code === 'SLIP_NOT_FOUND'
  );
}

export function isAnalyzed(leg: Leg): leg is AnalyzedLegDto {
  return 'headline' in leg;
}

export function priced(leg: Leg) {
  return leg.status === 'resolved' && leg.effectiveAmericanPrice != null;
}

const ANALYSIS_FIELDS = [
  'grade',
  'gradeLabel',
  'headline',
  'bullets',
  'verdict',
  'confidence',
  'probabilities',
  'evidenceStrength',
  'rawEvidenceBrief',
] as const;

/** A changed slip no longer carries the saved model analysis on its legs. */
export function clearAnalysisFields(leg: Leg): ResolvedLegDto {
  if (!isAnalyzed(leg)) return leg;
  const out: Record<string, unknown> = { ...leg };
  for (const key of ANALYSIS_FIELDS) delete out[key];
  return out as unknown as ResolvedLegDto;
}

/** Short names for the fields `ready()` still lacks, in `ready()` order. */
export function missingLegFields(leg: Leg) {
  const missing: string[] = [];
  if (leg.effectiveAmericanPrice == null) missing.push('price');
  if (leg.market === 'other') missing.push('market');
  if (!leg.selectionLabel) missing.push('selection');
  if (!leg.league) missing.push('league');
  return missing;
}

export function ready(leg: Leg) {
  return leg.status !== 'needs-edit' && missingLegFields(leg).length === 0;
}

export async function readClipboard() {
  if (!navigator.clipboard?.readText) throw new Error('clipboard unavailable');
  return navigator.clipboard.readText();
}

export function previewHeadline(quote: SlipQuote) {
  if (quote.fairCombinedWinProb == null) return 'The link did not include a readable line.';
  if (quote.oneInN == null) return 'The link did not include a readable line.';
  return `${formatPercent(quote.fairCombinedWinProb)} fair chance (~1 in ${quote.oneInN} to hit)`;
}

export type PreviewSameGameGroup = { matchup: string; note: string };

/** Same-game grouping over the current priced legs, used before or after edits. */
export function previewSameGameGroups(legs: Leg[]): PreviewSameGameGroup[] {
  const groups = new Map<string, Leg[]>();
  for (const leg of legs) {
    const key = [leg.eventId, leg.matchup, leg.kickoff?.slice(0, 16) ?? ''].filter(Boolean).join('|');
    if (!key) continue;
    const list = groups.get(key) ?? [];
    list.push(leg);
    groups.set(key, list);
  }
  const rows: PreviewSameGameGroup[] = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    rows.push({
      matchup: list[0]?.matchup ?? 'Same game',
      note: 'Same game. Correlation is checked when you analyze.',
    });
  }
  return rows;
}

function composed(leg: Leg) {
  if (leg.player && leg.side)
    return `${leg.player} ${leg.side}${leg.point == null ? '' : ` ${leg.point}`}`.replace(/\s+/g, ' ').trim();
  if (leg.market === 'total' && leg.side) return `${leg.side}${leg.point == null ? '' : ` ${leg.point}`}`.trim();
  if (leg.market === 'spread' && leg.side && leg.point != null)
    return `${leg.side} ${leg.point > 0 ? '+' : ''}${leg.point}`;
  if (leg.side) return leg.side;
  return leg.selectionLabel;
}

export function applyLeg(leg: Leg, partial: Partial<Leg>, relabel: boolean): Leg {
  const next = { ...leg, ...partial };
  if (next.awayTeam && next.homeTeam) next.matchup = `${next.awayTeam} @ ${next.homeTeam}`;
  // A side that names one of the clubs is that club: the heading and the Jev
  // claim follow the team, not the side.
  if (next.side && (next.market === 'moneyline' || next.market === 'spread')) {
    const side = next.side.trim().toLowerCase();
    if (next.homeTeam && side === next.homeTeam.trim().toLowerCase()) next.team = next.homeTeam;
    else if (next.awayTeam && side === next.awayTeam.trim().toLowerCase()) next.team = next.awayTeam;
  }
  if (relabel) next.selectionLabel = composed(next);
  next.status = ready({ ...next, status: 'resolved' }) ? 'resolved' : 'needs-edit';
  return next;
}

export function pricePatch(raw: string): Partial<Leg> {
  const price = Number(raw);
  if (!raw.trim() || !Number.isFinite(price) || price === 0) {
    return {
      effectiveAmericanPrice: null,
      liveAmericanPrice: null,
      rawImpliedProb: null,
      fairWinProb: null,
      probMethod: 'unknown',
    };
  }
  // The browser does not hold the market's other posted prices, so an edited leg
  // keeps the raw, vig-included probability; the server devigs both sides on save.
  const probability = price < 0 ? -price / (-price + 100) : 100 / (price + 100);
  return {
    effectiveAmericanPrice: price,
    liveAmericanPrice: price,
    rawImpliedProb: probability,
    fairWinProb: null,
    probMethod: 'raw-onesided',
  };
}

export function blankLeg(index: number): ResolvedLegDto {
  return {
    legId: `leg_local_${index}_${Date.now()}`,
    selectionRef: null,
    sport: null,
    league: null,
    oddsKey: null,
    eventId: null,
    matchup: 'Unknown matchup',
    homeTeam: null,
    awayTeam: null,
    kickoff: null,
    kickoffLabel: null,
    market: 'other',
    statKey: null,
    selectionLabel: 'New leg',
    team: null,
    player: null,
    side: null,
    point: null,
    sharedAmericanPrice: null,
    liveAmericanPrice: null,
    effectiveAmericanPrice: null,
    effectiveBook: null,
    bestPrice: null,
    rawImpliedProb: null,
    fairWinProb: null,
    probMethod: 'unknown',
    status: 'needs-edit',
    note: 'Add the selection and the American price.',
  };
}
