import type { ReviewDb } from './db.js';
import { withTx } from './db.js';
import { stampIso } from './time.js';

type Migration = { id: number; name: string; sql: string };

const CORE_SQL = `
CREATE TABLE runs (
  run_id              TEXT PRIMARY KEY,
  source_path         TEXT NOT NULL,
  source_kind         TEXT NOT NULL CHECK (source_kind IN ('history','snapshot','archive','last-run')),
  content_hash        TEXT NOT NULL,
  schema_version      INTEGER,
  provenance          TEXT NOT NULL CHECK (provenance IN ('structured','legacy','mixed')),
  status              TEXT NOT NULL,
  started_at          TEXT,
  saved_at            TEXT NOT NULL,
  slate_day           TEXT,
  odds_day            TEXT,
  odds_at             TEXT,
  mode                TEXT CHECK (mode IN ('current','day','odds-replay') OR mode IS NULL),
  model               TEXT,
  provider_models     TEXT,
  prompt_versions     TEXT,
  odds_source         TEXT,
  gates_json          TEXT,
  config_fingerprint  TEXT NOT NULL,
  sports_json         TEXT NOT NULL,
  leg_count           INTEGER NOT NULL DEFAULT 0,
  parlay_count        INTEGER NOT NULL DEFAULT 0,
  input_tokens        INTEGER,
  output_tokens       INTEGER,
  raw_snapshot        TEXT,
  grade_state         TEXT NOT NULL DEFAULT 'ungraded'
                      CHECK (grade_state IN ('ungraded','partial','graded','not-gradeable')),
  graded_at           TEXT,
  imported_at         TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);
CREATE INDEX runs_saved_at   ON runs(saved_at DESC);
CREATE INDEX runs_slate_day  ON runs(slate_day);
CREATE INDEX runs_model      ON runs(model, slate_day);
CREATE INDEX runs_grade      ON runs(grade_state);

CREATE TABLE run_sources (
  run_id        TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
  source_path   TEXT NOT NULL,
  content_hash  TEXT NOT NULL,
  seen_at       TEXT NOT NULL,
  PRIMARY KEY (run_id, source_path)
);

CREATE TABLE predicted_legs (
  leg_id              TEXT PRIMARY KEY,
  run_id              TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
  decision_id         TEXT NOT NULL,
  board_kind          TEXT NOT NULL CHECK (board_kind IN ('games','props')),
  sport               TEXT NOT NULL,
  league              TEXT,
  odds_key            TEXT,
  event_id            TEXT NOT NULL,
  espn_event_id       TEXT,
  kickoff             TEXT NOT NULL,
  matchup             TEXT NOT NULL,
  team                TEXT NOT NULL,
  opponent            TEXT NOT NULL,
  team_espn_id        TEXT,
  opponent_espn_id    TEXT,
  market              TEXT NOT NULL CHECK (market IN ('moneyline','spread','total','prop')),
  market_key          TEXT,
  selection           TEXT NOT NULL,
  side                TEXT,
  player              TEXT,
  line                REAL,
  book                TEXT,
  american_price      INTEGER,
  implied_prob        REAL,
  fair_prob           REAL,
  fair_method         TEXT CHECK (fair_method IN ('devig-2way','devig-3way','raw-onesided','unknown') OR fair_method IS NULL),
  hold_pct            REAL,
  model_prob          REAL,
  model_prob_basis    TEXT NOT NULL DEFAULT 'verify-confidence-proxy'
                      CHECK (model_prob_basis IN ('verify-confidence-proxy','calibrated','none')),
  edge                REAL,
  relevance           REAL,
  verdict             TEXT CHECK (verdict IN ('supported','contradicted','unsupported') OR verdict IS NULL),
  confidence          REAL,
  probabilities_json  TEXT,
  action              TEXT NOT NULL CHECK (action IN ('take','lean','pass','no-call','no-line','dropped')),
  confidence_tier     TEXT NOT NULL,
  drop_reason         TEXT CHECK (drop_reason IN ('gate','cap') OR drop_reason IS NULL),
  slip                TEXT NOT NULL,
  rationale           TEXT NOT NULL,
  eligibility         TEXT NOT NULL,
  warning             TEXT,
  evidence_hash       TEXT,
  evidence_text       TEXT,
  input_hash          TEXT,
  provider            TEXT,
  provider_model      TEXT,
  prompt_version      TEXT,
  quote_at            TEXT,
  quote_state         TEXT CHECK (quote_state IN ('cached','live') OR quote_state IS NULL),
  alternatives_json   TEXT,
  gradeable           INTEGER NOT NULL DEFAULT 1,
  not_gradeable_reason TEXT,
  UNIQUE (run_id, board_kind, decision_id)
);
CREATE INDEX legs_run        ON predicted_legs(run_id);
CREATE INDEX legs_event      ON predicted_legs(event_id);
CREATE INDEX legs_espn       ON predicted_legs(espn_event_id);
CREATE INDEX legs_slice      ON predicted_legs(sport, league, market, action);
CREATE INDEX legs_kickoff    ON predicted_legs(kickoff);

CREATE TABLE predicted_parlays (
  parlay_id           TEXT PRIMARY KEY,
  run_id              TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
  sport               TEXT NOT NULL,
  league              TEXT,
  ticket_id           TEXT NOT NULL,
  rank                INTEGER NOT NULL,
  leg_count           INTEGER NOT NULL CHECK (leg_count BETWEEN 1 AND 6),
  market_product      REAL NOT NULL,
  fair_product        REAL,
  decimal_product     REAL NOT NULL,
  combined_american   INTEGER NOT NULL,
  stake_units         REAL NOT NULL DEFAULT 1.0,
  strategy_tag        TEXT NOT NULL,
  shared_event        INTEGER NOT NULL DEFAULT 0,
  multi_book          INTEGER NOT NULL DEFAULT 0,
  comment             TEXT NOT NULL,
  assumptions_json    TEXT NOT NULL,
  UNIQUE (run_id, league, ticket_id)
);
CREATE INDEX parlays_run ON predicted_parlays(run_id);

CREATE TABLE parlay_legs (
  parlay_id   TEXT NOT NULL REFERENCES predicted_parlays(parlay_id) ON DELETE CASCADE,
  position    INTEGER NOT NULL,
  leg_id      TEXT REFERENCES predicted_legs(leg_id) ON DELETE SET NULL,
  decision_id TEXT,
  event_id    TEXT,
  team        TEXT NOT NULL,
  book        TEXT,
  american_price INTEGER,
  PRIMARY KEY (parlay_id, position)
);
CREATE INDEX parlay_legs_leg ON parlay_legs(leg_id);

CREATE TABLE espn_events (
  espn_event_id   TEXT PRIMARY KEY,
  odds_key        TEXT NOT NULL,
  scoreboard_day  TEXT NOT NULL,
  start_at        TEXT NOT NULL,
  state           TEXT NOT NULL CHECK (state IN ('pre','in','post')),
  status_name     TEXT NOT NULL,
  completed       INTEGER NOT NULL,
  home_espn_id    TEXT, away_espn_id TEXT,
  home_name       TEXT, away_name    TEXT,
  home_score      REAL, away_score   REAL,
  periods_json    TEXT,
  summary_json    TEXT,
  fetched_at      TEXT NOT NULL,
  final_at        TEXT
);
CREATE INDEX espn_events_lookup ON espn_events(odds_key, start_at);

CREATE TABLE leg_outcomes (
  leg_id          TEXT PRIMARY KEY REFERENCES predicted_legs(leg_id) ON DELETE CASCADE,
  result          TEXT NOT NULL CHECK (result IN ('win','loss','push','void','pending')),
  actual_value    REAL,
  actual_text     TEXT,
  home_score      REAL, away_score REAL,
  espn_event_id   TEXT REFERENCES espn_events(espn_event_id),
  match_method    TEXT CHECK (match_method IN ('espn-id','name-alias','manual') OR match_method IS NULL),
  settled_at      TEXT,
  source          TEXT NOT NULL CHECK (source IN ('auto_api','manual')),
  auto_result     TEXT CHECK (auto_result IN ('win','loss','push','void','pending') OR auto_result IS NULL),
  override_note   TEXT,
  graded_by       TEXT,
  grader_version  TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  CHECK (source = 'auto_api' OR override_note IS NOT NULL)
);
CREATE INDEX outcomes_result ON leg_outcomes(result);

CREATE TABLE leg_outcome_history (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  leg_id     TEXT NOT NULL REFERENCES predicted_legs(leg_id) ON DELETE CASCADE,
  result     TEXT NOT NULL,
  source     TEXT NOT NULL,
  note       TEXT,
  actor      TEXT NOT NULL,
  at         TEXT NOT NULL
);

CREATE TABLE parlay_outcomes (
  parlay_id            TEXT PRIMARY KEY REFERENCES predicted_parlays(parlay_id) ON DELETE CASCADE,
  result               TEXT NOT NULL CHECK (result IN ('win','loss','push','void','pending')),
  legs_won             INTEGER NOT NULL, legs_lost INTEGER NOT NULL,
  legs_pushed          INTEGER NOT NULL, legs_void INTEGER NOT NULL, legs_pending INTEGER NOT NULL,
  effective_leg_count  INTEGER NOT NULL,
  settled_decimal      REAL,
  settled_american     INTEGER,
  net_units            REAL,
  near_miss            INTEGER NOT NULL DEFAULT 0,
  busting_leg_id       TEXT,
  updated_at           TEXT NOT NULL
);

CREATE TABLE run_postmortems (
  postmortem_id     TEXT PRIMARY KEY,
  run_id            TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
  layer             TEXT NOT NULL CHECK (layer IN ('deterministic','critique')),
  version           INTEGER NOT NULL,
  metrics_json      TEXT NOT NULL,
  tags_json         TEXT NOT NULL,
  critique_json     TEXT,
  provider          TEXT CHECK (provider IN ('engine','template','jev','tail-jev') OR provider IS NULL),
  provider_model    TEXT,
  prompt_version    TEXT,
  input_hash        TEXT NOT NULL,
  input_tokens      INTEGER, output_tokens INTEGER,
  human_notes       TEXT,
  human_rating      INTEGER CHECK (human_rating BETWEEN 1 AND 5 OR human_rating IS NULL),
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  UNIQUE (run_id, layer, version)
);
CREATE INDEX postmortems_run ON run_postmortems(run_id, layer, version DESC);

CREATE TABLE improvement_lessons (
  lesson_id         TEXT PRIMARY KEY,
  title             TEXT NOT NULL,
  body              TEXT NOT NULL,
  category          TEXT NOT NULL CHECK (category IN
                      ('calibration','market-selection','price-filter','sport-specific','evidence-quality',
                       'prompt','gate-proposal','ticket-construction','data-pipeline','other')),
  target_area       TEXT NOT NULL CHECK (target_area IN
                      ('verify-prompt','rerank-query','evidence-brief','odds-filter','ticket-builder',
                       'props-profile','gates','sport-config','none')),
  target_ref        TEXT,
  status            TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','validated','applied','rejected')),
  scope_json        TEXT NOT NULL DEFAULT '{}',
  evidence_json     TEXT NOT NULL DEFAULT '[]',
  validation_json   TEXT,
  applied_ref       TEXT,
  origin            TEXT NOT NULL CHECK (origin IN ('human','deterministic','critique')),
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  CHECK (status <> 'validated' OR validation_json IS NOT NULL),
  CHECK (status <> 'applied'   OR applied_ref     IS NOT NULL)
);
CREATE INDEX lessons_status ON improvement_lessons(status, category);

CREATE TABLE lesson_links (
  lesson_id      TEXT NOT NULL REFERENCES improvement_lessons(lesson_id) ON DELETE CASCADE,
  run_id         TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
  postmortem_id  TEXT REFERENCES run_postmortems(postmortem_id) ON DELETE SET NULL,
  PRIMARY KEY (lesson_id, run_id)
);

CREATE TABLE run_notes (
  run_id      TEXT PRIMARY KEY REFERENCES runs(run_id) ON DELETE CASCADE,
  notes       TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
`;

const VIEWS_SQL = `
CREATE VIEW v_graded_legs AS
SELECT
  l.*,
  o.result AS outcome_result,
  o.actual_value,
  o.actual_text,
  o.home_score AS outcome_home_score,
  o.away_score AS outcome_away_score,
  CASE WHEN o.result = 'win' THEN 1 ELSE 0 END AS y,
  CASE
    WHEN o.result = 'win' AND l.american_price > 0 THEN l.american_price / 100.0
    WHEN o.result = 'win' AND l.american_price < 0 THEN 100.0 / ABS(l.american_price)
    WHEN o.result = 'loss' THEN -1.0
    ELSE 0.0
  END AS profit_units
FROM predicted_legs l
JOIN leg_outcomes o ON o.leg_id = l.leg_id
WHERE l.gradeable = 1 AND o.result IN ('win', 'loss');

CREATE VIEW v_run_scorecard AS
SELECT
  r.run_id,
  r.saved_at,
  r.model,
  r.slate_day,
  r.grade_state,
  COUNT(l.leg_id) AS legs_total,
  COALESCE(SUM(CASE WHEN o.result IN ('win','loss','push','void') THEN 1 ELSE 0 END), 0) AS legs_graded,
  COALESCE(SUM(CASE WHEN o.result = 'win' THEN 1 ELSE 0 END), 0) AS wins,
  COALESCE(SUM(CASE WHEN o.result = 'loss' THEN 1 ELSE 0 END), 0) AS losses,
  COALESCE(SUM(CASE WHEN o.result = 'push' THEN 1 ELSE 0 END), 0) AS pushes,
  COALESCE(SUM(CASE WHEN o.result = 'void' THEN 1 ELSE 0 END), 0) AS voids,
  COALESCE(SUM(CASE WHEN l.leg_id IS NOT NULL AND (o.result = 'pending' OR o.leg_id IS NULL) THEN 1 ELSE 0 END), 0) AS pending,
  CASE
    WHEN SUM(CASE WHEN o.result IN ('win','loss') THEN 1 ELSE 0 END) > 0
    THEN 1.0 * SUM(CASE WHEN o.result = 'win' THEN 1 ELSE 0 END)
         / SUM(CASE WHEN o.result IN ('win','loss') THEN 1 ELSE 0 END)
    ELSE NULL
  END AS hit_rate,
  COALESCE(SUM(CASE
    WHEN l.action = 'take' AND o.result = 'win' AND l.american_price > 0 THEN l.american_price / 100.0
    WHEN l.action = 'take' AND o.result = 'win' AND l.american_price < 0 THEN 100.0 / ABS(l.american_price)
    WHEN l.action = 'take' AND o.result = 'loss' THEN -1.0
    ELSE 0.0
  END), 0) AS net_units,
  (SELECT COALESCE(SUM(CASE WHEN po.result = 'win' THEN 1 ELSE 0 END), 0)
     FROM predicted_parlays p JOIN parlay_outcomes po ON po.parlay_id = p.parlay_id WHERE p.run_id = r.run_id) AS parlay_wins,
  (SELECT COALESCE(SUM(CASE WHEN po.result = 'loss' THEN 1 ELSE 0 END), 0)
     FROM predicted_parlays p JOIN parlay_outcomes po ON po.parlay_id = p.parlay_id WHERE p.run_id = r.run_id) AS parlay_losses,
  (SELECT COALESCE(SUM(CASE WHEN po.near_miss = 1 THEN 1 ELSE 0 END), 0)
     FROM predicted_parlays p JOIN parlay_outcomes po ON po.parlay_id = p.parlay_id WHERE p.run_id = r.run_id) AS near_misses
FROM runs r
LEFT JOIN predicted_legs l ON l.run_id = r.run_id
LEFT JOIN leg_outcomes o ON o.leg_id = l.leg_id
GROUP BY r.run_id;

CREATE TABLE diagnostic_tag_legs (
  postmortem_id TEXT NOT NULL REFERENCES run_postmortems(postmortem_id) ON DELETE CASCADE,
  run_id        TEXT NOT NULL,
  tag           TEXT NOT NULL,
  severity      TEXT NOT NULL CHECK (severity IN ('info','warn','critical')),
  leg_id        TEXT,
  sport_id      TEXT,
  PRIMARY KEY (postmortem_id, tag, leg_id)
);
CREATE INDEX dtl_sport_tag ON diagnostic_tag_legs(sport_id, tag);
`;

const ANALYTICS_SQL = `
CREATE TABLE analytics_leg_facts (
  leg_id           TEXT PRIMARY KEY REFERENCES predicted_legs(leg_id) ON DELETE CASCADE,
  run_id           TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
  sport_id         TEXT NOT NULL CHECK (sport_id IN ('football','soccer','hockey','basketball','baseball','f1')),
  sport            TEXT NOT NULL,
  league           TEXT,
  market           TEXT NOT NULL,
  market_key       TEXT,
  action           TEXT NOT NULL,
  result           TEXT NOT NULL,
  y                INTEGER,
  profit_units     REAL NOT NULL DEFAULT 0,
  decimal_price    REAL,
  american_price   INTEGER,
  implied_prob     REAL,
  market_prob      REAL,
  market_prob_kind TEXT NOT NULL,
  model_prob       REAL,
  confidence       REAL,
  confidence_tier  TEXT NOT NULL CHECK (confidence_tier IN ('lt80','80to85','85to90','ge90','none')),
  odds_bucket      TEXT NOT NULL CHECK (odds_bucket IN ('heavy_fav','fav','even','dog','unpriced')),
  model            TEXT,
  provider_model   TEXT,
  prompt_version   TEXT,
  kickoff          TEXT NOT NULL,
  kickoff_day      TEXT NOT NULL,
  settled_at       TEXT
);
CREATE INDEX alf_sport_day   ON analytics_leg_facts(sport_id, kickoff_day);
CREATE INDEX alf_slice       ON analytics_leg_facts(sport_id, action, market, result);
CREATE INDEX alf_model       ON analytics_leg_facts(model, prompt_version, kickoff_day);
CREATE INDEX alf_league_day  ON analytics_leg_facts(sport_id, league, kickoff_day);

CREATE TABLE analytics_parlay_facts (
  parlay_id            TEXT PRIMARY KEY REFERENCES predicted_parlays(parlay_id) ON DELETE CASCADE,
  run_id               TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
  scope                TEXT NOT NULL,
  sport_id             TEXT,
  league               TEXT,
  leg_count            INTEGER NOT NULL,
  effective_leg_count  INTEGER NOT NULL,
  legs_won             INTEGER NOT NULL,
  result               TEXT NOT NULL,
  near_miss            INTEGER NOT NULL,
  net_units            REAL NOT NULL DEFAULT 0,
  settled_decimal      REAL,
  model                TEXT,
  prompt_version       TEXT,
  kickoff_day          TEXT NOT NULL
);
CREATE INDEX apf_scope_day ON analytics_parlay_facts(scope, kickoff_day);

CREATE TABLE analytics_daily (
  day TEXT NOT NULL,
  sport_id TEXT NOT NULL,
  league TEXT NOT NULL DEFAULT '',
  market TEXT NOT NULL,
  action TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  prompt_version TEXT NOT NULL DEFAULT '',
  w INTEGER NOT NULL,
  l INTEGER NOT NULL,
  p INTEGER NOT NULL,
  v INTEGER NOT NULL,
  pending INTEGER NOT NULL,
  units REAL NOT NULL,
  sum_market_p REAL NOT NULL,
  sum_brier_model REAL NOT NULL,
  n_brier_model INTEGER NOT NULL,
  sum_brier_market REAL NOT NULL,
  sum_decimal REAL NOT NULL,
  PRIMARY KEY (day, sport_id, league, market, action, model, prompt_version)
);

CREATE TABLE analytics_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

const SCORECARD_SQL = `
ALTER TABLE predicted_legs ADD COLUMN removed_at TEXT;
ALTER TABLE leg_outcomes ADD COLUMN last_checked_at TEXT;
ALTER TABLE leg_outcomes ADD COLUMN fetch_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE espn_events ADD COLUMN final_refetched INTEGER NOT NULL DEFAULT 0;
ALTER TABLE improvement_lessons ADD COLUMN changed_by TEXT;
ALTER TABLE run_notes ADD COLUMN actor TEXT;

CREATE TABLE orphaned_overrides (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  leg_id          TEXT NOT NULL,
  run_id          TEXT NOT NULL,
  result          TEXT NOT NULL,
  override_note   TEXT,
  actor           TEXT,
  history_json    TEXT NOT NULL,
  removed_at      TEXT NOT NULL
);

DROP VIEW IF EXISTS v_graded_legs;
CREATE VIEW v_graded_legs AS
SELECT
  l.*,
  o.result AS outcome_result,
  o.actual_value,
  o.actual_text,
  o.home_score AS outcome_home_score,
  o.away_score AS outcome_away_score,
  CASE WHEN o.result = 'win' THEN 1 ELSE 0 END AS y,
  CASE
    WHEN o.result = 'win' AND l.american_price > 0 THEN l.american_price / 100.0
    WHEN o.result = 'win' AND l.american_price < 0 THEN 100.0 / ABS(l.american_price)
    WHEN o.result = 'loss' THEN -1.0
    ELSE 0.0
  END AS profit_units
FROM predicted_legs l
JOIN leg_outcomes o ON o.leg_id = l.leg_id
WHERE l.gradeable = 1 AND l.removed_at IS NULL AND o.result IN ('win', 'loss');

DROP VIEW IF EXISTS v_run_scorecard;
CREATE VIEW v_run_scorecard AS
SELECT
  r.run_id,
  r.saved_at,
  r.model,
  r.slate_day,
  r.grade_state,
  COUNT(l.leg_id) AS legs_total,
  COALESCE(SUM(CASE WHEN l.action = 'take' AND l.gradeable = 1 AND o.result IN ('win','loss','push','void') THEN 1 ELSE 0 END), 0) AS legs_graded,
  COALESCE(SUM(CASE WHEN l.action = 'take' AND l.gradeable = 1 AND o.result = 'win' THEN 1 ELSE 0 END), 0) AS wins,
  COALESCE(SUM(CASE WHEN l.action = 'take' AND l.gradeable = 1 AND o.result = 'loss' THEN 1 ELSE 0 END), 0) AS losses,
  COALESCE(SUM(CASE WHEN l.action = 'take' AND l.gradeable = 1 AND o.result = 'push' THEN 1 ELSE 0 END), 0) AS pushes,
  COALESCE(SUM(CASE WHEN l.action = 'take' AND l.gradeable = 1 AND o.result = 'void' THEN 1 ELSE 0 END), 0) AS voids,
  COALESCE(SUM(CASE WHEN l.action = 'take' AND l.gradeable = 1 AND l.leg_id IS NOT NULL AND (o.result = 'pending' OR o.leg_id IS NULL) THEN 1 ELSE 0 END), 0) AS pending,
  CASE
    WHEN SUM(CASE WHEN l.action = 'take' AND l.gradeable = 1 AND o.result IN ('win','loss') THEN 1 ELSE 0 END) > 0
    THEN 1.0 * SUM(CASE WHEN l.action = 'take' AND l.gradeable = 1 AND o.result = 'win' THEN 1 ELSE 0 END)
         / SUM(CASE WHEN l.action = 'take' AND l.gradeable = 1 AND o.result IN ('win','loss') THEN 1 ELSE 0 END)
    ELSE NULL
  END AS hit_rate,
  COALESCE(SUM(CASE
    WHEN l.action = 'take' AND o.result = 'win' AND l.american_price > 0 THEN l.american_price / 100.0
    WHEN l.action = 'take' AND o.result = 'win' AND l.american_price < 0 THEN 100.0 / ABS(l.american_price)
    WHEN l.action = 'take' AND o.result = 'loss' THEN -1.0
    ELSE 0.0
  END), 0) AS net_units,
  COALESCE(SUM(CASE WHEN l.action != 'take' AND l.gradeable = 1 AND o.result = 'win' THEN 1 ELSE 0 END), 0) AS shadow_wins,
  COALESCE(SUM(CASE WHEN l.action != 'take' AND l.gradeable = 1 AND o.result = 'loss' THEN 1 ELSE 0 END), 0) AS shadow_losses,
  (SELECT COALESCE(SUM(CASE WHEN po.result = 'win' THEN 1 ELSE 0 END), 0)
     FROM predicted_parlays p JOIN parlay_outcomes po ON po.parlay_id = p.parlay_id WHERE p.run_id = r.run_id) AS parlay_wins,
  (SELECT COALESCE(SUM(CASE WHEN po.result = 'loss' THEN 1 ELSE 0 END), 0)
     FROM predicted_parlays p JOIN parlay_outcomes po ON po.parlay_id = p.parlay_id WHERE p.run_id = r.run_id) AS parlay_losses,
  (SELECT COALESCE(SUM(CASE WHEN po.near_miss = 1 THEN 1 ELSE 0 END), 0)
     FROM predicted_parlays p JOIN parlay_outcomes po ON po.parlay_id = p.parlay_id WHERE p.run_id = r.run_id) AS near_misses
FROM runs r
LEFT JOIN predicted_legs l ON l.run_id = r.run_id AND l.removed_at IS NULL
LEFT JOIN leg_outcomes o ON o.leg_id = l.leg_id
GROUP BY r.run_id;
`;

const RUN_RISK_SQL = `
ALTER TABLE runs ADD COLUMN risk_level INTEGER;
ALTER TABLE runs ADD COLUMN policy_version TEXT;
ALTER TABLE predicted_legs ADD COLUMN risk_level INTEGER;
ALTER TABLE predicted_legs ADD COLUMN policy_version TEXT;
ALTER TABLE predicted_legs ADD COLUMN derived_from TEXT;
ALTER TABLE predicted_legs ADD COLUMN favorite_min REAL;
ALTER TABLE predicted_legs ADD COLUMN verify_min REAL;
ALTER TABLE analytics_leg_facts ADD COLUMN risk_level INTEGER;
ALTER TABLE analytics_leg_facts ADD COLUMN policy_version TEXT;
ALTER TABLE analytics_leg_facts ADD COLUMN derived_from TEXT;
ALTER TABLE analytics_leg_facts ADD COLUMN favorite_min REAL;
ALTER TABLE analytics_leg_facts ADD COLUMN verify_min REAL;
ALTER TABLE analytics_parlay_facts ADD COLUMN risk_level INTEGER;
ALTER TABLE analytics_parlay_facts ADD COLUMN policy_version TEXT;

DROP TABLE analytics_daily;
CREATE TABLE analytics_daily (
  day TEXT NOT NULL,
  sport_id TEXT NOT NULL,
  league TEXT NOT NULL DEFAULT '',
  market TEXT NOT NULL,
  action TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  prompt_version TEXT NOT NULL DEFAULT '',
  risk_level INTEGER NOT NULL DEFAULT -1,
  w INTEGER NOT NULL,
  l INTEGER NOT NULL,
  p INTEGER NOT NULL,
  v INTEGER NOT NULL,
  pending INTEGER NOT NULL,
  units REAL NOT NULL,
  sum_market_p REAL NOT NULL,
  sum_brier_model REAL NOT NULL,
  n_brier_model INTEGER NOT NULL,
  sum_brier_market REAL NOT NULL,
  sum_decimal REAL NOT NULL,
  PRIMARY KEY (day, sport_id, league, market, action, model, prompt_version, risk_level)
);

UPDATE runs SET
  policy_version = CASE
    WHEN gates_json IS NOT NULL AND json_valid(gates_json) AND json_extract(gates_json, '$.policyVersion') IS NOT NULL
      THEN json_extract(gates_json, '$.policyVersion')
    ELSE NULL END,
  risk_level = CASE
    WHEN gates_json IS NOT NULL AND json_valid(gates_json) AND json_extract(gates_json, '$.policyVersion') IS NOT NULL
      THEN json_extract(gates_json, '$.risk')
    WHEN gates_json IS NOT NULL AND json_valid(gates_json) AND json_extract(gates_json, '$.risk') IS NOT NULL
      AND json_extract(gates_json, '$.risk') != 50
      THEN json_extract(gates_json, '$.risk')
    ELSE NULL END;

UPDATE runs SET gates_json = json_set(gates_json, '$.risk', json('null'), '$.policyVersion', json('null'))
  WHERE gates_json IS NOT NULL AND json_valid(gates_json) AND risk_level IS NULL;

UPDATE predicted_legs SET
  risk_level = (SELECT risk_level FROM runs WHERE run_id = predicted_legs.run_id),
  policy_version = (SELECT policy_version FROM runs WHERE run_id = predicted_legs.run_id),
  derived_from = CASE WHEN decision_id LIKE '%:spread-flip' THEN 'spread-flip' ELSE derived_from END,
  favorite_min = CASE
    WHEN (SELECT gates_json FROM runs WHERE run_id = predicted_legs.run_id) IS NOT NULL
      AND json_valid((SELECT gates_json FROM runs WHERE run_id = predicted_legs.run_id))
      THEN json_extract((SELECT gates_json FROM runs WHERE run_id = predicted_legs.run_id), '$.favoriteMin')
    ELSE NULL END,
  verify_min = CASE
    WHEN (SELECT gates_json FROM runs WHERE run_id = predicted_legs.run_id) IS NOT NULL
      AND json_valid((SELECT gates_json FROM runs WHERE run_id = predicted_legs.run_id))
      THEN json_extract((SELECT gates_json FROM runs WHERE run_id = predicted_legs.run_id), '$.verifyMin')
    ELSE NULL END;

UPDATE analytics_leg_facts SET
  risk_level = (SELECT risk_level FROM runs WHERE run_id = analytics_leg_facts.run_id),
  policy_version = (SELECT policy_version FROM runs WHERE run_id = analytics_leg_facts.run_id),
  derived_from = (SELECT derived_from FROM predicted_legs WHERE leg_id = analytics_leg_facts.leg_id),
  favorite_min = (SELECT favorite_min FROM predicted_legs WHERE leg_id = analytics_leg_facts.leg_id),
  verify_min = (SELECT verify_min FROM predicted_legs WHERE leg_id = analytics_leg_facts.leg_id);

UPDATE analytics_parlay_facts SET
  risk_level = (SELECT risk_level FROM runs WHERE run_id = analytics_parlay_facts.run_id),
  policy_version = (SELECT policy_version FROM runs WHERE run_id = analytics_parlay_facts.run_id);

DELETE FROM analytics_meta WHERE key = 'revision';
`;

const DERIVED_FLIP_SCORECARD_SQL = `
DROP VIEW IF EXISTS v_graded_legs;
DROP VIEW IF EXISTS v_run_scorecard;

CREATE TABLE leg_outcomes_v6 (
  leg_id          TEXT PRIMARY KEY REFERENCES predicted_legs(leg_id) ON DELETE CASCADE,
  result          TEXT NOT NULL CHECK (result IN ('win','loss','push','void','pending')),
  actual_value    REAL,
  actual_text     TEXT,
  home_score      REAL, away_score REAL,
  espn_event_id   TEXT REFERENCES espn_events(espn_event_id),
  match_method    TEXT CHECK (match_method IN ('espn-id','name-alias','manual','kickoff-exact') OR match_method IS NULL),
  settled_at      TEXT,
  source          TEXT NOT NULL CHECK (source IN ('auto_api','manual')),
  auto_result     TEXT CHECK (auto_result IN ('win','loss','push','void','pending') OR auto_result IS NULL),
  override_note   TEXT,
  graded_by       TEXT,
  grader_version  TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  last_checked_at TEXT,
  fetch_attempts  INTEGER NOT NULL DEFAULT 0,
  CHECK (source = 'auto_api' OR override_note IS NOT NULL)
);

INSERT INTO leg_outcomes_v6 (
  leg_id, result, actual_value, actual_text, home_score, away_score, espn_event_id, match_method,
  settled_at, source, auto_result, override_note, graded_by, grader_version, updated_at,
  last_checked_at, fetch_attempts
)
SELECT
  leg_id, result, actual_value, actual_text, home_score, away_score, espn_event_id, match_method,
  settled_at, source, auto_result, override_note, graded_by, grader_version, updated_at,
  last_checked_at, fetch_attempts
FROM leg_outcomes;

DROP TABLE leg_outcomes;
ALTER TABLE leg_outcomes_v6 RENAME TO leg_outcomes;
CREATE INDEX outcomes_result ON leg_outcomes(result);

CREATE VIEW v_graded_legs AS
SELECT
  l.*,
  o.result AS outcome_result,
  o.actual_value,
  o.actual_text,
  o.home_score AS outcome_home_score,
  o.away_score AS outcome_away_score,
  CASE WHEN o.result = 'win' THEN 1 ELSE 0 END AS y,
  CASE
    WHEN o.result = 'win' AND l.american_price > 0 THEN l.american_price / 100.0
    WHEN o.result = 'win' AND l.american_price < 0 THEN 100.0 / ABS(l.american_price)
    WHEN o.result = 'loss' THEN -1.0
    ELSE 0.0
  END AS profit_units
FROM predicted_legs l
JOIN leg_outcomes o ON o.leg_id = l.leg_id
WHERE l.gradeable = 1 AND l.removed_at IS NULL AND o.result IN ('win', 'loss');

CREATE VIEW v_run_scorecard AS
SELECT
  r.run_id,
  r.saved_at,
  r.model,
  r.slate_day,
  r.grade_state,
  COUNT(l.leg_id) AS legs_total,
  COALESCE(SUM(CASE WHEN l.action = 'take' AND (l.derived_from IS NULL OR l.derived_from <> 'spread-flip')
    AND l.gradeable = 1 AND o.result IN ('win','loss','push','void') THEN 1 ELSE 0 END), 0) AS legs_graded,
  COALESCE(SUM(CASE WHEN l.action = 'take' AND (l.derived_from IS NULL OR l.derived_from <> 'spread-flip')
    AND l.gradeable = 1 AND o.result = 'win' THEN 1 ELSE 0 END), 0) AS wins,
  COALESCE(SUM(CASE WHEN l.action = 'take' AND (l.derived_from IS NULL OR l.derived_from <> 'spread-flip')
    AND l.gradeable = 1 AND o.result = 'loss' THEN 1 ELSE 0 END), 0) AS losses,
  COALESCE(SUM(CASE WHEN l.action = 'take' AND (l.derived_from IS NULL OR l.derived_from <> 'spread-flip')
    AND l.gradeable = 1 AND o.result = 'push' THEN 1 ELSE 0 END), 0) AS pushes,
  COALESCE(SUM(CASE WHEN l.action = 'take' AND (l.derived_from IS NULL OR l.derived_from <> 'spread-flip')
    AND l.gradeable = 1 AND o.result = 'void' THEN 1 ELSE 0 END), 0) AS voids,
  COALESCE(SUM(CASE WHEN l.action = 'take' AND (l.derived_from IS NULL OR l.derived_from <> 'spread-flip')
    AND l.gradeable = 1 AND l.leg_id IS NOT NULL AND (o.result = 'pending' OR o.leg_id IS NULL) THEN 1 ELSE 0 END), 0) AS pending,
  CASE
    WHEN SUM(CASE WHEN l.action = 'take' AND (l.derived_from IS NULL OR l.derived_from <> 'spread-flip')
      AND l.gradeable = 1 AND o.result IN ('win','loss') THEN 1 ELSE 0 END) > 0
    THEN 1.0 * SUM(CASE WHEN l.action = 'take' AND (l.derived_from IS NULL OR l.derived_from <> 'spread-flip')
      AND l.gradeable = 1 AND o.result = 'win' THEN 1 ELSE 0 END)
         / SUM(CASE WHEN l.action = 'take' AND (l.derived_from IS NULL OR l.derived_from <> 'spread-flip')
      AND l.gradeable = 1 AND o.result IN ('win','loss') THEN 1 ELSE 0 END)
    ELSE NULL
  END AS hit_rate,
  COALESCE(SUM(CASE
    WHEN l.action = 'take' AND (l.derived_from IS NULL OR l.derived_from <> 'spread-flip')
      AND o.result = 'win' AND l.american_price > 0 THEN l.american_price / 100.0
    WHEN l.action = 'take' AND (l.derived_from IS NULL OR l.derived_from <> 'spread-flip')
      AND o.result = 'win' AND l.american_price < 0 THEN 100.0 / ABS(l.american_price)
    WHEN l.action = 'take' AND (l.derived_from IS NULL OR l.derived_from <> 'spread-flip')
      AND o.result = 'loss' THEN -1.0
    ELSE 0.0
  END), 0) AS net_units,
  COALESCE(SUM(CASE WHEN l.gradeable = 1 AND l.derived_from = 'spread-flip' AND o.result = 'win' THEN 1 ELSE 0 END), 0) AS flip_wins,
  COALESCE(SUM(CASE WHEN l.gradeable = 1 AND l.derived_from = 'spread-flip' AND o.result = 'loss' THEN 1 ELSE 0 END), 0) AS flip_losses,
  COALESCE(SUM(CASE WHEN l.gradeable = 1 AND l.derived_from = 'spread-flip' AND o.result = 'push' THEN 1 ELSE 0 END), 0) AS flip_pushes,
  COALESCE(SUM(CASE WHEN l.gradeable = 1 AND l.derived_from = 'spread-flip' AND o.result = 'void' THEN 1 ELSE 0 END), 0) AS flip_voids,
  COALESCE(SUM(CASE WHEN l.gradeable = 1 AND l.derived_from = 'spread-flip' AND l.leg_id IS NOT NULL
    AND (o.result = 'pending' OR o.leg_id IS NULL) THEN 1 ELSE 0 END), 0) AS flip_pending,
  COALESCE(SUM(CASE
    WHEN l.gradeable = 1 AND l.derived_from = 'spread-flip' AND o.result = 'win' AND l.american_price > 0 THEN l.american_price / 100.0
    WHEN l.gradeable = 1 AND l.derived_from = 'spread-flip' AND o.result = 'win' AND l.american_price < 0 THEN 100.0 / ABS(l.american_price)
    WHEN l.gradeable = 1 AND l.derived_from = 'spread-flip' AND o.result = 'loss' THEN -1.0
    ELSE 0.0
  END), 0) AS flip_net_units,
  COALESCE(SUM(CASE WHEN l.action != 'take' AND l.gradeable = 1 AND o.result = 'win' THEN 1 ELSE 0 END), 0) AS shadow_wins,
  COALESCE(SUM(CASE WHEN l.action != 'take' AND l.gradeable = 1 AND o.result = 'loss' THEN 1 ELSE 0 END), 0) AS shadow_losses,
  (SELECT COALESCE(SUM(CASE WHEN po.result = 'win' THEN 1 ELSE 0 END), 0)
     FROM predicted_parlays p JOIN parlay_outcomes po ON po.parlay_id = p.parlay_id WHERE p.run_id = r.run_id) AS parlay_wins,
  (SELECT COALESCE(SUM(CASE WHEN po.result = 'loss' THEN 1 ELSE 0 END), 0)
     FROM predicted_parlays p JOIN parlay_outcomes po ON po.parlay_id = p.parlay_id WHERE p.run_id = r.run_id) AS parlay_losses,
  (SELECT COALESCE(SUM(CASE WHEN po.near_miss = 1 THEN 1 ELSE 0 END), 0)
     FROM predicted_parlays p JOIN parlay_outcomes po ON po.parlay_id = p.parlay_id WHERE p.run_id = r.run_id) AS near_misses
FROM runs r
LEFT JOIN predicted_legs l ON l.run_id = r.run_id AND l.removed_at IS NULL
LEFT JOIN leg_outcomes o ON o.leg_id = l.leg_id
GROUP BY r.run_id;
`;

const LEG_CLV_SQL = `
ALTER TABLE predicted_legs ADD COLUMN clv_pct REAL;
ALTER TABLE predicted_legs ADD COLUMN beat_close INTEGER;
ALTER TABLE analytics_leg_facts ADD COLUMN clv_pct REAL;
ALTER TABLE analytics_leg_facts ADD COLUMN beat_close INTEGER;
`;

const CONTEXT_BREAKDOWN_SQL = `
ALTER TABLE runs ADD COLUMN weather_on INTEGER;
ALTER TABLE predicted_legs ADD COLUMN context_on INTEGER;
ALTER TABLE predicted_legs ADD COLUMN back_to_back INTEGER;
ALTER TABLE analytics_leg_facts ADD COLUMN weather_on INTEGER;
ALTER TABLE analytics_leg_facts ADD COLUMN context_on INTEGER;
ALTER TABLE analytics_leg_facts ADD COLUMN back_to_back INTEGER;
`;

const MIGRATIONS: readonly Migration[] = [
  { id: 1, name: '1_review_core', sql: CORE_SQL },
  { id: 2, name: '2_review_views', sql: VIEWS_SQL },
  { id: 3, name: '3_analytics', sql: ANALYTICS_SQL },
  { id: 4, name: '4_scorecard_take_only', sql: SCORECARD_SQL },
  { id: 5, name: '5_run_risk', sql: RUN_RISK_SQL },
  { id: 6, name: '6_derived_flip_scorecard', sql: DERIVED_FLIP_SCORECARD_SQL },
  { id: 7, name: '7_leg_clv', sql: LEG_CLV_SQL },
  { id: 8, name: '8_context_breakdowns', sql: CONTEXT_BREAKDOWN_SQL },
];

/** Latest review schema. `user_version` matches this after `migrate`. */
export const REVIEW_USER_VERSION = 8;

export function migrate(db: ReviewDb, through?: number) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL
  )`);
  const applied = new Set(db.all<{ id: number }>('SELECT id FROM schema_migrations').map((row) => row.id));
  for (const migration of MIGRATIONS) {
    if (through != null && migration.id > through) break;
    if (applied.has(migration.id)) continue;
    withTx(db, () => {
      db.exec(migration.sql);
      db.run('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)', [
        migration.id,
        migration.name,
        stampIso(),
      ]);
    });
    db.exec(`PRAGMA user_version = ${migration.id}`);
  }
}

export function userVersion(db: ReviewDb) {
  const row = db.get<{ user_version: number }>('PRAGMA user_version');
  return Number(row?.user_version ?? 0);
}
