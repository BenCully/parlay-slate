import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { deleteEnv, setEnv } from '../../core/env.js';
import { createApp } from '../../server/app.js';
import { BASE_CONTENT_SECURITY_POLICY } from '../../server/telemetry-config.js';

const HTML = '<!doctype html><html><head><title>Parlay Slate</title></head><body><div id="root"></div></body></html>';

async function listen() {
  const root = await mkdtemp(join(tmpdir(), 'parlay-telemetry-'));
  const web = join(root, 'web');
  await mkdir(join(web, 'assets'), { recursive: true });
  await mkdir(join(root, 'runs'), { recursive: true });
  await writeFile(join(web, 'index.html'), HTML);
  const app = await createApp({ dataRoot: root, webRoot: web, engine: 'fake', heartbeatMs: 1000 });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  const port = address && typeof address === 'object' ? address.port : 0;
  return {
    base: `http://127.0.0.1:${port}`,
    async close() {
      await app.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

test('telemetry stays off under the offline test runner', async () => {
  const previousDsn = process.env.BUGSINK_DSN;
  const previousWeb = process.env.BUGSINK_WEB_DSN;
  const previousUrl = process.env.UMAMI_URL;
  const previousId = process.env.UMAMI_WEBSITE_ID;
  setEnv('BUGSINK_DSN', 'https://publickey@errors.example.com/12');
  setEnv('BUGSINK_WEB_DSN', 'https://publickey@errors.example.com/12');
  setEnv('UMAMI_URL', 'https://analytics.example.com');
  setEnv('UMAMI_WEBSITE_ID', 'site-1');
  const server = await listen();
  try {
    const headers = { host: new URL(server.base).host };
    const config = await fetch(`${server.base}/api/v1/telemetry`, { headers });
    assert.equal(config.status, 200);
    assert.equal(config.headers.get('cache-control'), 'no-store');
    const body = (await config.json()) as {
      enabled: boolean;
      bugsinkWebDsn: string | null;
      umamiUrl: string | null;
      umamiReplay: boolean;
    };
    assert.equal(body.enabled, false);
    assert.equal(body.bugsinkWebDsn, null);
    assert.equal(body.umamiUrl, null);
    assert.equal(body.umamiReplay, false);
    const home = await fetch(`${server.base}/runs`, { headers });
    assert.equal(home.headers.get('content-security-policy'), BASE_CONTENT_SECURITY_POLICY);
    const html = await home.text();
    assert.equal(html.includes('parlay-telemetry'), false);
    assert.equal(process.env.PARLAY_OFFLINE, '1');
    assert.equal(process.env.PARLAY_TELEMETRY_CONFIGURED, undefined);
  } finally {
    if (previousDsn == null) deleteEnv('BUGSINK_DSN');
    else setEnv('BUGSINK_DSN', previousDsn);
    if (previousWeb == null) deleteEnv('BUGSINK_WEB_DSN');
    else setEnv('BUGSINK_WEB_DSN', previousWeb);
    if (previousUrl == null) deleteEnv('UMAMI_URL');
    else setEnv('UMAMI_URL', previousUrl);
    if (previousId == null) deleteEnv('UMAMI_WEBSITE_ID');
    else setEnv('UMAMI_WEBSITE_ID', previousId);
    await server.close();
  }
});
