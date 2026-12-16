// Phase 3 hygiene guard (docs/plans/agent-friendly-repo-plan.md): every
// PNG kept under docs/ must be referenced by a doc or source file, so
// screenshots do not accumulate as tracked dead weight again.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { test } from 'node:test';

const root = new URL('..', import.meta.url).pathname;
const SKIP = new Set([
  'node_modules',
  '.git',
  'build',
  'runs',
  'snapshots',
  'odds-cache',
  'espn-cache',
  'local-scratch',
  'test-results',
]);
const TEXT = /\.(md|ts|tsx|json|yml|yaml)$/;

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

test('every PNG under docs/ is referenced by a text file', () => {
  const pngs = walk(join(root, 'docs')).filter((f) => f.endsWith('.png'));
  const texts = walk(root)
    .filter((f) => TEXT.test(f))
    .map((f) => readFileSync(f, 'utf8'));
  const corpus = texts.join('\n');
  for (const png of pngs) {
    assert.ok(corpus.includes(basename(png)), `${png} is not referenced; prune it or reference it from a doc`);
  }
});
