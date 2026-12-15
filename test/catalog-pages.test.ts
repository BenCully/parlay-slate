import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { resolveDataPaths } from '../core/paths.js';
import { listCatalog, pageRuns, type CatalogEntry } from '../server/catalog.js';

const entry = (id: string): CatalogEntry => ({
  id,
  relativePath: `runs/${id}.json`,
  savedAt: null,
  invalid: false,
  summary: { id } as unknown as CatalogEntry['summary'],
});

test('paging starts the next page after the cursor instead of past it', () => {
  const entries = ['run_aaaa0001', 'run_aaaa0002', 'run_aaaa0003', 'run_aaaa0004', 'run_aaaa0005'].map(entry);
  const first = pageRuns(entries, null, 2);
  assert.deepEqual(first.runs?.map((run) => run.id), ['run_aaaa0001', 'run_aaaa0002']);
  assert.equal(first.nextCursor, 'run_aaaa0002');
  const second = pageRuns(entries, 'run_aaaa0002', 2);
  assert.deepEqual(second.runs?.map((run) => run.id), ['run_aaaa0003', 'run_aaaa0004']);
  assert.equal(second.nextCursor, 'run_aaaa0004');
  const third = pageRuns(entries, 'run_aaaa0004', 2);
  assert.deepEqual(third.runs?.map((run) => run.id), ['run_aaaa0005']);
  assert.equal(third.nextCursor, null);
  const past = pageRuns(entries, 'run_aaaa0005', 2);
  assert.deepEqual(past.runs, []);
  assert.equal(past.nextCursor, null);
});

// Minimal valid save, same shape as test/api/http.test.ts. No oddsAt, so the
// summary's quoteAge stays null and repeat listings compare equal.
function slateJson(savedAt: string, extra: Record<string, unknown> = {}) {
  return JSON.stringify({
    savedAt,
    model: 'jev',
    oddsSource: 'books',
    title: 'NFL',
    groups: [[['Chiefs', '-150', '60.0%', 'Pass', 'Take Chiefs -150', 'stored']]],
    ...extra,
  });
}

async function catalogRoot(files: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), 'parlay-catalog-'));
  for (const [relativePath, content] of Object.entries(files)) {
    await mkdir(join(root, relativePath, '..'), { recursive: true });
    await writeFile(join(root, relativePath), content);
  }
  return root;
}

test('listCatalog repeats equal summaries in savedAt order', async () => {
  const root = await catalogRoot({
    'runs/last-run.json': slateJson('2026-11-15T18:00:00.000Z'),
    'snapshots/late.json': slateJson('2026-11-15T19:00:00.000Z'),
    'snapshots/early.json': slateJson('2026-11-15T17:00:00.000Z'),
  });
  try {
    const paths = resolveDataPaths(root);
    const first = await listCatalog(paths);
    assert.deepEqual(first.map((entry) => entry.savedAt), [
      '2026-11-15T19:00:00.000Z',
      '2026-11-15T18:00:00.000Z',
      '2026-11-15T17:00:00.000Z',
    ]);
    const second = await listCatalog(paths);
    assert.deepEqual(second, first);
    // Same object, not a re-parsed copy: the stat hit reused the entry.
    assert.equal(second[0], first[0]);
    assert.equal(second[0]?.summary.modelLabel, 'Jev');
    assert.equal(second[0]?.summary.sourceLabel, 'All books');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('listCatalog picks up a rewritten file and drops a deleted one', async () => {
  const root = await catalogRoot({
    'runs/last-run.json': slateJson('2026-11-15T18:00:00.000Z'),
    'snapshots/gone.json': slateJson('2026-11-15T19:00:00.000Z'),
  });
  try {
    const paths = resolveDataPaths(root);
    const first = await listCatalog(paths);
    assert.equal(first.length, 2);

    // Different size (and stat), so the cached summary must not be reused.
    await writeFile(join(root, 'runs', 'last-run.json'), slateJson('2026-11-15T20:00:00.000Z', { padding: 'xxxx' }));
    await rm(join(root, 'snapshots', 'gone.json'));

    const second = await listCatalog(paths);
    assert.equal(second.length, 1);
    assert.equal(second[0]?.savedAt, '2026-11-15T20:00:00.000Z');
    assert.equal(second[0]?.relativePath, 'runs/last-run.json');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('listCatalog flags an invalid file on every call until it is fixed', async () => {
  const root = await catalogRoot({
    'snapshots/bad.json': '{not json',
  });
  try {
    const paths = resolveDataPaths(root);
    const first = await listCatalog(paths);
    assert.equal(first.length, 1);
    assert.equal(first[0]?.invalid, true);
    assert.equal(first[0]?.summary.invalid, true);
    assert.equal(first[0]?.summary.warnings, 1);
    assert.equal(first[0]?.summary.status, 'failed');

    const second = await listCatalog(paths);
    assert.deepEqual(second, first);

    await writeFile(join(root, 'snapshots', 'bad.json'), slateJson('2026-11-15T21:00:00.000Z', { padding: 'xxxx' }));
    const fixed = await listCatalog(paths);
    assert.equal(fixed.length, 1);
    assert.equal(fixed[0]?.invalid, false);
    assert.equal(fixed[0]?.savedAt, '2026-11-15T21:00:00.000Z');
    assert.equal(fixed[0]?.summary.warnings, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('listCatalog recomputes quoteAge on a cache hit instead of freezing it', async () => {
  const root = await catalogRoot({
    'runs/last-run.json': slateJson('2026-11-15T18:00:00.000Z', { oddsAt: '2026-11-15T18:00:00.000Z' }),
  });
  const realNow = Date.now;
  try {
    const paths = resolveDataPaths(root);
    Date.now = () => Date.parse('2026-11-15T18:10:00.000Z');
    const first = await listCatalog(paths);
    assert.equal(first[0]?.summary.quoteAge, '10 min old');
    // Same stat, so the entry is reused — but its age is relative to now.
    Date.now = () => Date.parse('2026-11-15T21:00:00.000Z');
    const second = await listCatalog(paths);
    assert.equal(second[0], first[0]);
    assert.equal(second[0]?.summary.quoteAge, '3 hr old');
  } finally {
    Date.now = realNow;
    await rm(root, { recursive: true, force: true });
  }
});

test('listCatalog does not leak cached summaries across roots', async () => {
  const first = await catalogRoot({ 'runs/last-run.json': slateJson('2026-11-15T18:00:00.000Z') });
  const second = await catalogRoot({ 'runs/last-run.json': slateJson('2026-11-15T19:00:00.000Z') });
  try {
    const firstList = await listCatalog(resolveDataPaths(first));
    const secondList = await listCatalog(resolveDataPaths(second));
    assert.equal(secondList[0]?.savedAt, '2026-11-15T19:00:00.000Z');
    assert.notEqual(secondList[0]?.id, firstList[0]?.id);
    assert.deepEqual(await listCatalog(resolveDataPaths(first)), firstList);
  } finally {
    await rm(first, { recursive: true, force: true });
    await rm(second, { recursive: true, force: true });
  }
});
