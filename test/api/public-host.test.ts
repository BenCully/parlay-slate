import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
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

const previousTestDomain = process.env.PARLAY_COGNITO_TEST_DOMAIN;

function cognito() {
  process.env.PARLAY_COGNITO_TEST_DOMAIN = '1';
  return {
    domain: 'https://auth.example.test',
    clientId: 'client',
    clientSecret: 'secret',
    redirectUri: 'https://parlay.bencully.com/auth/callback',
  };
}

function restoreDomain() {
  if (previousTestDomain == null) delete process.env.PARLAY_COGNITO_TEST_DOMAIN;
  else process.env.PARLAY_COGNITO_TEST_DOMAIN = previousTestDomain;
}

test('the public host is accepted and Cognito blocks anonymous API calls', async () => {
  const root = await mkdtemp(join(tmpdir(), 'parlay-public-'));
  await mkdir(join(root, 'runs'), { recursive: true });
  const app = await createApp({
    dataRoot: root,
    engine: 'fake',
    publicHost: 'parlay.bencully.com',
    accountEmail: 'ben@example.com',
    cognito: cognito(),
  });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  const port = address && typeof address === 'object' ? address.port : 0;
  try {
    assert.equal(await status(port, '/api/v1/health', 'evil.example'), 400);
    assert.equal(await status(port, '/api/v1/health', 'parlay.bencully.com'), 200);
    assert.equal(await status(port, '/api/v1/review/runs', 'parlay.bencully.com'), 401);
    assert.equal(await status(port, '/api/v1/analytics/overview', 'parlay.bencully.com'), 401);
    assert.equal(await status(port, '/api/v1/user-analytics', 'parlay.bencully.com'), 401);
    // W18: unauthenticated streams and mutations are denied on the public host too.
    assert.equal(
      await status(port, '/api/v1/runs/run_0123456789abcdef0123456789abcdef/events', 'parlay.bencully.com'),
      401,
    );
    const anonPost = await post(
      port,
      '/api/v1/runs',
      { origin: 'https://parlay.bencully.com', 'content-type': 'application/json' },
      '{}',
    );
    assert.equal(anonPost.status, 401);
    const login = await new Promise<{ status: number; location: string }>((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port,
          path: '/auth/login',
          headers: { host: 'parlay.bencully.com' },
        },
        (res) => {
          res.resume();
          resolve({ status: res.statusCode ?? 0, location: String(res.headers.location ?? '') });
        },
      );
      req.on('error', reject);
      req.end();
    });
    assert.equal(login.status, 302);
    assert.match(login.location, /^https:\/\/auth\.example\.test\/oauth2\/authorize\?/);
    const authorize = new URL(login.location);
    assert.equal(authorize.searchParams.get('scope'), 'openid email');
    assert.equal(authorize.searchParams.get('code_challenge_method'), 'S256');
    assert.ok(authorize.searchParams.get('code_challenge'));
    assert.ok(authorize.searchParams.get('nonce'));
    const secured = await new Promise<{ hsts: string; csp: string }>((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port,
          path: '/api/v1/health',
          headers: { host: 'parlay.bencully.com' },
        },
        (res) => {
          res.resume();
          resolve({
            hsts: String(res.headers['strict-transport-security'] ?? ''),
            csp: String(res.headers['content-security-policy'] ?? ''),
          });
        },
      );
      req.on('error', reject);
      req.end();
    });
    assert.match(secured.hsts, /max-age=/);
    assert.match(secured.csp, /default-src 'self'/);
    assert.match(secured.csp, /script-src 'self'/);
    assert.match(secured.csp, /img-src 'self' https:\/\/a\.espncdn\.com data: blob:/);
    assert.match(secured.csp, /frame-ancestors 'none'/);
    process.env.PARLAY_TUNNEL = '1';
    assert.equal(await status(port, '/api/v1/health', 'slate.ngrok-free.app'), 400);
  } finally {
    delete process.env.PARLAY_TUNNEL;
    restoreDomain();
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});

function request(port: number, path: string, cookie?: string) {
  return new Promise<{ status: number; location: string; cookies: string[]; body: string }>((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        headers: { host: 'parlay.bencully.com', ...(cookie ? { cookie } : {}) },
      },
      (res) => {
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
      },
    );
    req.on('error', reject);
    req.end();
  });
}

function cookiePair(cookies: string[], name: string) {
  const line = cookies.find((item) => item.startsWith(`${name}=`));
  return line ? (line.split(';')[0] ?? '') : '';
}

function post(port: number, path: string, headers: Record<string, string>, body: string) {
  return new Promise<{ status: number; cookies: string[]; body: string }>((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method: 'POST',
        headers: { host: 'parlay.bencully.com', ...headers },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const raw = res.headers['set-cookie'] ?? [];
          resolve({
            status: res.statusCode ?? 0,
            cookies: Array.isArray(raw) ? raw : [raw],
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

test('sign-out drops the session and sends the browser to Cognito', async () => {
  const root = await mkdtemp(join(tmpdir(), 'parlay-logout-'));
  await mkdir(join(root, 'runs'), { recursive: true });
  let email = 'ben@example.com';
  const app = await createApp({
    dataRoot: root,
    engine: 'fake',
    publicHost: 'parlay.bencully.com',
    accountEmail: 'ben@example.com',
    cognito: cognito(),
    verifyIdToken: async (token, expected) => {
      const part = token.split('.')[1];
      if (!part) return null;
      const claims = JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as {
        aud?: string;
        email?: string;
        nonce?: string;
        token_use?: string;
      };
      if (
        claims.aud !== expected.clientId ||
        claims.nonce !== expected.nonce ||
        claims.token_use !== 'id' ||
        !claims.email
      )
        return null;
      return { email: claims.email };
    },
  });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  const port = address && typeof address === 'object' ? address.port : 0;
  const original = globalThis.fetch;
  let pendingNonce = '';
  globalThis.fetch = async (input) => {
    if (String(input) === 'https://auth.example.test/oauth2/token') {
      const payload = Buffer.from(
        JSON.stringify({
          aud: 'client',
          email,
          nonce: pendingNonce,
          token_use: 'id',
        }),
      ).toString('base64url');
      return new Response(JSON.stringify({ id_token: `h.${payload}.s` }), { status: 200 });
    }
    return original(input);
  };
  try {
    const login = await request(port, '/auth/login');
    const stateCookie = cookiePair(login.cookies, 'ps_oauth_state');
    const verifierCookie = cookiePair(login.cookies, 'ps_oauth_verifier');
    const nonceCookie = cookiePair(login.cookies, 'ps_oauth_nonce');
    pendingNonce = nonceCookie.slice('ps_oauth_nonce='.length);
    const state = stateCookie.slice('ps_oauth_state='.length);
    const callback = await request(
      port,
      `/auth/callback?code=abc&state=${state}`,
      [stateCookie, verifierCookie, nonceCookie].join('; '),
    );
    const session = cookiePair(callback.cookies, '__Host-ps_session');
    assert.equal(callback.status, 302);
    const boot = await request(port, '/api/v1/bootstrap', session);
    assert.equal(boot.status, 200);
    assert.equal(JSON.parse(boot.body).accountEmail, 'ben@example.com');
    // W18: an authenticated mutation still needs the session CSRF token.
    const csrfHeaders = {
      origin: 'https://parlay.bencully.com',
      'content-type': 'application/json',
      cookie: session,
    };
    const runBody = JSON.stringify({
      mode: 'current',
      model: 'jev',
      source: 'books',
      scope: { type: 'all' },
      includeProps: false,
      fresh: false,
    });
    assert.equal((await post(port, '/api/v1/runs', csrfHeaders, runBody)).status, 403);
    assert.equal(
      (await post(port, '/api/v1/runs', { ...csrfHeaders, 'x-csrf-token': 'wrong-token' }, runBody)).status,
      403,
    );
    const blocked = await request(port, '/auth/logout', session);
    assert.equal(blocked.status, 405);
    assert.equal((await request(port, '/api/v1/bootstrap', session)).status, 200);
    const out = await post(
      port,
      '/auth/logout',
      {
        origin: 'https://parlay.bencully.com',
        'content-type': 'application/json',
        'x-csrf-token': JSON.parse(boot.body).csrfToken as string,
        cookie: session,
      },
      '{}',
    );
    const url = new URL(JSON.parse(out.body).location as string);
    assert.equal(out.status, 200);
    assert.equal(url.origin + url.pathname, 'https://auth.example.test/logout');
    assert.equal(url.searchParams.get('client_id'), 'client');
    assert.equal(url.searchParams.get('logout_uri'), 'https://parlay.bencully.com/');
    const cleared = out.cookies.find((item) => item.startsWith('__Host-ps_session=')) ?? '';
    assert.match(cleared, /Expires=|Max-Age=0/);
    assert.equal((await request(port, '/api/v1/bootstrap', session)).status, 401);
    email = 'other@example.com';
    const again = await request(port, '/auth/login');
    const againState = cookiePair(again.cookies, 'ps_oauth_state');
    pendingNonce = cookiePair(again.cookies, 'ps_oauth_nonce').slice('ps_oauth_nonce='.length);
    const rejected = await request(
      port,
      `/auth/callback?code=abc&state=${againState.slice('ps_oauth_state='.length)}`,
      [againState, cookiePair(again.cookies, 'ps_oauth_verifier'), cookiePair(again.cookies, 'ps_oauth_nonce')].join(
        '; ',
      ),
    );
    assert.equal(rejected.status, 401);
  } finally {
    globalThis.fetch = original;
    restoreDomain();
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('each listed account email can sign in and a third cannot', async () => {
  const root = await mkdtemp(join(tmpdir(), 'parlay-emails-'));
  await mkdir(join(root, 'runs'), { recursive: true });
  let email = 'other@example.com';
  const app = await createApp({
    dataRoot: root,
    engine: 'fake',
    publicHost: 'parlay.bencully.com',
    accountEmail: 'ben@example.com, other@example.com',
    cognito: cognito(),
    verifyIdToken: async (token, expected) => {
      const part = token.split('.')[1];
      if (!part) return null;
      const claims = JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as {
        aud?: string;
        email?: string;
        nonce?: string;
        token_use?: string;
      };
      if (
        claims.aud !== expected.clientId ||
        claims.nonce !== expected.nonce ||
        claims.token_use !== 'id' ||
        !claims.email
      )
        return null;
      return { email: claims.email };
    },
  });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  const port = address && typeof address === 'object' ? address.port : 0;
  const original = globalThis.fetch;
  let pendingNonce = '';
  globalThis.fetch = async (input) => {
    if (String(input) === 'https://auth.example.test/oauth2/token') {
      const payload = Buffer.from(
        JSON.stringify({
          aud: 'client',
          email,
          nonce: pendingNonce,
          token_use: 'id',
        }),
      ).toString('base64url');
      return new Response(JSON.stringify({ id_token: `h.${payload}.s` }), { status: 200 });
    }
    return original(input);
  };
  async function callback() {
    const login = await request(port, '/auth/login');
    const stateCookie = cookiePair(login.cookies, 'ps_oauth_state');
    const nonceCookie = cookiePair(login.cookies, 'ps_oauth_nonce');
    pendingNonce = nonceCookie.slice('ps_oauth_nonce='.length);
    return request(
      port,
      `/auth/callback?code=abc&state=${stateCookie.slice('ps_oauth_state='.length)}`,
      [stateCookie, cookiePair(login.cookies, 'ps_oauth_verifier'), nonceCookie].join('; '),
    );
  }
  try {
    const allowed = await callback();
    assert.equal(allowed.status, 302);
    email = 'stranger@example.com';
    const rejected = await callback();
    assert.equal(rejected.status, 401);
  } finally {
    globalThis.fetch = original;
    restoreDomain();
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('createApp refuses a public host without Cognito unless the test bypass is set', async () => {
  const root = await mkdtemp(join(tmpdir(), 'parlay-public-noauth-'));
  await mkdir(join(root, 'runs'), { recursive: true });
  try {
    await assert.rejects(
      createApp({
        dataRoot: root,
        engine: 'fake',
        publicHost: 'parlay.bencully.com',
        cognito: null,
      }),
      /Refusing to start\. A public host requires Cognito/,
    );
    const app = await createApp({
      dataRoot: root,
      engine: 'fake',
      publicHost: 'parlay.bencully.com',
      cognito: null,
      allowPublicHostWithoutAuth: true,
    });
    await app.close();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
