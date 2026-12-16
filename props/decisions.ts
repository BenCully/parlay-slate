// Player props for one sport. The sport module supplies the markets and the ESPN lookups.
// Lines come from The Odds API event odds (same key as the slate).
// The brief is the player's ESPN game log. No extra account.
import { info } from '../core/progress.js';
import { decisionModel, PROPS_PROMPT_VERSION } from '../decisions/judge.js';
import { type InjuryReading, nameKey } from '../espn/evidence.js';
import type { PlayerRef } from '../espn/players.js';
import { BOOKS, bookLabel } from '../odds/books.js';
import {
  type BookRead,
  buildCoverage,
  isDirectOddsSource,
  type OddsBook,
  type OddsOutcome,
  oddsGet,
  oddsReplayDay,
  oddsRequestSource,
  oddsSource,
  oddsSourceLabel,
} from '../odds/cache.js';
import { scrubText } from '../scripts/scrub.js';
import { implied } from '../shared/parlay-math.js';
import { assertPolicyWithinBounds, type GatePolicy, LEGACY_POLICY } from '../shared/risk.js';
import type { DecisionAction, SavedDecision, SavedTeamMark, SourceCoverage } from '../shared/saved-slate.js';
import { formatConfidence } from '../slate/board/index.js';
import { formatGate } from '../slate/gate-copy.js';
import { mapPool } from '../slate/pool.js';
import { actionFromVerdict, decisionRecord } from '../slate/records.js';
import { kickoffCell } from '../slate/window.js';
import { injuryWarningOf, kickoffLabel, nick, points, priceText } from './lines.js';
import type { Built, MarketInfo, PropCheck, PropProfile, SideName, SingleRow, YardRow } from './types.js';

// The gates live in shared/risk.ts. Do not copy a number here.

export function support(check: PropCheck) {
  return check.probabilities?.supported ?? check.confidence;
}

export function sideLabel(check: PropCheck | undefined, policy: GatePolicy = LEGACY_POLICY) {
  if (!check) return 'No call';
  const confidence = formatConfidence(check.confidence, policy);
  if (check.verdict === 'supported' && check.status === 'ready') return `Take ${confidence}`;
  if (check.verdict === 'supported') return `Lean ${confidence}`;
  return `Pass ${confidence}`;
}

export function gateSentence(check: PropCheck | undefined, thing: string, policy: GatePolicy = LEGACY_POLICY) {
  if (!check) return 'Verify did not return a decision.';
  const confidence = formatConfidence(check.confidence, policy);
  const gate = formatGate(policy.verifyMin);
  if (check.verdict === 'supported' && check.status === 'ready')
    return `Verify supports the ${thing} at ${confidence}, which clears ${gate}.`;
  if (check.verdict === 'supported') return `Verify leans toward the ${thing} at ${confidence}, short of ${gate}.`;
  if (check.verdict === 'contradicted') return `Verify says the log cuts against the ${thing} at ${confidence}.`;
  return `Verify says the log does not establish the ${thing} at ${confidence}.`;
}

export function lineText(label: string, side: SideName, point: number | null, price: number) {
  if (point == null || side === 'Yes') return `${label} ${priceText(price)}`;
  return `${label} ${side.toLowerCase()} ${points(point)} (${priceText(price)})`;
}

export function slipText(
  player: string,
  info: MarketInfo,
  side: SideName,
  point: number | null,
  price: number,
  check: PropCheck | undefined,
) {
  if (check?.verdict !== 'supported') return 'Pass';
  const verb = check.status === 'ready' ? 'Take' : 'Lean';
  const who = nick(player);
  if (info.yes && (point == null || side === 'Yes'))
    return info.yes.slip(who, priceText(price)).replace(/^Take /, `${verb} `);
  return `${verb} ${who} ${side.toLowerCase()} ${points(point ?? 0)} ${info.label.toLowerCase()}`;
}

export function thingFor(info: MarketInfo, side: SideName) {
  if (side === 'Yes') return info.yes?.thing ?? 'anytime touchdown';
  return `${side.toLowerCase()} ${info.label.toLowerCase()}`;
}

export function idFor(eventId: string, market: string, player: string, side: string) {
  return `${eventId}:${market}:${nameKey(player)}:${side}`;
}

export async function finishBoard(
  groups: Built[][],
  verdicts: Map<string, PropCheck>,
  notes: string[],
  profile: PropProfile,
  shorts: Map<string, string>,
  claimOf: Map<string, string>,
  coverage?: SourceCoverage,
  policy: GatePolicy = LEGACY_POLICY,
  quote?: { oddsAt: string | null; cached: boolean },
) {
  const rows = groups.map((group) => group.map((row) => paint(row, verdicts, shorts, policy)));
  const marks = await propMarks(groups, profile);
  const decisions = groups.flat().map((row) => propDecision(row, verdicts, shorts, marks, profile, claimOf, policy));
  const extra = notes.filter(Boolean);
  return {
    title: profile.title,
    groups: rows,
    decisions,
    availability: rows.length ? ('ready' as const) : ('empty' as const),
    note: [...new Set([profile.note, ...extra].filter(Boolean))].join(' '),
    ...(coverage ? { sourceCoverage: coverage } : {}),
    // Both fields ride together: a cached/live claim with no read timestamp
    // behind it (every quoted read missing its time) is not recorded at all.
    ...(quote?.oddsAt ? { oddsAt: quote.oddsAt, cached: quote.cached } : {}),
  };
}

export async function propMarks(groups: Built[][], profile: PropProfile) {
  const marks = new Map<string, SavedTeamMark>();
  if (!profile.teamMark) return marks;
  const names = [...new Set(groups.flat().flatMap((row) => [row.team, opponentOf(row)].filter(Boolean)))];
  await Promise.all(
    names.map(async (name) => {
      const mark = await profile.teamMark?.(name);
      if (mark?.espnId) marks.set(name, mark);
    }),
  );
  return marks;
}

function sampleSentence(games: number, sampleMin = LEGACY_POLICY.propMinSampleGames) {
  const word = games === 1 ? 'game' : 'games';
  return `Only ${games} prior ${word} in the ESPN log; a take needs at least ${sampleMin}, so this is a lean.`;
}

/** A supported verify at the verify gate stays a lean when the log is shorter than the sample gate.
 *  Verdict and confidence are left as Verify returned them. */
export function applySampleGate(input: {
  sampleGames: number | null | undefined;
  action: DecisionAction;
  label: string;
  slip: string;
  eligibility: string;
  comment: string;
  sampleMin?: number;
}) {
  const games = input.sampleGames;
  const sampleMin = input.sampleMin ?? LEGACY_POLICY.propMinSampleGames;
  if (games == null || games <= 0 || games >= sampleMin || input.action !== 'take') return input;
  const sentence = sampleSentence(games, sampleMin);
  const label = /^Lean\b/.test(input.label)
    ? input.label
    : input.label.replace(/^Take\b/, 'Lean').replace(/^Ready\b/, 'Lean');
  const slip = /^Lean\b/.test(input.slip) ? input.slip : input.slip.replace(/^Take\b/, 'Lean');
  return {
    ...input,
    action: 'lean' as const,
    label,
    slip,
    eligibility: input.eligibility.includes(sentence) ? input.eligibility : `${input.eligibility} ${sentence}`.trim(),
    comment: input.comment.includes(sentence)
      ? input.comment
      : input.comment
        ? `${input.comment} ${sentence}`
        : sentence,
  };
}

function propDecision(
  row: Built,
  verdicts: Map<string, PropCheck>,
  shorts: Map<string, string>,
  marks: Map<string, SavedTeamMark>,
  profile: PropProfile,
  claimOf: Map<string, string>,
  policy: GatePolicy = LEGACY_POLICY,
): SavedDecision {
  const painted = paint(row, verdicts, shorts, policy);
  const team = shorts.get(row.team) ?? nick(row.team);
  // Props skip rerank, so the rerank gates do not apply. The verify gate does.
  const prov = {
    sport: profile.sport,
    league: null as string | null,
    provider: decisionModel(),
    promptVersion: PROPS_PROMPT_VERSION,
    gates: {
      favoriteMin: null,
      rerankMin: null,
      topK: null,
      verifyMin: policy.verifyMin,
      ticketSizes: null,
      maxTickets: null,
      propMinSampleGames: policy.propMinSampleGames,
    },
    quoteAt: row.quote.at,
    quoteState: row.quote.state,
  };
  const metaOf = (check: PropCheck | undefined) => {
    const probabilities =
      check?.probabilities && Object.keys(check.probabilities).length
        ? ({ ...check.probabilities } as Record<string, number>)
        : null;
    return {
      providerModel: check?.providerModel ?? null,
      usage: check?.usage ?? null,
      executionMs: check?.executionMs ?? null,
      providerConfidence: check?.providerConfidence ?? null,
      probabilities,
      chosenProbability: check ? (probabilities?.[check.verdict] ?? check.confidence) : null,
      dropReason: null as 'gate' | 'cap' | null,
    };
  };
  if (row.kind === 'missing') {
    return decisionRecord({
      id: `${row.team}:${row.label}:missing`,
      eventId: row.eventId,
      market: 'prop',
      marketKey: null,
      matchup: team,
      team,
      opponent: '',
      player: null,
      side: null,
      point: null,
      kickoff: row.commence,
      book: null,
      americanPrice: null,
      implied: null,
      action: 'no-line',
      actionLabel: painted[4] ?? 'No line',
      slip: painted[5] ?? 'Pass',
      comment: row.reason,
      relevance: null,
      verdict: null,
      confidence: null,
      eligibility: row.reason,
      warning: row.reason,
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
      evidenceObservedAt: null,
      evidenceCutoff: row.commence,
      ...markFields(marks, row.team, ''),
    });
  }
  const check = row.kind === 'single' ? verdicts.get(row.id) : undefined;
  const yardOver = row.kind === 'yard' ? verdicts.get(row.overId) : undefined;
  const yardUnder = row.kind === 'yard' ? verdicts.get(row.underId) : undefined;
  const underWins = row.kind === 'yard' && (yardUnder ? support(yardUnder) : -1) > (yardOver ? support(yardOver) : -1);
  const side = row.kind === 'yard' ? (underWins ? 'Under' : 'Over') : row.side;
  const price = row.kind === 'yard' ? (underWins ? row.underPrice : row.overPrice) : row.price;
  const point = row.point;
  const active = row.kind === 'yard' ? (underWins ? yardUnder : yardOver) : check;
  const player = row.player.name;
  const chosenId = row.kind === 'single' ? row.id : underWins ? row.underId : row.overId;
  const chosenBrief = row.kind === 'single' ? row.brief : underWins ? row.underBrief : row.overBrief;
  const observedAt = chosenBrief.observedAt;
  const gated = applySampleGate({
    sampleGames: chosenBrief.sampleGames,
    sampleMin: policy.propMinSampleGames,
    action: active ? actionFromVerdict(active.verdict, active.status, false, false, false) : 'no-call',
    label: painted[4] ?? 'No call',
    slip: painted[5] ?? 'Pass',
    eligibility: gateSentence(active, thingFor(row.info, side), policy),
    comment: painted[6] ?? '',
  });
  return decisionRecord({
    id: chosenId,
    eventId: row.eventId,
    market: 'prop',
    marketKey: row.info.market,
    matchup: `${team} vs ${shorts.get(row.opponent) ?? nick(row.opponent)}`,
    team,
    opponent: row.opponent,
    player,
    side,
    point,
    kickoff: row.commence,
    book: row.book,
    americanPrice: price,
    implied: implied(price),
    action: gated.action,
    actionLabel: gated.label,
    slip: gated.slip,
    comment: gated.comment,
    relevance: null,
    verdict: active?.verdict ?? null,
    confidence: active?.confidence ?? null,
    eligibility: gated.eligibility,
    evidence: row.kind === 'single' ? row.brief.evidence : underWins ? row.underBrief.evidence : row.overBrief.evidence,
    warning: injuryWarningOf(chosenBrief.injury),
    ...prov,
    ...metaOf(active),
    quotedAlternatives: [],
    claim: claimOf.get(chosenId) ?? null,
    evidenceObservedAt: observedAt,
    evidenceCutoff: row.commence,
    ...markFields(marks, row.team, row.opponent),
  });
}

function opponentOf(row: Built) {
  return row.kind === 'missing' ? '' : row.opponent;
}

function markFields(marks: Map<string, SavedTeamMark>, team: string, opponent: string) {
  const teamMark = marks.get(team);
  const opponentMark = opponent ? marks.get(opponent) : undefined;
  return {
    ...(teamMark ? { teamMark } : {}),
    ...(opponentMark ? { opponentMark } : {}),
  };
}

function paint(
  row: Built,
  verdicts: Map<string, PropCheck>,
  shorts: Map<string, string>,
  policy: GatePolicy = LEGACY_POLICY,
): string[] {
  const team = shorts.get(row.team) ?? nick(row.team);
  const when = kickoffCell(row.commence);
  if (row.kind === 'missing') return [team, when, '', row.label, 'No line', 'Pass', row.reason];
  if (row.kind === 'yard') {
    const over = verdicts.get(row.overId);
    const under = verdicts.get(row.underId);
    const underWins = (under ? support(under) : -1) > (over ? support(over) : -1);
    const side: SideName = underWins ? 'Under' : 'Over';
    const price = underWins ? row.underPrice : row.overPrice;
    const check = underWins ? under : over;
    const brief = underWins ? row.underBrief : row.overBrief;
    const gated = applySampleGate({
      sampleGames: brief.sampleGames,
      sampleMin: policy.propMinSampleGames,
      action: check ? actionFromVerdict(check.verdict, check.status, false, false, false) : 'no-call',
      label: sideLabel(check, policy),
      slip: slipText(row.player.name, row.info, side, row.point, price, check),
      eligibility: '',
      comment: comment(row, side, row.point, price, check, false, brief.blurb, shorts, policy),
    });
    return [
      team,
      when,
      row.player.name,
      lineText(row.info.label, side, row.point, price),
      gated.label,
      gated.slip,
      gated.comment,
    ];
  }
  const check = verdicts.get(row.id);
  const chance = row.extra ? ` Priced at ${(row.implied * 100).toFixed(1)}%, the extra stat for the ${team}.` : '';
  const gated = applySampleGate({
    sampleGames: row.brief.sampleGames,
    sampleMin: policy.propMinSampleGames,
    action: check ? actionFromVerdict(check.verdict, check.status, false, false, false) : 'no-call',
    label: sideLabel(check, policy),
    slip: slipText(row.player.name, row.info, row.side, row.point, row.price, check),
    eligibility: '',
    comment: `${comment(row, row.side, row.point, row.price, check, row.extra, row.brief.blurb, shorts, policy)}${chance}`,
  });
  return [
    team,
    when,
    row.player.name,
    lineText(row.info.label, row.side, row.point, row.price),
    gated.label,
    gated.slip,
    gated.comment,
  ];
}

function comment(
  row: YardRow | SingleRow,
  side: SideName,
  point: number | null,
  price: number,
  check: PropCheck | undefined,
  extra: boolean,
  blurb: string,
  shorts: Map<string, string>,
  policy: GatePolicy = LEGACY_POLICY,
) {
  const place = row.home ? 'at home' : 'on the road';
  const lead = extra ? 'Extra. ' : '';
  const opponent = shorts.get(row.opponent);
  const versus = opponent ?? `the ${nick(row.opponent)}`;
  return `${lead}${row.player.name} (${row.player.pos || 'player'}) ${lineText(row.info.label, side, point, price)}, ${place} vs ${versus}. ${blurb} ${gateSentence(check, thingFor(row.info, side), policy)} Line is ${row.book}.`;
}
