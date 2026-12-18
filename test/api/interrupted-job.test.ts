import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../../server/app.js';

const SECRET = 'synthetic-typesafe-key-do-not-leak';
const RUN_ID = `run_${'a'.repeat(32)}`;

test('a stale running job is interrupted and the history slate stops saying running', async () => {
  const root = await mkdtemp(join(tmpdir(), 'parlay-jobs-'));
  await mkdir(join(root, 'runs', 'web', 'jobs'), { recursive: true });
  await mkdir(join(root, 'runs', 'history', RUN_ID), { recursive: true });
  const previous = process.env.TYPESAFE_API_KEY;
  const previousRoot = process.env.PARLAY_DATA_ROOT;
  const previousOdds = process.env.ODDS_CACHE_DIR;
  const previousEspn = process.env.ESPN_CACHE_DIR;
  process.env.TYPESAFE_API_KEY = SECRET;
  process.env.PARLAY_DATA_ROOT = root;
  delete process.env.ODDS_CACHE_DIR;
  delete process.env.ESPN_CACHE_DIR;
  const job = {
    id: RUN_ID,
    status: 'running',
    request: {
      day: '2026-12-01',
      model: 'jev',
      source: 'books',
      includeProps: true,
      fresh: false,
      scope: 'all',
    },
    createdAt: '2026-12-01T15:00:00Z',
    startedAt: '2026-12-01T15:00:00Z',
    finishedAt: null,
    // A process id that is not alive, like a server that was stopped.
    pid: 999_999_999,
    ownerStart: null,
    warnings: [],
    revision: 2,
    sequence: 4,
    message: null,
    usageKnown: false,
    inputTokens: null,
    outputTokens: null,
  };
  await writeFile(join(root, 'runs', 'web', 'jobs', `${RUN_ID}.json`), JSON.stringify(job));
  const slate = {
    runId: RUN_ID,
    revision: 2,
    savedAt: '2026-12-01T15:05:00Z',
    status: 'running',
    model: 'jev',
    modelLabel: 'Jev',
    oddsSource: 'books',
    oddsSourceLabel: 'All books',
    oddsDay: '2026-12-01',
    oddsAt: '2026-12-01T15:00:00Z',
    provenance: 'structured',
    sports: [],
    counts: { favorites: 0, take: 0, lean: 0, pass: 0, noCall: 0, tickets: 0, legacy: false },
    warnings: [],
  };
  await writeFile(join(root, 'runs', 'history', RUN_ID, 'slate.json'), JSON.stringify(slate));
  await writeFile(
    join(root, 'runs', 'history', RUN_ID, 'manifest.json'),
    JSON.stringify({ runId: RUN_ID, status: 'running', startedAt: '2026-12-01T15:00:00Z' }),
  );
  try {
    const app = await createApp({ dataRoot: root, engine: 'fake', heartbeatMs: 1000 });
    const stored = JSON.parse(await readFile(join(root, 'runs', 'web', 'jobs', `${RUN_ID}.json`), 'utf8')) as {
      status: string;
    };
    assert.equal(stored.status, 'interrupted');
    const saved = JSON.parse(await readFile(join(root, 'runs', 'history', RUN_ID, 'slate.json'), 'utf8')) as {
      status: string;
    };
    assert.equal(saved.status, 'interrupted');
    const manifest = JSON.parse(await readFile(join(root, 'runs', 'history', RUN_ID, 'manifest.json'), 'utf8')) as {
      status: string;
    };
    assert.equal(manifest.status, 'interrupted');
    // The terminal event is appended asynchronously beside the shutdown path.
    await new Promise((resolve) => setTimeout(resolve, 100));
    const events = JSON.parse(await readFile(join(root, 'runs', 'web', 'events', `${RUN_ID}.json`), 'utf8')) as {
      terminal: boolean;
      stage: string;
    }[];
    assert.equal(events.at(-1)?.terminal, true);
    await app.close();
  } finally {
    if (previous == null) delete process.env.TYPESAFE_API_KEY;
    else process.env.TYPESAFE_API_KEY = previous;
    if (previousRoot == null) delete process.env.PARLAY_DATA_ROOT;
    else process.env.PARLAY_DATA_ROOT = previousRoot;
    if (previousOdds == null) delete process.env.ODDS_CACHE_DIR;
    else process.env.ODDS_CACHE_DIR = previousOdds;
    if (previousEspn == null) delete process.env.ESPN_CACHE_DIR;
    else process.env.ESPN_CACHE_DIR = previousEspn;
    await rm(root, { recursive: true, force: true });
  }
});
