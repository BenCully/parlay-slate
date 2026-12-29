import { listSlateFiles, readContained, runIdOf } from '../core/catalog-files.js';
import { envIs } from '../core/env.js';
import type { DataPaths } from '../core/paths.js';
import { loadSavedSlate } from '../shared/legacy.js';
import { decimalToAmerican, implied } from '../shared/parlay-math.js';
import { LEGACY_POLICY } from '../shared/risk.js';
import type { SavedBoard, SavedDecision, SavedSlate, SavedSport, SavedTicket } from '../shared/saved-slate.js';
import { sportsOf } from '../shared/saved-slate.js';
import { easternDay } from '../slate/window.js';
import { f1MarketKey } from '../sports/formula1/market.js';
import { SPORTS } from '../sports/index.js';
import { refreshRun } from './analytics/facts.js';
import type { ReviewDb } from './db.js';
import { openReviewDb, withTx } from './db.js';
import { type FairSide, fairQuotes } from './fair.js';
import { legIdFor, parlayIdFor, sha256 } from './ids.js';
import { migrate } from './migrations.js';
import {
  deleteMissingLegs,
  deleteMissingParlays,
  gradeableSummary,
  type LegInsert,
  type ParlayInsert,
  type ParlayLegInsert,
  replaceParlayLegs,
  upsertLeg,
  upsertParlay,
} from './repo/legs.js';
import { getRun, getSource, type RunRow, setGradeState, touchSource, upsertRun } from './repo/runs.js';
import { stampIso } from './time.js';

const ACTIONS = new Set(['take', 'lean', 'pass', 'no-call', 'no-line', 'dropped']);
const VERDICTS = new Set(['supported', 'contradicted', 'unsupported']);

type RunGates = {
  riskLevel: number | null;
  policyVersion: string | null;
  gates: {
    minImplied: number;
    rerankMin: number;
    rerankTopK: number;
    verifyMin: number;
    ticketSizes: number[];
    maxTickets: number;
    propMinSampleGames: number;
  };
};

/** 1 when weather was on, 0 when the block is saved and off, null when the save has no weather block. */
function weatherFlag(slate: SavedSlate): number | null {
  if (slate.weather == null) return null;
  return slate.weather.enabled ? 1 : 0;
}

const CONTEXT_KEYS = ['propContext', 'schedule', 'starters', 'injuries'] as const;

function enabledBlock(value: unknown) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    (value as { enabled?: unknown }).enabled === true
  );
}

/**
 * 1 when any context block is on, 0 when at least one of those keys is saved
 * and none are on, null when the save has none of them. The blocks are optional
 * fields other saves write; this reader does not add them to SavedSlate.
 */
function contextFlag(slate: SavedSlate): number | null {
  const raw = slate as unknown as Record<string, unknown>;
  const present = CONTEXT_KEYS.filter((key) => Object.hasOwn(raw, key));
  if (!present.length) return null;
  return present.some((key) => enabledBlock(raw[key])) ? 1 : 0;
}

/** 1 or 0 only when decision.schedule is an object with a boolean backToBack. Otherwise null. */
function backToBackFlag(decision: SavedDecision): number | null {
  const schedule = (decision as unknown as { schedule?: unknown }).schedule;
  if (schedule === null || typeof schedule !== 'object' || Array.isArray(schedule)) return null;
  const flag = (schedule as { backToBack?: unknown }).backToBack;
  if (flag === true) return 1;
  if (flag === false) return 0;
  return null;
}

/** Pre-risk slates (no risk block) keep legacy gates but record risk: null, not 50 (D6). */
function slateGates(slate: SavedSlate): RunGates {
  const risk = slate.risk ?? null;
  const gates = risk?.gates ?? {
    minImplied: LEGACY_POLICY.minImplied,
    rerankMin: LEGACY_POLICY.rerankMin,
    rerankTopK: LEGACY_POLICY.rerankTopK,
    verifyMin: LEGACY_POLICY.verifyMin,
    ticketSizes: LEGACY_POLICY.ticketSizes,
    maxTickets: LEGACY_POLICY.maxTickets,
    propMinSampleGames: LEGACY_POLICY.propMinSampleGames,
  };
  return {
    riskLevel: risk ? risk.level : null,
    policyVersion: risk ? risk.policyVersion : null,
    gates,
  };
}

function gatesPayload(slate: SavedSlate) {
  const info = slateGates(slate);
  return JSON.stringify({
    risk: info.riskLevel,
    policyVersion: info.policyVersion,
    favoriteMin: info.gates.minImplied,
    rerankMin: info.gates.rerankMin,
    topK: info.gates.rerankTopK,
    verifyMin: info.gates.verifyMin,
    ticketSizes: info.gates.ticketSizes,
    maxTickets: info.gates.maxTickets,
    propMinSampleGames: info.gates.propMinSampleGames,
  });
}

export type ImportReport = {
  imported: number;
  unchanged: number;
  invalid: number;
  legacyOnly: number;
  orphans: number;
};

export type ImportOptions = { dryRun?: boolean };

export async function importAll(paths: DataPaths, db: ReviewDb, options: ImportOptions = {}): Promise<ImportReport> {
  const report: ImportReport = { imported: 0, unchanged: 0, invalid: 0, legacyOnly: 0, orphans: 0 };
  const files = await listSlateFiles(paths.root, paths.history, paths.snapshots);
  for (const relativePath of files) {
    try {
      const text = await readContained(paths.root, relativePath);
      if (text == null) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(text) as unknown;
      } catch {
        report.invalid += 1;
        continue;
      }
      const loaded = loadSavedSlate(parsed);
      if (!loaded.ok) {
        report.invalid += 1;
        continue;
      }
      const evidence = await readEvidence(paths.root, relativePath);
      const outcome = importOne(db, relativePath, text, loaded.slate, evidence, options.dryRun === true);
      report.imported += outcome.imported;
      report.unchanged += outcome.unchanged;
      report.legacyOnly += outcome.legacyOnly;
      report.orphans += outcome.orphans;
    } catch (error) {
      report.invalid += 1;
      const message = error instanceof Error ? error.message : 'import failed';
      console.error(`Review import skipped ${relativePath}: ${message}`);
    }
  }
  return report;
}

export function openReview(paths: DataPaths): ReviewDb | null {
  const db = openReviewDb(paths);
  if (!db) return null;
  migrate(db);
  return db;
}

function importOne(
  db: ReviewDb,
  relativePath: string,
  text: string,
  slate: SavedSlate,
  evidence: Map<string, string>,
  dryRun: boolean,
) {
  const runId = runIdOf(slate, relativePath, text);
  const hash = sha256(text);
  const savedAt = slate.savedAt || stampIso();
  const existingSource = getSource(db, runId, relativePath);
  const mapped = mapSlate(runId, relativePath, hash, slate, evidence);
  if (existingSource?.content_hash === hash) {
    if (!dryRun) {
      const existingRun = getRun(db, runId);
      const stale =
        existingRun &&
        (existingRun.gates_json !== mapped.run.gates_json ||
          existingRun.risk_level !== mapped.run.risk_level ||
          existingRun.policy_version !== mapped.run.policy_version ||
          existingRun.provider_models !== mapped.run.provider_models ||
          existingRun.prompt_versions !== mapped.run.prompt_versions ||
          existingRun.config_fingerprint !== mapped.run.config_fingerprint);
      if (stale) {
        withTx(db, () => {
          upsertRun(db, mapped.run);
          for (const leg of mapped.legs) upsertLeg(db, leg);
          refreshRun(db, runId);
        });
      }
    }
    return { imported: 0, unchanged: 1, legacyOnly: 0, orphans: 0 };
  }
  const existing = getRun(db, runId);
  if (existing && existing.saved_at > savedAt) {
    if (!dryRun) touchSource(db, runId, relativePath, hash, stampIso());
    return { imported: 0, unchanged: 1, legacyOnly: 0, orphans: 0 };
  }
  if (dryRun) {
    return {
      imported: 1,
      unchanged: 0,
      legacyOnly: mapped.run.provenance === 'legacy' ? 1 : 0,
      orphans: 0,
    };
  }
  let orphans = 0;
  withTx(db, () => {
    upsertRun(db, mapped.run);
    touchSource(db, runId, relativePath, hash, stampIso());
    for (const leg of mapped.legs) upsertLeg(db, leg);
    const removed = deleteMissingLegs(
      db,
      runId,
      mapped.legs.map((leg) => leg.leg_id),
    );
    orphans += removed.length;
    if (removed.length) console.error(`Review import dropped ${removed.length} leg(s) that left ${runId}.`);
    for (const parlay of mapped.parlays) {
      upsertParlay(db, parlay.row);
      replaceParlayLegs(db, parlay.row.parlay_id, parlay.legs);
    }
    deleteMissingParlays(
      db,
      runId,
      mapped.parlays.map((parlay) => parlay.row.parlay_id),
    );
    const summary = gradeableSummary(db, runId);
    const gradeable = Number(summary?.gradeable ?? 0);
    const settled = Number(summary?.settled ?? 0);
    const gradeState =
      gradeable === 0 ? 'not-gradeable' : settled === 0 ? 'ungraded' : settled >= gradeable ? 'graded' : 'partial';
    setGradeState(db, runId, gradeState, gradeState === 'graded' ? stampIso() : null, stampIso());
    refreshRun(db, runId);
  });
  return {
    imported: 1,
    unchanged: 0,
    legacyOnly: mapped.run.provenance === 'legacy' ? 1 : 0,
    orphans,
  };
}

type Mapped = {
  run: RunRow;
  legs: LegInsert[];
  parlays: { row: ParlayInsert; legs: ParlayLegInsert[] }[];
};

function mapSlate(
  runId: string,
  relativePath: string,
  hash: string,
  slate: SavedSlate,
  evidence: Map<string, string>,
): Mapped {
  const sports = sportsOf(slate);
  const now = stampIso();
  const legs: LegInsert[] = [];
  const parlays: Mapped['parlays'] = [];
  let sawDecision = false;
  let sawLegacy = false;
  let inputTokens = 0;
  let outputTokens = 0;
  let sawTokens = false;
  const models = new Set<string>();
  const prompts = new Set<string>();
  const gatesInfo = slateGates(slate);
  const contextOn = contextFlag(slate);
  for (const sport of sports) {
    for (const board of boardsOf(sport)) {
      const games = board.games.decisions ?? [];
      const derived = board.games.derivedDecisions ?? [];
      const props = board.props.decisions ?? [];
      if (games.length || derived.length || props.length) sawDecision = true;
      else if (hasRows(board.games) || hasRows(board.props)) sawLegacy = true;
      const chunk = [...games, ...derived, ...props];
      const fair = fairQuotes(chunk.map((decision) => fairSide(decision, sport.label, board.league)));
      for (const decision of games)
        legs.push(legFrom(runId, sport.label, board.league, 'games', decision, fair, evidence, gatesInfo, contextOn));
      for (const decision of derived)
        legs.push(legFrom(runId, sport.label, board.league, 'games', decision, fair, evidence, gatesInfo, contextOn));
      for (const decision of props)
        legs.push(legFrom(runId, sport.label, board.league, 'props', decision, fair, evidence, gatesInfo, contextOn));
      for (const [index, ticket] of (board.games.tickets ?? []).entries()) {
        const built = parlayFrom(runId, sport.label, board.league, ticket, index, legs);
        if (built) parlays.push(built);
      }
      for (const decision of chunk) {
        if (decision.providerModel) models.add(decision.providerModel);
        if (decision.promptVersion) prompts.add(decision.promptVersion);
        const usage = decision.usage;
        if (usage?.inputTokens != null) {
          inputTokens += usage.inputTokens;
          sawTokens = true;
        }
        if (usage?.outputTokens != null) {
          outputTokens += usage.outputTokens;
          sawTokens = true;
        }
      }
    }
  }
  const provenance = sawDecision && sawLegacy ? 'mixed' : sawDecision ? 'structured' : 'legacy';
  const kickoffs = legs
    .map((leg) => easternDay(leg.kickoff))
    .filter(Boolean)
    .sort();
  const promptList = [...prompts].sort();
  const gates = gatesPayload(slate);
  const run: RunRow = {
    run_id: runId,
    source_path: relativePath,
    source_kind: sourceKind(relativePath),
    content_hash: hash,
    schema_version: slate.schemaVersion ?? null,
    provenance,
    status: slate.status ?? 'stored',
    started_at: slate.startedAt ?? null,
    saved_at: slate.savedAt || now,
    slate_day: kickoffs[0] ?? null,
    odds_day: slate.oddsDay ?? null,
    odds_at: slate.oddsAt ?? null,
    mode: slate.oddsDay ? 'odds-replay' : null,
    model: slate.model ?? null,
    provider_models: JSON.stringify([...models].sort()),
    prompt_versions: JSON.stringify(promptList),
    odds_source: slate.oddsSource ?? null,
    gates_json: gates,
    risk_level: gatesInfo.riskLevel,
    policy_version: gatesInfo.policyVersion,
    config_fingerprint: sha256([slate.model ?? '', promptList.join(','), gates, slate.oddsSource ?? ''].join('|')),
    sports_json: JSON.stringify(sports.map((sport) => sport.label)),
    leg_count: legs.length,
    parlay_count: parlays.length,
    input_tokens: sawTokens ? inputTokens : null,
    output_tokens: sawTokens ? outputTokens : null,
    raw_snapshot: envIs('PARLAY_REVIEW_KEEP_RAW', '1') ? JSON.stringify(slate) : null,
    grade_state: provenance === 'legacy' ? 'not-gradeable' : 'ungraded',
    graded_at: null,
    imported_at: now,
    updated_at: now,
    weather_on: weatherFlag(slate),
  };
  return { run, legs, parlays };
}

function boardsOf(sport: SavedSport) {
  if (sport.leagues?.length) {
    return sport.leagues.map((league) => ({
      league: league.label,
      games: league.games,
      props: league.props,
    }));
  }
  if (sport.games && sport.props) return [{ league: sport.label, games: sport.games, props: sport.props }];
  return [];
}

function hasRows(board: SavedBoard) {
  return board.groups.some((group) => group.length > 0);
}

function fairSide(decision: SavedDecision, sport: string, league: string): FairSide {
  return {
    id: decision.id,
    eventId: decision.eventId,
    market: decision.market,
    team: decision.team,
    side: decision.side ?? null,
    book: decision.book ?? null,
    americanPrice: decision.americanPrice ?? null,
    threeWay: threeWay(sport, league),
    alternatives: (decision.quotedAlternatives ?? []).map((alt) => ({
      market: alt.market,
      side: alt.side,
      book: alt.book,
      americanPrice: alt.americanPrice,
    })),
  };
}

function legFrom(
  runId: string,
  sport: string,
  league: string,
  boardKind: 'games' | 'props',
  decision: SavedDecision,
  fair: Map<string, { fair: number | null; method: string | null; hold: number | null }>,
  evidence: Map<string, string>,
  gatesInfo: RunGates,
  contextOn: number | null,
): LegInsert {
  const marketKey = marketKeyOf(decision, sport);
  const grade = gradeableOf(decision, sport, marketKey);
  const price = decision.americanPrice ?? null;
  const impliedProb = decision.implied ?? (price == null ? null : implied(price));
  const quote = fair.get(decision.id);
  const model = modelOf(decision);
  const action = ACTIONS.has(decision.action) ? decision.action : 'pass';
  const verdict = decision.verdict && VERDICTS.has(decision.verdict) ? decision.verdict : null;
  const evidenceText = action === 'take' || action === 'lean' ? (evidence.get(decision.id) ?? null) : null;
  return {
    leg_id: legIdFor(runId, decision.id, boardKind),
    run_id: runId,
    decision_id: decision.id,
    board_kind: boardKind,
    sport,
    league,
    odds_key: oddsKey(sport, league),
    event_id: decision.eventId || 'unknown',
    espn_event_id: null,
    kickoff: decision.kickoff || '1970-01-01T00:00:00Z',
    matchup: decision.matchup || decision.team,
    team: decision.team,
    opponent: decision.opponent || '',
    team_espn_id: decision.teamMark?.espnId ?? null,
    opponent_espn_id: decision.opponentMark?.espnId ?? null,
    market: decision.market,
    market_key: marketKey,
    selection: selectionOf(decision),
    side: decision.side ?? null,
    player: decision.player ?? null,
    line: decision.point ?? null,
    book: decision.book ?? null,
    american_price: price == null ? null : Math.round(price),
    implied_prob: impliedProb,
    fair_prob: quote?.fair ?? null,
    fair_method: quote?.method ?? null,
    hold_pct: quote?.hold ?? null,
    model_prob: model.prob,
    model_prob_basis: model.basis,
    edge: model.prob != null && quote?.fair != null ? model.prob - quote.fair : null,
    relevance: decision.relevance ?? null,
    verdict,
    confidence: decision.confidence ?? null,
    probabilities_json: decision.probabilities ? JSON.stringify(decision.probabilities) : null,
    action,
    confidence_tier: tierOf(decision.confidence),
    drop_reason: decision.dropReason === 'gate' || decision.dropReason === 'cap' ? decision.dropReason : null,
    slip: decision.slip || 'Pass',
    rationale: decision.comment || '',
    eligibility: decision.eligibility || '',
    warning: decision.warning ?? null,
    evidence_hash: decision.evidenceHash ?? null,
    evidence_text: evidenceText,
    input_hash: decision.inputHash ?? null,
    provider: decision.provider ?? null,
    provider_model: decision.providerModel ?? null,
    prompt_version: decision.promptVersion ?? null,
    quote_at: decision.quoteAt ?? null,
    quote_state: decision.quoteState === 'cached' || decision.quoteState === 'live' ? decision.quoteState : null,
    alternatives_json: JSON.stringify(decision.quotedAlternatives ?? []),
    gradeable: grade.gradeable,
    not_gradeable_reason: grade.reason,
    risk_level: gatesInfo.riskLevel,
    policy_version: gatesInfo.policyVersion,
    derived_from: decision.derivedFrom ?? null,
    favorite_min: decision.gates?.favoriteMin ?? gatesInfo.gates.minImplied,
    verify_min: decision.gates?.verifyMin ?? gatesInfo.gates.verifyMin,
    context_on: contextOn,
    back_to_back: backToBackFlag(decision),
  };
}

function parlayFrom(
  runId: string,
  sport: string,
  league: string,
  ticket: SavedTicket,
  index: number,
  legs: LegInsert[],
) {
  const count = ticket.legs.length;
  if (count < 1 || count > 6) return null;
  const parlayId = parlayIdFor(runId, league, ticket.id);
  const byDecision = new Map(legs.filter((leg) => leg.board_kind === 'games').map((leg) => [leg.decision_id, leg]));
  const memberLegs = ticket.legs.map((leg, position) => {
    const matched = leg.decisionId ? byDecision.get(leg.decisionId) : undefined;
    return {
      parlay_id: parlayId,
      position: position + 1,
      leg_id: matched?.leg_id ?? null,
      decision_id: leg.decisionId,
      event_id: leg.eventId,
      team: leg.team,
      book: leg.book,
      american_price: leg.americanPrice == null ? null : Math.round(leg.americanPrice),
    };
  });
  const books = new Set(ticket.legs.map((leg) => leg.book).filter(Boolean));
  const events = new Set(ticket.legs.map((leg) => leg.eventId).filter(Boolean));
  const fairs = memberLegs.map((leg) => (leg.leg_id ? legs.find((row) => row.leg_id === leg.leg_id)?.fair_prob : null));
  const fairProduct = fairs.every((fair) => fair != null)
    ? fairs.reduce<number>((product, fair) => product * (fair as number), 1)
    : null;
  const shared = events.size > 0 && events.size < ticket.legs.length;
  const row: ParlayInsert = {
    parlay_id: parlayId,
    run_id: runId,
    sport,
    league,
    ticket_id: ticket.id,
    rank: index + 1,
    leg_count: count,
    market_product: ticket.marketProduct,
    fair_product: fairProduct,
    decimal_product: ticket.decimalProduct,
    combined_american: decimalToAmerican(ticket.decimalProduct) ?? 0,
    stake_units: 1,
    strategy_tag: sport === 'Formula 1' && shared ? 'f1-same-race' : `top10-market-product-${count}leg`,
    shared_event: shared ? 1 : 0,
    multi_book: books.size > 1 ? 1 : 0,
    comment: ticket.comment || '',
    assumptions_json: JSON.stringify(ticket.assumptions ?? []),
  };
  return { row, legs: memberLegs };
}

function marketKeyOf(decision: SavedDecision, sport: string) {
  if (decision.marketKey) return decision.marketKey;
  if (decision.market === 'prop') {
    if (decision.id.endsWith(':missing')) return null;
    const parts = decision.id.split(':');
    return parts.length >= 4 ? parts.at(-3) || null : null;
  }
  if (sport === 'Formula 1') {
    return (
      f1MarketKey(decision.side) ??
      f1MarketKey(decision.actionLabel) ??
      f1MarketKey(decision.comment) ??
      f1MarketKey(decision.slip)
    );
  }
  return null;
}

function gradeableOf(decision: SavedDecision, sport: string, marketKey: string | null) {
  if (decision.action === 'no-line' || decision.id.endsWith(':missing')) return { gradeable: 0, reason: 'no-line' };
  if (decision.americanPrice == null) return { gradeable: 0, reason: 'no-price' };
  if (sport === 'Formula 1' && !marketKey) return { gradeable: 0, reason: 'f1-market-unknown' };
  return { gradeable: 1, reason: null };
}

function modelOf(decision: SavedDecision): {
  prob: number | null;
  basis: 'verify-confidence-proxy' | 'none';
} {
  if ((decision.action === 'take' || decision.action === 'lean') && decision.verdict === 'supported') {
    const prob = decision.chosenProbability ?? decision.confidence;
    if (prob != null && Number.isFinite(prob)) return { prob, basis: 'verify-confidence-proxy' };
  }
  return { prob: null, basis: 'none' };
}

/** Fixed descriptive confidence buckets, not the run's verify gate. */
function tierOf(confidence: number | null | undefined) {
  if (confidence == null || !Number.isFinite(confidence)) return 'none';
  // Fixed descriptive confidence bucket, not a gate.
  if (confidence < 0.8) return 'lt80';
  if (confidence < 0.85) return '80to85';
  if (confidence < 0.9) return '85to90';
  return 'ge90';
}

function selectionOf(decision: SavedDecision) {
  if (decision.market === 'prop') {
    return (
      [decision.player, decision.side, decision.point != null ? String(decision.point) : '']
        .filter(Boolean)
        .join(' ') || decision.team
    );
  }
  if (decision.market === 'total') return `${decision.side ?? 'Total'} ${decision.point ?? ''}`.trim();
  if (decision.market === 'spread') {
    const line = decision.point == null ? '' : decision.point > 0 ? ` +${decision.point}` : ` ${decision.point}`;
    return `${decision.team}${line}`.trim();
  }
  if (decision.side && decision.side !== 'home' && decision.side !== 'away')
    return `${decision.team} ${decision.side}`.trim();
  return decision.team;
}

function sourceKind(relativePath: string): RunRow['source_kind'] {
  if (relativePath === 'runs/last-run.json') return 'last-run';
  if (relativePath.includes('/archive/')) return 'archive';
  if (relativePath.startsWith('snapshots/')) return 'snapshot';
  return 'history';
}

function oddsKey(sport: string, league: string) {
  for (const item of SPORTS) {
    if (item.kind === 'board') {
      if (item.label === sport) return item.source.oddsKey;
      continue;
    }
    if (item.label !== sport) continue;
    const found = item.leagues.find((row) => row.label === league);
    if (found) return found.source.oddsKey;
  }
  return null;
}

function threeWay(sport: string, league: string) {
  for (const item of SPORTS) {
    if (item.kind === 'board') {
      if (item.label === sport) return item.source.threeWay;
      continue;
    }
    if (item.label !== sport) continue;
    const found = item.leagues.find((row) => row.label === league);
    if (found) return found.source.threeWay;
  }
  return false;
}

async function readEvidence(root: string, relativePath: string) {
  const out = new Map<string, string>();
  if (!relativePath.endsWith('/slate.json')) return out;
  const side = relativePath.replace(/slate\.json$/, 'evidence.jsonl');
  const text = await readContained(root, side);
  if (!text) return out;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const parsed = JSON.parse(line) as { decisionId?: string; evidence?: string };
      if (!parsed.decisionId || !parsed.evidence) continue;
      const clean = parsed.evidence
        .replace(/https?:\/\/\S+/gi, '')
        .replace(/apiKey/gi, '')
        .trim();
      if (clean) out.set(parsed.decisionId, clean);
    } catch {
      // A bad side-file line is skipped. The slate still imports.
    }
  }
  return out;
}
