// The agent paid-command hook (.claude/hooks/block-paid.sh, shared with
// Cursor via the .cursor/hooks/block-paid.sh schema translator) must deny
// every paid slate/start form an agent Bash call can take: in a pipe even a
// bare `npm start` runs a paid slate. Allowed: offline forms the code gate
// blocks itself, and non-paid commands. Cursor's preToolUse schema is
// {permission, user_message, agent_message} — an explicit allow, never the
// empty/Claude-form output the shared script produces for Claude Code.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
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

function cursorHookOutput(command: string): { permission: string; user_message?: string; agent_message?: string } {
  const result = spawnSync('sh', ['.cursor/hooks/block-paid.sh'], {
    cwd: root,
    // Cursor preToolUse input shape (tool_name + tool_input.command).
    input: JSON.stringify({ tool_name: 'Shell', tool_input: { command } }),
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, `cursor hook exited ${result.status} for: ${command}`);
  return JSON.parse(result.stdout) as { permission: string };
}

test('cursor wrapper translates denies to the Cursor permission schema', () => {
  for (const command of [
    'npm run slate -- 2026-12-20',
    'npm start',
    'npm run review -- fetch',
    'PARLAY_OFFLINE=0 npm run slate',
  ]) {
    const out = cursorHookOutput(command);
    assert.equal(out.permission, 'deny', `expected cursor deny for: ${command}`);
    assert.ok(
      out.user_message && out.agent_message,
      `expected reason messages for: ${command} (got: ${JSON.stringify(out)})`,
    );
  }
});

test('cursor wrapper explicitly allows allowed commands', () => {
  for (const command of ALLOWED) {
    const out = cursorHookOutput(command);
    assert.equal(out.permission, 'allow', `expected cursor allow for: ${command} (got: ${JSON.stringify(out)})`);
  }
  const hooks = JSON.parse(readFileSync(new URL('../.cursor/hooks.json', import.meta.url), 'utf8')) as {
    hooks: { preToolUse: { command: string }[] };
  };
  assert.equal(hooks.hooks.preToolUse[0]?.command, 'bash .cursor/hooks/block-paid.sh');
});
