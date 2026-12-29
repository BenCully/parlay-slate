import { toDecimal } from '../../shared/parlay-math.js';
import { easternDay } from '../../slate/window.js';
import type { ReviewDb, SqlValue } from '../db.js';
import type { GradeName } from '../grade.js';
import { confidenceTier, oddsBucket, profitUnits } from '../metrics.js';
import { type AnalyticsSportId, sportIdForLabel } from './sports.js';

const GRADED_ACTIONS = ['take', 'lean', 'pass', 'dropped'];

type LegSource = {
  leg_id: string;
  run_id: string;
  sport: string;
  league: string | null;
  market: string;
  market_key: string | null;
  action: string;
  american_price: number | null;
  implied_prob: number | null;
  fair_prob: number | null;
  fair_method: string | null;
  model_prob: number | null;
  confidence: number | null;
  provider_model: string | null;
  prompt_version: string | null;
  kickoff: string;
  model: string | null;
  risk_level: number | null;
  policy_version: string | null;
  derived_from: string | null;
  favorite_min: number | null;
  verify_min: number | null;
  clv_pct: number | null;
  beat_close: number | null;
  weather_on: number | null;
  context_on: number | null;
  back_to_back: number | null;
  result: GradeName | null;
  settled_at: string | null;
};

type ParlaySource = {
  parlay_id: string;
  run_id: string;
  sport: string;
  league: string | null;
  leg_count: number;
  model: string | null;
  prompt_version: string | null;
  risk_level: number | null;
  policy_version: string | null;
  result: string | null;
  effective_leg_count: number | null;
  legs_won: number | null;
  near_miss: number | null;
  net_units: number | null;
  settled_decimal: number | null;
};

export function revisionOf(db: ReviewDb) {
  const row = db.get<{ value: string }>('SELECT value FROM analytics_meta WHERE key = ?', ['revision']);
  return row ? Number(row.value) : 0;
}

function bumpRevision(db: ReviewDb) {
  const current = revisionOf(db);
  db.run(
    `INSERT INTO analytics_meta (key, value) VALUES ('revision', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [String(current + 1)],
  );
}

export function refreshLegFacts(db: ReviewDb, legIds: string[]) {
  if (!legIds.length) return;
  db.run('DELETE FROM analytics_leg_facts WHERE leg_id IN (SELECT value FROM json_each(?))', [JSON.stringify(legIds)]);
  const rows = db.all<LegSource>(
    `SELECT l.leg_id, l.run_id, l.sport, l.league, l.market, l.market_key, l.action, l.american_price,
            l.implied_prob, l.fair_prob, l.fair_method, l.model_prob, l.confidence, l.provider_model, l.prompt_version, l.kickoff,
            r.model, r.risk_level, r.policy_version, r.weather_on,
            l.derived_from, l.clv_pct, l.beat_close, l.context_on, l.back_to_back,
            COALESCE(l.favorite_min, CASE
              WHEN r.gates_json IS NOT NULL AND json_valid(r.gates_json)
                THEN json_extract(r.gates_json, '$.favoriteMin') ELSE NULL END) AS favorite_min,
            COALESCE(l.verify_min, CASE
              WHEN r.gates_json IS NOT NULL AND json_valid(r.gates_json)
                THEN json_extract(r.gates_json, '$.verifyMin') ELSE NULL END) AS verify_min,
            o.result, o.settled_at
     FROM predicted_legs l
     JOIN runs r ON r.run_id = l.run_id
     LEFT JOIN leg_outcomes o ON o.leg_id = l.leg_id
     WHERE l.gradeable = 1
       AND l.action IN ('take','lean','pass','dropped')
       AND l.leg_id IN (SELECT value FROM json_each(?))`,
    [JSON.stringify(legIds)],
  );
  for (const row of rows) insertLeg(db, row);
}

export function refreshParlayFacts(db: ReviewDb, parlayIds: string[]) {
  if (!parlayIds.length) return;
  db.run('DELETE FROM analytics_parlay_facts WHERE parlay_id IN (SELECT value FROM json_each(?))', [
    JSON.stringify(parlayIds),
  ]);
  const rows = db.all<ParlaySource>(
    `SELECT p.parlay_id, p.run_id, p.sport, p.league, p.leg_count, r.model, r.risk_level, r.policy_version,
            (SELECT l.prompt_version FROM parlay_legs pl JOIN predicted_legs l ON l.leg_id = pl.leg_id
              WHERE pl.parlay_id = p.parlay_id AND l.prompt_version IS NOT NULL LIMIT 1) AS prompt_version,
            o.result, o.effective_leg_count, o.legs_won, o.near_miss, o.net_units, o.settled_decimal
     FROM predicted_parlays p
     JOIN runs r ON r.run_id = p.run_id
     LEFT JOIN parlay_outcomes o ON o.parlay_id = p.parlay_id
     WHERE p.parlay_id IN (SELECT value FROM json_each(?))`,
    [JSON.stringify(parlayIds)],
  );
  for (const row of rows) insertParlay(db, row);
}

function refreshDaily(db: ReviewDb, days: string[], sportIds: string[]) {
  const cleanDays = [...new Set(days.filter(Boolean))];
  const cleanSports = [...new Set(sportIds.filter(Boolean))];
  if (!cleanDays.length || !cleanSports.length) return;
  const params = { days: JSON.stringify(cleanDays), sports: JSON.stringify(cleanSports) };
  db.run(
    `DELETE FROM analytics_daily
     WHERE day IN (SELECT value FROM json_each(:days))
       AND sport_id IN (SELECT value FROM json_each(:sports))`,
    params,
  );
  db.run(
    `INSERT INTO analytics_daily (
      day, sport_id, league, market, action, model, prompt_version, risk_level,
      w, l, p, v, pending, units, sum_market_p, sum_brier_model, n_brier_model, sum_brier_market, sum_decimal
    )
    SELECT kickoff_day, sport_id, COALESCE(league, ''), market, action, COALESCE(model, ''), COALESCE(prompt_version, ''),
      COALESCE(risk_level, -1),
      SUM(result = 'win'), SUM(result = 'loss'), SUM(result = 'push'), SUM(result = 'void'), SUM(result = 'pending'),
      SUM(CASE WHEN y IS NOT NULL THEN profit_units ELSE 0 END),
      SUM(CASE WHEN y IS NOT NULL AND market_prob IS NOT NULL THEN market_prob ELSE 0 END),
      SUM(CASE WHEN y IS NOT NULL AND model_prob IS NOT NULL THEN (model_prob - y) * (model_prob - y) ELSE 0 END),
      SUM(CASE WHEN y IS NOT NULL AND model_prob IS NOT NULL THEN 1 ELSE 0 END),
      SUM(CASE WHEN y IS NOT NULL AND market_prob IS NOT NULL THEN (market_prob - y) * (market_prob - y) ELSE 0 END),
      SUM(CASE WHEN y IS NOT NULL AND decimal_price IS NOT NULL THEN decimal_price ELSE 0 END)
    FROM analytics_leg_facts
    WHERE kickoff_day IN (SELECT value FROM json_each(:days))
      AND sport_id IN (SELECT value FROM json_each(:sports))
      AND (derived_from IS NULL OR derived_from <> 'spread-flip')
    GROUP BY kickoff_day, sport_id, COALESCE(league, ''), market, action, COALESCE(model, ''), COALESCE(prompt_version, ''), COALESCE(risk_level, -1)`,
    params,
  );
}

export function refreshRun(db: ReviewDb, runId: string) {
  const before = db.all<{ kickoff_day: string; sport_id: string }>(
    'SELECT DISTINCT kickoff_day, sport_id FROM analytics_leg_facts WHERE run_id = ?',
    [runId],
  );
  db.run(
    `DELETE FROM analytics_leg_facts
     WHERE run_id = ? AND leg_id NOT IN (SELECT leg_id FROM predicted_legs WHERE run_id = ? AND removed_at IS NULL)`,
    [runId, runId],
  );
  const legIds = db
    .all<{ leg_id: string }>('SELECT leg_id FROM predicted_legs WHERE run_id = ? AND removed_at IS NULL', [runId])
    .map((row) => row.leg_id);
  const parlayIds = db
    .all<{ parlay_id: string }>('SELECT parlay_id FROM predicted_parlays WHERE run_id = ?', [runId])
    .map((row) => row.parlay_id);
  refreshLegFacts(db, legIds);
  refreshParlayFacts(db, parlayIds);
  const after = db.all<{ kickoff_day: string; sport_id: string }>(
    'SELECT DISTINCT kickoff_day, sport_id FROM analytics_leg_facts WHERE run_id = ?',
    [runId],
  );
  const days = [...before.map((row) => row.kickoff_day), ...after.map((row) => row.kickoff_day)];
  const sports = [...before.map((row) => row.sport_id), ...after.map((row) => row.sport_id)];
  refreshDaily(db, days, sports);
  bumpRevision(db);
}

export function rebuildAll(db: ReviewDb) {
  const legIds = db.all<{ leg_id: string }>('SELECT leg_id FROM predicted_legs').map((row) => row.leg_id);
  const parlayIds = db
    .all<{ parlay_id: string }>('SELECT parlay_id FROM predicted_parlays')
    .map((row) => row.parlay_id);
  db.exec('DELETE FROM analytics_leg_facts');
  db.exec('DELETE FROM analytics_parlay_facts');
  db.exec('DELETE FROM analytics_daily');
  refreshLegFacts(db, legIds);
  refreshParlayFacts(db, parlayIds);
  const slices = db.all<{ kickoff_day: string; sport_id: string }>(
    'SELECT DISTINCT kickoff_day, sport_id FROM analytics_leg_facts',
  );
  refreshDaily(
    db,
    slices.map((row) => row.kickoff_day),
    slices.map((row) => row.sport_id),
  );
  bumpRevision(db);
}

export function ensureFacts(db: ReviewDb) {
  if (revisionOf(db) > 0) return;
  rebuildAll(db);
}

function insertLeg(db: ReviewDb, row: LegSource) {
  const sportId = sportIdForLabel(row.sport);
  if (!sportId) return;
  if (!GRADED_ACTIONS.includes(row.action)) return;
  const result = row.result ?? 'pending';
  const y = result === 'win' ? 1 : result === 'loss' ? 0 : null;
  const decimal = row.american_price == null ? null : toDecimal(row.american_price);
  const marketProb = row.fair_prob ?? row.implied_prob;
  const marketProbKind = row.fair_prob == null || row.fair_method === 'raw-onesided' ? 'vig-included' : 'fair';
  const day = easternDay(row.kickoff) || row.kickoff.slice(0, 10) || '1970-01-01';
  const params: Record<string, SqlValue> = {
    leg_id: row.leg_id,
    run_id: row.run_id,
    sport_id: sportId,
    sport: row.sport,
    league: row.league,
    market: row.market,
    market_key: row.market_key,
    action: row.action,
    result,
    y,
    profit_units: profitUnits(result, row.american_price),
    decimal_price: decimal,
    american_price: row.american_price,
    implied_prob: row.implied_prob,
    market_prob: marketProb,
    market_prob_kind: marketProbKind,
    model_prob: row.model_prob,
    confidence: row.confidence,
    confidence_tier: confidenceTier(row.confidence),
    odds_bucket: oddsBucket(row.implied_prob),
    model: row.model,
    provider_model: row.provider_model,
    prompt_version: row.prompt_version,
    kickoff: row.kickoff,
    kickoff_day: day,
    settled_at: row.settled_at,
    risk_level: row.risk_level,
    policy_version: row.policy_version,
    derived_from: row.derived_from,
    favorite_min: row.favorite_min,
    verify_min: row.verify_min,
    clv_pct: row.clv_pct,
    beat_close: row.beat_close,
    weather_on: row.weather_on,
    context_on: row.context_on,
    back_to_back: row.back_to_back,
  };
  db.run(
    `INSERT INTO analytics_leg_facts (
      leg_id, run_id, sport_id, sport, league, market, market_key, action, result, y, profit_units,
      decimal_price, american_price, implied_prob, market_prob, market_prob_kind, model_prob, confidence,
      confidence_tier, odds_bucket, model, provider_model, prompt_version, kickoff, kickoff_day, settled_at,
      risk_level, policy_version, derived_from, favorite_min, verify_min, clv_pct, beat_close,
      weather_on, context_on, back_to_back
    ) VALUES (
      :leg_id, :run_id, :sport_id, :sport, :league, :market, :market_key, :action, :result, :y, :profit_units,
      :decimal_price, :american_price, :implied_prob, :market_prob, :market_prob_kind, :model_prob, :confidence,
      :confidence_tier, :odds_bucket, :model, :provider_model, :prompt_version, :kickoff, :kickoff_day, :settled_at,
      :risk_level, :policy_version, :derived_from, :favorite_min, :verify_min, :clv_pct, :beat_close,
      :weather_on, :context_on, :back_to_back
    )`,
    params,
  );
}

function insertParlay(db: ReviewDb, row: ParlaySource) {
  const members = db.all<{ sport: string | null; league: string | null; kickoff: string | null }>(
    `SELECT l.sport, l.league, l.kickoff
     FROM parlay_legs pl
     LEFT JOIN predicted_legs l ON l.leg_id = pl.leg_id
     WHERE pl.parlay_id = ?`,
    [row.parlay_id],
  );
  const sportIds = [
    ...new Set(
      members.flatMap((member) => {
        const id = member.sport ? sportIdForLabel(member.sport) : null;
        return id ? [id] : [];
      }),
    ),
  ];
  const fallback = sportIdForLabel(row.sport);
  const ids: AnalyticsSportId[] = sportIds.length ? sportIds : fallback ? [fallback] : [];
  const scope = ids.length === 1 ? `single:${ids[0]}` : 'cross';
  const sportId = ids.length === 1 ? (ids[0] ?? null) : null;
  const leagues = [
    ...new Set(members.map((member) => member.league).filter((league): league is string => Boolean(league))),
  ];
  const league = leagues.length === 1 ? (leagues[0] ?? null) : null;
  const days = members
    .map((member) => (member.kickoff ? easternDay(member.kickoff) : ''))
    .filter(Boolean)
    .sort();
  const kickoffDay = days[0] || '1970-01-01';
  const params: Record<string, SqlValue> = {
    parlay_id: row.parlay_id,
    run_id: row.run_id,
    scope,
    sport_id: sportId,
    league,
    leg_count: row.leg_count,
    effective_leg_count: row.effective_leg_count ?? row.leg_count,
    legs_won: row.legs_won ?? 0,
    result: row.result ?? 'pending',
    near_miss: row.near_miss ? 1 : 0,
    net_units: row.net_units ?? 0,
    settled_decimal: row.settled_decimal,
    model: row.model,
    prompt_version: row.prompt_version,
    kickoff_day: kickoffDay,
    risk_level: row.risk_level,
    policy_version: row.policy_version,
  };
  db.run(
    `INSERT INTO analytics_parlay_facts (
      parlay_id, run_id, scope, sport_id, league, leg_count, effective_leg_count, legs_won, result,
      near_miss, net_units, settled_decimal, model, prompt_version, kickoff_day, risk_level, policy_version
    ) VALUES (
      :parlay_id, :run_id, :scope, :sport_id, :league, :leg_count, :effective_leg_count, :legs_won, :result,
      :near_miss, :net_units, :settled_decimal, :model, :prompt_version, :kickoff_day, :risk_level, :policy_version
    )`,
    params,
  );
}
