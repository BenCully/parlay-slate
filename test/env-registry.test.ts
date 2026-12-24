// Phase 3 env single-source guard (docs/plans/agent-friendly-repo-plan.md):
// all process.env reads go through core/env.ts (core/risk-env.ts keeps the
// PARLAY_RISK_* vars), and the example files document every registered
// name in the env/settings/runtime groups.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ENV_REGISTRY, type EnvDefinition } from '../core/env.js';

const root = new URL('..', import.meta.url).pathname;
const DIRS = [
  'core',
  'decisions',
  'espn',
  'intelligence',
  'odds',
  'props',
  'review',
  'scripts',
  'server',
  'shared',
  'slate',
  'sports',
  'ui',
  'weather',
];
const ALLOWED = new Set(['core/env.ts', 'core/risk-env.ts']);

function filesUnder(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) filesUnder(path, out);
    else if (/\.tsx?$/.test(entry.name) && !entry.name.includes('.test.')) out.push(path);
  }
  return out;
}

test('process.env is read only through core/env.ts (and risk-env.ts)', () => {
  const hits: string[] = [];
  for (const dir of DIRS) {
    for (const file of filesUnder(join(root, dir))) {
      const rel = file.slice(root.length);
      if (ALLOWED.has(rel)) continue;
      const text = readFileSync(file, 'utf8');
      for (const [i, line] of text.split('\n').entries()) {
        if (/\bprocess\.env\b/.test(line)) hits.push(`${rel}:${i + 1}: ${line.trim()}`);
      }
    }
  }
  assert.deepEqual(hits, []);
});

function exampleNames(file: string): Set<string> {
  const text = readFileSync(join(root, file), 'utf8');
  const names = new Set<string>();
  for (const line of text.split('\n')) {
    const match = /^\s*#?\s*([A-Z][A-Z0-9_]*)=/.exec(line);
    if (match?.[1]) names.add(match[1]);
  }
  return names;
}

test('.env examples cover the registry and nothing else', () => {
  const documented = new Set([...exampleNames('.env.example'), ...exampleNames('.env.settings.example')]);
  const registered = new Set<string>(ENV_REGISTRY.map((e) => e.name));
  for (const entry of ENV_REGISTRY) {
    if (entry.group === 'host' || entry.group === 'legacy') continue;
    assert.ok(
      documented.has(entry.name),
      `${entry.name} (${entry.group}) is missing from .env.example/.env.settings.example`,
    );
  }
  for (const name of documented) {
    assert.ok(registered.has(name), `${name} is in an example file but not in core/env.ts`);
  }
  // Secrets are documented with empty values.
  const raw = `${readFileSync(join(root, '.env.example'), 'utf8')}\n${readFileSync(join(root, '.env.settings.example'), 'utf8')}`;
  for (const entry of ENV_REGISTRY as readonly EnvDefinition[]) {
    if (!entry.secret || entry.group === 'legacy') continue;
    assert.ok(new RegExp(`^${entry.name}=$`, 'm').test(raw), `${entry.name} must have an empty documented value`);
  }
});
