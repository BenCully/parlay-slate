import { RISK_TIER_EDGES } from '../../shared/risk.js';
import { type AnalyticsSportId, labelForSport, SPORT_ROWS } from '../analytics/sports.js';
import type { ReviewDb } from '../db.js';
import { type CountSummary, calibration, downsampleLttb, summarizeCounts } from '../metrics.js';

export type AnalyticsFilter = {
  from: string;
  to: string;
  model: string | null;
  prompt: string | null;
  markets: string[];
  actions: string[];
  league: string | null;
  minSample: number;
  sportId?: AnalyticsSportId | null;
  /** Risk tier filter: conservative, balanced, aggressive, or pre-risk. Absent/all means no filter. */
  risk?: string | null;
  /** D6: merge pre-risk runs into Balanced. Off by default. */
  mergePreRisk?: boolean;
};

const DERIVED_FLIP = 'spread-flip';

function riskCondition(filter: AnalyticsFilter, alias = 'f'): string {
  const tier = filter.risk;
  if (!tier || tier === 'all') return '';
  const col = `${alias}.risk_level`;
  const cMax = RISK_TIER_EDGES.conservativeMax;
  const bMax = RISK_TIER_EDGES.balancedMax;
  if (tier === 'pre-risk') return `${col} IS NULL`;
  if (tier === 'conservative') return `${col} IS NOT NULL AND ${col} <= ${cMax}`;
  if (tier === 'balanced') {
    return filter.mergePreRisk
      ? `(${col} IS NULL OR (${col} > ${cMax} AND ${col} <= ${bMax}))`
      : `${col} IS NOT NULL AND ${col} > ${cMax} AND ${col} <= ${bMax}`;
  }
  if (tier === 'aggressive') return `${col} IS NOT NULL AND ${col} > ${bMax}`;
  return '';
}

function legWhere(filter: AnalyticsFilter, options: { includeDerived?: boolean } = {}): string {
  const clauses = [
    'f.kickoff_day BETWEEN :from AND :to',
    '(:model IS NULL OR f.model = :model)',
    '(:prompt IS NULL OR f.prompt_version = :prompt)',
    '(:league IS NULL OR f.league = :league)',
    'f.market IN (SELECT value FROM json_each(:markets))',
    'f.action IN (SELECT value FROM json_each(:actions))',
  ];
  if (!options.includeDerived) clauses.push(`(f.derived_from IS NULL OR f.derived_from <> '${DERIVED_FLIP}')`);
  const risk = riskCondition(filter, 'f');
  if (risk) clauses.push(risk);
  return clauses.join(' AND ');
}

const AGG = `
SUM(f.result = 'win') AS w,
SUM(f.result = 'loss') AS l,
SUM(f.result = 'push') AS p,
SUM(f.result = 'void') AS v,
SUM(f.result = 'pending') AS pending,
SUM(CASE WHEN f.y IS NOT NULL THEN f.profit_units END) AS net_units,
AVG(CASE WHEN f.y IS NOT NULL THEN f.market_prob END) AS expected_hit,
SUM(CASE WHEN f.y IS NOT NULL AND f.market_prob IS NOT NULL AND f.market_prob_kind = 'vig-included' THEN 1 ELSE 0 END) AS n_vig_fallback,
AVG(CASE WHEN f.y IS NOT NULL THEN f.decimal_price END) AS avg_decimal,
AVG(CASE WHEN f.y IS NOT NULL AND f.model_prob IS NOT NULL THEN (f.model_prob - f.y) * (f.model_prob - f.y) END) AS brier_model,
SUM(CASE WHEN f.y IS NOT NULL AND f.model_prob IS NOT NULL THEN 1 ELSE 0 END) AS n_brier_model,
AVG(CASE WHEN f.y IS NOT NULL THEN (f.market_prob - f.y) * (f.market_prob - f.y) END) AS brier_market
`;

type AggRow = {
  w: number | null;
  l: number | null;
  p: number | null;
  v: number | null;
  pending: number | null;
  net_units: number | null;
  expected_hit: number | null;
  n_vig_fallback: number | null;
  avg_decimal: number | null;
  brier_model: number | null;
  n_brier_model: number | null;
  brier_market: number | null;
};

export type SliceSummary = CountSummary & {
  key: string;
  label: string;
  w: number;
  l: number;
  p: number;
  v: number;
  pending: number;
  netUnits: number;
  expected: number | null;
  brierModel: number | null;
  brierMarket: number | null;
};

function bind(filter: AnalyticsFilter, extra: Record<string, string | number | null> = {}) {
  return {
    from: filter.from,
    to: filter.to,
    model: filter.model,
    prompt: filter.prompt,
    league: filter.league,
    markets: JSON.stringify(filter.markets),
    actions: JSON.stringify(filter.actions),
    ...extra,
  };
}

function num(value: number | null | undefined) {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function maybe(value: number | null | undefined) {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function asSlice(key: string, label: string, row: AggRow | undefined, minSample: number): SliceSummary {
  const counts = {
    w: num(row?.w),
    l: num(row?.l),
    netUnits: maybe(row?.net_units) ?? 0,
    expected: maybe(row?.expected_hit),
    vigFallback: num(row?.n_vig_fallback),
    avgDecimal: maybe(row?.avg_decimal),
    brierModel: maybe(row?.brier_model),
    brierMarket: maybe(row?.brier_market),
  };
  return {
    key,
    label,
    w: counts.w,
    l: counts.l,
    p: num(row?.p),
    v: num(row?.v),
    pending: num(row?.pending),
    netUnits: counts.netUnits,
    expected: counts.expected,
    brierModel: counts.brierModel,
    brierMarket: counts.brierMarket,
    ...summarizeCounts(counts, minSample),
  };
}

export type ClosingLineSummary = {
  avgPct: number | null;
  beatRate: number | null;
  n: number;
};

/** Average CLV and beat-close rate over legs that have a close. Same filters as the other slices. */
export function closingLineSummary(db: ReviewDb, filter: AnalyticsFilter): ClosingLineSummary {
  const sport = filter.sportId ? ' AND f.sport_id = :sport' : '';
  const row = db.get<{ avg_pct: number | null; beat: number | null; n: number | null }>(
    `SELECT AVG(f.clv_pct) AS avg_pct,
            SUM(CASE WHEN f.beat_close = 1 THEN 1 ELSE 0 END) AS beat,
            COUNT(f.clv_pct) AS n
     FROM analytics_leg_facts f
     WHERE ${legWhere(filter)}${sport} AND f.clv_pct IS NOT NULL`,
    bind(filter, filter.sportId ? { sport: filter.sportId } : {}),
  );
  const n = num(row?.n);
  const avg = maybe(row?.avg_pct);
  if (n < 1 || avg == null) return { avgPct: null, beatRate: null, n: 0 };
  return { avgPct: avg, beatRate: num(row?.beat) / n, n };
}

export function headline(db: ReviewDb, filter: AnalyticsFilter) {
  const sport = filter.sportId ? ' AND f.sport_id = :sport' : '';
  const row = db.get<AggRow>(
    `SELECT ${AGG} FROM analytics_leg_facts f WHERE ${legWhere(filter)}${sport}`,
    bind(filter, filter.sportId ? { sport: filter.sportId } : {}),
  );
  return filter.sportId
    ? asSlice(filter.sportId, labelForSport(filter.sportId) ?? filter.sportId, row, filter.minSample)
    : asSlice('all', 'All sports', row, filter.minSample);
}

export function cutoffRecord(db: ReviewDb, filter: AnalyticsFilter, cutoff: number) {
  const sport = filter.sportId ? ' AND f.sport_id = :sport' : '';
  const row = db.get<AggRow>(
    `SELECT ${AGG} FROM analytics_leg_facts f
     WHERE ${legWhere(filter)}${sport}
       AND f.confidence IS NOT NULL AND f.confidence >= :cutoff
       AND (
         (:cutoff >= f.verify_min AND f.action = 'take')
         OR (:cutoff < f.verify_min AND f.action IN ('take', 'lean'))
       )`,
    bind(filter, { cutoff, ...(filter.sportId ? { sport: filter.sportId } : {}) }),
  );
  return asSlice(String(cutoff), String(cutoff), row, filter.minSample);
}

/** Derived spread flips shown separately, out of ordinary Take counts. */
export function flipRecord(db: ReviewDb, filter: AnalyticsFilter) {
  const row = db.get<AggRow>(
    `SELECT ${AGG} FROM analytics_leg_facts f
     WHERE ${legWhere(filter, { includeDerived: true })}
       AND f.derived_from = '${DERIVED_FLIP}'`,
    bind(filter),
  );
  return asSlice(DERIVED_FLIP, 'Spread flip', row, filter.minSample);
}

/**
 * Distinct verify gates the filtered runs recorded, ascending, deduped to
 * hundredths (the precision the banner prints and the cutoff lens shades at).
 * Policy gates interpolate by risk level (0.70–0.90 in 0.002 steps), so many
 * levels share a hundredth; rounding first keeps the list at the 21 policy
 * hundredths instead of printing near-duplicates like "0.80, 0.80".
 */
export function recordedGates(db: ReviewDb, filter: AnalyticsFilter): number[] {
  const sport = filter.sportId ? ' AND f.sport_id = :sport' : '';
  const rows = db.all<{ verify_min: number }>(
    `SELECT DISTINCT f.verify_min AS verify_min
     FROM analytics_leg_facts f
     WHERE ${legWhere(filter)}${sport} AND f.verify_min IS NOT NULL
     ORDER BY f.verify_min`,
    bind(filter, filter.sportId ? { sport: filter.sportId } : {}),
  );
  const values = rows
    .map((row) => Number(row.verify_min))
    .filter((n) => Number.isFinite(n))
    .map((n) => Number(n.toFixed(2)));
  return [...new Set(values)].sort((a, b) => a - b);
}

/** Banner text from the verify gates the filtered runs recorded, never a fixed verify claim. */
export function gateBanner(
  db: ReviewDb,
  filter: AnalyticsFilter,
  recorded: number[] = recordedGates(db, filter),
): string {
  const values = recorded;
  const fmt = (value: number) => value.toFixed(2);
  if (!values.length)
    return 'Simulation only. No verify gates were recorded in these runs, so cutoffs below are illustrative only.';
  const suffix = `Each cutoff below re-scores the same picks against that run's own recorded gate \u2014 no gate is changed.`;
  const [firstGate] = values;
  if (values.length === 1)
    return `Simulation only. These runs recorded a verify gate of ${fmt(firstGate ?? 0)}. ${suffix}`;
  const listed = `Simulation only. These runs recorded verify gates of ${values.map(fmt).join(', ')}. ${suffix}`;
  // The seal caps the banner at 320 chars; recorded gates are deduped to
  // hundredths, so policy gates (0.70–0.90, 21 values) always list in full.
  // The range form is only a defensive fallback for arbitrary legacy values
  // spanning more hundredths than the seal allows.
  if (listed.length <= 320) return listed;
  return `Simulation only. These runs recorded verify gates of ${fmt(firstGate ?? 0)} to ${fmt(values.at(-1) ?? 0)} (${values.length} levels). ${suffix}`;
}

export function sportMatrix(db: ReviewDb, filter: AnalyticsFilter, groupBy: 'sport' | 'league') {
  const rows = db.all<AggRow & { sport_id: string }>(
    `SELECT f.sport_id, ${AGG} FROM analytics_leg_facts f WHERE ${legWhere(filter)} GROUP BY f.sport_id`,
    bind(filter),
  );
  const byId = new Map(rows.map((row) => [row.sport_id, row]));
  const sports = SPORT_ROWS.map((sport) => asSlice(sport.id, sport.label, byId.get(sport.id), filter.minSample));
  if (groupBy !== 'league') return { sports, leagues: [] as (SliceSummary & { sportId: string })[] };
  const leagues = db
    .all<AggRow & { sport_id: string; league: string | null }>(
      `SELECT f.sport_id, COALESCE(f.league, '') AS league, ${AGG}
     FROM analytics_leg_facts f WHERE ${legWhere(filter)}
     GROUP BY f.sport_id, league`,
      bind(filter),
    )
    .map((row) => ({
      sportId: row.sport_id,
      ...asSlice(`${row.sport_id}:${row.league ?? ''}`, row.league || 'League not recorded', row, filter.minSample),
    }));
  return { sports, leagues };
}

export function parlayMatrix(db: ReviewDb, filter: AnalyticsFilter) {
  const risk = riskCondition(filter, 'pf');
  const rows = db.all<{
    scope: string;
    sport_id: string | null;
    w: number | null;
    l: number | null;
    pv: number | null;
    pending: number | null;
    legs_won: number | null;
    legs_total: number | null;
    near_misses: number | null;
    net_units: number | null;
  }>(
    `SELECT pf.scope, pf.sport_id,
       SUM(pf.result = 'win') AS w, SUM(pf.result = 'loss') AS l,
       SUM(pf.result IN ('push','void')) AS pv, SUM(pf.result = 'pending') AS pending,
       SUM(CASE WHEN pf.result IN ('win','loss') THEN pf.legs_won END) AS legs_won,
       SUM(CASE WHEN pf.result IN ('win','loss') THEN pf.effective_leg_count END) AS legs_total,
       SUM(pf.result = 'loss' AND pf.near_miss = 1) AS near_misses,
       SUM(CASE WHEN pf.result IN ('win','loss') THEN pf.net_units END) AS net_units
     FROM analytics_parlay_facts pf
     WHERE pf.kickoff_day BETWEEN :from AND :to
       AND (:model IS NULL OR pf.model = :model)
       AND (:prompt IS NULL OR pf.prompt_version = :prompt)${risk ? ` AND ${risk}` : ''}
     GROUP BY pf.scope, pf.sport_id`,
    { from: filter.from, to: filter.to, model: filter.model, prompt: filter.prompt },
  );
  return rows.map((row) => {
    const w = num(row.w);
    const l = num(row.l);
    const n = w + l;
    const summary = summarizeCounts(
      {
        w,
        l,
        netUnits: maybe(row.net_units) ?? 0,
        expected: null,
        vigFallback: 0,
        avgDecimal: null,
        brierModel: null,
        brierMarket: null,
      },
      filter.minSample,
    );
    return {
      scope: row.scope,
      sportId: row.sport_id,
      label: row.scope === 'cross' ? 'Cross-sport' : (labelForSport(row.sport_id ?? '') ?? row.scope),
      w,
      l,
      pv: num(row.pv),
      pending: num(row.pending),
      legsWon: num(row.legs_won),
      legsTotal: num(row.legs_total),
      nearMisses: num(row.near_misses),
      netUnits: maybe(row.net_units) ?? 0,
      hit: summary.hit,
      ci: summary.ci,
      roi: summary.roi,
      lowSample: summary.lowSample,
      n,
      empty: n + num(row.pv) + num(row.pending) === 0,
    };
  });
}

function riskTierSql(alias = 'f') {
  return `CASE WHEN ${alias}.risk_level IS NULL THEN 'pre-risk'
    WHEN ${alias}.risk_level <= ${RISK_TIER_EDGES.conservativeMax} THEN 'conservative'
    WHEN ${alias}.risk_level <= ${RISK_TIER_EDGES.balancedMax} THEN 'balanced'
    ELSE 'aggressive' END`;
}

function dimensionSql(dimension: string) {
  switch (dimension) {
    case 'market':
      return 'f.market';
    case 'market_key':
      return "COALESCE(f.market_key, '')";
    case 'confidence_tier':
      return 'f.confidence_tier';
    case 'odds_bucket':
      return 'f.odds_bucket';
    case 'league':
      return "COALESCE(f.league, '')";
    case 'model':
      return "COALESCE(f.model, '')";
    case 'prompt_version':
      return "COALESCE(f.prompt_version, '')";
    case 'model_prompt':
      return "COALESCE(f.model, '') || ' · v' || COALESCE(f.prompt_version, '')";
    case 'action':
      return 'f.action';
    case 'risk_tier':
      return riskTierSql('f');
    case 'risk_level':
      return "COALESCE(CAST(f.risk_level AS TEXT), 'pre-risk')";
    case 'derived_from':
      return "COALESCE(f.derived_from, '')";
    case 'book':
      return "(SELECT COALESCE(p.book, '') FROM predicted_legs p WHERE p.leg_id = f.leg_id)";
    case 'clv_sign':
      return "CASE WHEN f.clv_pct IS NULL THEN 'unavailable' WHEN f.clv_pct > 0 THEN 'positive' WHEN f.clv_pct < 0 THEN 'negative' ELSE 'flat' END";
    case 'weather':
      return "CASE WHEN f.weather_on = 1 THEN 'on' WHEN f.weather_on = 0 THEN 'off' ELSE 'not recorded' END";
    case 'context':
      return "CASE WHEN f.context_on = 1 THEN 'on' WHEN f.context_on = 0 THEN 'off' ELSE 'not recorded' END";
    case 'back_to_back':
      return "CASE WHEN f.back_to_back = 1 THEN 'yes' WHEN f.back_to_back = 0 THEN 'no' ELSE 'not recorded' END";
    default:
      return null;
  }
}

export function breakdownBy(db: ReviewDb, filter: AnalyticsFilter, dimension: string) {
  const column = dimensionSql(dimension);
  if (!column) throw new Error(`Unknown breakdown dimension: ${dimension}`);
  const sport = filter.sportId ? ' AND f.sport_id = :sport' : '';
  const rows = db.all<AggRow & { slice: string }>(
    `SELECT ${column} AS slice, ${AGG}
     FROM analytics_leg_facts f WHERE ${legWhere(filter)}${sport}
     GROUP BY slice
     ORDER BY (SUM(f.y IS NOT NULL)) DESC`,
    bind(filter, filter.sportId ? { sport: filter.sportId } : {}),
  );
  return rows.map((row) => asSlice(row.slice, row.slice, row, filter.minSample));
}

export function tierBucketGrid(db: ReviewDb, filter: AnalyticsFilter) {
  if (!filter.sportId) return [];
  const rows = db.all<AggRow & { confidence_tier: string; odds_bucket: string }>(
    `SELECT f.confidence_tier, f.odds_bucket, ${AGG}
     FROM analytics_leg_facts f WHERE ${legWhere(filter)} AND f.sport_id = :sport
     GROUP BY f.confidence_tier, f.odds_bucket`,
    bind(filter, { sport: filter.sportId }),
  );
  return rows.map((row) => ({
    tier: row.confidence_tier,
    bucket: row.odds_bucket,
    ...asSlice(
      `${row.confidence_tier}:${row.odds_bucket}`,
      `${row.confidence_tier} ${row.odds_bucket}`,
      row,
      filter.minSample,
    ),
  }));
}

type TrendPoint = {
  idx: number;
  legId: string;
  day: string;
  rollingHit: number;
  windowN: number;
  cumUnits: number;
  warming: boolean;
};

export function trend(db: ReviewDb, filter: AnalyticsFilter, sportId: AnalyticsSportId | 'all') {
  const sport = sportId === 'all' ? '' : ' AND f.sport_id = :sport';
  const rows = db.all<{
    leg_id: string;
    kickoff_day: string;
    rolling_hit: number;
    window_n: number;
    cum_units: number;
    idx: number;
  }>(
    `WITH graded AS (
      SELECT f.leg_id, f.kickoff, f.kickoff_day, f.y, f.profit_units
      FROM analytics_leg_facts f WHERE ${legWhere(filter)}${sport} AND f.y IS NOT NULL
    )
    SELECT leg_id, kickoff_day,
      AVG(y) OVER w20 AS rolling_hit,
      COUNT(*) OVER w20 AS window_n,
      SUM(profit_units) OVER (ORDER BY kickoff, leg_id ROWS UNBOUNDED PRECEDING) AS cum_units,
      ROW_NUMBER() OVER (ORDER BY kickoff, leg_id) AS idx
    FROM graded
    WINDOW w20 AS (ORDER BY kickoff, leg_id ROWS BETWEEN 19 PRECEDING AND CURRENT ROW)
    ORDER BY idx`,
    bind(filter, sportId === 'all' ? {} : { sport: sportId }),
  );
  const points: TrendPoint[] = rows.map((row) => ({
    idx: num(row.idx),
    legId: row.leg_id,
    day: row.kickoff_day,
    rollingHit: num(row.rolling_hit),
    windowN: num(row.window_n),
    cumUnits: num(row.cum_units),
    warming: num(row.window_n) < 20,
  }));
  const sampled = downsampleLttb(
    points,
    240,
    (point) => point.idx,
    (point) => point.rollingHit,
  );
  return { points: sampled, downsampled: sampled.length < points.length, total: points.length };
}

function dailyRiskCondition(filter: AnalyticsFilter, alias = 'd'): string {
  const tier = filter.risk;
  if (!tier || tier === 'all') return '';
  const col = `${alias}.risk_level`;
  const cMax = RISK_TIER_EDGES.conservativeMax;
  const bMax = RISK_TIER_EDGES.balancedMax;
  if (tier === 'pre-risk') return `${col} = -1`;
  if (tier === 'conservative') return `${col} >= 0 AND ${col} <= ${cMax}`;
  if (tier === 'balanced') {
    return filter.mergePreRisk
      ? `(${col} = -1 OR (${col} > ${cMax} AND ${col} <= ${bMax}))`
      : `${col} > ${cMax} AND ${col} <= ${bMax}`;
  }
  if (tier === 'aggressive') return `${col} > ${bMax}`;
  return '';
}

export function sparklines(db: ReviewDb, filter: AnalyticsFilter) {
  const risk = dailyRiskCondition(filter, 'd');
  const rows = db.all<{ sport_id: string; week: string; w: number; l: number; units: number }>(
    `SELECT d.sport_id, strftime('%Y-%W', d.day) AS week,
       SUM(d.w) AS w, SUM(d.l) AS l, SUM(d.units) AS units
     FROM analytics_daily d
     WHERE d.day BETWEEN :from AND :to
       AND d.market IN (SELECT value FROM json_each(:markets))
       AND d.action IN (SELECT value FROM json_each(:actions))
       AND (:model IS NULL OR d.model = :model)
       AND (:prompt IS NULL OR d.prompt_version = :prompt)${risk ? ` AND ${risk}` : ''}
     GROUP BY d.sport_id, week
     ORDER BY d.sport_id, week`,
    {
      from: filter.from,
      to: filter.to,
      model: filter.model,
      prompt: filter.prompt,
      markets: JSON.stringify(filter.markets),
      actions: JSON.stringify(filter.actions),
    },
  );
  const grouped = new Map<string, { week: string; units: number; cumulative: number }[]>();
  for (const row of rows) {
    const list = grouped.get(row.sport_id) ?? [];
    const previous = list.at(-1)?.cumulative ?? 0;
    list.push({ week: row.week, units: num(row.units), cumulative: previous + num(row.units) });
    grouped.set(row.sport_id, list);
  }
  return SPORT_ROWS.map((sport) => {
    const points = grouped.get(sport.id) ?? [];
    const firstPoint = points[0];
    const lastPoint = points.at(-1);
    const delta = lastPoint ? lastPoint.cumulative - (firstPoint?.cumulative ?? 0) + (firstPoint?.units ?? 0) : 0;
    const end = lastPoint?.cumulative ?? 0;
    return {
      sportId: sport.id,
      points,
      summary: points.length
        ? `Units trend: ${end >= 0 ? 'up' : 'down'} ${Math.abs(end).toFixed(1)} over ${points.length} ${points.length === 1 ? 'week' : 'weeks'}`
        : 'No weekly units in this range',
      net: delta,
    };
  });
}

export function failureTags(db: ReviewDb, sportId: AnalyticsSportId, filter: AnalyticsFilter) {
  const risk = riskCondition(filter, 'r');
  const rows = db.all<{
    tag: string;
    runs: number;
    legs: number;
    worst: number;
    last_seen: string | null;
  }>(
    `SELECT t.tag,
       COUNT(DISTINCT t.run_id) AS runs,
       COUNT(DISTINCT t.leg_id) AS legs,
       MAX(CASE t.severity WHEN 'critical' THEN 3 WHEN 'warn' THEN 2 ELSE 1 END) AS worst,
       MAX(r.saved_at) AS last_seen
     FROM diagnostic_tag_legs t
     JOIN runs r ON r.run_id = t.run_id
     WHERE t.sport_id = :sport AND r.slate_day BETWEEN :from AND :to${risk ? ` AND ${risk}` : ''}
     GROUP BY t.tag
     ORDER BY worst DESC, legs DESC, runs DESC
     LIMIT 8`,
    { sport: sportId, from: filter.from, to: filter.to },
  );
  const lessons = db.all<{ scope_json: string; category: string; status: string }>(
    'SELECT scope_json, category, status FROM improvement_lessons',
  );
  const label = labelForSport(sportId);
  return rows.map((row) => {
    const category = TAG_CATEGORY[row.tag] ?? 'other';
    const open = lessons.filter((lesson) => {
      if (lesson.category !== category || lesson.status === 'rejected') return false;
      try {
        const scope = JSON.parse(lesson.scope_json) as { sport?: string };
        return !scope.sport || scope.sport === label || scope.sport === sportId;
      } catch {
        return false;
      }
    }).length;
    return {
      tag: row.tag,
      label: TAG_LABEL[row.tag] ?? row.tag,
      runs: num(row.runs),
      legs: num(row.legs),
      severity: row.worst >= 3 ? ('critical' as const) : row.worst === 2 ? ('warn' as const) : ('info' as const),
      lastSeen: row.last_seen,
      category,
      openLessons: open,
    };
  });
}

function probabilityPairs(db: ReviewDb, filter: AnalyticsFilter) {
  const sport = filter.sportId ? ' AND f.sport_id = :sport' : '';
  return db.all<{ model_prob: number | null; market_prob: number | null; y: number }>(
    `SELECT f.model_prob, f.market_prob, f.y
     FROM analytics_leg_facts f WHERE ${legWhere(filter)}${sport} AND f.y IS NOT NULL`,
    bind(filter, filter.sportId ? { sport: filter.sportId } : {}),
  );
}

export function calibrationReport(db: ReviewDb, filter: AnalyticsFilter) {
  const pairs = probabilityPairs(db, filter);
  const model = pairs.flatMap((row) =>
    row.model_prob == null ? [] : [{ p: row.model_prob, y: (row.y === 1 ? 1 : 0) as 0 | 1 }],
  );
  const market = pairs.flatMap((row) =>
    row.market_prob == null ? [] : [{ p: row.market_prob, y: (row.y === 1 ? 1 : 0) as 0 | 1 }],
  );
  return {
    model: calibration(model, filter.minSample),
    market: calibration(market, filter.minSample),
  };
}

export function medianDecimal(db: ReviewDb, filter: AnalyticsFilter) {
  if (!filter.sportId) return null;
  const count = db.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM analytics_leg_facts f WHERE ${legWhere(filter)} AND f.sport_id = :sport AND f.y IS NOT NULL AND f.decimal_price IS NOT NULL`,
    bind(filter, { sport: filter.sportId }),
  );
  const n = num(count?.n);
  if (!n) return null;
  const row = db.get<{ decimal_price: number }>(
    `SELECT f.decimal_price FROM analytics_leg_facts f WHERE ${legWhere(filter)}
      AND f.sport_id = :sport AND f.y IS NOT NULL AND f.decimal_price IS NOT NULL
     ORDER BY f.decimal_price LIMIT 1 OFFSET :offset`,
    { ...bind(filter, { sport: filter.sportId }), offset: Math.floor((n - 1) / 2) },
  );
  return row ? row.decimal_price : null;
}

export function filterCatalog(db: ReviewDb) {
  const models = db
    .all<{ model: string }>('SELECT DISTINCT model FROM analytics_leg_facts WHERE model IS NOT NULL ORDER BY model')
    .map((row) => row.model);
  const prompts = db
    .all<{ prompt_version: string }>(
      'SELECT DISTINCT prompt_version FROM analytics_leg_facts WHERE prompt_version IS NOT NULL ORDER BY prompt_version',
    )
    .map((row) => row.prompt_version);
  const bounds = db.get<{ min_day: string | null; max_day: string | null }>(
    'SELECT MIN(kickoff_day) AS min_day, MAX(kickoff_day) AS max_day FROM analytics_leg_facts',
  );
  const leagues = db.all<{ sport_id: string; league: string }>(
    'SELECT DISTINCT sport_id, league FROM analytics_leg_facts WHERE league IS NOT NULL ORDER BY sport_id, league',
  );
  const counts = db.get<{ graded: number | null; pending: number | null }>(
    `SELECT SUM(result IN ('win','loss','push','void')) AS graded, SUM(result = 'pending') AS pending FROM analytics_leg_facts`,
  );
  const present = new Set(
    db
      .all<{ tier: string }>(`SELECT DISTINCT ${riskTierSql('f')} AS tier FROM analytics_leg_facts f`)
      .map((row) => row.tier),
  );
  const riskTiers = ['pre-risk', 'conservative', 'balanced', 'aggressive'].filter((tier) => present.has(tier));
  return {
    models,
    promptVersions: prompts,
    minDay: bounds?.min_day ?? null,
    maxDay: bounds?.max_day ?? null,
    leagues: SPORT_ROWS.map((sport) => ({
      sportId: sport.id,
      label: sport.label,
      leagues: leagues.filter((row) => row.sport_id === sport.id).map((row) => row.league),
    })),
    riskTiers,
    graded: num(counts?.graded),
    pending: num(counts?.pending),
  };
}

export function exportFactCsv(db: ReviewDb, filter: AnalyticsFilter) {
  const sport = filter.sportId ? ' AND f.sport_id = :sport' : '';
  // The export carries a derived_from column, so derived flips stay in the
  // file and are labelled by provenance rather than silently dropped.
  const rows = db.all<Record<string, string | number | null>>(
    `SELECT f.sport_id, f.league, f.market, f.market_key, f.action, f.result, f.kickoff_day,
            f.american_price, f.implied_prob, f.profit_units, f.model, f.prompt_version,
            f.risk_level, f.policy_version, f.derived_from
     FROM analytics_leg_facts f WHERE ${legWhere(filter, { includeDerived: true })}${sport}
     ORDER BY f.kickoff_day, f.leg_id
     LIMIT 20000`,
    bind(filter, filter.sportId ? { sport: filter.sportId } : {}),
  );
  const headers = [
    'sport_id',
    'league',
    'market',
    'market_key',
    'action',
    'result',
    'kickoff_day',
    'american_price',
    'implied_prob',
    'profit_units',
    'model',
    'prompt_version',
    'risk_level',
    'policy_version',
    'derived_from',
  ];
  const lines = [headers.join(',')];
  for (const row of rows) {
    lines.push(headers.map((header) => csvCell(row[header])).join(','));
  }
  return `${lines.join('\n')}\n`;
}

export function explainSport(db: ReviewDb, filter: AnalyticsFilter, sportId: string) {
  return db.all<{ detail: string }>(
    `EXPLAIN QUERY PLAN
     SELECT f.sport_id, ${AGG}
     FROM analytics_leg_facts f WHERE ${legWhere(filter)} AND f.sport_id = :sport
     GROUP BY f.sport_id`,
    bind(filter, { sport: sportId }),
  );
}

function csvCell(value: unknown) {
  let text =
    value == null
      ? ''
      : String(value)
          .replace(/https?:\/\/\S+/gi, '')
          .replace(/apiKey(?:=|%3D)\S*/gi, '');
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  if (/[",\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

export const TAG_LABEL: Record<string, string> = {
  overconfident_favorite: 'Overconfident favorites',
  longshot_drag: 'Longshot drag',
  correlated_sgp_miss: 'Correlated misses',
  high_vig_market: 'High vig',
  single_leg_buster: 'Single-leg buster',
  sport_cold_streak: 'Cold streak',
  calibration_gap: 'Calibration gap',
  gate_cost: 'Gate cost',
  no_call_cost: 'No-call cost',
  stale_price: 'Stale price',
  thin_evidence: 'Thin evidence',
  injury_flag_ignored: 'Injury flag ignored',
  draw_killed_moneyline: 'Draw beat the favorite',
  key_number_push: 'Key-number push',
  market_beat_model: 'Market beat the model',
  clean_run: 'Clean run',
};

const TAG_CATEGORY: Record<string, string> = {
  overconfident_favorite: 'calibration',
  calibration_gap: 'calibration',
  market_beat_model: 'calibration',
  longshot_drag: 'ticket-construction',
  correlated_sgp_miss: 'ticket-construction',
  single_leg_buster: 'ticket-construction',
  high_vig_market: 'price-filter',
  stale_price: 'price-filter',
  sport_cold_streak: 'sport-specific',
  draw_killed_moneyline: 'sport-specific',
  gate_cost: 'gate-proposal',
  no_call_cost: 'data-pipeline',
  thin_evidence: 'evidence-quality',
  injury_flag_ignored: 'evidence-quality',
  key_number_push: 'market-selection',
  clean_run: 'other',
};
