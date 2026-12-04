import assert from 'node:assert/strict';
import test from 'node:test';
import { pageRuns, type CatalogEntry } from '../server/catalog.js';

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
