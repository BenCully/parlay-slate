import type { rerank } from '../../decisions/judge.js';
import type { GameBrief } from '../../espn/evidence.js';
import { implied } from '../../shared/parlay-math.js';
import { type GatePolicy, LEGACY_POLICY } from '../../shared/risk.js';
import type { SavedDecision, SavedQuoteAlt } from '../../shared/saved-slate.js';
import { f1MarketKey } from '../../sports/formula1/market.js';
import { formatAtGate, formatGate } from '../gate-copy.js';
import { actionFromVerdict, decisionRecord } from '../records.js';

// The gates live in shared/risk.ts. Do not copy a number here.

import { atBook, kickoffLabel, type Leg, lastWord, type Nick, priceText, restPhrase } from './legs.js';
import type { Check } from './verify.js';

type DropReason = 'gate' | 'cap';

type ConsensusQuote = {
  market: string;
  book: string;
  americanPrice: number;
  point: number | null;
  side?: string | null;
};

function samePoint(left: number | null, right: number | null) {
  if (left == null || right == null) return left == null && right == null;
  return left === right;
}

/**
 * A total is two selections at one point. Moneyline and spread quotes are already one team.
 * A missing total side does not match: it is not filled in, and it is not treated as either side.
 */
function sameTotalSide(market: string, rowSide: string | null | undefined, altSide: string | null | undefined) {
  if (market !== 'total') return true;
  if (rowSide == null || rowSide === '' || altSide == null || altSide === '') return false;
  return rowSide === altSide;
}

/**
 * Median implied probability of one side across books.
 * A total quote counts only when its side is the row's side. Over and Under at the same point stay apart.
 * fairConsensus stays null: these quotes are not both sides of a market, so there is no no-vig number.
 * The field is omitted when fewer than two prices have an implied probability.
 */
export function marketConsensus(row: {
  market: string;
  point: number | null;
  side?: string | null;
  book: string | null;
  americanPrice: number | null;
  quotedAlternatives?: readonly ConsensusQuote[] | null;
}): NonNullable<SavedDecision['consensus']> | undefined {
  const seen = new Set<string>();
  const probs: number[] = [];
  for (const alt of row.quotedAlternatives ?? []) {
    if (alt.market !== row.market || !samePoint(alt.point, row.point)) continue;
    if (!sameTotalSide(row.market, row.side, alt.side)) continue;
    if (seen.has(alt.book)) continue;
    const probability = implied(alt.americanPrice);
    if (probability == null) continue;
    seen.add(alt.book);
    probs.push(probability);
  }
  const ownBook = row.book;
  if (row.americanPrice != null && (ownBook == null || !seen.has(ownBook))) {
    const probability = implied(row.americanPrice);
    if (probability != null) probs.push(probability);
  }
  if (probs.length < 2) return undefined;
  const sorted = [...probs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const later = sorted[mid];
  const earlier = sorted[mid - 1];
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (later == null || first == null || last == null) return undefined;
  if (sorted.length % 2 === 0 && earlier == null) return undefined;
  const medianImplied = sorted.length % 2 === 1 ? later : ((earlier ?? later) + later) / 2;
  return {
    books: probs.length,
    medianImplied,
    fairConsensus: null,
    spreadImplied: last - first,
  };
}

export function attachConsensus<T extends Parameters<typeof marketConsensus>[0]>(row: T): T {
  const consensus = marketConsensus(row);
  return consensus ? { ...row, consensus } : row;
}

function recorded(input: Parameters<typeof decisionRecord>[0]) {
  return attachConsensus(decisionRecord(input));
}

export type Judgment =
  | { kind: 'dropped'; relevance: number | null; reason: DropReason }
  | { kind: 'missed'; stage: 'rerank' | 'verify' }
  | {
      kind: 'checked';
      verdict: 'supported' | 'contradicted' | 'unsupported';
      confidence: number;
      status: 'ready' | 'review';
    };

/** Two decimals, unless rounding would move the score across the rerank gate. */
function formatRelevance(value: number, policy: GatePolicy = LEGACY_POLICY) {
  return formatAtGate(value, policy.rerankMin);
}

export function droppedCall(
  relevance: number | null,
  reason: DropReason,
  thing = 'win',
  policy: GatePolicy = LEGACY_POLICY,
) {
  const floor = formatGate(policy.rerankMin);
  if (reason === 'cap' && relevance != null) {
    return `Rerank scored the brief at ${formatRelevance(relevance, policy)}, which clears ${floor}, but only the top ${policy.rerankTopK} briefs are checked. Left out.`;
  }
  if (relevance == null) return `Rerank scored the brief under ${floor}, so the ${thing} was never checked. Left out.`;
  return `Rerank scored the brief at ${formatRelevance(relevance, policy)}, under ${floor}, so the ${thing} was never checked. Left out.`;
}

/** Two decimals, unless rounding would move the score across the verify gate
 *  and the label would contradict the Take/Lean verb. */
export function formatConfidence(value: number, policy: GatePolicy = LEGACY_POLICY) {
  return formatAtGate(value, policy.verifyMin);
}

/** The Decision label reads the verdict first. An unsupported or contradicted
 *  check is a Pass at any confidence; only supported verdicts can say Take
 *  (clears the verify gate) or Lean (short of it). */
export function decisionLabel(judgment: Judgment, policy: GatePolicy = LEGACY_POLICY) {
  if (judgment.kind === 'missed') return 'No call';
  if (judgment.kind === 'dropped') {
    return judgment.relevance == null ? 'Dropped' : `Dropped ${formatRelevance(judgment.relevance, policy)}`;
  }
  const confidence = formatConfidence(judgment.confidence, policy);
  if (judgment.verdict !== 'supported') return `Pass ${confidence}`;
  return `${judgment.status === 'ready' ? 'Take' : 'Lean'} ${confidence}`;
}

export function points(value: number) {
  return value.toFixed(1);
}

export function signed(value: number) {
  const text = value.toFixed(1);
  return value > 0 ? `+${text}` : text;
}

function marginText(side: GameBrief['pick']) {
  return side.margin == null ? 'no recent games' : `${signed(side.margin)} per game over the last 5`;
}

function scoringText(side: GameBrief['pick']) {
  if (side.scored == null || side.allowed == null) return 'no recent games';
  return `${side.scored.toFixed(1)} scored and ${side.allowed.toFixed(1)} allowed`;
}

function tableClause(brief: GameBrief, nameOf: (name: string) => string) {
  const parts = [brief.pick, brief.opponent]
    .filter((side) => side.table)
    .map((side) => `${nameOf(side.name)} ${side.table}`);
  return parts.length ? `Table: ${parts.join('; ')}.` : '';
}

export function lineContext(leg: Leg, brief: GameBrief) {
  return [
    `${brief.pick.name} are ${brief.pick.record}, ${brief.pick.rest}, margin ${marginText(brief.pick)}, scoring ${scoringText(brief.pick)}. Injury: ${brief.pick.injury}.`,
    `${brief.opponent.name} are ${brief.opponent.record}, ${brief.opponent.rest}, margin ${marginText(brief.opponent)}, scoring ${scoringText(brief.opponent)}. Injury: ${brief.opponent.injury}.`,
    tableClause(brief, (name) => name),
    leg.home ? `${leg.team} is at home.` : `${leg.team} is on the road.`,
  ]
    .filter(Boolean)
    .join(' ');
}

export function spreadClaim(leg: Leg, unit: string) {
  if (!leg.spread) throw new Error('spreadClaim requires a leg with a spread.');
  const point = leg.spread.point;
  const when = kickoffLabel(leg.commence);
  if (point < 0) return `${leg.team} wins by more than ${Math.abs(point)} ${unit} on ${when}.`;
  if (point > 0) return `${leg.team} covers ${signed(point)} on ${when}.`;
  return `${leg.team} does not lose on ${when}.`;
}

function gateSentence(check: Check, thing: string, policy: GatePolicy = LEGACY_POLICY) {
  const confidence = formatConfidence(check.confidence, policy);
  const gate = formatGate(policy.verifyMin);
  if (check.verdict === 'supported' && check.status === 'ready')
    return `Verify supports the ${thing} at ${confidence}, which clears ${gate}.`;
  if (check.verdict === 'supported') return `Verify leans toward the ${thing} at ${confidence}, short of ${gate}.`;
  if (check.verdict === 'contradicted') return `Verify says the brief cuts against the ${thing} at ${confidence}.`;
  return `Verify says the brief does not establish the ${thing} at ${confidence}.`;
}

export function sideLabel(check: Check, policy: GatePolicy = LEGACY_POLICY) {
  const confidence = formatConfidence(check.confidence, policy);
  if (check.verdict === 'supported' && check.status === 'ready') return `Take ${confidence}`;
  if (check.verdict === 'supported') return `Lean ${confidence}`;
  return `Pass ${confidence}`;
}

function slipVerb(status: 'ready' | 'review') {
  return status === 'ready' ? 'Take' : 'Lean';
}

export function moneylineSlip(
  leg: { team: string; price: number; phrase?: string },
  judgment: Judgment,
  nick: Nick = lastWord,
) {
  if (judgment.kind === 'checked' && judgment.verdict === 'supported') {
    const who = nick(leg.team);
    const bet = leg.phrase ? `${who} ${leg.phrase}` : who;
    return `${slipVerb(judgment.status)} ${bet} ${priceText(leg.price)}`;
  }
  return 'Pass';
}

export function spreadSlip(
  leg: { team: string; opponent: string; spread: { point: number } | null },
  check: Check,
  nick: Nick = lastWord,
) {
  if (!leg.spread) throw new Error('spreadSlip requires a leg with a spread.');
  const point = leg.spread.point;
  const verb = slipVerb(check.status);
  if (check.verdict === 'supported') return `${verb} ${nick(leg.team)} ${signed(point)}`;
  if (check.verdict === 'contradicted') return `${verb} ${nick(leg.opponent)} ${signed(-point)}`;
  return 'Pass';
}

export function totalSlip(side: 'Over' | 'Under', point: number, check: Check) {
  if (check.verdict !== 'supported') return 'Pass';
  return `${slipVerb(check.status)} the ${side.toLowerCase()} ${points(point)}`;
}

function callSentence(judgment: Judgment, thing: string, policy: GatePolicy = LEGACY_POLICY) {
  if (judgment.kind === 'missed') {
    return judgment.stage === 'rerank'
      ? 'Rerank did not return a score for the brief. Left out.'
      : `Verify did not return a decision for the ${thing}. Left out.`;
  }
  if (judgment.kind === 'dropped') return droppedCall(judgment.relevance, judgment.reason, thing, policy);
  const confidence = formatConfidence(judgment.confidence, policy);
  const gate = formatGate(policy.verifyMin);
  if (judgment.verdict === 'supported' && judgment.status === 'ready') {
    return `Verify says the brief supports the ${thing} at ${confidence}, which clears ${gate}. Eligible for a parlay.`;
  }
  if (judgment.verdict === 'supported')
    return `Verify leans toward the ${thing} at ${confidence}, short of ${gate}. Left out.`;
  if (judgment.verdict === 'contradicted')
    return `Verify says the brief cuts against the ${thing} at ${confidence}. Left out.`;
  return `Verify says the brief does not establish the ${thing} at ${confidence}. Left out.`;
}

export function decisionComment(
  leg: Leg,
  brief: GameBrief,
  judgment: Judgment,
  nick: Nick,
  shortNames: boolean,
  pace: string | null,
  policy: GatePolicy = LEGACY_POLICY,
) {
  const opp = nick(brief.opponent.name);
  const article = shortNames ? '' : 'the ';
  const site = leg.home ? `hosting ${article}${opp}` : `at ${article}${opp}`;
  const facts = `${brief.pick.record}, ${restPhrase(brief.pick.rest)}, ${site} (${brief.opponent.record}, ${restPhrase(brief.opponent.rest)}).`;
  const notes = [brief.pick, brief.opponent]
    .filter((side) => side.injury !== 'no significant injuries listed')
    .map((side) => `${nick(side.name)}, ${side.injury}`);
  const injuries = notes.length ? `Injuries: ${notes.join('; ')}.` : 'No significant injuries on either report.';
  const table = tableClause(brief, nick);
  const price = atBook(`Price is ${priceText(leg.price)}`, leg.book);
  return [price, facts, table, injuries, callSentence(judgment, 'win', policy), pace].filter(Boolean).join(' ');
}

export function outrightComment(leg: Leg, brief: GameBrief, judgment: Judgment, policy: GatePolicy = LEGACY_POLICY) {
  const price = atBook(`Price is ${priceText(leg.price)}`, leg.book);
  return [price, brief.text, callSentence(judgment, 'bet', policy)].filter(Boolean).join(' ');
}

export function spreadComment(
  leg: Leg,
  brief: GameBrief,
  check: Check,
  nick: Nick,
  policy: GatePolicy = LEGACY_POLICY,
) {
  if (!leg.spread) throw new Error('spreadComment requires a leg with a spread.');
  const quote = leg.spread;
  // A contradicted verdict flips the slip to the opposite point. On a whole
  // number that flip can push instead of win, so say so; a fractional line
  // has no exact-margin push and gets no note. Disclosure only: the slip,
  // action, and eligibility above are unchanged.
  const flipPoint = -quote.point;
  const pushNote =
    check.verdict === 'contradicted' && flipPoint === Math.trunc(flipPoint)
      ? `Whole-number flip: a margin of exactly ${Math.abs(flipPoint)} pushes both sides, so the opposite side does not win by that margin.`
      : '';
  return [
    atBook(`${nick(leg.team)} ${signed(quote.point)} (${priceText(quote.price)})`, leg.spreadBook),
    `Last 5 margin: ${nick(brief.pick.name)} ${marginText(brief.pick)}; ${nick(brief.opponent.name)} ${marginText(brief.opponent)}.`,
    tableClause(brief, nick),
    gateSentence(check, 'cover', policy),
    pushNote,
  ]
    .filter(Boolean)
    .join(' ');
}

function supportChance(check: Check) {
  return check.probabilities?.supported ?? check.confidence;
}

function totalComment(
  leg: Leg,
  brief: GameBrief,
  side: 'Over' | 'Under',
  check: Check,
  _otherSide: 'Over' | 'Under',
  other: Check,
  nick: Nick,
  pace: string | null,
  policy: GatePolicy = LEGACY_POLICY,
) {
  if (!leg.total) throw new Error('totalComment requires a leg with a total.');
  const quote = leg.total;
  const price = side === 'Over' ? quote.overPrice : quote.underPrice;
  return [
    atBook(`${side} ${points(quote.point)} (${priceText(price)})`, leg.totalBook),
    `${nick(brief.pick.name)} last 5: ${scoringText(brief.pick)}. ${nick(brief.opponent.name)} last 5: ${scoringText(brief.opponent)}.`,
    tableClause(brief, nick),
    `The ${side.toLowerCase()} is the stronger side (${supportChance(check).toFixed(2)} vs ${supportChance(other).toFixed(2)}).`,
    gateSentence(check, side === 'Over' ? 'over' : 'under', policy),
    pace,
  ]
    .filter(Boolean)
    .join(' ');
}

type DecisionProv = {
  sport: string;
  league: string | null;
  provider: string;
  promptVersion: string;
  gates: {
    favoriteMin: number;
    rerankMin: number;
    topK: number;
    verifyMin: number;
    ticketSizes: number[];
    maxTickets: number;
    propMinSampleGames: number;
  };
  quoteAt: string | null;
  quoteState: 'cached' | 'live';
  evidenceObservedAt: string | null;
  evidenceCutoff: string | null;
};

export function gameDecisions(
  leg: Leg,
  brief: GameBrief,
  judgment: Judgment,
  moneyCheck: Check | undefined,
  spreadCheck: Check | undefined,
  overCheck: Check | undefined,
  underCheck: Check | undefined,
  nick: Nick,
  outright: boolean,
  shortNames: boolean,
  relevance: number | null,
  evidence: string,
  prov: DecisionProv,
  ranked: Awaited<ReturnType<typeof rerank>>,
  claimOf: Map<string, string>,
  paceMoney: string | null,
  paceTotal: { Over: string; Under: string } | null,
  policy: GatePolicy = LEGACY_POLICY,
): { decisions: SavedDecision[]; derived: SavedDecision[] } {
  // The rerank call produced the relevance for every row on this board; the
  // verify call produced each check. Timing and usage come from that call (R13).
  const rankMeta = {
    providerModel: ranked.providerModel ?? null,
    usage: ranked.usage ?? null,
    executionMs: ranked.executionMs ?? null,
  };
  const metaOf = (check: Check | undefined, dropReason: 'gate' | 'cap' | null) => {
    if (dropReason) {
      return {
        ...rankMeta,
        providerConfidence: null,
        probabilities: null,
        chosenProbability: null,
        dropReason,
      };
    }
    if (!check) {
      return {
        providerModel: null,
        usage: null,
        executionMs: null,
        providerConfidence: null,
        probabilities: null,
        chosenProbability: null,
        dropReason: null,
      };
    }
    const probabilities =
      check.probabilities && Object.keys(check.probabilities).length
        ? ({ ...check.probabilities } as Record<string, number>)
        : null;
    const chosenProbability = probabilities?.[check.verdict] ?? check.confidence;
    return {
      providerModel: check.providerModel ?? null,
      usage: check.usage ?? null,
      executionMs: check.executionMs ?? null,
      providerConfidence: check.providerConfidence ?? null,
      probabilities,
      chosenProbability,
      dropReason: null,
    };
  };
  const moneyMeta = metaOf(moneyCheck, judgment.kind === 'dropped' ? judgment.reason : null);
  const spreadMeta = metaOf(spreadCheck, null);
  // A failed injury report rides on the affected pick, not only stderr (R02).
  const injuryWarning =
    [brief.pick.injury, brief.opponent.injury].find((injury) => injury.includes('injury report unavailable')) ?? null;
  const moneyline = recorded({
    id: leg.id,
    eventId: leg.eventId,
    market: 'moneyline',
    marketKey: outright ? f1MarketKey(leg.phrase) : null,
    matchup: leg.game,
    team: leg.team,
    opponent: leg.opponent,
    player: null,
    side: leg.phrase ?? null,
    point: null,
    kickoff: leg.commence,
    book: leg.book,
    americanPrice: leg.price,
    implied: leg.implied,
    action: actionFromVerdict(
      judgment.kind === 'checked' ? judgment.verdict : null,
      judgment.kind === 'checked' ? judgment.status : null,
      judgment.kind === 'missed',
      judgment.kind === 'dropped',
      false,
    ),
    actionLabel: decisionLabel(judgment, policy),
    slip: moneylineSlip(leg, judgment, nick),
    comment: outright
      ? outrightComment(leg, brief, judgment, policy)
      : decisionComment(leg, brief, judgment, nick, shortNames, paceMoney, policy),
    relevance,
    verdict: judgment.kind === 'checked' ? judgment.verdict : null,
    confidence: judgment.kind === 'checked' ? judgment.confidence : null,
    eligibility:
      judgment.kind === 'dropped'
        ? droppedCall(judgment.relevance, judgment.reason, 'win', policy)
        : judgment.kind === 'missed'
          ? 'No call. The model did not return this decision.'
          : gateSentence(
              {
                verdict: judgment.verdict,
                confidence: judgment.confidence,
                status: judgment.status,
              },
              'win',
              policy,
            ),
    evidence,
    warning: injuryWarning ? `Injury status unknown: ${injuryWarning}.` : null,
    ...prov,
    ...moneyMeta,
    quotedAlternatives: leg.alternatives.filter((alt) => alt.market === 'moneyline'),
    claim: claimOf.get(leg.id) ?? null,
  });
  if (outright) return { decisions: [stampMarks(moneyline, brief)], derived: [] };
  const spread = !leg.spread
    ? recorded({
        id: `${leg.id}:spread`,
        eventId: leg.eventId,
        market: 'spread',
        matchup: leg.game,
        team: leg.team,
        opponent: leg.opponent,
        player: null,
        side: null,
        point: null,
        kickoff: leg.commence,
        book: null,
        americanPrice: null,
        implied: null,
        action: 'no-line',
        actionLabel: 'No line',
        slip: 'Pass',
        comment: 'No book posted a spread.',
        relevance: null,
        verdict: null,
        confidence: null,
        eligibility: 'No book posted a spread.',
        evidence,
        warning: 'No posted spread.',
        ...prov,
        providerModel: null,
        usage: null,
        executionMs: null,
        providerConfidence: null,
        probabilities: null,
        chosenProbability: null,
        dropReason: null,
        quotedAlternatives: [],
        claim: null,
      })
    : recorded({
        id: `${leg.id}:spread`,
        eventId: leg.eventId,
        market: 'spread',
        matchup: leg.game,
        team: leg.team,
        opponent: leg.opponent,
        player: null,
        side: leg.spread.point < 0 ? 'favorite' : 'underdog',
        point: leg.spread.point,
        kickoff: leg.commence,
        book: leg.spreadBook,
        americanPrice: leg.spread.price,
        implied: implied(leg.spread.price),
        action: spreadCheck
          ? actionFromVerdict(spreadCheck.verdict, spreadCheck.status, false, false, false)
          : 'no-call',
        actionLabel: spreadCheck ? sideLabel(spreadCheck, policy) : 'No call',
        slip: spreadCheck ? spreadSlip(leg, spreadCheck, nick) : 'Pass',
        comment: spreadCheck
          ? spreadComment(leg, brief, spreadCheck, nick, policy)
          : 'Verify did not return a spread decision.',
        relevance: null,
        verdict: spreadCheck?.verdict ?? null,
        confidence: spreadCheck?.confidence ?? null,
        eligibility: spreadCheck
          ? gateSentence(spreadCheck, 'spread', policy)
          : 'No call. Verify did not return a spread decision.',
        evidence,
        warning: null,
        ...prov,
        ...spreadMeta,
        quotedAlternatives: leg.alternatives.filter((alt) => alt.market === 'spread'),
        claim: claimOf.get(`${leg.id}:spread`) ?? null,
      });
  const spreadFlip =
    leg.spread && spreadCheck?.verdict === 'contradicted'
      ? recorded({
          id: `${leg.id}:spread-flip`,
          eventId: leg.eventId,
          market: 'spread',
          matchup: leg.game,
          team: leg.opponent,
          opponent: leg.team,
          player: null,
          side: (leg.oppositeSpread?.point ?? -leg.spread.point) < 0 ? 'favorite' : 'underdog',
          point: leg.oppositeSpread?.point ?? -leg.spread.point,
          kickoff: leg.commence,
          book: leg.spreadBook,
          americanPrice: leg.oppositeSpread?.price ?? null,
          implied: leg.oppositeSpread ? implied(leg.oppositeSpread.price) : null,
          action: spreadCheck.status === 'ready' ? 'take' : 'lean',
          actionLabel: `${spreadCheck.status === 'ready' ? 'Take' : 'Lean'} ${formatConfidence(spreadCheck.confidence, policy)}`,
          slip: spreadSlip(leg, spreadCheck, nick),
          comment: spreadComment(leg, brief, spreadCheck, nick, policy),
          relevance: null,
          verdict: 'contradicted',
          confidence: spreadCheck.confidence,
          eligibility: gateSentence(spreadCheck, 'spread', policy),
          evidence,
          warning: null,
          derivedFrom: 'spread-flip',
          ...prov,
          providerModel: spreadCheck.providerModel ?? null,
          usage: spreadCheck.usage ?? null,
          executionMs: spreadCheck.executionMs ?? null,
          providerConfidence: spreadCheck.providerConfidence ?? null,
          probabilities:
            spreadCheck.probabilities && Object.keys(spreadCheck.probabilities).length
              ? ({ ...spreadCheck.probabilities } as Record<string, number>)
              : null,
          chosenProbability: spreadCheck.probabilities?.[spreadCheck.verdict] ?? spreadCheck.confidence,
          dropReason: null,
          quotedAlternatives: [],
          claim: claimOf.get(`${leg.id}:spread`) ?? null,
        })
      : null;
  const total = totalDecision(leg, overCheck, underCheck, evidence, prov, claimOf, paceTotal, policy);
  const aligned = [moneyline, spread, total].map((decision) => stampMarks(decision, brief));
  const derived = spreadFlip ? [stampMarks(spreadFlip, brief)] : [];
  return { decisions: aligned, derived };
}

export function savedMark(mark: GameBrief['pick']['mark']) {
  if (!mark?.espnId) return undefined;
  return { espnId: mark.espnId, abbr: mark.abbr, logo: mark.logo };
}

function stampMarks(decision: SavedDecision, brief: GameBrief): SavedDecision {
  const teamMark = savedMark(brief.pick.mark);
  const opponentMark = savedMark(brief.opponent.mark);
  if (!teamMark && !opponentMark) return decision;
  return {
    ...decision,
    ...(teamMark ? { teamMark } : {}),
    ...(opponentMark ? { opponentMark } : {}),
  };
}

function totalDecision(
  leg: Leg,
  overCheck: Check | undefined,
  underCheck: Check | undefined,
  evidence: string,
  prov: DecisionProv,
  claimOf: Map<string, string>,
  paceTotal: { Over: string; Under: string } | null,
  policy: GatePolicy = LEGACY_POLICY,
): SavedDecision {
  const base = {
    id: `${leg.id}:total`,
    eventId: leg.eventId,
    market: 'total' as const,
    matchup: leg.game,
    team: leg.team,
    opponent: leg.opponent,
    player: null,
    kickoff: leg.commence,
    relevance: null,
    evidence,
    ...prov,
    quotedAlternatives: [] as SavedQuoteAlt[],
  };
  if (!leg.total) {
    return recorded({
      ...base,
      side: null,
      point: null,
      book: null,
      americanPrice: null,
      implied: null,
      action: 'no-line',
      actionLabel: 'No line',
      slip: 'Pass',
      comment: 'No book posted a total.',
      verdict: null,
      confidence: null,
      eligibility: 'No book posted a total.',
      warning: 'No posted total.',
      providerModel: null,
      usage: null,
      executionMs: null,
      providerConfidence: null,
      probabilities: null,
      chosenProbability: null,
      dropReason: null,
      claim: null,
    });
  }
  if (!overCheck || !underCheck) {
    return recorded({
      ...base,
      side: null,
      point: leg.total.point,
      book: leg.totalBook,
      americanPrice: null,
      implied: null,
      action: 'no-call',
      actionLabel: 'No call',
      slip: 'Pass',
      comment: 'Verify did not return an over/under decision.',
      verdict: null,
      confidence: null,
      eligibility: 'No call. Verify did not return an over/under decision.',
      warning: null,
      providerModel: null,
      usage: null,
      executionMs: null,
      providerConfidence: null,
      probabilities: null,
      chosenProbability: null,
      dropReason: null,
      // Side is null. An Over quote and an Under quote at this point are not one selection.
      quotedAlternatives: [],
      claim: null,
    });
  }
  const overLeans = supportChance(overCheck) >= supportChance(underCheck);
  const side = overLeans ? 'Over' : 'Under';
  const check = overLeans ? overCheck : underCheck;
  const price = side === 'Over' ? leg.total.overPrice : leg.total.underPrice;
  const probabilities =
    check.probabilities && Object.keys(check.probabilities).length
      ? ({ ...check.probabilities } as Record<string, number>)
      : null;
  const pace = paceTotal?.[side] ?? null;
  return recorded({
    ...base,
    side,
    point: leg.total.point,
    book: leg.totalBook,
    americanPrice: price,
    implied: implied(price),
    action: actionFromVerdict(check.verdict, check.status, false, false, false),
    actionLabel: sideLabel(check, policy),
    slip: totalSlip(side, leg.total.point, check),
    comment: [gateSentence(check, `${side.toLowerCase()} total`, policy), pace].filter(Boolean).join(' '),
    verdict: check.verdict,
    confidence: check.confidence,
    eligibility: gateSentence(check, `${side.toLowerCase()} total`, policy),
    warning: null,
    providerModel: check.providerModel ?? null,
    usage: check.usage ?? null,
    executionMs: check.executionMs ?? null,
    providerConfidence: check.providerConfidence ?? null,
    probabilities,
    chosenProbability: probabilities?.[check.verdict] ?? check.confidence,
    dropReason: null,
    quotedAlternatives: leg.alternatives.filter((alt) => alt.market === 'total' && alt.side === side),
    claim: claimOf.get(`${leg.id}:${side.toLowerCase()}`) ?? null,
  });
}

export function totalRow(
  leg: Leg,
  brief: GameBrief,
  overCheck: Check | undefined,
  underCheck: Check | undefined,
  nick: Nick,
  when: string,
  paceTotal: { Over: string; Under: string } | null,
  policy: GatePolicy = LEGACY_POLICY,
) {
  if (!leg.total) return ['  Over/Under', when, 'n/a', 'n/a', 'No line', 'Pass', 'No book posted a total.'];
  if (!overCheck || !underCheck) {
    const quote = atBook(`Total ${points(leg.total.point)}`, leg.totalBook);
    return [
      '  Over/Under',
      when,
      points(leg.total.point),
      'n/a',
      'No call',
      'Pass',
      `${quote} Verify did not return an over/under decision.`,
    ];
  }
  const overLeans = supportChance(overCheck) >= supportChance(underCheck);
  const side = overLeans ? 'Over' : 'Under';
  const check = overLeans ? overCheck : underCheck;
  const otherSide = overLeans ? 'Under' : 'Over';
  const other = overLeans ? underCheck : overCheck;
  const price = side === 'Over' ? leg.total.overPrice : leg.total.underPrice;
  return [
    `  ${side}`,
    when,
    points(leg.total.point),
    priceText(price),
    sideLabel(check, policy),
    totalSlip(side, leg.total.point, check),
    totalComment(leg, brief, side, check, otherSide, other, nick, paceTotal?.[side] ?? null, policy),
  ];
}
