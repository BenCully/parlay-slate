import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { resolveDataPaths } from '../core/paths.js';
import { ingestBestEffort } from '../core/run.js';
import { closeReviewHandle, openReviewDb, reviewDatabaseFile } from '../review/db.js';
import { migrate, REVIEW_USER_VERSION, userVersion } from '../review/migrations.js';

test('migrations apply on an empty database and do nothing the second time', () => {
  const previous = process.env.PARLAY_REVIEW_DB;
  process.env.PARLAY_REVIEW_DB = ':memory:';
  const db = openReviewDb(resolveDataPaths());
  assert.ok(db);
  migrate(db);
  assert.equal(userVersion(db), REVIEW_USER_VERSION);
  assert.equal(REVIEW_USER_VERSION, 8);
  const first = db.all<{ id: number }>('SELECT id FROM schema_migrations ORDER BY id');
  migrate(db);
  const second = db.all<{ id: number }>('SELECT id FROM schema_migrations ORDER BY id');
  assert.deepEqual(
    second.map((row) => row.id),
    first.map((row) => row.id),
  );
  assert.deepEqual(
    first.map((row) => row.id),
    [1, 2, 3, 4, 5, 6, 7, 8],
  );
  const tables = db.all<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'analytics%' ORDER BY name",
  );
  assert.deepEqual(
    tables.map((row) => row.name),
    ['analytics_daily', 'analytics_leg_facts', 'analytics_meta', 'analytics_parlay_facts'],
  );
  const runCols = db.all<{ name: string }>('PRAGMA table_info(runs)').map((row) => row.name);
  assert.ok(runCols.includes('risk_level'));
  assert.ok(runCols.includes('policy_version'));
  assert.ok(runCols.includes('weather_on'));
  const legCols = db.all<{ name: string }>('PRAGMA table_info(predicted_legs)').map((row) => row.name);
  assert.ok(legCols.includes('derived_from'));
  assert.ok(legCols.includes('verify_min'));
  assert.ok(legCols.includes('clv_pct'));
  assert.ok(legCols.includes('beat_close'));
  assert.ok(legCols.includes('context_on'));
  assert.ok(legCols.includes('back_to_back'));
  const factCols = db.all<{ name: string }>('PRAGMA table_info(analytics_leg_facts)').map((row) => row.name);
  assert.ok(factCols.includes('risk_level'));
  assert.ok(factCols.includes('derived_from'));
  assert.ok(factCols.includes('weather_on'));
  assert.ok(factCols.includes('context_on'));
  assert.ok(factCols.includes('back_to_back'));
  const tags = db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE name = 'diagnostic_tag_legs'");
  assert.equal(tags.length, 1);
  const card = db.get<{ sql: string }>("SELECT sql FROM sqlite_master WHERE name = 'v_run_scorecard'");
  assert.match(card?.sql ?? '', /shadow_wins/);
  assert.match(card?.sql ?? '', /action = 'take'/);
  assert.match(card?.sql ?? '', /flip_wins/);
  assert.match(card?.sql ?? '', /derived_from = 'spread-flip'/);
  const views = db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'view' ORDER BY name");
  assert.deepEqual(
    views.map((row) => row.name),
    ['v_graded_legs', 'v_run_scorecard'],
  );
  closeReviewHandle(db);
  if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
  else process.env.PARLAY_REVIEW_DB = previous;
});

test('migration 8 keeps rows written at user_version 7 and leaves the new columns null', () => {
  const previous = process.env.PARLAY_REVIEW_DB;
  process.env.PARLAY_REVIEW_DB = ':memory:';
  const db = openReviewDb(resolveDataPaths());
  assert.ok(db);
  migrate(db, 7);
  assert.equal(userVersion(db), 7);
  const runId = 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const legId = 'leg_aaaaaaaaaaaaaaaaaaaaaaaa';
  db.run(
    `INSERT INTO runs (
      run_id, source_path, source_kind, content_hash, provenance, status, saved_at,
      config_fingerprint, sports_json, imported_at, updated_at
    ) VALUES (?, 'history/x', 'history', 'h', 'structured', 'succeeded', '2026-06-02T00:00:00Z',
      'fp', '[]', '2026-06-02T00:00:00Z', '2026-06-02T00:00:00Z')`,
    [runId],
  );
  db.run(
    `INSERT INTO predicted_legs (
      leg_id, run_id, decision_id, board_kind, sport, event_id, kickoff, matchup, team, opponent,
      market, selection, action, confidence_tier, slip, rationale, eligibility
    ) VALUES (?, ?, 'd', 'games', 'Football', 'e', '2026-06-01T18:00:00Z', 'm', 'Chiefs', 'Raiders',
      'moneyline', 'Chiefs', 'take', 'ge90', 'Take', '', '')`,
    [legId, runId],
  );
  db.run(
    `INSERT INTO analytics_leg_facts (
      leg_id, run_id, sport_id, sport, market, action, result, market_prob_kind,
      confidence_tier, odds_bucket, kickoff, kickoff_day
    ) VALUES (?, ?, 'football', 'Football', 'moneyline', 'take', 'win', 'fair', 'ge90', 'fav',
      '2026-06-01T18:00:00Z', '2026-06-01')`,
    [legId, runId],
  );
  migrate(db);
  assert.equal(userVersion(db), 8);
  const run = db.get<{ team_source: string; weather_on: number | null }>(
    `SELECT 'Chiefs' AS team_source, weather_on FROM runs WHERE run_id = ?`,
    [runId],
  );
  assert.equal(run?.weather_on, null);
  const leg = db.get<{ team: string; context_on: number | null; back_to_back: number | null }>(
    'SELECT team, context_on, back_to_back FROM predicted_legs WHERE leg_id = ?',
    [legId],
  );
  assert.equal(leg?.team, 'Chiefs');
  assert.equal(leg?.context_on, null);
  assert.equal(leg?.back_to_back, null);
  const fact = db.get<{
    sport: string;
    weather_on: number | null;
    context_on: number | null;
    back_to_back: number | null;
  }>('SELECT sport, weather_on, context_on, back_to_back FROM analytics_leg_facts WHERE leg_id = ?', [legId]);
  assert.equal(fact?.sport, 'Football');
  assert.equal(fact?.weather_on, null);
  assert.equal(fact?.context_on, null);
  assert.equal(fact?.back_to_back, null);
  closeReviewHandle(db);
  if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
  else process.env.PARLAY_REVIEW_DB = previous;
});

test('PARLAY_REVIEW_DB overrides the file, allows :memory:, and 0 disables it', async () => {
  const previous = process.env.PARLAY_REVIEW_DB;
  const root = await mkdtemp(join(tmpdir(), 'parlay-review-paths-'));
  delete process.env.PARLAY_REVIEW_DB;
  const paths = resolveDataPaths(root);
  assert.equal(paths.review, join(root, 'runs', 'review'));
  assert.equal(paths.reviewDb, join(root, 'runs', 'review', 'parlay-review.sqlite'));
  assert.equal(paths.reviewBackups, join(root, 'runs', 'review', 'backups'));
  process.env.PARLAY_REVIEW_DB = ':memory:';
  assert.equal(resolveDataPaths(root).reviewDb, ':memory:');
  const db = openReviewDb(resolveDataPaths(root));
  assert.ok(db);
  closeReviewHandle(db);
  process.env.PARLAY_REVIEW_DB = '0';
  assert.equal(reviewDatabaseFile(resolveDataPaths(root)), null);
  assert.equal(openReviewDb(resolveDataPaths(root)), null);
  if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
  else process.env.PARLAY_REVIEW_DB = previous;
});

test('foreign keys are enforced', () => {
  const previous = process.env.PARLAY_REVIEW_DB;
  process.env.PARLAY_REVIEW_DB = ':memory:';
  const db = openReviewDb(resolveDataPaths());
  assert.ok(db);
  migrate(db);
  assert.throws(() =>
    db.run(
      `INSERT INTO predicted_legs (
      leg_id, run_id, decision_id, board_kind, sport, event_id, kickoff, matchup, team, opponent,
      market, selection, action, confidence_tier, slip, rationale, eligibility
    ) VALUES (?, ?, 'd', 'games', 'Football', 'e', '2026-01-01T00:00:00Z', 'm', 'Chiefs', 'Raiders',
      'moneyline', 'Chiefs', 'take', 'ge90', 'Take', '', '')`,
      ['leg_aaaaaaaaaaaaaaaaaaaaaaaa', 'run_does_not_exist'],
    ),
  );
  closeReviewHandle(db);
  if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
  else process.env.PARLAY_REVIEW_DB = previous;
});

test('an ingest failure does not throw out of executeSlate', async () => {
  const previous = process.env.PARLAY_REVIEW_DB;
  const root = await mkdtemp(join(tmpdir(), 'parlay-review-ingest-'));
  process.env.PARLAY_REVIEW_DB = join(root, 'not-a-database');
  await import('node:fs/promises').then((fs) => fs.mkdir(process.env.PARLAY_REVIEW_DB!));
  const paths = resolveDataPaths(root);
  await assert.doesNotReject(() => ingestBestEffort(paths));
  if (previous === undefined) delete process.env.PARLAY_REVIEW_DB;
  else process.env.PARLAY_REVIEW_DB = previous;
});

test('only review/db.ts and server/users/sqlite-store.ts import node:sqlite', async () => {
  const roots = ['review', 'server', 'scripts', 'core', 'shared', 'web', 'ui', 'slate', 'sports'];
  const hits: string[] = [];
  for (const root of roots) {
    await walk(join(process.cwd(), root), hits);
  }
  const expected = [join(process.cwd(), 'review', 'db.ts'), join(process.cwd(), 'server', 'users', 'sqlite-store.ts')];
  assert.deepEqual(hits.sort(), expected.sort());
});

async function walk(dir: string, hits: string[]) {
  let names: string[] = [];
  try {
    names = await readdir(dir, { withFileTypes: true }).then((rows) => rows.map((row) => row.name));
  } catch {
    return;
  }
  for (const name of names) {
    if (name === 'node_modules' || name === 'build') continue;
    const path = join(dir, name);
    const info = await readdir(path).then(
      () => 'dir' as const,
      () => 'file' as const,
    );
    if (info === 'dir' && !name.endsWith('.ts')) {
      await walk(path, hits);
      continue;
    }
    if (!name.endsWith('.ts') && !name.endsWith('.tsx')) continue;
    const text = await readFile(path, 'utf8');
    if (text.includes('node:sqlite')) hits.push(path);
  }
}
