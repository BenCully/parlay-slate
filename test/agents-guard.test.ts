// Phase 2 instruction-architecture guard
// (docs/plans/agent-friendly-repo-plan.md): the root AGENTS.md stays short
// enough for every harness budget, no AGENTS.md line runs long, the
// root-to-leaf chain stays under 24 KiB, and the preserved paid-run
// sentence survives verbatim.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const root = new URL('..', import.meta.url).pathname;
const PRESERVED =
  'Do not start a paid run to check the look. Browse a saved run that has boards. The home slate can open on an empty NFL tab.';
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

function lineCount(text: string): number {
  if (!text) return 0;
  const lines = text.split('\n').length;
  return text.endsWith('\n') ? lines - 1 : lines;
}

function agentsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name) || entry.name.startsWith('.')) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) agentsFiles(path, out);
    else if (entry.name === 'AGENTS.md') out.push(path);
  }
  return out;
}

test('root AGENTS.md fits the size budget and keeps the preserved sentence', () => {
  const path = join(root, 'AGENTS.md');
  const text = readFileSync(path, 'utf8');
  const bytes = statSync(path).size;
  assert.ok(lineCount(text) <= 150, `root AGENTS.md has ${lineCount(text)} lines (max 150)`);
  assert.ok(bytes <= 16 * 1024, `root AGENTS.md is ${bytes} bytes (max 16384)`);
  assert.ok(text.includes(PRESERVED), 'preserved paid-run sentence is missing or altered in root AGENTS.md');
  // Load-bearing risk rules that must not be lost in a future slimming pass.
  for (const needle of [
    '| 100 | 0.50 | 0.50 | 12 | 0.70 | 2-4 | 20 | 3 |',
    '2 legs only below 20',
    'fixed 0.80 take bar',
    'to force a ticket or make a check pass',
    'defaults to 50 and `PARLAY_RISK_MAX` to',
  ]) {
    assert.ok(text.includes(needle), `root AGENTS.md is missing: ${needle}`);
  }
});

test('every AGENTS.md keeps lines short and the root-to-leaf chain under 24 KiB', () => {
  const rootPath = join(root, 'AGENTS.md');
  const rootBytes = statSync(rootPath).size;
  const files = agentsFiles(root).sort();
  assert.ok(files.length >= 2, 'expected root plus nested AGENTS.md files');
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    const rel = file.slice(root.length);
    for (const [index, line] of text.split('\n').entries()) {
      assert.ok(line.length <= 400, `${rel}:${index + 1} is ${line.length} chars (max 400)`);
    }
    if (file !== rootPath) {
      assert.ok(lineCount(text) <= 80, `${rel} has ${lineCount(text)} lines (max 80 for nested files)`);
      const chain = rootBytes + statSync(file).size;
      assert.ok(chain <= 24 * 1024, `${rel} chain is ${chain} bytes (max 24576)`);
    }
  }
});
