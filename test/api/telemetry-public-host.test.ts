import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const probe = join(dirname(fileURLToPath(import.meta.url)), 'support', 'telemetry-public-host-probe.ts');
const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

type ProbeResult = { status: number; body: string; gatedStatus: number };

function runProbe(mode: 'on' | 'off'): Promise<ProbeResult> {
  const child = spawn(process.execPath, ['--import', 'tsx', probe, mode], {
    cwd: root,
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      TMPDIR: process.env.TMPDIR,
      LANG: process.env.LANG,
    },
  });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    stdout += chunk;
  });
  child.stderr.on('data', (chunk: string) => {
    stderr += chunk;
  });
  return once(child, 'exit').then(([code]) => {
    if (code !== 0) throw new Error(stderr || stdout || `probe exited ${code}`);
    return JSON.parse(stdout) as ProbeResult;
  });
}

test('signed-out browsers can read telemetry config on the public host', async () => {
  const on = await runProbe('on');
  assert.equal(on.status, 200);
  assert.equal(on.gatedStatus, 401);
  const body = JSON.parse(on.body) as {
    enabled: boolean;
    bugsinkWebDsn: string | null;
    umamiUrl: string | null;
    umamiWebsiteId: string | null;
    umamiReplay: boolean;
  };
  assert.equal(body.enabled, true);
  assert.equal(body.bugsinkWebDsn, 'https://webkey@errors.example.com/2');
  assert.equal(body.umamiUrl, 'https://analytics.example.com:8443');
  assert.equal(body.umamiWebsiteId, 'site-1');
  assert.equal(body.umamiReplay, true);
  assert.equal(on.body.includes('serverkey'), false);
  assert.equal(on.body.includes('errors.example.com/1'), false);

  const off = await runProbe('off');
  assert.equal(off.status, 200);
  assert.equal(off.gatedStatus, 401);
  const disabled = JSON.parse(off.body) as { enabled: boolean; bugsinkWebDsn: string | null; umamiUrl: string | null };
  assert.equal(disabled.enabled, false);
  assert.equal(disabled.bugsinkWebDsn, null);
  assert.equal(disabled.umamiUrl, null);
});
