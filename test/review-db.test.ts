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
  assert.equal(REVIEW_USER_VERSION, 7);
  const first = db.all<{ id: number }>('SELECT id FROM schema_migrations ORDER BY id');
  migrate(db);
  const second = db.all<{ id: number }>('SELECT id FROM schema_migrations ORDER BY id');
  assert.deepEqual(
    second.map((row) => row.id),
    first.map((row) => row.id),
  );
  assert.deepEqual(
    first.map((row) => row.id),
    [1, 2, 3, 4, 5, 6, 7],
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
  const legCols = db.all<{ name: string }>('PRAGMA table_info(predicted_legs)').map((row) => row.name);
  assert.ok(legCols.includes('derived_from'));
  assert.ok(legCols.includes('verify_min'));
  assert.ok(legCols.includes('clv_pct'));
  assert.ok(legCols.includes('beat_close'));
  const factCols = db.all<{ name: string }>('PRAGMA table_info(analytics_leg_facts)').map((row) => row.name);
  assert.ok(factCols.includes('risk_level'));
  assert.ok(factCols.includes('derived_from'));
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
