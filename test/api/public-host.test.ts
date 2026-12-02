import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../../server/app.js';

function status(port: number, path: string, host: string) {
  return new Promise<number>((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path, headers: { host } }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on('error', reject);
    req.end();
  });
}

test('the public host is accepted and Cognito blocks anonymous API calls', async () => {
  const root = await mkdtemp(join(tmpdir(), 'parlay-public-'));
  await mkdir(join(root, 'runs'), { recursive: true });
  const app = await createApp({
    dataRoot: root,
    engine: 'fake',
    publicHost: 'parlay.bencully.com',
    cognito: {
      domain: 'https://auth.example.test',
      clientId: 'client',
      clientSecret: 'secret',
      redirectUri: 'https://parlay.bencully.com/auth/callback',
    },
  });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  const port = address && typeof address === 'object' ? address.port : 0;
  try {
    assert.equal(await status(port, '/api/v1/health', 'evil.example'), 400);
    assert.equal(await status(port, '/api/v1/health', 'parlay.bencully.com'), 401);
    const login = await new Promise<{ status: number; location: string }>((resolve, reject) => {
      const req = http.request({ hostname: '127.0.0.1', port, path: '/auth/login', headers: { host: 'parlay.bencully.com' } }, (res) => {
        res.resume();
        resolve({ status: res.statusCode ?? 0, location: String(res.headers.location ?? '') });
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(login.status, 302);
    assert.match(login.location, /^https:\/\/auth\.example\.test\/oauth2\/authorize\?/);
  } finally {
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});
