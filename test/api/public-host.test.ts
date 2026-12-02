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

function request(port: number, path: string, cookie?: string) {
  return new Promise<{ status: number; location: string; cookies: string[]; body: string }>((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path,
      headers: { host: 'parlay.bencully.com', ...(cookie ? { cookie } : {}) },
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => {
        const raw = res.headers['set-cookie'] ?? [];
        resolve({
          status: res.statusCode ?? 0,
          location: String(res.headers.location ?? ''),
          cookies: Array.isArray(raw) ? raw : [raw],
          body: Buffer.concat(chunks).toString('utf8'),
        });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

function cookiePair(cookies: string[], name: string) {
  const line = cookies.find((item) => item.startsWith(`${name}=`));
  return line ? (line.split(';')[0] ?? '') : '';
}

test('sign-out drops the session and sends the browser to Cognito', async () => {
  const root = await mkdtemp(join(tmpdir(), 'parlay-logout-'));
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
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    if (String(input) === 'https://auth.example.test/oauth2/token') {
      const payload = Buffer.from(JSON.stringify({ aud: 'client', email: 'ben@example.com' })).toString('base64url');
      return new Response(JSON.stringify({ id_token: `h.${payload}.s` }), { status: 200 });
    }
    return original(input, init);
  };
  try {
    const login = await request(port, '/auth/login');
    const stateCookie = cookiePair(login.cookies, 'ps_oauth_state');
    const state = stateCookie.slice('ps_oauth_state='.length);
    const callback = await request(port, `/auth/callback?code=abc&state=${state}`, stateCookie);
    const session = cookiePair(callback.cookies, 'ps_session');
    assert.equal(callback.status, 302);
    const boot = await request(port, '/api/v1/bootstrap', session);
    assert.equal(boot.status, 200);
    assert.equal(JSON.parse(boot.body).accountEmail, 'ben@example.com');
    const out = await request(port, '/auth/logout', session);
    const url = new URL(out.location);
    assert.equal(out.status, 302);
    assert.equal(url.origin + url.pathname, 'https://auth.example.test/logout');
    assert.equal(url.searchParams.get('client_id'), 'client');
    assert.equal(url.searchParams.get('logout_uri'), 'https://parlay.bencully.com/');
    const cleared = out.cookies.find((item) => item.startsWith('ps_session=')) ?? '';
    assert.match(cleared, /Expires=|Max-Age=0/);
    assert.equal((await request(port, '/api/v1/bootstrap', session)).status, 401);
  } finally {
    globalThis.fetch = original;
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});
