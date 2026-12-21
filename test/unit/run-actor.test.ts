import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { resolveDataPaths } from '../../core/paths.js';
import { listCatalog } from '../../server/catalog.js';
import { runFake } from '../../server/fake-engine.js';
import { createSqliteUserStore } from '../../server/users/sqlite-store.js';
import { loadSavedSlate } from '../../shared/legacy.js';

const slate = {
  savedAt: '2026-12-01T12:00:00.000Z',
  title: 'Games',
  groups: [],
  sports: [{ label: 'Football', leagues: [] }],
};

test('a saved run keeps its owner and rejects a broken one', () => {
  const kept = loadSavedSlate({ ...slate, ranBy: { userId: 'user-1', displayName: 'Ada' } });
  assert.equal(kept.ok, true);
  if (kept.ok) assert.deepEqual(kept.slate.ranBy, { userId: 'user-1', displayName: 'Ada' });

  const nameless = loadSavedSlate({ ...slate, ranBy: { userId: 'user-2', displayName: null } });
  assert.equal(nameless.ok, true);

  const older = loadSavedSlate(slate);
  assert.equal(older.ok, true);
  if (older.ok) assert.equal(older.slate.ranBy, undefined);

  assert.equal(loadSavedSlate({ ...slate, ranBy: { userId: '', displayName: 'Ada' } }).ok, false);
  assert.equal(loadSavedSlate({ ...slate, ranBy: { displayName: 'Ada' } }).ok, false);
  assert.equal(loadSavedSlate({ ...slate, ranBy: 'Ada' }).ok, false);
});

test('the runs catalog names the stored owner', async () => {
  const root = await mkdtemp(join(tmpdir(), 'parlay-actor-'));
  const paths = resolveDataPaths(root);
  try {
    const { mkdir, writeFile } = await import('node:fs/promises');
    await mkdir(paths.snapshots, { recursive: true });
    await writeFile(
      join(paths.snapshots, '2026-12-01-jev.json'),
      JSON.stringify({
        schemaVersion: 1,
        savedAt: '2026-12-01T18:00:00.000Z',
        status: 'succeeded',
        model: 'jev',
        oddsSource: 'books',
        title: 'Games',
        groups: [],
        ranBy: { userId: 'user-ada', displayName: 'Ada' },
        sports: [
          {
            label: 'Football',
            leagues: [
              {
                label: 'NFL',
                games: { title: 'Games', groups: [] },
                props: { title: 'Props', groups: [] },
              },
            ],
          },
        ],
      }),
    );
    const entries = await listCatalog(paths);
    const named = entries.find((entry) => entry.summary.actorUserId === 'user-ada');
    assert.ok(named);
    assert.equal(named?.summary.actorName, 'Ada');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a stored profile picture is readable for the run chip', () => {
  const root = mkdtempSync(join(tmpdir(), 'parlay-actor-photo-'));
  const file = join(root, 'users.sqlite');
  const store = createSqliteUserStore(file);
  try {
    const user = store.provision({
      cognitoSub: 'sub-ada',
      email: 'ada@example.com',
      displayName: 'Ada',
      role: 'user',
      status: 'active',
      source: 'self_signup',
    });
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    assert.equal(store.setAvatar(user.userId, { type: 'image/png', bytes: png })?.hasAvatar, true);
    assert.equal(store.getAvatar(user.userId)?.type, 'image/png');
    assert.equal(store.getById('missing'), null);
    assert.equal(store.getAvatar('missing'), null);
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('a signed-in run writes the owner onto the slate', async () => {
  const root = await mkdtemp(join(tmpdir(), 'parlay-actor-run-'));
  const paths = resolveDataPaths(root);
  try {
    const outcome = await runFake(
      {
        mode: 'current',
        model: 'jev',
        source: 'books',
        scope: { type: 'all' },
        includeProps: false,
        fresh: false,
        risk: 50,
      },
      {
        paths,
        runId: `run_${'b'.repeat(32)}`,
        signal: new AbortController().signal,
        ranBy: { userId: 'user-ada', displayName: null },
      },
    );
    assert.equal(outcome.status, 'succeeded');
    const saved = JSON.parse(await readFile(join(paths.history, outcome.slate?.runId ?? '', 'slate.json'), 'utf8')) as {
      ranBy?: { userId: string; displayName: string | null };
    };
    assert.deepEqual(saved.ranBy, { userId: 'user-ada', displayName: null });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
