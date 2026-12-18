import { createHash } from 'node:crypto';
import { toDecimal } from '../shared/parlay-math.js';
import { LEGACY_POLICY } from '../shared/risk.js';
import { refreshLegFacts, refreshRun } from './analytics/facts.js';
import type { ReviewDb } from './db.js';
import { calibration, type MetricLeg, scoreLegs } from './metrics.js';
import { stampIso } from './time.js';

const DIAGNOSTIC_THRESHOLDS = {
  overconfidentConfidence: 0.85,
  overconfidentImplied: 0.7,
  overconfidentWarnCount: 2,
  overconfidentCriticalExcess: 1.5,
  longshotImplied: 0.65,
  highVigTwoWay: 0.06,
  highVigThreeWay: 0.09,
  highVigTakeShare: 0.25,
  busterTickets: 2,
  busterShare: 0.3,
  coldGap: 0.15,
  coldSample: 10,
  calibrationSample: 20,
  calibrationGap: 0.1,
  calibrationCritical: 0.15,
  gateCount: 2,
  noCallCount: 3,
  staleHours: 12,
  marketBeatSample: 8,
} as const;

export type DiagnosticTagId =
  | 'overconfident_favorite'
  | 'longshot_drag'
  | 'correlated_sgp_miss'
  | 'high_vig_market'
  | 'single_leg_buster'
  | 'sport_cold_streak'
  | 'calibration_gap'
  | 'gate_cost'
  | 'no_call_cost'
  | 'stale_price'
  | 'thin_evidence'
  | 'injury_flag_ignored'
  | 'draw_killed_moneyline'
  | 'key_number_push'
  | 'market_beat_model'
  | 'clean_run';

export type DiagnosticTag = {
  tag: DiagnosticTagId;
  severity: 'info' | 'warn' | 'critical';
  scope: 'leg' | 'parlay' | 'run' | 'rolling';
  legIds: string[];
  parlayIds: string[];
  metric: { name: string; value: number; threshold: number; n?: number };
  evidence: string;
  suggestion: string;
};

export type DiagnosticLeg = {
  legId: string;
  action: string;
  result: string;
  confidence?: number | null;
  implied?: number | null;
  favoriteMin?: number | null;
  fairProb?: number | null;
  holdPct?: number | null;
  threeWay?: boolean;
  quoteState?: string | null;
  quoteAt?: string | null;
  kickoff?: string | null;
  rationale?: string;
  eligibility?: string;
  warning?: string | null;
  sport?: string | null;
  league?: string | null;
  market?: string | null;
  line?: number | null;
  draw?: boolean;
  dropReason?: string | null;
  book?: string | null;
  american?: number | null;
  alternatives?: { book: string; americanPrice: number }[];
};

export type DiagnosticParlay = {
  parlayId: string;
  sharedEvent?: boolean;
  result: string;
  legs: {
    legId: string;
    implied: number | null;
    result: string;
    league?: string | null;
    kickoff?: string | null;
  }[];
};

export type DiagnosticInput = {
  legs: DiagnosticLeg[];
  parlays?: DiagnosticParlay[];
  rolling?: { league: string; hitRate: number; expected: number; n: number }[];
  calibration?: { bucket: string; n: number; gap: number }[];
  bss?: number | null;
  gradedModelLegs?: number;
};

const SUGGESTION = {
  overconfident_favorite:
    'High verify confidence on heavy favorites is not adding information beyond the price. Consider requiring more evidence for −233-or-shorter favorites.',
  longshot_drag: 'The weakest leg sank the ticket. Prefer 2-leg tickets when the third leg is under 65%.',
  correlated_sgp_miss: 'These legs were not independent. Avoid stacking same-race/same-night favorites in one ticket.',
  high_vig_market: 'Hold above 6% erodes ROI.',
  single_leg_buster:
    'One pick was the single loser across N tickets. Diversify tickets so one leg is not in most of them.',
  sport_cold_streak: 'Recent takes are underperforming the market. Watch this league.',
  calibration_gap: 'Verify confidence is not a win probability; do not size by it.',
  gate_cost: 'The filter passed on winners and kept losers this run.',
  no_call_cost: 'Provider failures removed candidates. Check the Autojev/TypeSafe breaker.',
  stale_price: 'Price was read at least 12 hours before kickoff from cache. Use Read books again closer to start.',
  thin_evidence: 'Evidence fetch fell back to defaults; this verdict had little to stand on.',
  injury_flag_ignored: 'There was an injury warning on this pick.',
  draw_killed_moneyline: 'Draws beat soccer favorites in this sample; 3-way risk is real.',
  key_number_push: 'The result landed on a key number.',
  market_beat_model: 'On this run the de-vigged price was a better forecast than verify confidence.',
  clean_run: 'Nothing to fix. Note what was different.',
} as const;

export function diagnose(input: DiagnosticInput): DiagnosticTag[] {
  const tags = [
    overconfident(input.legs),
    ...longshots(input.parlays ?? []),
    ...correlated(input),
    highVig(input.legs),
    buster(input.parlays ?? []),
    ...cold(input.rolling ?? []),
    ...calibrationGap(input.calibration ?? []),
    gateCost(input.legs),
    noCall(input.legs),
    ...stale(input.legs),
    ...thin(input.legs),
    ...injury(input.legs),
    ...draws(input.legs),
    ...keyNumber(input.legs),
    marketBeat(input),
  ]
    .flat()
    .filter((tag): tag is DiagnosticTag => tag != null);
  const clean = cleanRun(input.legs, tags);
  if (clean) tags.push(clean);
  return tags;
}

function overconfident(legs: DiagnosticLeg[]): DiagnosticTag | null {
  const hits = legs.filter(
    (leg) =>
      (leg.action === 'take' || leg.action === 'lean') &&
      (leg.confidence ?? 0) >= DIAGNOSTIC_THRESHOLDS.overconfidentConfidence &&
      (leg.implied ?? 0) >= DIAGNOSTIC_THRESHOLDS.overconfidentImplied &&
      leg.result === 'loss',
  );
  if (!hits.length) return null;
  const expected = hits.reduce((sum, leg) => sum + (1 - (leg.fairProb ?? leg.implied ?? 0)), 0);
  const excess = hits.length - expected;
  const critical = excess >= DIAGNOSTIC_THRESHOLDS.overconfidentCriticalExcess;
  const warn = hits.length >= DIAGNOSTIC_THRESHOLDS.overconfidentWarnCount;
  return {
    tag: 'overconfident_favorite',
    severity: critical ? 'critical' : warn ? 'warn' : 'info',
    scope: warn ? 'run' : 'leg',
    legIds: hits.map((leg) => leg.legId),
    parlayIds: [],
    metric: {
      name: 'excessLosses',
      value: excess,
      threshold: DIAGNOSTIC_THRESHOLDS.overconfidentCriticalExcess,
      n: hits.length,
    },
    evidence: `${hits.length} Take or Lean legs priced at 70% or higher and verified at 85% or higher lost (expected ${expected.toFixed(1)} losses).`,
    suggestion: SUGGESTION.overconfident_favorite,
  };
}

function longshots(parlays: DiagnosticParlay[]): DiagnosticTag[] {
  return parlays.flatMap((parlay) => {
    if (parlay.result !== 'loss' || !parlay.legs.length) return [];
    const ranked = [...parlay.legs].sort((a, b) => (a.implied ?? 1) - (b.implied ?? 1));
    const weakest = ranked[0];
    if (weakest?.result !== 'loss') return [];
    if ((weakest.implied ?? 1) >= DIAGNOSTIC_THRESHOLDS.longshotImplied) return [];
    return [
      {
        tag: 'longshot_drag' as const,
        severity: 'warn' as const,
        scope: 'parlay' as const,
        legIds: [weakest.legId],
        parlayIds: [parlay.parlayId],
        metric: {
          name: 'implied',
          value: weakest.implied ?? 0,
          threshold: DIAGNOSTIC_THRESHOLDS.longshotImplied,
        },
        evidence: `The lowest-implied leg (${((weakest.implied ?? 0) * 100).toFixed(1)}%) lost the ticket.`,
        suggestion: SUGGESTION.longshot_drag,
      },
    ];
  });
}

function correlated(input: DiagnosticInput): DiagnosticTag[] {
  const tags: DiagnosticTag[] = [];
  for (const parlay of input.parlays ?? []) {
    const losses = parlay.legs.filter((leg) => leg.result === 'loss');
    if (parlay.sharedEvent && losses.length >= 2) {
      tags.push(
        tag(
          'correlated_sgp_miss',
          'warn',
          'parlay',
          losses.map((leg) => leg.legId),
          [parlay.parlayId],
          losses.length,
          2,
          'Same-event legs lost together.',
        ),
      );
    }
  }
  return tags;
}

function highVig(legs: DiagnosticLeg[]): DiagnosticTag | null {
  const graded = legs.filter((leg) => leg.result === 'win' || leg.result === 'loss' || leg.result === 'push');
  const hot = graded.filter(
    (leg) =>
      (leg.holdPct ?? 0) >=
      (leg.threeWay ? DIAGNOSTIC_THRESHOLDS.highVigThreeWay : DIAGNOSTIC_THRESHOLDS.highVigTwoWay),
  );
  if (!hot.length) return null;
  const takes = legs.filter((leg) => leg.action === 'take');
  const takeHot = takes.filter((leg) => hot.some((row) => row.legId === leg.legId));
  const share = takes.length ? takeHot.length / takes.length : 0;
  const better = hot.find((leg) => betterBook(leg));
  return {
    tag: 'high_vig_market',
    severity: share >= DIAGNOSTIC_THRESHOLDS.highVigTakeShare ? 'warn' : 'info',
    scope: share >= DIAGNOSTIC_THRESHOLDS.highVigTakeShare ? 'run' : 'leg',
    legIds: hot.map((leg) => leg.legId),
    parlayIds: [],
    metric: {
      name: 'hold',
      value: Math.max(...hot.map((leg) => leg.holdPct ?? 0)),
      threshold: DIAGNOSTIC_THRESHOLDS.highVigTwoWay,
      n: hot.length,
    },
    evidence: `${hot.length} graded legs were priced in a high-vig market.`,
    suggestion: better
      ? `Line-shop: a better price was available at ${betterBook(better)}.`
      : SUGGESTION.high_vig_market,
  };
}

function betterBook(leg: DiagnosticLeg) {
  if (leg.american == null) return null;
  const ours = toDecimal(leg.american);
  if (ours == null) return null;
  const better = (leg.alternatives ?? []).find((alt) => {
    const decimal = toDecimal(alt.americanPrice);
    return decimal != null && decimal > ours + 0.001;
  });
  return better?.book ?? null;
}

function buster(parlays: DiagnosticParlay[]): DiagnosticTag | null {
  const lost = parlays.filter((parlay) => parlay.result === 'loss');
  const counts = new Map<string, string[]>();
  for (const parlay of lost) {
    const losers = parlay.legs.filter((leg) => leg.result === 'loss');
    if (losers.length !== 1) continue;
    const [loser] = losers;
    if (!loser) continue;
    const id = loser.legId;
    counts.set(id, [...(counts.get(id) ?? []), parlay.parlayId]);
  }
  let chosen: { legId: string; parlays: string[] } | null = null;
  for (const [legId, ids] of counts) {
    const share = lost.length ? ids.length / lost.length : 0;
    const enoughTickets = ids.length >= DIAGNOSTIC_THRESHOLDS.busterTickets;
    const enoughShare =
      lost.length >= DIAGNOSTIC_THRESHOLDS.busterTickets && share >= DIAGNOSTIC_THRESHOLDS.busterShare;
    if (enoughTickets || enoughShare) {
      if (!chosen || ids.length > chosen.parlays.length) chosen = { legId, parlays: ids };
    }
  }
  if (!chosen) return null;
  return {
    tag: 'single_leg_buster',
    severity: 'warn',
    scope: 'run',
    legIds: [chosen.legId],
    parlayIds: chosen.parlays,
    metric: {
      name: 'tickets',
      value: chosen.parlays.length,
      threshold: DIAGNOSTIC_THRESHOLDS.busterTickets,
    },
    evidence: `One leg was the only loser in ${chosen.parlays.length} tickets.`,
    suggestion: SUGGESTION.single_leg_buster.replace('N', String(chosen.parlays.length)),
  };
}

function cold(rows: NonNullable<DiagnosticInput['rolling']>): DiagnosticTag[] {
  return rows.flatMap((row) => {
    if (row.n < DIAGNOSTIC_THRESHOLDS.coldSample) return [];
    if (row.hitRate > row.expected - DIAGNOSTIC_THRESHOLDS.coldGap) return [];
    return [
      tag(
        'sport_cold_streak',
        'warn',
        'rolling',
        [],
        [],
        row.expected - row.hitRate,
        DIAGNOSTIC_THRESHOLDS.coldGap,
        `${row.league} takes are under the market by ${((row.expected - row.hitRate) * 100).toFixed(1)} points over ${row.n} legs.`,
      ),
    ];
  });
}

function calibrationGap(rows: NonNullable<DiagnosticInput['calibration']>): DiagnosticTag[] {
  return rows.flatMap((row) => {
    if (row.n < DIAGNOSTIC_THRESHOLDS.calibrationSample || Math.abs(row.gap) < DIAGNOSTIC_THRESHOLDS.calibrationGap)
      return [];
    const critical = Math.abs(row.gap) >= DIAGNOSTIC_THRESHOLDS.calibrationCritical;
    return [
      {
        tag: 'calibration_gap' as const,
        severity: critical ? ('critical' as const) : ('warn' as const),
        scope: 'rolling' as const,
        legIds: [],
        parlayIds: [],
        metric: {
          name: 'gap',
          value: row.gap,
          threshold: DIAGNOSTIC_THRESHOLDS.calibrationGap,
          n: row.n,
        },
        evidence: `${row.bucket} has a ${row.gap.toFixed(2)} gap on ${row.n} legs.`,
        suggestion: SUGGESTION.calibration_gap,
      },
    ];
  });
}

function gateCost(legs: DiagnosticLeg[]): DiagnosticTag | null {
  const passed = legs.filter(
    (leg) =>
      (leg.action === 'dropped' || leg.action === 'pass') &&
      (leg.implied ?? 0) >= (leg.favoriteMin ?? LEGACY_POLICY.minImplied) &&
      leg.result === 'win',
  );
  const kept = legs.filter((leg) => leg.action === 'take' && leg.result === 'loss');
  if (passed.length < DIAGNOSTIC_THRESHOLDS.gateCount || kept.length < DIAGNOSTIC_THRESHOLDS.gateCount) return null;
  return tag(
    'gate_cost',
    'warn',
    'run',
    [...passed, ...kept].map((leg) => leg.legId),
    [],
    passed.length,
    DIAGNOSTIC_THRESHOLDS.gateCount,
    `${passed.length} filtered winners and ${kept.length} take losses.`,
  );
}

function noCall(legs: DiagnosticLeg[]): DiagnosticTag | null {
  const rows = legs.filter((leg) => leg.action === 'no-call');
  if (rows.length < DIAGNOSTIC_THRESHOLDS.noCallCount) return null;
  return tag(
    'no_call_cost',
    'warn',
    'run',
    rows.map((leg) => leg.legId),
    [],
    rows.length,
    DIAGNOSTIC_THRESHOLDS.noCallCount,
    `${rows.length} no-call legs.`,
  );
}

function stale(legs: DiagnosticLeg[]): DiagnosticTag[] {
  return legs.flatMap((leg) => {
    if (leg.action !== 'take' || leg.result !== 'loss' || leg.quoteState !== 'cached' || !leg.quoteAt || !leg.kickoff)
      return [];
    const hours = (Date.parse(leg.kickoff) - Date.parse(leg.quoteAt)) / (60 * 60 * 1000);
    if (hours < DIAGNOSTIC_THRESHOLDS.staleHours) return [];
    return [
      tag(
        'stale_price',
        'info',
        'leg',
        [leg.legId],
        [],
        hours,
        DIAGNOSTIC_THRESHOLDS.staleHours,
        `Quote was ${hours.toFixed(1)} hours old.`,
      ),
    ];
  });
}

function thin(legs: DiagnosticLeg[]): DiagnosticTag[] {
  return legs.flatMap((leg) => {
    if (leg.action !== 'take' || leg.result !== 'loss') return [];
    const text = `${leg.rationale ?? ''} ${leg.eligibility ?? ''}`;
    if (!text.includes('no recent games') && !text.includes('no significant injuries listed')) return [];
    return [tag('thin_evidence', 'warn', 'leg', [leg.legId], [], 1, 1, 'The rationale used an ESPN fallback phrase.')];
  });
}

function injury(legs: DiagnosticLeg[]): DiagnosticTag[] {
  return legs.flatMap((leg) => {
    if (leg.action !== 'take' || leg.result !== 'loss' || !leg.warning) return [];
    return [tag('injury_flag_ignored', 'warn', 'leg', [leg.legId], [], 1, 1, leg.warning)];
  });
}

function draws(legs: DiagnosticLeg[]): DiagnosticTag[] {
  return legs.flatMap((leg) => {
    if (leg.sport !== 'Soccer' || leg.market !== 'moneyline' || leg.result !== 'loss' || !leg.draw) return [];
    return [tag('draw_killed_moneyline', 'info', 'leg', [leg.legId], [], 1, 1, 'The match finished level.')];
  });
}

function keyNumber(legs: DiagnosticLeg[]): DiagnosticTag[] {
  return legs.flatMap((leg) => {
    if (leg.sport !== 'Football' || leg.result !== 'push') return [];
    const key = leg.market === 'spread' && (Math.abs(leg.line ?? 99) === 3 || Math.abs(leg.line ?? 99) === 7);
    const total = leg.market === 'total';
    if (!key && !total) return [];
    return [
      tag('key_number_push', 'info', 'leg', [leg.legId], [], Math.abs(leg.line ?? 0), 3, 'Push on a football number.'),
    ];
  });
}

function marketBeat(input: DiagnosticInput): DiagnosticTag | null {
  if (input.bss == null || input.bss >= 0 || (input.gradedModelLegs ?? 0) < DIAGNOSTIC_THRESHOLDS.marketBeatSample)
    return null;
  return tag(
    'market_beat_model',
    'warn',
    'run',
    [],
    [],
    input.bss,
    0,
    `Brier skill was ${input.bss.toFixed(3)} on ${input.gradedModelLegs} legs.`,
  );
}

function cleanRun(legs: DiagnosticLeg[], tags: DiagnosticTag[]): DiagnosticTag | null {
  const takes = legs.filter((leg) => leg.action === 'take' && (leg.result === 'win' || leg.result === 'loss'));
  if (!takes.length || takes.some((leg) => leg.result !== 'win')) return null;
  if (tags.some((tagRow) => tagRow.severity === 'critical')) return null;
  return tag('clean_run', 'info', 'run', [], [], takes.length, 1, 'Every graded take won.');
}

function tag(
  name: DiagnosticTagId,
  severity: DiagnosticTag['severity'],
  scope: DiagnosticTag['scope'],
  legIds: string[],
  parlayIds: string[],
  value: number,
  threshold: number,
  evidence: string,
): DiagnosticTag {
  return {
    tag: name,
    severity,
    scope,
    legIds,
    parlayIds,
    metric: { name, value, threshold, n: legIds.length },
    evidence,
    suggestion: SUGGESTION[name],
  };
}

const SPORT_ID: Record<string, string> = {
  Football: 'football',
  Soccer: 'soccer',
  Hockey: 'hockey',
  Basketball: 'basketball',
  Baseball: 'baseball',
  'Formula 1': 'f1',
};

export const DIAGNOSTIC_TAG_IDS: readonly DiagnosticTagId[] = [
  'overconfident_favorite',
  'longshot_drag',
  'correlated_sgp_miss',
  'high_vig_market',
  'single_leg_buster',
  'sport_cold_streak',
  'calibration_gap',
  'gate_cost',
  'no_call_cost',
  'stale_price',
  'thin_evidence',
  'injury_flag_ignored',
  'draw_killed_moneyline',
  'key_number_push',
  'market_beat_model',
  'clean_run',
];

const ROLLING_N = DIAGNOSTIC_THRESHOLDS.coldSample;

export function regenerateLayerA(db: ReviewDb, runId: string) {
  const activeIds = db
    .all<{ leg_id: string }>('SELECT leg_id FROM predicted_legs WHERE run_id = ? AND removed_at IS NULL', [runId])
    .map((row) => row.leg_id);
  refreshLegFacts(db, activeIds);
  const legs = db
    .all<
      DiagnosticLeg & {
        kickoff: string;
        actualValue: number | null;
        alternativesJson: string | null;
        modelProb: number | null;
        fairMethod: string | null;
      }
    >(
      `SELECT l.leg_id AS legId, l.action, COALESCE(o.result, 'pending') AS result, l.confidence, l.implied_prob AS implied,
            l.fair_prob AS fairProb, l.fair_method AS fairMethod, l.hold_pct AS holdPct, l.quote_state AS quoteState, l.quote_at AS quoteAt,
            l.kickoff, l.rationale, l.eligibility, l.warning, l.sport, l.league, l.market, l.line, l.drop_reason AS dropReason,
            l.book, l.american_price AS american, l.market_key AS marketKey, l.model_prob AS modelProb,
            l.favorite_min AS favoriteMin,
            o.actual_value AS actualValue, l.alternatives_json AS alternativesJson
     FROM predicted_legs l
     LEFT JOIN leg_outcomes o ON o.leg_id = l.leg_id
     WHERE l.run_id = ? AND l.removed_at IS NULL`,
      [runId],
    )
    .map((leg) => ({
      ...leg,
      threeWay: leg.sport === 'Soccer' && leg.market === 'moneyline',
      draw:
        leg.sport === 'Soccer' && leg.market === 'moneyline' && leg.result === 'loss' && Number(leg.actualValue) === 0,
      alternatives: parseAlternatives(leg.alternativesJson),
    }));
  const parlays = db
    .all<{ parlay_id: string; shared_event: number; result: string | null }>(
      `SELECT p.parlay_id, p.shared_event, o.result
     FROM predicted_parlays p LEFT JOIN parlay_outcomes o ON o.parlay_id = p.parlay_id
     WHERE p.run_id = ?`,
      [runId],
    )
    .map((parlay) => ({
      parlayId: parlay.parlay_id,
      sharedEvent: parlay.shared_event === 1,
      result: parlay.result ?? 'pending',
      legs: db.all<{
        legId: string;
        implied: number | null;
        result: string;
        league: string | null;
        kickoff: string;
      }>(
        `SELECT pl.leg_id AS legId, l.implied_prob AS implied, COALESCE(o.result, 'pending') AS result, l.league, l.kickoff
       FROM parlay_legs pl
       LEFT JOIN predicted_legs l ON l.leg_id = pl.leg_id
       LEFT JOIN leg_outcomes o ON o.leg_id = pl.leg_id
       WHERE pl.parlay_id = ? ORDER BY pl.position`,
        [parlay.parlay_id],
      ),
    }));
  const metricLegs: MetricLeg[] = legs.map((leg) => ({
    result:
      leg.result === 'win' || leg.result === 'loss' || leg.result === 'push' || leg.result === 'void'
        ? leg.result
        : 'pending',
    action: leg.action,
    american: leg.american ?? null,
    fairProb: leg.fairProb ?? null,
    fairMethod: leg.fairMethod ?? null,
    impliedProb: leg.implied ?? null,
    modelProb: leg.modelProb ?? null,
  }));
  const scored = scoreLegs(metricLegs);
  const gradedModelLegs = metricLegs.filter(
    (leg) => (leg.result === 'win' || leg.result === 'loss') && leg.modelProb != null,
  ).length;
  const rolling = rollingTakes(db);
  const calibrationRows = calibration(recentModelPairs(db))
    .buckets.filter((bucket) => bucket.gap != null)
    .map((bucket) => ({ bucket: bucket.key, n: bucket.n, gap: bucket.gap ?? 0 }));
  const input: DiagnosticInput = {
    legs,
    parlays,
    rolling,
    calibration: calibrationRows,
    bss: scored.bss,
    gradedModelLegs,
  };
  const tags = diagnose(input);
  const hash = createHash('sha256')
    .update(
      JSON.stringify({
        legs: legs.map((leg) => [leg.legId, leg.result, leg.action, leg.draw, leg.modelProb]),
        parlays: parlays.map((parlay) => [parlay.parlayId, parlay.result]),
        bss: scored.bss,
        gradedModelLegs,
        rolling,
        calibration: calibrationRows,
      }),
    )
    .digest('hex');
  const latest = db.get<{ postmortem_id: string; version: number; input_hash: string }>(
    `SELECT postmortem_id, version, input_hash FROM run_postmortems
     WHERE run_id = ? AND layer = 'deterministic' ORDER BY version DESC LIMIT 1`,
    [runId],
  );
  if (latest?.input_hash === hash) return latest.postmortem_id;
  const version = (latest?.version ?? 0) + 1;
  const id = `pm_${hash.slice(0, 12)}${version.toString(16).padStart(4, '0')}`;
  const now = stampIso();
  db.run(
    `INSERT INTO run_postmortems (
      postmortem_id, run_id, layer, version, metrics_json, tags_json, provider, prompt_version, input_hash, created_at, updated_at
    ) VALUES (?, ?, 'deterministic', ?, ?, ?, 'engine', '1', ?, ?, ?)`,
    [id, runId, version, JSON.stringify({ graded: legs.length }), JSON.stringify(tags), hash, now, now],
  );
  db.run('DELETE FROM diagnostic_tag_legs WHERE run_id = ? AND postmortem_id != ?', [runId, id]);
  for (const item of tags) {
    const sport = legs.find((leg) => item.legIds.includes(leg.legId))?.sport;
    const sportId = sport ? (SPORT_ID[sport] ?? null) : null;
    const members = item.legIds.length ? item.legIds : [null];
    for (const legId of members) {
      db.run(
        `INSERT OR REPLACE INTO diagnostic_tag_legs (postmortem_id, run_id, tag, severity, leg_id, sport_id)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [id, runId, item.tag, item.severity, legId, sportId],
      );
    }
  }
  refreshRun(db, runId);
  return id;
}

function parseAlternatives(raw: string | null): { book: string; americanPrice: number }[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as { book?: string; americanPrice?: number }[];
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item) => {
      if (!item || typeof item.book !== 'string' || typeof item.americanPrice !== 'number') return [];
      return [{ book: item.book, americanPrice: item.americanPrice }];
    });
  } catch {
    return [];
  }
}

function rollingTakes(db: ReviewDb) {
  const rows = db.all<{
    league: string | null;
    y: number | null;
    market_prob: number | null;
    implied_prob: number | null;
  }>(
    `SELECT league, y, market_prob, implied_prob
     FROM analytics_leg_facts
     WHERE action = 'take' AND result IN ('win', 'loss') AND league IS NOT NULL AND league != ''
     ORDER BY kickoff DESC, leg_id DESC`,
  );
  const groups = new Map<string, { hits: number; expected: number; priced: number; n: number }>();
  for (const row of rows) {
    const league = row.league ?? '';
    const current = groups.get(league) ?? { hits: 0, expected: 0, priced: 0, n: 0 };
    if (current.n >= ROLLING_N) continue;
    current.n += 1;
    current.hits += row.y === 1 ? 1 : 0;
    const price = row.market_prob ?? row.implied_prob;
    if (price != null) {
      current.expected += price;
      current.priced += 1;
    }
    groups.set(league, current);
  }
  return [...groups.entries()].map(([league, row]) => ({
    league,
    hitRate: row.n ? row.hits / row.n : 0,
    expected: row.priced ? row.expected / row.priced : 0,
    n: row.n,
  }));
}

function recentModelPairs(db: ReviewDb) {
  return db
    .all<{ model_prob: number; y: number }>(
      `SELECT model_prob, y FROM analytics_leg_facts
     WHERE action = 'take' AND result IN ('win', 'loss') AND model_prob IS NOT NULL AND y IS NOT NULL
     ORDER BY kickoff DESC, leg_id DESC
     LIMIT 200`,
    )
    .map((row) => ({ p: row.model_prob, y: (row.y === 1 ? 1 : 0) as 0 | 1 }));
}
