import { envIs } from '../core/env.js';
import type { DataPaths } from '../core/paths.js';
import { findClosingLine, type OddsCacheRecordLike, storedClv } from '../grading/clv.js';
import { readCatalog } from '../odds/cache.js';
import { nameKey } from '../shared/names.js';
import { easternDay } from '../slate/window.js';
import type { ReviewDb } from './db.js';
import { withTx } from './db.js';
import { regenerateLayerA } from './diagnostics.js';
import { GRADER_VERSION, type GradeInput, type GradeName, gradeLeg } from './grade.js';
import { type MatchCandidate, matchLeg, sameTeam, teamIsHome } from './match.js';
import type { EventResult, OutcomeProvider } from './outcomes/provider.js';
import { type PlayerStatLine, statFor } from './prop-stats.js';
import { gradeableSummary } from './repo/legs.js';
import {
  appendHistory,
  eventsForDay,
  getEvent,
  getOutcome,
  type StoredEvent,
  setLegEvent,
  setSummary,
  upsertAutoOutcome,
  upsertEvent,
  writeManualOutcome,
} from './repo/outcomes.js';
import { setGradeState } from './repo/runs.js';
import { settleTicket, type TicketOneLegRule } from './settle.js';
import { stampIso } from './time.js';

const HOUR = 60 * 60 * 1000;

export type FetchResult = {
  checked: number;
  settled: number;
  stillPending: number;
  unmatched: number;
  errors: string[];
};

type OpenLeg = {
  leg_id: string;
  run_id: string;
  decision_id: string;
  sport: string;
  league: string | null;
  odds_key: string | null;
  event_id: string;
  espn_event_id: string | null;
  kickoff: string;
  team: string;
  opponent: string;
  team_espn_id: string | null;
  opponent_espn_id: string | null;
  market: string;
  market_key: string | null;
  side: string | null;
  line: number | null;
  player: string | null;
  book: string | null;
  american_price: number | null;
  implied_prob: number | null;
  odds_source: string | null;
  action: string;
  outcome: string | null;
  outcome_source: string | null;
};

const ATTEMPT_CAP = 8;

export async function fetchOutcomes(
  db: ReviewDb,
  provider: OutcomeProvider,
  options: {
    runId?: string | null;
    since?: string | null;
    until?: string | null;
    manual?: boolean;
    signal?: AbortSignal;
    /** Fixture cache rows. Omitted reads the local odds catalog once. */
    closingRecords?: OddsCacheRecordLike[];
  } = {},
): Promise<FetchResult> {
  const signal = options.signal ?? new AbortController().signal;
  const manual = options.manual === true;
  const legs = openLegs(db, options.runId ?? null, options.since ?? null, options.until ?? null, !manual);
  const errors: string[] = [];
  const refreshIds = new Set<string>();
  for (const leg of legs) {
    if (!leg.espn_event_id) continue;
    const cached = getEvent(db, leg.espn_event_id);
    if (cached && dueForCorrection(cached)) refreshIds.add(cached.espn_event_id);
  }
  const days = new Map<string, Set<string>>();
  for (const leg of legs) {
    if (covered(db, leg, refreshIds)) continue;
    if (!leg.odds_key) continue;
    const key = leg.odds_key;
    const set = days.get(key) ?? new Set<string>();
    for (const day of neighborDays(leg.kickoff)) set.add(day);
    days.set(key, set);
  }
  for (const [oddsKey, dates] of days) {
    for (const day of dates) {
      try {
        const events = await provider.scoreboard(oddsKey, day, signal);
        for (const event of events) rememberEvent(db, event, day);
      } catch (error) {
        errors.push(error instanceof Error ? error.message : 'ESPN did not answer.');
      }
    }
  }
  let settled = 0;
  let pending = 0;
  let unmatched = 0;
  const runs = new Set<string>();
  const closingRecords = options.closingRecords ?? (await readClosingCatalog());
  for (const leg of legs) {
    try {
      const graded = gradeOpenLeg(db, provider, leg, signal, closingRecords);
      const outcome = await graded;
      if (outcome === 'pending' && !leg.espn_event_id && !getOutcome(db, leg.leg_id)?.espn_event_id) unmatched += 1;
      if (outcome === 'win' || outcome === 'loss' || outcome === 'push' || outcome === 'void') settled += 1;
      else pending += 1;
      noteAttempt(db, leg.leg_id, manual, outcome === 'pending');
      runs.add(leg.run_id);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : 'Grade failed.');
      pending += 1;
    }
  }
  for (const id of refreshIds) db.run('UPDATE espn_events SET final_refetched = 1 WHERE espn_event_id = ?', [id]);
  for (const runId of runs) {
    withTx(db, () => {
      settleRun(db, runId);
      refreshGrade(db, runId);
      regenerateLayerA(db, runId);
    });
  }
  return { checked: legs.length, settled, stillPending: pending, unmatched, errors };
}

async function readClosingCatalog(): Promise<OddsCacheRecordLike[]> {
  try {
    return await readCatalog();
  } catch {
    return [];
  }
}

function storeClosingValue(db: ReviewDb, leg: OpenLeg, records: OddsCacheRecordLike[]) {
  const closing = findClosingLine(
    {
      market: leg.market,
      marketKey: leg.market_key,
      // Spread rows store favorite or underdog. The cached outcome is the team at this point.
      side: leg.market === 'spread' ? null : leg.side,
      point: leg.line,
      team: leg.team,
      opponent: leg.opponent,
      player: leg.player,
      kickoff: leg.kickoff,
      book: leg.book,
      americanPrice: leg.american_price,
      implied: leg.implied_prob,
      eventId: leg.event_id,
    },
    records,
    {
      source: leg.odds_source ?? undefined,
      oddsKey: leg.odds_key ?? undefined,
    },
  );
  const stored = storedClv(closing);
  db.run('UPDATE predicted_legs SET clv_pct = ?, beat_close = ? WHERE leg_id = ?', [
    stored.clvPct,
    stored.beatClose,
    leg.leg_id,
  ]);
}

async function gradeOpenLeg(
  db: ReviewDb,
  provider: OutcomeProvider,
  leg: OpenLeg,
  signal: AbortSignal,
  records: OddsCacheRecordLike[],
): Promise<GradeName> {
  const found = await eventFor(db, leg);
  const event = found?.event ?? null;
  const method = found?.method ?? (leg.team_espn_id && leg.opponent_espn_id ? 'espn-id' : 'name-alias');
  const existing = getOutcome(db, leg.leg_id);
  if (!event) {
    if (!existing) writePending(db, leg, null, null, records);
    return existing?.result === 'win' ||
      existing?.result === 'loss' ||
      existing?.result === 'push' ||
      existing?.result === 'void'
      ? existing.result
      : 'pending';
  }
  const home = event.home_score;
  const away = event.away_score;
  const isHome = teamIsHome(leg.team, leg.team_espn_id, storedToResult(event));
  const teamScore = isHome == null || home == null || away == null ? null : isHome ? home : away;
  const opponentScore = isHome == null || home == null || away == null ? null : isHome ? away : home;
  const prop = await propStat(db, provider, leg, event, signal);
  const driver = driverOf(event, leg.team);
  const input: GradeInput = {
    market: leg.market as GradeInput['market'],
    marketKey: leg.market_key,
    side: leg.side,
    line: leg.line,
    teamScore,
    opponentScore,
    sport: leg.sport,
    threeWay: leg.sport === 'Soccer' && leg.market === 'moneyline',
    state: event.state as GradeInput['state'],
    completed: event.completed === 1,
    statusName: event.status_name,
    periods: event.periods_json ? (JSON.parse(event.periods_json) as GradeInput['periods']) : null,
    teamIsHome: isHome,
    stat: prop?.value ?? null,
    played: prop ? prop.played : null,
    finishPosition: driver?.position ?? null,
    starterStatus: driver?.status ?? null,
  };
  if (leg.market === 'prop' && prop && !prop.known) {
    writeAuto(db, leg, 'pending', null, null, event, method, records);
    return 'pending';
  }
  const graded = gradeLeg(input);
  writeAuto(db, leg, graded.result, graded.actualValue, graded.actualText, event, method, records);
  return graded.result;
}

function writePending(
  db: ReviewDb,
  leg: OpenLeg,
  actual: number | null,
  text: string | null,
  records: OddsCacheRecordLike[],
) {
  writeAuto(db, leg, 'pending', actual, text, null, null, records);
}

function writeAuto(
  db: ReviewDb,
  leg: OpenLeg,
  result: GradeName,
  actual: number | null,
  text: string | null,
  event: StoredEvent | null,
  method: string | null,
  records: OddsCacheRecordLike[],
) {
  const now = stampIso();
  const previous = getOutcome(db, leg.leg_id);
  upsertAutoOutcome(db, {
    leg_id: leg.leg_id,
    result,
    actual_value: actual,
    actual_text: text,
    home_score: event?.home_score ?? null,
    away_score: event?.away_score ?? null,
    espn_event_id: event?.espn_event_id ?? null,
    match_method: method,
    settled_at: result === 'pending' ? null : now,
    source: 'auto_api',
    auto_result: result,
    override_note: null,
    graded_by: 'engine',
    grader_version: GRADER_VERSION,
    updated_at: now,
  });
  storeClosingValue(db, leg, records);
  if (previous?.source === 'manual') return;
  if (!previous || previous.result !== result) appendHistory(db, leg.leg_id, result, 'auto_api', null, 'engine', now);
}

async function eventFor(db: ReviewDb, leg: OpenLeg) {
  if (leg.espn_event_id) {
    const cached = getEvent(db, leg.espn_event_id);
    if (cached) {
      const method = leg.team_espn_id && leg.opponent_espn_id ? 'espn-id' : 'name-alias';
      return { event: cached, method };
    }
  }
  const pool = neighborDays(leg.kickoff).flatMap((day) => (leg.odds_key ? eventsForDay(db, leg.odds_key, day) : []));
  const events = pool.map(storedToResult);
  let hit: { method: string | null; event: EventResult | null } = matchLeg(candidate(leg), events);
  if (!hit.event) {
    // Doubleheader fallback, exact kickoff only, matching grading/grade-run.ts:
    // same teams on one day are ambiguous, but the one event whose start is
    // exactly the recorded kickoff is accepted. Proximity is never conflated.
    const seen = new Set<string>();
    const exact = pool.filter((row) => {
      if (seen.has(row.espn_event_id)) return false;
      seen.add(row.espn_event_id);
      if (row.start_at !== leg.kickoff) return false;
      const home = row.home_name ?? '';
      const away = row.away_name ?? '';
      return (
        (sameTeam(leg.team, home) && sameTeam(leg.opponent, away)) ||
        (sameTeam(leg.team, away) && sameTeam(leg.opponent, home))
      );
    });
    if (exact.length === 1 && exact[0]) hit = { method: 'kickoff-exact', event: storedToResult(exact[0]) };
  }
  if (!hit.event) return null;
  setLegEvent(db, leg.leg_id, hit.event.espnEventId);
  leg.espn_event_id = hit.event.espnEventId;
  const stored = getEvent(db, hit.event.espnEventId);
  return stored ? { event: stored, method: hit.method } : null;
}

async function propStat(
  db: ReviewDb,
  provider: OutcomeProvider,
  leg: OpenLeg,
  event: StoredEvent,
  signal: AbortSignal,
) {
  if (leg.market !== 'prop' || !leg.player) return null;
  let lines: PlayerStatLine[] = [];
  if (event.summary_json) lines = JSON.parse(event.summary_json) as PlayerStatLine[];
  else if (event.completed === 1 && leg.odds_key) {
    const fetched = await provider.boxScore(leg.odds_key, event.espn_event_id, signal);
    if (fetched) {
      lines = fetched;
      setSummary(db, event.espn_event_id, JSON.stringify(fetched));
    }
  }
  const published = new Set<string>();
  for (const line of lines) for (const key of Object.keys(line.stats)) published.add(key);
  const player = lines.find((line) => nameKey(line.name) === nameKey(leg.player ?? '')) ?? null;
  return statFor(leg.market_key ?? '', player, published);
}

function driverOf(event: StoredEvent, team: string) {
  if (!event.summary_json && event.odds_key !== 'motorsport_f1' && event.home_name) return null;
  const raw = event.summary_json;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as {
      finishOrder?: {
        driver: string;
        position: number | null;
        status: 'finished' | 'dnf' | 'dsq' | 'dns';
      }[];
    };
    const row = parsed.finishOrder?.find((item) => item.driver.toLowerCase() === team.toLowerCase());
    return row ?? null;
  } catch {
    return null;
  }
}

function rememberEvent(db: ReviewDb, event: EventResult, day: string) {
  const existing = getEvent(db, event.espnEventId);
  if (existing?.completed === 1 && !dueForCorrection(existing)) return;
  const now = stampIso();
  upsertEvent(db, {
    espn_event_id: event.espnEventId,
    odds_key: event.oddsKey,
    scoreboard_day: day,
    start_at: event.startAt,
    state: event.state,
    status_name: event.statusName,
    completed: event.completed ? 1 : 0,
    home_espn_id: event.home.espnId,
    away_espn_id: event.away.espnId,
    home_name: event.home.name,
    away_name: event.away.name,
    home_score: event.home.score,
    away_score: event.away.score,
    periods_json: event.periods ? JSON.stringify(event.periods) : null,
    summary_json: event.finishOrder ? JSON.stringify({ finishOrder: event.finishOrder }) : null,
    fetched_at: now,
    final_at: event.completed ? now : null,
  });
}

function storedToResult(row: StoredEvent): EventResult {
  let finishOrder: EventResult['finishOrder'];
  if (row.summary_json) {
    try {
      finishOrder = (JSON.parse(row.summary_json) as { finishOrder?: EventResult['finishOrder'] }).finishOrder;
    } catch {
      finishOrder = undefined;
    }
  }
  return {
    espnEventId: row.espn_event_id,
    oddsKey: row.odds_key,
    startAt: row.start_at,
    state: row.state === 'in' || row.state === 'post' ? row.state : 'pre',
    statusName: row.status_name,
    completed: row.completed === 1,
    home: { espnId: row.home_espn_id, name: row.home_name ?? '', score: row.home_score },
    away: { espnId: row.away_espn_id, name: row.away_name ?? '', score: row.away_score },
    periods: row.periods_json ? (JSON.parse(row.periods_json) as EventResult['periods']) : null,
    ...(finishOrder ? { finishOrder } : {}),
  };
}

function candidate(leg: OpenLeg): MatchCandidate {
  return {
    team: leg.team,
    opponent: leg.opponent,
    teamEspnId: leg.team_espn_id,
    opponentEspnId: leg.opponent_espn_id,
    kickoff: leg.kickoff,
    sport: leg.sport,
    marketKey: leg.market_key,
  };
}

function covered(db: ReviewDb, leg: OpenLeg, refreshIds: Set<string>) {
  if (!leg.espn_event_id) return false;
  if (refreshIds.has(leg.espn_event_id)) return false;
  return getEvent(db, leg.espn_event_id)?.completed === 1;
}

function dueForCorrection(event: { completed: number; final_at: string | null; final_refetched?: number | null }) {
  if (event.completed !== 1 || event.final_refetched === 1 || !event.final_at) return false;
  const age = Date.now() - Date.parse(event.final_at);
  return age >= 0 && age <= 24 * HOUR;
}

function noteAttempt(db: ReviewDb, legId: string, manual: boolean, pending: boolean) {
  if (manual) {
    db.run('UPDATE leg_outcomes SET fetch_attempts = 0, last_checked_at = ? WHERE leg_id = ?', [stampIso(), legId]);
    return;
  }
  if (!pending) return;
  db.run(
    'UPDATE leg_outcomes SET fetch_attempts = COALESCE(fetch_attempts, 0) + 1, last_checked_at = ? WHERE leg_id = ?',
    [stampIso(), legId],
  );
}

function neighborDays(kickoff: string) {
  const day = easternDay(kickoff);
  if (!day) return [];
  const [year = 1970, month = 1, date = 1] = day.split('-').map(Number);
  return [-1, 0, 1].map((shift) => {
    const next = new Date(Date.UTC(year, month - 1, date + shift));
    return next.toISOString().slice(0, 10).replaceAll('-', '');
  });
}

function openLegs(
  db: ReviewDb,
  runId: string | null,
  since: string | null,
  until: string | null,
  respectAttempts: boolean,
) {
  return db.all<OpenLeg>(
    `SELECT l.leg_id, l.run_id, l.decision_id, l.sport, l.league, l.odds_key, l.event_id, l.espn_event_id,
            l.kickoff, l.team, l.opponent, l.team_espn_id, l.opponent_espn_id, l.market, l.market_key,
            l.side, l.player, l.line, l.action, l.book, l.american_price, l.implied_prob, r.odds_source,
            o.result AS outcome, o.source AS outcome_source
     FROM predicted_legs l
     JOIN runs r ON r.run_id = l.run_id
     LEFT JOIN leg_outcomes o ON o.leg_id = l.leg_id
     WHERE l.gradeable = 1 AND l.removed_at IS NULL
       AND (? IS NULL OR l.run_id = ?)
       AND (? IS NULL OR l.kickoff >= ?)
       AND (? IS NULL OR l.kickoff <= ?)
       AND (o.leg_id IS NULL OR o.result = 'pending')
       AND (? = 0 OR COALESCE(o.fetch_attempts, 0) < ?)`,
    [runId, runId, since, since, until, until, respectAttempts ? 1 : 0, ATTEMPT_CAP],
  );
}

function settleRun(db: ReviewDb, runId: string, rule: TicketOneLegRule = 'straight') {
  const parlays = db.all<{ parlay_id: string; stake_units: number }>(
    'SELECT parlay_id, stake_units FROM predicted_parlays WHERE run_id = ?',
    [runId],
  );
  const now = stampIso();
  for (const parlay of parlays) {
    const legs = db.all<{
      leg_id: string | null;
      result: GradeName | null;
      american_price: number | null;
    }>(
      `SELECT pl.leg_id, o.result, pl.american_price
       FROM parlay_legs pl
       LEFT JOIN leg_outcomes o ON o.leg_id = pl.leg_id
       WHERE pl.parlay_id = ?
       ORDER BY pl.position`,
      [parlay.parlay_id],
    );
    const settled = settleTicket(
      legs.map((leg, index) => ({
        id: leg.leg_id ?? `missing-${index}`,
        result: leg.result ?? 'pending',
        american: leg.american_price,
      })),
      parlay.stake_units,
      rule,
    );
    db.run(
      `INSERT INTO parlay_outcomes (
        parlay_id, result, legs_won, legs_lost, legs_pushed, legs_void, legs_pending, effective_leg_count,
        settled_decimal, settled_american, net_units, near_miss, busting_leg_id, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(parlay_id) DO UPDATE SET
        result = excluded.result, legs_won = excluded.legs_won, legs_lost = excluded.legs_lost,
        legs_pushed = excluded.legs_pushed, legs_void = excluded.legs_void, legs_pending = excluded.legs_pending,
        effective_leg_count = excluded.effective_leg_count, settled_decimal = excluded.settled_decimal,
        settled_american = excluded.settled_american, net_units = excluded.net_units,
        near_miss = excluded.near_miss, busting_leg_id = excluded.busting_leg_id, updated_at = excluded.updated_at`,
      [
        parlay.parlay_id,
        settled.result,
        settled.legsWon,
        settled.legsLost,
        settled.legsPushed,
        settled.legsVoid,
        settled.legsPending,
        settled.effectiveLegCount,
        settled.settledDecimal,
        settled.settledAmerican,
        settled.netUnits,
        settled.nearMiss ? 1 : 0,
        settled.bustingLegId,
        now,
      ],
    );
  }
}

function refreshGrade(db: ReviewDb, runId: string) {
  const summary = gradeableSummary(db, runId);
  const gradeable = Number(summary?.gradeable ?? 0);
  const settled = Number(summary?.settled ?? 0);
  const state =
    gradeable === 0 ? 'not-gradeable' : settled === 0 ? 'ungraded' : settled >= gradeable ? 'graded' : 'partial';
  setGradeState(db, runId, state, state === 'graded' ? stampIso() : null, stampIso());
}

export function overrideLeg(
  db: ReviewDb,
  input: {
    legId: string;
    result: 'win' | 'loss' | 'push' | 'void';
    note: string;
    actualValue?: number | null;
    actualText?: string | null;
    actor?: string | null;
  },
) {
  const note = input.note.trim();
  if (note.length < 1 || note.length > 400) throw new Error('A note is required.');
  const leg = db.get<{ leg_id: string; run_id: string }>('SELECT leg_id, run_id FROM predicted_legs WHERE leg_id = ?', [
    input.legId,
  ]);
  if (!leg) throw new Error('LEG_NOT_FOUND');
  const existing = getOutcome(db, input.legId);
  const now = stampIso();
  withTx(db, () => {
    writeManualOutcome(db, {
      leg_id: input.legId,
      result: input.result,
      actual_value: input.actualValue ?? existing?.actual_value ?? null,
      actual_text: input.actualText ?? existing?.actual_text ?? null,
      home_score: existing?.home_score ?? null,
      away_score: existing?.away_score ?? null,
      espn_event_id: existing?.espn_event_id ?? null,
      match_method: existing?.match_method ?? 'manual',
      settled_at: now,
      source: 'manual',
      auto_result: existing?.auto_result ?? existing?.result ?? null,
      override_note: note,
      graded_by: input.actor || 'local',
      grader_version: GRADER_VERSION,
      updated_at: now,
    });
    appendHistory(db, input.legId, input.result, 'manual', note, input.actor || 'local', now);
    settleRun(db, leg.run_id);
    refreshGrade(db, leg.run_id);
    regenerateLayerA(db, leg.run_id);
  });
  return getOutcome(db, input.legId);
}

export function clearOverride(db: ReviewDb, legId: string, actor = 'local') {
  const leg = db.get<{ leg_id: string; run_id: string }>('SELECT leg_id, run_id FROM predicted_legs WHERE leg_id = ?', [
    legId,
  ]);
  if (!leg) throw new Error('LEG_NOT_FOUND');
  const existing = getOutcome(db, legId);
  const now = stampIso();
  const restored = existing?.auto_result ?? 'pending';
  withTx(db, () => {
    if (!existing) {
      upsertAutoOutcome(db, {
        leg_id: legId,
        result: 'pending',
        actual_value: null,
        actual_text: null,
        home_score: null,
        away_score: null,
        espn_event_id: null,
        match_method: null,
        settled_at: null,
        source: 'auto_api',
        auto_result: 'pending',
        override_note: null,
        graded_by: actor,
        grader_version: GRADER_VERSION,
        updated_at: now,
      });
    } else {
      db.run(
        `UPDATE leg_outcomes
         SET result = ?, source = 'auto_api', override_note = NULL, graded_by = ?, updated_at = ?, settled_at = ?
         WHERE leg_id = ?`,
        [restored, actor, now, restored === 'pending' ? null : now, legId],
      );
    }
    appendHistory(db, legId, restored, 'auto_api', null, actor, now);
    settleRun(db, leg.run_id);
    refreshGrade(db, leg.run_id);
    regenerateLayerA(db, leg.run_id);
  });
  return getOutcome(db, legId);
}

export function manualMatch(db: ReviewDb, legId: string, espnEventId: string, actor = 'local') {
  const leg = db.get<{ leg_id: string; run_id: string }>('SELECT leg_id, run_id FROM predicted_legs WHERE leg_id = ?', [
    legId,
  ]);
  if (!leg) throw new Error('LEG_NOT_FOUND');
  const event = getEvent(db, espnEventId);
  if (!event) throw new Error('EVENT_NOT_FOUND');
  const now = stampIso();
  setLegEvent(db, legId, espnEventId);
  const existing = getOutcome(db, legId);
  if (!existing) {
    upsertAutoOutcome(db, {
      leg_id: legId,
      result: 'pending',
      actual_value: null,
      actual_text: null,
      home_score: event.home_score,
      away_score: event.away_score,
      espn_event_id: espnEventId,
      match_method: 'manual',
      settled_at: null,
      source: 'auto_api',
      auto_result: 'pending',
      override_note: null,
      graded_by: actor,
      grader_version: GRADER_VERSION,
      updated_at: now,
    });
  } else if (existing.source !== 'manual') {
    db.run(
      `UPDATE leg_outcomes SET espn_event_id = ?, match_method = 'manual', home_score = ?, away_score = ?, updated_at = ? WHERE leg_id = ?`,
      [espnEventId, event.home_score, event.away_score, now, legId],
    );
  }
  return getOutcome(db, legId);
}

export function startOutcomeAutoFetch(options: { paths: DataPaths; activeRun?: () => boolean; intervalMs?: number }) {
  if (envIs('PARLAY_REVIEW_AUTOFETCH', '0')) return () => {};
  const timer = setInterval(
    () => {
      if (options.activeRun?.()) return;
      void fetchDue(options.paths);
    },
    options.intervalMs ?? 30 * 60 * 1000,
  );
  timer.unref();
  return () => clearInterval(timer);
}

async function fetchDue(paths: DataPaths) {
  const { openReview } = await import('./import.js');
  const { createEspnProvider } = await import('./outcomes/espn.js');
  const db = openReview(paths);
  if (!db) return;
  const now = Date.now();
  const since = new Date(now - 7 * 24 * HOUR).toISOString();
  const until = new Date(now - 3 * HOUR).toISOString();
  await fetchOutcomes(db, createEspnProvider(), { since, until });
}
