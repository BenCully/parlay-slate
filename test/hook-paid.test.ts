// The agent paid-command hook (.claude/hooks/block-paid.sh, shared with
// Cursor) must deny every paid slate/start form an agent Bash call can take:
// in a pipe even a bare `npm start` runs a paid slate. Allowed: offline
// forms the code gate blocks itself, and non-paid commands.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

const root = new URL('..', import.meta.url).pathname;

function hookOutput(command: string): string {
  const result = spawnSync('sh', ['.claude/hooks/block-paid.sh'], {
    cwd: root,
    input: JSON.stringify({ tool_input: { command } }),
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, `hook exited ${result.status} for: ${command}`);
  return result.stdout;
}

const DENIED = [
  'npm start',
  'npm start -- --slate',
  'npm start -- --no-splash',
  'npm start -- --tui',
  'npm start -- 2026-12-20',
  'npm run slate',
  'npm run slate -- 2026-12-20',
  'npm  run  slate',
  '(npm run slate)',
  'echo "hi"; npm run slate',
  'node --import tsx scripts/parlays.ts 2026-12-20',
  'npx tsx scripts/start.ts',
  'pnpm slate',
  'yarn start',
  'npm run review -- fetch',
  'PARLAY_OFFLINE=0 npm run slate',
];

const ALLOWED = [
  'npm run check',
  'npm run demo',
  'npm run view',
  'npm test',
  'git status --short',
  'cat scripts/parlays.ts',
  'PARLAY_OFFLINE=1 npm run slate -- 2026-12-20',
];

test('hook denies paid entrypoints in every launcher/runner form', () => {
  for (const command of DENIED) {
    const out = hookOutput(command);
    assert.ok(out.includes('"permissionDecision":"deny"'), `expected deny for: ${command} (got: ${out || 'empty'})`);
  }
});

test('hook allows offline-gated and non-paid commands', () => {
  for (const command of ALLOWED) {
    const out = hookOutput(command);
    assert.equal(out.trim(), '', `expected allow for: ${command} (got: ${out})`);
  }
});
