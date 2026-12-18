import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveDataPaths } from '../core/paths.js';
import { closeReviewHandle, openReviewDb } from '../review/db.js';
import { migrate } from '../review/migrations.js';
import { breakdownBy, explainSport, headline, sparklines, trend } from '../review/repo/analytics.js';

const SPORTS = ['football', 'soccer', 'hockey', 'basketball', 'baseball', 'f1'] as const;
const LABELS = ['Football', 'Soccer', 'Hockey', 'Basketball', 'Baseball', 'Formula 1'];

test('analytics queries stay inside the seeded budget', () => {
  const previous = process.env.PARLAY_REVIEW_DB;
  process.env.PARLAY_REVIEW_DB = ':memory:';
  const db = openReviewDb(resolveDataPaths());
  assert.ok(db);
  try {
    migrate(db);
    db.exec('BEGIN');
    for (let runIndex = 0; runIndex < 500; runIndex += 1) {
      const runId = `run_${runIndex.toString(16).padStart(32, '0')}`;
      db.run(
        `INSERT INTO runs (
          run_id, source_path, source_kind, content_hash, provenance, status, saved_at, slate_day,
          model, config_fingerprint, sports_json, imported_at, updated_at
        ) VALUES (?, 'h', 'history', ?, 'structured', 'succeeded', '2026-06-01T00:00:00Z', '2026-06-01', 'jev', 'fp', '[]', '2026-06-01T00:00:00Z', '2026-06-01T00:00:00Z')`,
        [runId, runId],
      );
      for (let legIndex = 0; legIndex < 100; legIndex += 1) {
        const n = runIndex * 100 + legIndex;
        const legId = `leg_${n.toString(16).padStart(24, '0')}`;
        const sport = n % 6;
        const sportName = SPORTS[sport] ?? 'football';
        const sportLabel = LABELS[sport] ?? sportName;
        const day = `2026-${String((n % 9) + 1).padStart(2, '0')}-${String((n % 27) + 1).padStart(2, '0')}`;
        db.run(
          `INSERT INTO predicted_legs (
            leg_id, run_id, decision_id, board_kind, sport, event_id, kickoff, matchup, team, opponent,
            market, selection, action, confidence_tier, slip, rationale, eligibility, gradeable
          ) VALUES (?, ?, ?, 'games', ?, 'e', ?, 'm', 'Home', 'Away', 'moneyline', 'Home', 'take', 'ge90', 'Take', '', '', 1)`,
          [legId, runId, legId, sportLabel, `${day}T18:00:00Z`],
        );
        db.run(
          `INSERT INTO analytics_leg_facts (
            leg_id, run_id, sport_id, sport, league, market, action, result, y, profit_units,
            implied_prob, market_prob, market_prob_kind, model_prob, confidence, confidence_tier, odds_bucket,
            model, kickoff, kickoff_day
          ) VALUES (?, ?, ?, ?, 'NFL', 'moneyline', 'take', ?, ?, ?, 0.62, 0.6, 'fair', 0.7, 0.9, 'ge90', 'fav', 'jev', ?, ?)`,
          [
            legId,
            runId,
            sportName,
            sportLabel,
            n % 2 ? 'win' : 'loss',
            n % 2 ? 1 : 0,
            n % 2 ? 0.5 : -1,
            `${day}T18:00:00Z`,
            day,
          ],
        );
      }
    }
    db.exec('COMMIT');
    const filter = {
      from: '2026-01-01',
      to: '2026-12-31',
      model: null as string | null,
      prompt: null as string | null,
      markets: ['moneyline'],
      actions: ['take'],
      league: null as string | null,
      minSample: 15,
      sportId: 'football' as const,
    };
    headline(db, filter);
    const q1 = time(() => headline(db, filter));
    const q3 = time(() => breakdownBy(db, filter, 'market'));
    const q4 = time(() => trend(db, filter, 'football'));
    const q5 = time(() => sparklines(db, filter));
    assert.ok(q1 <= 100, `Q1 ${q1}ms`);
    assert.ok(q3 <= 100, `Q3 ${q3}ms`);
    assert.ok(q4 <= 160, `Q4 ${q4}ms`);
    assert.ok(q5 <= 40, `Q5 ${q5}ms`);
    const plan = explainSport(db, filter, 'football')
      .map((row) => row.detail)
      .join('\n');
    assert.match(plan, /alf_sport_day|alf_slice/);
    assert.doesNotMatch(plan, /SCAN analytics_leg_facts(?! USING INDEX)/);
  } finally {
    closeReviewHandle(db!);
    if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
    else process.env.PARLAY_REVIEW_DB = previous;
  }
});

function time(fn: () => unknown) {
  const start = performance.now();
  fn();
  return performance.now() - start;
}
