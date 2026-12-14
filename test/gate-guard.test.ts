import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import test from 'node:test';
import { LEGACY_POLICY } from '../shared/risk.js';
import { judgementFrom } from '../intelligence/judge.js';

const root = new URL('..', import.meta.url).pathname;

async function filesUnder(dir: string): Promise<string[]> {
  const out: string[] = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await filesUnder(path));
    else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.includes('.test.')) out.push(path);
  }
  return out;
}

test('G8 AGENTS.md states the risk rule and drops the old gate sentences', async () => {
  const text = await readFile(join(root, 'AGENTS.md'), 'utf8');
  assert.match(text, /^## Risk level$/m);
  assert.equal(text.includes('Do not lower either gate.'), false);
  assert.equal(text.includes('Do not lower a gate to force a ticket.'), false);
});

test('G4 risk environment variables are read only by core/risk-env.ts', async () => {
  const jobs = await readFile(join(root, 'server/jobs.ts'), 'utf8');
  const worker = jobs.slice(jobs.indexOf('WORKER_ENV'), jobs.indexOf('WORKER_ENV') + 1200);
  assert.equal(worker.includes('PARLAY_RISK_DEFAULT'), false);
  assert.equal(worker.includes('PARLAY_RISK_MAX'), false);
  const reader = await readFile(join(root, 'core/risk-env.ts'), 'utf8');
  assert.match(reader, /PARLAY_RISK_DEFAULT/);
  assert.match(reader, /PARLAY_RISK_MAX/);
  const dirs = ['slate', 'props', 'decisions', 'core', 'scripts', 'server', 'ui', 'web/src', 'shared'];
  for (const dir of dirs) {
    for (const file of await filesUnder(join(root, dir))) {
      if (file.endsWith('/risk-env.ts')) continue;
      const text = await readFile(file, 'utf8');
      assert.equal(text.includes('PARLAY_RISK_DEFAULT') || text.includes('PARLAY_RISK_MAX'), false, relative(root, file));
    }
  }
});

test('G3 gate constants are not hard-coded outside shared/risk.ts', async () => {
  const allow = (await readFile(join(root, 'test/fixtures/gate-literals.allow'), 'utf8'))
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
  const dirs = ['slate', 'props', 'decisions', 'core', 'scripts', 'server', 'ui', 'web/src'];
  const pattern = /minConfidence:\s*0\.8\b|const (MIN_IMPLIED|VERIFY_MIN|RERANK_MIN|RERANK_TOP_K)\b/;
  const hits: string[] = [];
  for (const dir of dirs) {
    for (const file of await filesUnder(join(root, dir))) {
      const lines = (await readFile(file, 'utf8')).split('\n');
      lines.forEach((line, index) => {
        if (!pattern.test(line)) return;
        const rel = relative(root, file);
        const allowed = allow.some((row) => row.startsWith(`${rel}:`) && line.includes(row.slice(rel.length + 1).trim()));
        if (!allowed) hits.push(`${rel}:${index + 1}: ${line.trim()}`);
      });
    }
  }
  assert.deepEqual(hits, []);
});

test('G7 intelligence stays on the legacy 0.80 take bar', () => {
  assert.equal(LEGACY_POLICY.verifyMin, 0.8);
  const take = judgementFrom({
    answers: {
      verdict: { type: 'choice', choice: 'supported', probabilities: { supported: 0.8, contradicted: 0.1, unsupported: 0.1 } },
    },
  } as never);
  const lean = judgementFrom({
    answers: {
      verdict: { type: 'choice', choice: 'supported', probabilities: { supported: 0.799, contradicted: 0.101, unsupported: 0.1 } },
    },
  } as never);
  assert.equal(take.grade, 'take');
  assert.equal(lean.grade, 'lean');
});

// G5 lands with the slate risk block. G6 lands with the CLI and the TUI.
test('G5 recorded gates match the policy', { todo: true }, () => {});
test('G6 the server never writes the risk level', { todo: true }, () => {});
