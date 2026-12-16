import { requireRunKeys } from '../decisions/judge.js';
import { scrubText } from '../scripts/scrub.js';
import type {
  AnalyzeSlipRequest,
  AnalyzedLegDto,
  ParlayAnalysisDto,
  ParlaySlipDto,
  ResolvedLegDto,
} from '../shared/contracts.js';
import { fairFromSides, toDecimal } from '../shared/parlay-math.js';
import { aliasTarget, matchKey } from '../shared/names.js';
import { BOOK_LABEL, type SlipBook } from '../shared/share-link.js';
import { kickoffLabel } from '../shared/time.js';
import { teamAbbr } from '../espn/evidence.js';
import { loadNflPaceTable, nflScoreboardGame } from '../espn/nfl-quarters.js';
import { loadSavedEvents, savedQuotesFor } from './crossbook.js';
import { claimFor, evidenceForLeg, type LegFacts } from './evidence.js';
import { clientFor, judgeLeg, judgePair, type JudgeClient, type LegJudgement } from './judge.js';
import { identifyLeague } from './leagues.js';
import { explainLeg, explainSlip, pairKey, type Relation } from './reasoning.js';
import { resolveBook, type ResolverDeps } from './resolvers/index.js';
import { finishLeg } from './resolvers/shape.js';
import { newLegId, newSlipId } from './store.js';
import { targetFromPaste } from './url-guard.js';
import {
  paceMoneylineCall,
  paceTotalCall,
  seasonYearOf,
  slipPaceCost,
  type PaceMoneylineCall,
  type PaceTotalCall,
  type SlipCostLeg,
} from '../sports/football/pace.js';
import { paceSlipCostSentence } from '../sports/football/pace-copy.js';

export class SlipInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SlipInputError';
  }
}

/** The pace result for one pasted leg, null when pace has nothing to say. */
export type PaceNote = PaceTotalCall | PaceMoneylineCall;

/**
 * Loads the NFL pace note beside the evidence call. The fake engine and the
 * unit tests pass a null loader, so they never call ESPN.
 */
export type PaceNoteLoader = (leg: ResolvedLegDto) => Promise<PaceNote | null>;

/** Folded name plus the alias table, the same key the book merge uses. */
function paceNameKey(name: string) {
  return aliasTarget(name) ?? matchKey(name);
}

/** Home or away only when the selection matches that side. Anything else stays
 *  unset so the note is not written for the other team. */
export function moneylinePaceSide(
  leg: Pick<ResolvedLegDto, 'team' | 'side' | 'homeTeam' | 'awayTeam'>,
): 'home' | 'away' | null {
  const selection = (leg.team ?? leg.side)?.trim();
  if (!selection) return null;
  const key = paceNameKey(selection);
  if (leg.homeTeam && key === paceNameKey(leg.homeTeam)) return 'home';
  if (leg.awayTeam && key === paceNameKey(leg.awayTeam)) return 'away';
  return null;
}

/** One scoreboard read per leg, day-cached by the ESPN page cache. A failure
 *  leaves the leg alone: pace is an annotation, never a reason to fail the slip. */
const realPaceLoader: PaceNoteLoader = async (leg) => {
  try {
    if (leg.market !== 'moneyline' && leg.market !== 'total') return null;
    if (leg.kickoff == null || leg.effectiveAmericanPrice == null) return null;
    // Only the board that sets the hook carries pace; NCAA leaves it unset.
    const league = identifyLeague({ sport: leg.sport, league: leg.league, oddsKey: leg.oddsKey });
    if (!league?.source.pace) return null;
    const homeAbbr = leg.homeTeam ? await teamAbbr(leg.homeTeam) : null;
    const awayAbbr = leg.awayTeam ? await teamAbbr(leg.awayTeam) : null;
    if (!homeAbbr || !awayAbbr) return null;
    const seasonYear = seasonYearOf(leg.kickoff);
    if (seasonYear == null) return null;
    const table = await loadNflPaceTable(seasonYear);
    if (!table) return null;
    const game = await nflScoreboardGame(homeAbbr, awayAbbr, leg.kickoff);
    const playoff = game?.seasonType === 3;
    // Only a scoreboard that says the game is in progress may condition the
    // forecast: a pregame or finished game keeps the pregame band with no note.
    const applyState = game?.inProgress === true;
    if (leg.market === 'total') {
      const side = /under/i.test(leg.side ?? '') ? 'Under' : /over/i.test(leg.side ?? '') ? 'Over' : null;
      if (!side || leg.point == null) return null;
      const own = leg.effectiveAmericanPrice;
      const other = otherPriceOf(leg);
      return paceTotalCall(table, {
        homeAbbr,
        awayAbbr,
        kickoff: leg.kickoff,
        line: leg.point,
        side,
        overPrice: side === 'Over' ? own : other,
        underPrice: side === 'Over' ? other : own,
        state: game?.state ?? null,
        applyState,
        playoff,
      });
    }
    const side = moneylinePaceSide(leg);
    if (!side) return null;
    return paceMoneylineCall(table, {
      homeAbbr,
      awayAbbr,
      kickoff: leg.kickoff,
      side,
      american: leg.effectiveAmericanPrice,
      otherAmerican: otherPriceOf(leg),
      playoff,
    });
  } catch {
    return null;
  }
};

function otherPriceOf(leg: ResolvedLegDto): number | null {
  const other = (leg.sides ?? []).find(
    (side) => side.label !== leg.selectionLabel && Number.isFinite(side.american) && side.american !== 0,
  );
  return other?.american ?? null;
}

export async function resolveText(
  text: string,
  options: { oddsDir?: string; deps?: ResolverDeps } = {},
): Promise<ParlaySlipDto> {
  const target = targetFromPaste(text);
  const draft = await resolveBook(target.book, target.href, target.deepLink, options.deps);
  const events = options.oddsDir ? await loadSavedEvents(options.oddsDir) : [];
  const legs = draft.legs.slice(0, 20).map((leg) => finishLeg(leg, savedQuotesFor(leg, events)));
  const now = new Date().toISOString();
  return {
    slipId: newSlipId(),
    book: draft.book,
    bookLabel: BOOK_LABEL[draft.book],
    sourceUrl: target.href.startsWith('hardrock:') ? null : target.href,
    createdAt: now,
    updatedAt: now,
    sharedParlayAmerican: draft.sharedParlayAmerican,
    legs,
    summary: explainSlip(legs, draft.sharedParlayAmerican, new Map(), false),
    notice: draft.notice,
  };
}

export function applyEdits(legs: ResolvedLegDto[], edits: AnalyzeSlipRequest['legs']): ResolvedLegDto[] {
  if (!edits) return legs;
  return edits.slice(0, 20).map((edit, index) => {
    const current = edit.legId ? legs.find((leg) => leg.legId === edit.legId) : legs[index];
    const base = current ?? blankLeg();
    const price = edit.americanPrice === undefined ? base.effectiveAmericanPrice : edit.americanPrice;
    const repriced = price !== base.effectiveAmericanPrice ? reprice(base, price) : base;
    const league = identifyLeague({
      sport: edit.sport === undefined ? repriced.sport : edit.sport,
      league: edit.league === undefined ? repriced.league : edit.league,
      oddsKey: repriced.oddsKey,
    });
    const kickoff = edit.kickoff === undefined ? repriced.kickoff : edit.kickoff;
    const next: ResolvedLegDto = {
      ...repriced,
      selectionLabel: edit.selectionLabel ?? repriced.selectionLabel,
      team: edit.team === undefined ? repriced.team : edit.team,
      player: edit.player === undefined ? repriced.player : edit.player,
      homeTeam: edit.homeTeam === undefined ? repriced.homeTeam : edit.homeTeam,
      awayTeam: edit.awayTeam === undefined ? repriced.awayTeam : edit.awayTeam,
      matchup:
        edit.matchup ??
        matchupOf(
          edit.awayTeam === undefined ? repriced.awayTeam : edit.awayTeam,
          edit.homeTeam === undefined ? repriced.homeTeam : edit.homeTeam,
          repriced.matchup,
        ),
      market: edit.market ?? repriced.market,
      side: edit.side === undefined ? repriced.side : edit.side,
      point: edit.point === undefined ? repriced.point : edit.point,
      sport: league?.sport ?? (edit.sport === undefined ? repriced.sport : edit.sport),
      league: league?.league ?? (edit.league === undefined ? repriced.league : edit.league),
      oddsKey: league?.oddsKey ?? repriced.oddsKey,
      statKey: edit.statKey === undefined ? repriced.statKey : edit.statKey,
      kickoff,
      kickoffLabel: kickoff ? kickoffLabel(kickoff) || null : null,
      status: price == null ? 'needs-edit' : 'resolved',
    };
    return next;
  });
}

function matchupOf(away: string | null, home: string | null, fallback: string) {
  if (away && home) return `${away} @ ${home}`;
  return fallback;
}

function blankLeg(): ResolvedLegDto {
  return finishLeg({
    selectionRef: null,
    sport: null,
    league: null,
    oddsKey: null,
    eventId: null,
    matchup: 'Unknown matchup',
    homeTeam: null,
    awayTeam: null,
    kickoff: null,
    market: 'other',
    statKey: null,
    selectionLabel: 'New leg',
    team: null,
    player: null,
    side: null,
    point: null,
    sharedAmericanPrice: null,
    liveAmericanPrice: null,
    sides: [],
    status: 'needs-edit',
    note: 'Add the team, market, line, and price.',
    book: null,
  });
}

function reprice(leg: ResolvedLegDto, price: number | null): ResolvedLegDto {
  // Devig against the market's other posted prices; only the edited side changed.
  // `sides` holds the own selection too, so it is dropped by label first, and by
  // the old effective price when a save predates the label match.
  const ownOld = leg.effectiveAmericanPrice;
  const all = (leg.sides ?? []).filter((side) => Number.isFinite(side.american) && side.american !== 0);
  const withoutOwn = all.filter((side) => side.label !== leg.selectionLabel);
  let skipped = false;
  const others = (
    withoutOwn.length < all.length
      ? withoutOwn
      : all.filter((side) => {
          if (!skipped && ownOld != null && side.american === ownOld) {
            skipped = true;
            return false;
          }
          return true;
        })
  ).map((side) => side.american);
  const fair = fairFromSides(price, others);
  return {
    ...leg,
    liveAmericanPrice: price,
    effectiveAmericanPrice: price,
    rawImpliedProb: fair.rawImpliedProb,
    fairWinProb: fair.fairWinProb,
    probMethod: fair.probMethod,
    note:
      price == null
        ? leg.note
        : fair.fairWinProb != null
          ? 'Price edited on this slip. Fair chance uses both posted sides.'
          : 'Price edited on this slip. One-sided market (includes book hold).',
  };
}

export async function analyzeRecord(
  slip: ParlaySlipDto,
  model: 'jev' | 'tail-jev',
  options: {
    client?: JudgeClient;
    evidence?: (leg: ResolvedLegDto) => Promise<{ claim: string; facts: LegFacts }>;
    judge?: (claim: string, facts: LegFacts, market: string, client: JudgeClient) => Promise<LegJudgement>;
    pair?: (left: string, right: string, client: JudgeClient) => Promise<Relation>;
    pace?: PaceNoteLoader | null;
  } = {},
): Promise<ParlayAnalysisDto> {
  if (slip.legs.some((leg) => leg.status === 'needs-edit' || leg.effectiveAmericanPrice == null || !leg.league)) {
    throw new SlipInputError('Complete each checked leg before analyzing.');
  }
  const client = options.client ?? clientFor(model);
  if (!options.client) requireRunKeys(model);
  const evidence = options.evidence ?? evidenceForLeg;
  const judge = options.judge ?? judgeLeg;
  const pair = options.pair ?? judgePair;
  // Null loader in the fake engine and the unit tests: they never call ESPN.
  const paceLoader = options.pace === undefined ? realPaceLoader : options.pace;
  const analyzed: AnalyzedLegDto[] = [];
  const paceNotes = new Map<string, PaceNote>();
  let inputTokens = 0;
  let outputTokens = 0;
  let tokensKnown = false;
  for (const leg of slip.legs) {
    const found = await evidence(leg);
    const pace = paceLoader ? await paceLoader(leg) : null;
    if (pace) paceNotes.set(leg.legId, pace);
    const judgement = await judge(found.claim, found.facts, leg.market, client);
    if (judgement.inputTokens != null || judgement.outputTokens != null) {
      tokensKnown = true;
      inputTokens += judgement.inputTokens ?? 0;
      outputTokens += judgement.outputTokens ?? 0;
    }
    const explained = explainLeg(leg, found.facts, judgement, pace);
    analyzed.push({
      ...leg,
      ...explained,
      verdict: judgement.verdict,
      confidence: judgement.confidence,
      probabilities: judgement.probabilities,
      evidenceStrength: judgement.evidenceStrength,
      rawEvidenceBrief: found.facts.brief,
      note: judgement.problem ? joinNote(leg.note, scrubText(judgement.problem)) : leg.note,
    });
  }
  const relations = new Map<string, Relation>();
  const groups = new Map<string, AnalyzedLegDto[]>();
  for (const leg of analyzed) {
    const key = [leg.eventId, leg.matchup].filter(Boolean).join('|');
    const list = groups.get(key) ?? [];
    list.push(leg);
    groups.set(key, list);
  }
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    // Every pair in the group is judged: a conflict between the first and third
    // leg counts even when the middle leg agrees with both.
    for (let left = 0; left < list.length; left += 1) {
      for (let right = left + 1; right < list.length; right += 1) {
        const first = list[left];
        const second = list[right];
        if (!first || !second) continue;
        relations.set(
          pairKey(first.legId, second.legId),
          await pair(first.selectionLabel, second.selectionLabel, client),
        );
      }
    }
  }
  return {
    slipId: slip.slipId,
    model,
    modelLabel: model === 'tail-jev' ? 'Tail-Jev' : 'Jev',
    analyzedAt: new Date().toISOString(),
    legs: analyzed,
    summary: explainSlip(
      analyzed,
      slip.sharedParlayAmerican,
      relations,
      true,
      slipCostSentence(slip.sharedParlayAmerican, analyzed, paceNotes),
    ),
    inputTokens: tokensKnown ? inputTokens : null,
    outputTokens: tokensKnown ? outputTokens : null,
    notice: slip.notice,
  };
}

/**
 * The cost sentence on the slip, only when every included leg is an NFL
 * moneyline with a pace result. A mixed slip omits the sentence entirely, and
 * a slip without a real parlay price has nothing to compare.
 */
function slipCostSentence(
  sharedParlayAmerican: number | null,
  legs: AnalyzedLegDto[],
  paceNotes: Map<string, PaceNote>,
): string | null {
  if (sharedParlayAmerican == null) return null;
  const postedDecimal = toDecimal(sharedParlayAmerican);
  if (postedDecimal == null) return null;
  const included = legs.filter((leg) => leg.status !== 'expired' && leg.effectiveAmericanPrice != null);
  if (!included.length) return null;
  if (included.some((leg) => leg.market !== 'moneyline')) return null;
  const costLegs: SlipCostLeg[] = [];
  for (const leg of included) {
    const note = paceNotes.get(leg.legId);
    const american = leg.effectiveAmericanPrice;
    if (!note || note.kind !== 'moneyline' || american == null) return null;
    costLegs.push({
      edge: note.edge,
      confidence: note.game.confidence,
      american,
      fairWinProb: leg.fairWinProb,
    });
  }
  const cost = slipPaceCost(costLegs, postedDecimal);
  if (!cost) return null;
  const noVigProduct = costLegs.every((leg) => leg.fairWinProb != null && leg.fairWinProb > 0)
    ? costLegs.reduce((product, leg) => product * (1 / leg.fairWinProb!), 1)
    : null;
  return paceSlipCostSentence(cost, postedDecimal, noVigProduct);
}

function joinNote(note: string | null, problem: string) {
  const text = [note, problem].filter(Boolean).join(' ');
  return text.slice(0, 400) || null;
}

export function bookOf(book: SlipBook) {
  return BOOK_LABEL[book];
}

export { claimFor, newSlipId };
