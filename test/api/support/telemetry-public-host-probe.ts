// Boots the API outside the Node test runner so telemetry is not forced off.
// Prints one JSON line: status, body, and whether a signed-out API call is still 401.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const mode = process.argv[2];
if (mode !== 'on' && mode !== 'off') {
  console.error('usage: telemetry-public-host-probe.ts on|off');
  process.exit(2);
}

delete process.env.PARLAY_OFFLINE;
delete process.env.PARLAY_E2E;
delete process.env.PARLAY_ENGINE;
delete process.env.NODE_TEST_CONTEXT;
delete process.env.PARLAY_TELEMETRY_CONFIGURED;

const telemetryNames = [
  'BUGSINK_DSN',
  'BUGSINK_WEB_DSN',
  'UMAMI_URL',
  'UMAMI_WEBSITE_ID',
  'UMAMI_REPLAY',
  'SENTRY_RELEASE',
] as const;
for (const name of telemetryNames) delete process.env[name];
if (mode === 'on') {
  process.env.BUGSINK_DSN = 'https://serverkey@errors.example.com/1';
  process.env.BUGSINK_WEB_DSN = 'https://webkey@errors.example.com/2';
  process.env.UMAMI_URL = 'https://analytics.example.com:8443';
  process.env.UMAMI_WEBSITE_ID = 'site-1';
  process.env.UMAMI_REPLAY = '1';
}

const { createApp } = await import('../../../server/app.js');

const root = await mkdtemp(join(tmpdir(), 'parlay-telemetry-public-'));
const app = await createApp({
  dataRoot: root,
  publicHost: 'parlay.bencully.com',
  accountEmail: 'ben@example.com',
  cognito: {
    domain: 'https://parlay.auth.us-east-1.amazoncognito.com',
    clientId: 'client',
    clientSecret: 'secret',
    redirectUri: 'https://parlay.bencully.com/auth/callback',
  },
});
await app.listen({ host: '127.0.0.1', port: 0 });
const address = app.server.address();
const port = address && typeof address === 'object' ? address.port : 0;

function get(path: string) {
  return fetch(`http://127.0.0.1:${port}${path}`, { headers: { host: 'parlay.bencully.com' } });
}

try {
  const config = await get('/api/v1/telemetry');
  const body = await config.text();
  const gated = await get('/api/v1/bootstrap');
  await gated.arrayBuffer();
  process.stdout.write(`${JSON.stringify({ status: config.status, body, gatedStatus: gated.status })}\n`);
} finally {
  await app.close();
  await rm(root, { recursive: true, force: true });
}
