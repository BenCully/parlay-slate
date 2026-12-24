import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { crc32 } from 'node:zlib';
import { Value } from '@sinclair/typebox/value';
import { resolveDataPaths } from '../../core/paths.js';
import { createApp } from '../../server/app.js';
import { hashIp, provisionForAuth, safeNextPath } from '../../server/auth.js';
import { provisionByEmail } from '../../server/auth-session.js';
import type { CognitoAuthClient, SignUpResult, SimpleResult } from '../../server/cognito-client.js';
import type { RegistrationMode } from '../../server/exposure.js';
import { mfaQrDataUrl } from '../../server/mfa-qr.js';
import { createMemoryUserStore } from '../../server/users/store.js';
import { UserUsageSchema } from '../../shared/user-usage.js';

const HOST = 'parlay.bencully.com';
const ORIGIN = `https://${HOST}`;
const COOKIE = '__Host-ps_session';

const previousTestDomain = process.env.PARLAY_COGNITO_TEST_DOMAIN;

function makeIdToken(email: string, verified = true, extra: Record<string, unknown> = {}) {
  const payload = Buffer.from(
    JSON.stringify({
      aud: 'client',
      email,
      sub: `sub:${email}`,
      email_verified: verified,
      token_use: 'id',
      nonce: 'ignored',
      ...extra,
    }),
  ).toString('base64url');
  return `h.${payload}.s`;
}

async function fakeVerify(token: string, expected: { clientId: string; nonce: string | null }) {
  const part = token.split('.')[1];
  if (!part) return null;
  const claims = JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as {
    aud?: string;
    email?: string;
    sub?: string;
    email_verified?: boolean | string;
    nonce?: string;
    token_use?: string;
  };
  if (claims.aud !== expected.clientId || claims.token_use !== 'id' || !claims.email) return null;
  if (expected.nonce !== null && claims.nonce !== expected.nonce) return null;
  return {
    email: claims.email,
    sub: claims.sub,
    emailVerified: claims.email_verified === true || claims.email_verified === 'true',
  };
}

function makeFake() {
  const behavior = {
    signUpCalls: 0,
    signUpResult: undefined as SignUpResult | undefined,
    expiresIn: 3600,
    changeResult: undefined as SimpleResult | undefined,
    refreshCalls: 0,
    refreshUsernames: [] as string[],
    refreshResult: undefined as { kind: 'error' } | undefined,
    lastChangeToken: '',
    updateCalls: [] as [string, string | null][],
    signOutTokens: [] as string[],
    setPrefCalls: [] as [string, boolean][],
    prefResult: undefined as SimpleResult | undefined,
  };
  const tokensFor = (email: string, verified = true) => ({
    accessToken: `access:${email}`,
    idToken: makeIdToken(email, verified),
    refreshToken: `refresh:${email}`,
    expiresIn: behavior.expiresIn,
  });
  const client: CognitoAuthClient = {
    async signUp(email) {
      behavior.signUpCalls += 1;
      return behavior.signUpResult ?? { kind: 'ok', userId: `sub:${email}` };
    },
    async confirmSignUp(_email, code) {
      if (code === '123456') return { kind: 'ok' };
      if (code === '111111') return { kind: 'expired_code' };
      return { kind: 'code_mismatch' };
    },
    async resendConfirmationCode() {
      return { kind: 'ok' };
    },
    async initiateAuth(email, password) {
      if (password === 'force-new') return { kind: 'new_password_required', challengeSession: 'sess-new-1' };
      if (password === 'mfa-pass') return { kind: 'software_token_mfa', challengeSession: 'sess-mfa-1' };
      if (password === 'setup-pass') return { kind: 'mfa_setup', challengeSession: 'sess-setup-1' };
      if (password === 'server-error') return { kind: 'error' };
      if (password === 'unverified-pass') return { kind: 'tokens', tokens: tokensFor(email, false) };
      if (password !== 'correct-password') return { kind: 'invalid_credentials' };
      return { kind: 'tokens', tokens: tokensFor(email) };
    },
    async respondChallenge(email, _session, challengeName, responses) {
      if (challengeName === 'NEW_PASSWORD_REQUIRED') {
        return (responses.NEW_PASSWORD?.length ?? 0) >= 8
          ? { kind: 'tokens', tokens: tokensFor(email) }
          : { kind: 'invalid_credentials' };
      }
      return responses.SOFTWARE_TOKEN_MFA_CODE === '123456'
        ? { kind: 'tokens', tokens: tokensFor(email) }
        : { kind: 'invalid_credentials' };
    },
    async forgotPassword() {
      return { kind: 'ok' };
    },
    async confirmForgotPassword(_email, code) {
      if (code === '123456') return { kind: 'ok' };
      if (code === '111111') return { kind: 'expired_code' };
      if (code === 'weak') return { kind: 'invalid_password', message: 'Password does not satisfy the policy.' };
      return { kind: 'code_mismatch' };
    },
    async changePassword(accessToken, currentPassword) {
      behavior.lastChangeToken = accessToken;
      return (
        behavior.changeResult ?? (currentPassword === 'correct-password' ? { kind: 'ok' } : { kind: 'unauthorized' })
      );
    },
    async updateUserAttributes(accessToken, displayName) {
      behavior.updateCalls.push([accessToken, displayName]);
      return { kind: 'ok' };
    },
    async refreshTokens(refreshToken, username) {
      behavior.refreshCalls += 1;
      behavior.refreshUsernames.push(username);
      assert.ok(refreshToken.startsWith('refresh:'));
      if (behavior.refreshResult) return behavior.refreshResult;
      return {
        kind: 'tokens',
        tokens: { accessToken: 'access-refreshed', idToken: makeIdToken('refreshed@example.com'), expiresIn: 3600 },
      };
    },
    async associateSoftwareToken() {
      return { kind: 'ok', secretCode: 'SECRET123' };
    },
    async verifySoftwareToken(_accessToken, code) {
      return code === '123456' ? { kind: 'ok' as const } : { kind: 'error' as const };
    },
    async setSoftwareTokenPreference(accessToken, enabled) {
      behavior.setPrefCalls.push([accessToken, enabled]);
      return behavior.prefResult ?? { kind: 'ok' as const };
    },
    async globalSignOut(accessToken) {
      behavior.signOutTokens.push(accessToken);
    },
  };
  return { client, behavior };
}

type Ctx = Awaited<ReturnType<typeof build>>;
type CallResult = {
  status: number;
  text: string;
  bytes: Buffer;
  json: any;
  cookies: string[];
  location: string;
  cacheControl: string;
  contentType: string;
  nosniff: string;
  corp: string;
};

async function build(mode: RegistrationMode = 'approval') {
  process.env.PARLAY_COGNITO_TEST_DOMAIN = '1';
  const root = await mkdtemp(join(tmpdir(), 'parlay-auth-'));
  await mkdir(join(root, 'runs'), { recursive: true });
  const users = createMemoryUserStore();
  const { client, behavior } = makeFake();
  const app = await createApp({
    dataRoot: root,
    engine: 'fake',
    publicHost: HOST,
    accountEmail: 'ben@example.com',
    cognito: {
      domain: 'https://auth.example.test',
      clientId: 'client',
      clientSecret: 'secret',
      redirectUri: `https://${HOST}/auth/callback`,
    },
    users,
    cognitoClient: client,
    registrationMode: mode,
    verifyIdToken: fakeVerify,
  });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  const port = address && typeof address === 'object' ? address.port : 0;
  async function close() {
    await app.close();
    await rm(root, { recursive: true, force: true });
    if (previousTestDomain == null) delete process.env.PARLAY_COGNITO_TEST_DOMAIN;
    else process.env.PARLAY_COGNITO_TEST_DOMAIN = previousTestDomain;
  }
  return { app, users, behavior, port, root, close };
}

function call(
  ctx: Ctx,
  method: string,
  path: string,
  opts: {
    body?: unknown;
    raw?: Buffer;
    contentType?: string;
    cookie?: string;
    csrf?: string;
    origin?: string | false;
    forwarded?: string;
    idempotency?: string;
  } = {},
): Promise<CallResult> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = { host: HOST };
    let payload: string | Buffer = '';
    if (opts.raw) {
      payload = opts.raw;
      headers['content-type'] = opts.contentType ?? 'application/octet-stream';
    } else if (opts.body !== undefined) {
      payload = JSON.stringify(opts.body);
      headers['content-type'] = 'application/json';
    }
    // Browsers omit Origin on a same-origin GET. POST still sends it.
    const isGet = method === 'GET' || method === 'HEAD';
    if (opts.origin === undefined) {
      if (!isGet) headers.origin = ORIGIN;
    } else if (opts.origin !== false) headers.origin = opts.origin;
    if (opts.forwarded) headers['x-forwarded-for'] = opts.forwarded;
    if (opts.cookie) headers.cookie = opts.cookie;
    if (opts.csrf) headers['x-csrf-token'] = opts.csrf;
    if (opts.idempotency) headers['idempotency-key'] = opts.idempotency;
    const req = http.request({ hostname: '127.0.0.1', port: ctx.port, path, method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => {
        const bytes = Buffer.concat(chunks);
        const text = bytes.toString('utf8');
        let json: any = null;
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }
        const raw = res.headers['set-cookie'] ?? [];
        resolve({
          status: res.statusCode ?? 0,
          text,
          bytes,
          json,
          cookies: Array.isArray(raw) ? raw : [raw],
          location: String(res.headers.location ?? ''),
          cacheControl: String(res.headers['cache-control'] ?? ''),
          contentType: String(res.headers['content-type'] ?? ''),
          nosniff: String(res.headers['x-content-type-options'] ?? ''),
          corp: String(res.headers['cross-origin-resource-policy'] ?? ''),
        });
      });
    });
    req.on('error', reject);
    req.end(payload || undefined);
  });
}

function sessionPair(result: CallResult): string {
  const line = result.cookies.find((item) => item.startsWith(`${COOKIE}=`)) ?? '';
  return line.split(';')[0] ?? '';
}

async function loginOk(ctx: Ctx, email: string, extra: Record<string, unknown> = {}) {
  const res = await call(ctx, 'POST', '/auth/api/login', { body: { email, password: 'correct-password', ...extra } });
  assert.equal(res.status, 200, res.text);
  return { res, cookie: sessionPair(res) };
}

async function csrfFor(ctx: Ctx, cookie: string): Promise<string> {
  const boot = await call(ctx, 'GET', '/api/v1/bootstrap', { cookie });
  assert.equal(boot.status, 200, boot.text);
  return boot.json.csrfToken as string;
}

test('approval mode: register, confirm, pending login rejected, activation, session flows', async () => {
  const ctx = await build('approval');
  try {
    const reg = await call(ctx, 'POST', '/auth/api/register', {
      body: { email: 'New@Example.com', password: 'Password1!', displayName: '  Neo  ' },
    });
    assert.equal(reg.status, 200, reg.text);
    assert.deepEqual(reg.json, { ok: true });
    const pending = ctx.users.getByEmail('new@example.com');
    assert.ok(pending);
    assert.equal(pending.status, 'pending');
    assert.equal(pending.role, 'user');
    assert.equal(pending.cognitoSub, 'sub:new@example.com');
    assert.equal(pending.displayName, 'Neo');

    const confirm = await call(ctx, 'POST', '/auth/api/confirm', {
      body: { email: 'new@example.com', code: '123456' },
    });
    assert.equal(confirm.status, 200, confirm.text);
    assert.equal(ctx.users.getByEmail('new@example.com')?.status, 'pending');

    const blocked = await call(ctx, 'POST', '/auth/api/login', {
      body: { email: 'new@example.com', password: 'correct-password' },
    });
    assert.equal(blocked.status, 401);
    assert.equal(blocked.json.code, 'UNAUTHORIZED');
    assert.equal(blocked.json.message, 'Email or password is incorrect.');

    ctx.users.setStatus(pending.userId, 'active');
    const { res: login, cookie } = await loginOk(ctx, 'new@example.com', { next: '/runs' });
    assert.deepEqual(login.json, { ok: true, location: '/runs' });
    assert.ok(cookie.startsWith(`${COOKIE}=`));

    const me = await call(ctx, 'GET', '/auth/api/me', { cookie });
    assert.equal(me.status, 200, me.text);
    assert.deepEqual(me.json, {
      userId: pending.userId,
      email: 'new@example.com',
      displayName: 'Neo',
      role: 'user',
      status: 'active',
      mfaEnabled: false,
      avatarRevision: null,
    });

    const boot = await call(ctx, 'GET', '/api/v1/bootstrap', { cookie });
    assert.equal(boot.status, 200, boot.text);
    assert.equal(boot.json.authRequired, true);
    assert.equal(boot.json.user.email, 'new@example.com');
    const csrf = boot.json.csrfToken as string;

    const noCsrf = await call(ctx, 'PATCH', '/auth/api/me', { cookie, body: { displayName: 'Trinity' } });
    assert.equal(noCsrf.status, 403);

    const patched = await call(ctx, 'PATCH', '/auth/api/me', {
      cookie,
      csrf,
      body: { displayName: ' Trinity ' },
    });
    assert.equal(patched.status, 200, patched.text);
    assert.equal(patched.json.displayName, 'Trinity');
    assert.deepEqual(ctx.behavior.updateCalls, [['access:new@example.com', 'Trinity']]);

    const cleared = await call(ctx, 'PATCH', '/auth/api/me', { cookie, csrf, body: { displayName: '   ' } });
    assert.equal(cleared.status, 200, cleared.text);
    assert.equal(cleared.json.displayName, null);

    const changed = await call(ctx, 'POST', '/auth/api/change-password', {
      cookie,
      csrf,
      body: { currentPassword: 'correct-password', newPassword: 'NewPassword1!' },
    });
    assert.equal(changed.status, 200, changed.text);
    assert.deepEqual(changed.json, { ok: true });

    const types = ctx.users.auditEvents.map((event) => event.type);
    for (const expected of [
      'register',
      'confirm',
      'login_failure',
      'login_success',
      'profile_updated',
      'password_changed',
    ]) {
      assert.ok(types.includes(expected), `missing audit ${expected}: ${types.join(',')}`);
    }

    const out = await call(ctx, 'POST', '/auth/logout', { cookie, csrf, body: {} });
    assert.equal(out.status, 200, out.text);
    assert.deepEqual(ctx.behavior.signOutTokens, ['access:new@example.com']);
    assert.equal((await call(ctx, 'GET', '/auth/api/me', { cookie })).status, 401);
  } finally {
    await ctx.close();
  }
});

test('provisionForAuth: legacy emails become active admins, others follow the mode', () => {
  const users = createMemoryUserStore();
  const legacy = provisionForAuth(users, 'approval', ['ben@example.com'], {
    sub: 's-legacy',
    email: 'Ben@Example.com',
  });
  assert.equal(legacy.role, 'admin');
  assert.equal(legacy.status, 'active');
  assert.equal(legacy.source, 'legacy_allowlist');

  const pending = provisionForAuth(users, 'approval', ['ben@example.com'], {
    sub: 's-pending',
    email: 'p@example.com',
  });
  assert.equal(pending.role, 'user');
  assert.equal(pending.status, 'pending');
  assert.equal(pending.source, 'self_signup');

  const open = provisionForAuth(users, 'open', [], { sub: 's-open', email: 'o@example.com' });
  assert.equal(open.status, 'active');

  const closed = provisionForAuth(users, 'closed', [], { sub: 's-closed', email: 'c@example.com' });
  assert.equal(closed.status, 'pending');

  const again = provisionForAuth(users, 'open', [], { sub: 's-open', email: 'o@example.com' });
  assert.equal(again.userId, open.userId);

  const placeholder = provisionByEmail(users, 'approval', [], 'pending@example.com');
  assert.equal(placeholder.cognitoSub, 'pending:pending@example.com');
  const reconciled = provisionForAuth(users, 'approval', [], { sub: 'real-sub', email: 'pending@example.com' });
  assert.equal(reconciled.userId, placeholder.userId);
  assert.equal(reconciled.cognitoSub, 'real-sub');
  assert.equal(users.getBySub('real-sub')?.userId, placeholder.userId);
  assert.equal(users.getBySub('pending:pending@example.com'), null);
});

test('open mode and legacy login provision active users; disabled users are rejected', async () => {
  const ctx = await build('open');
  try {
    ctx.users.provision({
      cognitoSub: 'sub:dis@example.com',
      email: 'dis@example.com',
      role: 'user',
      status: 'disabled',
      source: 'self_signup',
    });
    const disabled = await call(ctx, 'POST', '/auth/api/login', {
      body: { email: 'dis@example.com', password: 'correct-password' },
    });
    assert.equal(disabled.status, 401);
    assert.equal(disabled.json.message, 'Email or password is incorrect.');

    const legacyLogin = await loginOk(ctx, 'ben@example.com');
    assert.ok(legacyLogin.cookie);
    const legacy = ctx.users.getByEmail('ben@example.com');
    assert.equal(legacy?.role, 'admin');
    assert.equal(legacy?.status, 'active');
    assert.ok(legacy?.lastLoginAt);
  } finally {
    await ctx.close();
  }
});

test('login challenges, generic failures, origin and validation errors', async () => {
  const ctx = await build('open');
  try {
    const wrong = await call(ctx, 'POST', '/auth/api/login', {
      body: { email: 'a@example.com', password: 'nope' },
    });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.json.message, 'Email or password is incorrect.');

    const noOrigin = await call(ctx, 'POST', '/auth/api/login', {
      origin: false,
      body: { email: 'a@example.com', password: 'correct-password' },
    });
    assert.equal(noOrigin.status, 403);

    const badOrigin = await call(ctx, 'POST', '/auth/api/login', {
      origin: 'https://evil.example',
      body: { email: 'a@example.com', password: 'correct-password' },
    });
    assert.equal(badOrigin.status, 403);

    const missing = await call(ctx, 'POST', '/auth/api/login', { body: { email: 'a@example.com' } });
    assert.equal(missing.status, 400);
    assert.equal(missing.json.runId, null);

    const unverified = await call(ctx, 'POST', '/auth/api/login', {
      body: { email: 'u@example.com', password: 'unverified-pass' },
    });
    assert.equal(unverified.status, 401);
    assert.equal(unverified.json.message, 'Email or password is incorrect.');

    const errored = await call(ctx, 'POST', '/auth/api/login', {
      body: { email: 'e@example.com', password: 'server-error' },
    });
    assert.equal(errored.status, 502);
    assert.equal(errored.json.retryable, true);
    assert.equal(errored.json.message, 'Sign-in is unavailable. Try again.');

    const setup = await call(ctx, 'POST', '/auth/api/login', {
      body: { email: 's@example.com', password: 'setup-pass' },
    });
    assert.equal(setup.status, 401);
    assert.equal(setup.json.message, 'Additional verification is not supported yet.');

    const challenge = await call(ctx, 'POST', '/auth/api/login', {
      body: { email: 'force@example.com', password: 'force-new' },
    });
    assert.equal(challenge.status, 200, challenge.text);
    assert.deepEqual(challenge.json, {
      challenge: 'new_password_required',
      challengeSession: 'sess-new-1',
      email: 'force@example.com',
    });
    const completed = await call(ctx, 'POST', '/auth/api/login', {
      body: { email: 'force@example.com', challengeSession: 'sess-new-1', newPassword: 'NewPassword1!' },
    });
    assert.equal(completed.status, 200, completed.text);
    assert.equal(completed.json.location, '/');

    const mfaChallenge = await call(ctx, 'POST', '/auth/api/login', {
      body: { email: 'mfa@example.com', password: 'mfa-pass' },
    });
    assert.deepEqual(mfaChallenge.json, {
      challenge: 'software_token_mfa',
      challengeSession: 'sess-mfa-1',
      email: 'mfa@example.com',
    });
    const badTotp = await call(ctx, 'POST', '/auth/api/login', {
      body: { email: 'mfa@example.com', challengeSession: 'sess-mfa-1', totpCode: '000000' },
    });
    assert.equal(badTotp.status, 401);
    const goodTotp = await call(ctx, 'POST', '/auth/api/login', {
      body: { email: 'mfa@example.com', challengeSession: 'sess-mfa-1', totpCode: '123456', next: '//evil.example' },
    });
    assert.equal(goodTotp.status, 200, goodTotp.text);
    assert.equal(goodTotp.json.location, '/');
  } finally {
    await ctx.close();
  }
});

test('mfa setup, verify and disable ride the session and CSRF checks', async () => {
  const ctx = await build('open');
  try {
    const { cookie } = await loginOk(ctx, 'setup@example.com');
    const csrf = await csrfFor(ctx, cookie);

    const noCsrf = await call(ctx, 'POST', '/auth/api/mfa/setup', { cookie, body: {} });
    assert.equal(noCsrf.status, 403);

    const setup = await call(ctx, 'POST', '/auth/api/mfa/setup', { cookie, csrf, body: {} });
    assert.equal(setup.status, 200, setup.text);
    assert.equal(setup.json.secretCode, 'SECRET123');
    const otpauthUri = 'otpauth://totp/Parlay%20Slate:setup%40example.com?secret=SECRET123&issuer=Parlay%20Slate';
    assert.equal(setup.json.otpauthUri, otpauthUri);
    assert.equal(setup.json.qrCodeDataUrl, mfaQrDataUrl(otpauthUri));

    const wrong = await call(ctx, 'POST', '/auth/api/mfa/verify-setup', { cookie, csrf, body: { code: '000000' } });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.json.message, "That code didn't match.");

    const verified = await call(ctx, 'POST', '/auth/api/mfa/verify-setup', { cookie, csrf, body: { code: '123456' } });
    assert.equal(verified.status, 200, verified.text);
    assert.equal(ctx.users.getByEmail('setup@example.com')?.mfaEnabled, true);
    assert.deepEqual(ctx.behavior.setPrefCalls, [['access:setup@example.com', true]]);

    const me = await call(ctx, 'GET', '/auth/api/me', { cookie });
    assert.equal(me.json.mfaEnabled, true);

    const missingPassword = await call(ctx, 'POST', '/auth/api/mfa/disable', { cookie, csrf, body: {} });
    assert.equal(missingPassword.status, 400);
    assert.equal(ctx.users.getByEmail('setup@example.com')?.mfaEnabled, true);

    const wrongPassword = await call(ctx, 'POST', '/auth/api/mfa/disable', {
      cookie,
      csrf,
      body: { currentPassword: 'nope' },
    });
    assert.equal(wrongPassword.status, 401);
    assert.equal(ctx.users.getByEmail('setup@example.com')?.mfaEnabled, true);

    const disabled = await call(ctx, 'POST', '/auth/api/mfa/disable', {
      cookie,
      csrf,
      body: { currentPassword: 'correct-password' },
    });
    assert.equal(disabled.status, 200, disabled.text);
    assert.equal(ctx.users.getByEmail('setup@example.com')?.mfaEnabled, false);
  } finally {
    await ctx.close();
  }
});

test('an expired access token is refreshed before a self-API call', async () => {
  const ctx = await build('open');
  try {
    ctx.behavior.expiresIn = 0;
    const { cookie } = await loginOk(ctx, 'refresh@example.com');
    const csrf = await csrfFor(ctx, cookie);
    const changed = await call(ctx, 'POST', '/auth/api/change-password', {
      cookie,
      csrf,
      body: { currentPassword: 'correct-password', newPassword: 'NewPassword1!' },
    });
    assert.equal(changed.status, 200, changed.text);
    assert.equal(ctx.behavior.refreshCalls, 1);
    assert.deepEqual(ctx.behavior.refreshUsernames, ['sub:refresh@example.com']);
    assert.equal(ctx.behavior.lastChangeToken, 'access-refreshed');
  } finally {
    await ctx.close();
  }
});

test('forgot and reset stay generic, code errors are specific, register rate-limits', async () => {
  const ctx = await build('approval');
  try {
    const forgot = await call(ctx, 'POST', '/auth/api/forgot', { body: { email: 'ghost@example.com' } });
    assert.equal(forgot.status, 200);
    assert.deepEqual(forgot.json, { ok: true });

    const mismatch = await call(ctx, 'POST', '/auth/api/reset', {
      body: { email: 'a@example.com', code: '999999', password: 'NewPassword1!' },
    });
    assert.equal(mismatch.status, 400);
    assert.equal(mismatch.json.message, "That code didn't match. Try again.");

    const expired = await call(ctx, 'POST', '/auth/api/reset', {
      body: { email: 'a@example.com', code: '111111', password: 'NewPassword1!' },
    });
    assert.equal(expired.status, 400);
    assert.match(expired.json.message, /expired/i);

    const weak = await call(ctx, 'POST', '/auth/api/reset', {
      body: { email: 'a@example.com', code: 'weak', password: 'x' },
    });
    assert.equal(weak.status, 400);
    assert.equal(weak.json.code, 'INVALID_PASSWORD');

    const reset = await call(ctx, 'POST', '/auth/api/reset', {
      body: { email: 'a@example.com', code: '123456', password: 'NewPassword1!' },
    });
    assert.equal(reset.status, 200, reset.text);

    ctx.behavior.signUpResult = { kind: 'exists' };
    for (let i = 0; i < 5; i += 1) {
      const res = await call(ctx, 'POST', '/auth/api/register', {
        body: { email: 'limited@example.com', password: 'Password1!' },
      });
      assert.equal(res.status, 200, res.text);
    }
    const sixth = await call(ctx, 'POST', '/auth/api/register', {
      body: { email: 'limited@example.com', password: 'Password1!' },
    });
    assert.equal(sixth.status, 429);
    assert.equal(sixth.json.retryable, true);
    assert.equal(ctx.behavior.signUpCalls, 5);
  } finally {
    await ctx.close();
  }
});

test('register surfaces invalid passwords without enumerating accounts', async () => {
  const ctx = await build('approval');
  try {
    ctx.behavior.signUpResult = { kind: 'invalid_password', message: 'Password must be at least 8 characters.' };
    const weak = await call(ctx, 'POST', '/auth/api/register', {
      body: { email: 'weak@example.com', password: 'x' },
    });
    assert.equal(weak.status, 400);
    assert.equal(weak.json.code, 'INVALID_PASSWORD');
    assert.equal(weak.json.message, 'Password must be at least 8 characters.');
    assert.equal(ctx.users.getByEmail('weak@example.com'), null);

    ctx.behavior.signUpResult = { kind: 'exists' };
    const exists = await call(ctx, 'POST', '/auth/api/register', {
      body: { email: 'taken@example.com', password: 'Password1!' },
    });
    assert.equal(exists.status, 200);
    assert.deepEqual(exists.json, { ok: true });
  } finally {
    await ctx.close();
  }
});

test('safeNextPath and hashIp guard redirects and audit IPs', () => {
  assert.equal(safeNextPath('/runs'), '/runs');
  assert.equal(safeNextPath('/runs?x=1'), '/runs?x=1');
  assert.equal(safeNextPath('//evil.example'), '/');
  assert.equal(safeNextPath('https://evil.example'), '/');
  assert.equal(safeNextPath('/\\evil.example'), '/');
  assert.equal(safeNextPath('/a\nb'), '/');
  assert.equal(safeNextPath(42), '/');
  assert.equal(safeNextPath(undefined), '/');
  assert.equal(hashIp('127.0.0.1'), createHash('sha256').update('127.0.0.1').digest('hex').slice(0, 32));
  assert.equal(hashIp('127.0.0.1').length, 32);
});

test('signed-out page requests redirect to /login with a validated next, and /login itself does not loop', async () => {
  const ctx = await build('open');
  try {
    const page = await call(ctx, 'GET', '/runs');
    assert.equal(page.status, 302);
    assert.equal(page.location, '/login?next=%2Fruns');
    const loginPage = await call(ctx, 'GET', '/login?next=%2Fruns');
    assert.notEqual(loginPage.status, 302);
  } finally {
    await ctx.close();
  }
});

test('the hosted-ui callback provisions like the BFF login path', async () => {
  const ctx = await build('approval');
  const original = globalThis.fetch;
  let pendingNonce = '';
  let currentEmail = 'callback@example.com';
  globalThis.fetch = async (input) => {
    if (String(input) === 'https://auth.example.test/oauth2/token') {
      const idToken = makeIdToken(currentEmail, true, { nonce: pendingNonce });
      return new Response(
        JSON.stringify({
          id_token: idToken,
          access_token: `access:${currentEmail}`,
          refresh_token: `refresh:${currentEmail}`,
          expires_in: 3600,
        }),
        { status: 200 },
      );
    }
    return original(input);
  };
  try {
    async function callbackFlow() {
      const login = await call(ctx, 'GET', '/auth/login');
      assert.equal(login.status, 302);
      const pairs = login.cookies;
      const pair = (name: string) => (pairs.find((item) => item.startsWith(`${name}=`)) ?? '').split(';')[0] ?? '';
      pendingNonce = pair('ps_oauth_nonce').slice('ps_oauth_nonce='.length);
      const state = pair('ps_oauth_state').slice('ps_oauth_state='.length);
      return call(ctx, 'GET', `/auth/callback?code=abc&state=${state}`, {
        cookie: [pair('ps_oauth_state'), pair('ps_oauth_verifier'), pair('ps_oauth_nonce')].join('; '),
      });
    }

    const pending = await callbackFlow();
    assert.equal(pending.status, 401);
    const row = ctx.users.getByEmail('callback@example.com');
    assert.equal(row?.status, 'pending');

    ctx.users.setStatus(row?.userId as string, 'active');
    const allowed = await callbackFlow();
    assert.equal(allowed.status, 302, allowed.text);
    assert.equal(allowed.location, '/');
    const cookie = sessionPair(allowed);
    assert.ok(cookie.startsWith(`${COOKIE}=`));
    const me = await call(ctx, 'GET', '/auth/api/me', { cookie });
    assert.equal(me.status, 200, me.text);
    assert.equal(me.json.email, 'callback@example.com');
    const hostedSignIn = ctx.users.auditEvents.find(
      (event) => event.type === 'login_success' && event.userId === row?.userId,
    );
    assert.ok(
      hostedSignIn,
      `missing hosted login_success: ${ctx.users.auditEvents.map((event) => event.type).join(',')}`,
    );

    currentEmail = 'ben@example.com';
    const legacy = await callbackFlow();
    assert.equal(legacy.status, 302);
    assert.equal(ctx.users.getByEmail('ben@example.com')?.role, 'admin');
  } finally {
    globalThis.fetch = original;
    await ctx.close();
  }
});

test('GET /auth/api/me works without an Origin header and is not cached', async () => {
  const ctx = await build('open');
  try {
    const { cookie } = await loginOk(ctx, 'me@example.com');
    const me = await call(ctx, 'GET', '/auth/api/me', { cookie, origin: false });
    assert.equal(me.status, 200, me.text);
    assert.equal(me.json.email, 'me@example.com');
    assert.equal(me.cacheControl, 'no-store');
  } finally {
    await ctx.close();
  }
});

test('closed registration never calls Cognito', async () => {
  const ctx = await build('closed');
  try {
    const res = await call(ctx, 'POST', '/auth/api/register', {
      body: { email: 'new@example.com', password: 'Password1!' },
    });
    assert.equal(res.status, 403);
    assert.equal(res.json.code, 'REGISTRATION_CLOSED');
    assert.equal(ctx.behavior.signUpCalls, 0);
    assert.equal(ctx.users.getByEmail('new@example.com'), null);
  } finally {
    await ctx.close();
  }
});

test('a disabled account loses its session on the next request', async () => {
  const ctx = await build('open');
  try {
    const { cookie } = await loginOk(ctx, 'gone@example.com');
    const user = ctx.users.getByEmail('gone@example.com');
    assert.ok(user);
    ctx.users.setStatus(user.userId, 'disabled');
    const me = await call(ctx, 'GET', '/auth/api/me', { cookie });
    assert.equal(me.status, 401);
    const page = await call(ctx, 'GET', '/runs', { cookie });
    assert.equal(page.status, 302);
    assert.match(page.location, /^\/login/);
  } finally {
    await ctx.close();
  }
});

test('password change and reset drop the other sessions for that account', async () => {
  const ctx = await build('open');
  try {
    const first = await loginOk(ctx, 'multi@example.com');
    const second = await loginOk(ctx, 'multi@example.com');
    const csrf = await csrfFor(ctx, first.cookie);
    const changed = await call(ctx, 'POST', '/auth/api/change-password', {
      cookie: first.cookie,
      csrf,
      body: { currentPassword: 'correct-password', newPassword: 'NewPassword1!' },
    });
    assert.equal(changed.status, 200, changed.text);
    assert.equal((await call(ctx, 'GET', '/auth/api/me', { cookie: first.cookie })).status, 200);
    assert.equal((await call(ctx, 'GET', '/auth/api/me', { cookie: second.cookie })).status, 401);

    const again = await loginOk(ctx, 'multi@example.com');
    const reset = await call(ctx, 'POST', '/auth/api/reset', {
      body: { email: 'multi@example.com', code: '123456', password: 'NewPassword1!' },
    });
    assert.equal(reset.status, 200, reset.text);
    assert.equal((await call(ctx, 'GET', '/auth/api/me', { cookie: again.cookie })).status, 401);
    assert.equal((await call(ctx, 'GET', '/auth/api/me', { cookie: first.cookie })).status, 401);
  } finally {
    await ctx.close();
  }
});

test('signing in again replaces the session cookie that was sent', async () => {
  const ctx = await build('open');
  try {
    const first = await loginOk(ctx, 'again@example.com');
    const second = await call(ctx, 'POST', '/auth/api/login', {
      cookie: first.cookie,
      body: { email: 'again@example.com', password: 'correct-password' },
    });
    assert.equal(second.status, 200, second.text);
    const next = sessionPair(second);
    assert.notEqual(next, first.cookie);
    assert.equal((await call(ctx, 'GET', '/auth/api/me', { cookie: first.cookie })).status, 401);
    assert.equal((await call(ctx, 'GET', '/auth/api/me', { cookie: next })).status, 200);
  } finally {
    await ctx.close();
  }
});

test('confirm and reset are rate limited per email', async () => {
  const ctx = await build('approval');
  try {
    for (let i = 0; i < 10; i += 1) {
      const res = await call(ctx, 'POST', '/auth/api/confirm', {
        body: { email: 'codes@example.com', code: '999999' },
      });
      assert.equal(res.status, 400, res.text);
    }
    const limited = await call(ctx, 'POST', '/auth/api/confirm', {
      body: { email: 'codes@example.com', code: '999999' },
    });
    assert.equal(limited.status, 429);
    const other = await call(ctx, 'POST', '/auth/api/confirm', {
      body: { email: 'other-codes@example.com', code: '123456' },
    });
    assert.equal(other.status, 200, other.text);

    for (let i = 0; i < 10; i += 1) {
      const res = await call(ctx, 'POST', '/auth/api/reset', {
        body: { email: 'reset-limit@example.com', code: '999999', password: 'NewPassword1!' },
      });
      assert.equal(res.status, 400, res.text);
    }
    const resetLimited = await call(ctx, 'POST', '/auth/api/reset', {
      body: { email: 'reset-limit@example.com', code: '123456', password: 'NewPassword1!' },
    });
    assert.equal(resetLimited.status, 429);
  } finally {
    await ctx.close();
  }
});

test('a failed MFA preference change does not update the account row', async () => {
  const ctx = await build('open');
  try {
    const { cookie } = await loginOk(ctx, 'mfa-fail@example.com');
    const csrf = await csrfFor(ctx, cookie);
    ctx.behavior.prefResult = { kind: 'error' };
    const verified = await call(ctx, 'POST', '/auth/api/mfa/verify-setup', { cookie, csrf, body: { code: '123456' } });
    assert.equal(verified.status, 502);
    assert.equal(ctx.users.getByEmail('mfa-fail@example.com')?.mfaEnabled, false);

    ctx.behavior.prefResult = { kind: 'ok' };
    const enabled = await call(ctx, 'POST', '/auth/api/mfa/verify-setup', { cookie, csrf, body: { code: '123456' } });
    assert.equal(enabled.status, 200, enabled.text);
    ctx.behavior.prefResult = { kind: 'error' };
    const disabled = await call(ctx, 'POST', '/auth/api/mfa/disable', {
      cookie,
      csrf,
      body: { currentPassword: 'correct-password' },
    });
    assert.equal(disabled.status, 502);
    assert.equal(ctx.users.getByEmail('mfa-fail@example.com')?.mfaEnabled, true);
  } finally {
    await ctx.close();
  }
});

test('the audit IP follows X-Forwarded-For from the loopback proxy', async () => {
  const ctx = await build('open');
  try {
    await call(ctx, 'POST', '/auth/api/login', {
      forwarded: '203.0.113.9',
      body: { email: 'ben@example.com', password: 'correct-password' },
    });
    const success = ctx.users.auditEvents.find((event) => event.type === 'login_success');
    assert.equal(success?.ipHash, hashIp('203.0.113.9'));
  } finally {
    await ctx.close();
  }
});

test('a profile picture is stored, served, and removed', async () => {
  const ctx = await build('open');
  try {
    const { cookie } = await loginOk(ctx, 'ada@example.com');
    const csrf = await csrfFor(ctx, cookie);
    const png = paddedPng(20 * 1024);
    const missing = await call(ctx, 'GET', '/auth/api/me/avatar', { cookie });
    assert.equal(missing.status, 404);

    const noCsrf = await call(ctx, 'POST', '/auth/api/me/avatar', { cookie, raw: png, contentType: 'image/png' });
    assert.equal(noCsrf.status, 403);

    const wrong = await call(ctx, 'POST', '/auth/api/me/avatar', {
      cookie,
      csrf,
      raw: Buffer.from('<svg></svg>'),
      contentType: 'image/svg+xml',
    });
    assert.equal(wrong.status, 415);
    assert.equal(wrong.json.code, 'UNSUPPORTED_MEDIA');

    const mismatch = await call(ctx, 'POST', '/auth/api/me/avatar', {
      cookie,
      csrf,
      raw: png,
      contentType: 'image/jpeg',
    });
    assert.equal(mismatch.status, 400);
    assert.equal(mismatch.json.code, 'UNSUPPORTED_IMAGE');

    const saved = await call(ctx, 'POST', '/auth/api/me/avatar', {
      cookie,
      csrf,
      raw: png,
      contentType: 'image/png',
    });
    assert.equal(saved.status, 200, saved.text);
    assert.equal(typeof saved.json.avatarRevision, 'string');
    assert.equal(ctx.users.getByEmail('ada@example.com')?.hasAvatar, true);

    const image = await call(ctx, 'GET', '/auth/api/me/avatar', { cookie });
    assert.equal(image.status, 200);
    assert.equal(image.bytes.equals(png), true);
    assert.match(image.cacheControl, /no-store/);
    assert.equal(image.nosniff, 'nosniff');
    assert.equal(image.corp, 'same-origin');

    const removed = await call(ctx, 'DELETE', '/auth/api/me/avatar', { cookie, csrf });
    assert.equal(removed.status, 200, removed.text);
    assert.equal(removed.json.avatarRevision, null);
    assert.equal((await call(ctx, 'GET', '/auth/api/me/avatar', { cookie })).status, 404);
  } finally {
    await ctx.close();
  }
});

test('avatar uploads drop metadata, reject an oversized body, and leave login at the small limit', async () => {
  const ctx = await build('open');
  try {
    const { cookie } = await loginOk(ctx, 'ada@example.com');
    const csrf = await csrfFor(ctx, cookie);
    const jpeg = await call(ctx, 'POST', '/auth/api/me/avatar', {
      cookie,
      csrf,
      raw: jpegWithExif(),
      contentType: 'image/jpeg',
    });
    assert.equal(jpeg.status, 200, jpeg.text);
    const storedJpeg = await call(ctx, 'GET', '/auth/api/me/avatar', { cookie });
    assert.equal(storedJpeg.bytes.includes(Buffer.from('GPSFAKE')), false);
    assert.equal(storedJpeg.bytes.includes(Buffer.from('Exif')), false);
    assert.match(storedJpeg.contentType, /image\/jpeg/);

    const webp = await call(ctx, 'POST', '/auth/api/me/avatar', {
      cookie,
      csrf,
      raw: webpWithExif(),
      contentType: 'image/webp',
    });
    assert.equal(webp.status, 200, webp.text);
    const storedWebp = await call(ctx, 'GET', '/auth/api/me/avatar', { cookie });
    assert.equal(storedWebp.bytes.includes(Buffer.from('GPSFAKE')), false);
    assert.match(storedWebp.contentType, /image\/webp/);

    const png = await call(ctx, 'POST', '/auth/api/me/avatar', {
      cookie,
      csrf,
      raw: pngWithComment(),
      contentType: 'image/png',
    });
    assert.equal(png.status, 200, png.text);
    const storedPng = await call(ctx, 'GET', '/auth/api/me/avatar', { cookie });
    assert.equal(storedPng.bytes.includes(Buffer.from('gps=1.2')), false);

    const tooBig = await call(ctx, 'POST', '/auth/api/me/avatar', {
      cookie,
      csrf,
      raw: Buffer.alloc(96 * 1024 + 1, 0xff),
      contentType: 'image/jpeg',
    });
    assert.equal(tooBig.status, 413);
    assert.equal(tooBig.json.code, 'PAYLOAD_TOO_LARGE');
    assert.equal(tooBig.json.message, 'That file is too large.');

    const loginBody = Buffer.alloc(8 * 1024, 0xff);
    loginBody[0] = 0xff;
    loginBody[1] = 0xd8;
    loginBody[2] = 0xff;
    const login = await call(ctx, 'POST', '/auth/api/login', { raw: loginBody, contentType: 'image/jpeg' });
    assert.equal(login.status, 415);
    assert.equal(login.json.code, 'UNSUPPORTED_MEDIA');
  } finally {
    await ctx.close();
  }
});

test('avatar writes are limited per account', async () => {
  const ctx = await build('open');
  try {
    const { cookie } = await loginOk(ctx, 'ada@example.com');
    const csrf = await csrfFor(ctx, cookie);
    const png = paddedPng(0);
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const saved = await call(ctx, 'POST', '/auth/api/me/avatar', {
        cookie,
        csrf,
        raw: png,
        contentType: 'image/png',
      });
      assert.equal(saved.status, 200, saved.text);
    }
    const limited = await call(ctx, 'DELETE', '/auth/api/me/avatar', { cookie, csrf });
    assert.equal(limited.status, 429);
    assert.equal(limited.json.code, 'RATE_LIMITED');
    assert.equal((await call(ctx, 'GET', '/auth/api/me/avatar', { cookie })).status, 200);
  } finally {
    await ctx.close();
  }
});

test('run chips follow the live account and serve that picture to a signed-in reader', async () => {
  const previousKey = process.env.TYPESAFE_API_KEY;
  process.env.TYPESAFE_API_KEY = 'synthetic-typesafe-key-do-not-leak';
  const ctx = await build('open');
  try {
    const { cookie } = await loginOk(ctx, 'ada@example.com');
    const csrf = await csrfFor(ctx, cookie);
    const me = await call(ctx, 'GET', '/auth/api/me', { cookie });
    const userId = me.json.userId as string;
    const paths = resolveDataPaths(ctx.root);
    await mkdir(paths.snapshots, { recursive: true });
    await writeFile(
      join(paths.snapshots, '2026-12-01-jev.json'),
      JSON.stringify(slateBody('2026-12-01T18:00:00.000Z', { userId, displayName: 'Stale' })),
    );
    await writeFile(
      join(paths.snapshots, '2026-12-02-jev.json'),
      JSON.stringify(slateBody('2026-12-02T18:00:00.000Z', { userId: 'gone-user', displayName: 'Old Name' })),
    );

    const listed = await call(ctx, 'GET', '/api/v1/runs', { cookie });
    assert.equal(listed.status, 200, listed.text);
    const stale = listed.json.runs.find((run: { actorUserId?: string }) => run.actorUserId === userId);
    const gone = listed.json.runs.find((run: { actorUserId?: string }) => run.actorUserId === 'gone-user');
    assert.ok(stale);
    assert.equal(stale.actorName, null);
    assert.equal(stale.actorHasAvatar, false);
    assert.equal(gone.actorName, 'Old Name');
    assert.equal(gone.actorHasAvatar, false);
    assert.equal(gone.actorAvatarRevision, null);

    const anon = await call(ctx, 'GET', `/api/v1/actors/${encodeURIComponent(userId)}/avatar`);
    assert.equal(anon.status, 401);
    const missing = await call(ctx, 'GET', `/api/v1/actors/${encodeURIComponent(userId)}/avatar`, { cookie });
    assert.equal(missing.status, 404);
    const badId = await call(ctx, 'GET', '/api/v1/actors/nope~id/avatar', { cookie });
    assert.equal(badId.status, 404);
    assert.equal(badId.text, 'Not found');

    const renamed = await call(ctx, 'PATCH', '/auth/api/me', { cookie, csrf, body: { displayName: 'Ada' } });
    assert.equal(renamed.status, 200, renamed.text);
    const named = await call(ctx, 'GET', '/api/v1/runs', { cookie });
    const ada = named.json.runs.find((run: { actorUserId?: string }) => run.actorUserId === userId);
    const stillGone = named.json.runs.find((run: { actorUserId?: string }) => run.actorUserId === 'gone-user');
    assert.equal(ada.actorName, 'Ada');
    assert.equal(stillGone.actorName, 'Old Name');

    const cleared = await call(ctx, 'PATCH', '/auth/api/me', { cookie, csrf, body: { displayName: '   ' } });
    assert.equal(cleared.status, 200, cleared.text);
    const blank = await call(ctx, 'GET', '/api/v1/runs', { cookie });
    const unnamed = blank.json.runs.find((run: { actorUserId?: string }) => run.actorUserId === userId);
    assert.equal(unnamed.actorName, null);

    const png = paddedPng(0);
    const saved = await call(ctx, 'POST', '/auth/api/me/avatar', {
      cookie,
      csrf,
      raw: png,
      contentType: 'image/png',
    });
    assert.equal(saved.status, 200, saved.text);
    const pictured = await call(ctx, 'GET', `/api/v1/runs/${stale.id}`, { cookie });
    assert.equal(pictured.status, 200, pictured.text);
    assert.equal(pictured.json.actorHasAvatar, true);
    assert.equal(pictured.json.actorAvatarRevision, saved.json.avatarRevision);
    assert.equal(pictured.json.actorName, null);

    const { cookie: other } = await loginOk(ctx, 'other@example.com');
    const shared = await call(ctx, 'GET', `/api/v1/actors/${encodeURIComponent(userId)}/avatar`, { cookie: other });
    assert.equal(shared.status, 200);
    assert.equal(shared.bytes.equals(png), true);
    assert.match(shared.contentType, /image\/png/);
    assert.match(shared.cacheControl, /no-store/);
    assert.equal(shared.nosniff, 'nosniff');
    assert.equal(shared.corp, 'same-origin');

    const started = await call(ctx, 'POST', '/api/v1/runs', {
      cookie,
      csrf,
      idempotency: `t${Date.now()}.actorRun000001`,
      body: {
        mode: 'current',
        model: 'jev',
        source: 'books',
        scope: { type: 'all' },
        includeProps: false,
        fresh: false,
      },
    });
    assert.equal(started.status, 202, started.text);
    let finished: { actorUserId?: string; actorHasAvatar?: boolean; status?: string } | null = null;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const current = await call(ctx, 'GET', `/api/v1/runs/${started.json.runId}`, { cookie });
      if (current.json?.status === 'succeeded') {
        finished = current.json;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.ok(finished);
    assert.equal(finished.actorUserId, userId);
    assert.equal(finished.actorHasAvatar, true);
  } finally {
    if (previousKey == null) delete process.env.TYPESAFE_API_KEY;
    else process.env.TYPESAFE_API_KEY = previousKey;
    await ctx.close();
  }
});

function pngChunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
  return Buffer.concat([head, data, crc]);
}

function paddedPng(pad: number): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1, 0);
  header.writeUInt32BE(1, 4);
  header[8] = 8;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('prIV', Buffer.alloc(pad, 1)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function pngWithComment(): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1, 0);
  header.writeUInt32BE(1, 4);
  header[8] = 8;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('tEXt', Buffer.from('Comment\0gps=1.2,3.4')),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function jpegWithExif(): Buffer {
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'ascii'), Buffer.from('GPSFAKE')]);
  const segment = Buffer.alloc(4 + payload.length);
  segment[0] = 0xff;
  segment[1] = 0xe1;
  segment.writeUInt16BE(payload.length + 2, 2);
  payload.copy(segment, 4);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), segment, Buffer.from([0xff, 0xd9])]);
}

function webpChunk(fourcc: string, data: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.write(fourcc, 0, 'ascii');
  header.writeUInt32LE(data.length, 4);
  const pad = data.length % 2 === 1 ? Buffer.from([0]) : Buffer.alloc(0);
  return Buffer.concat([header, data, pad]);
}

function webpWithExif(): Buffer {
  const flags = Buffer.alloc(10);
  flags[0] = 0x08;
  const body = Buffer.concat([
    webpChunk('VP8X', flags),
    webpChunk('EXIF', Buffer.from('GPSFAKE')),
    webpChunk('VP8 ', Buffer.from('frame')),
  ]);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(body.length + 4, 4);
  header.write('WEBP', 8, 'ascii');
  return Buffer.concat([header, body]);
}

function slateBody(savedAt: string, ranBy: { userId: string; displayName: string | null }) {
  return {
    schemaVersion: 1,
    savedAt,
    status: 'succeeded',
    model: 'jev',
    oddsSource: 'books',
    title: 'Games',
    groups: [],
    ranBy,
    sports: [
      {
        label: 'Football',
        leagues: [
          {
            label: 'NFL',
            games: { title: 'Games', groups: [] },
            props: { title: 'Props', groups: [] },
          },
        ],
      },
    ],
  };
}

test('user analytics stays admin-only when the account store is configured', async () => {
  const ctx = await build('open');
  try {
    // A 'user'-role account is rejected and sees no emails or audit totals.
    const { cookie: member } = await loginOk(ctx, 'member@example.com');
    const denied = await call(ctx, 'GET', '/api/v1/user-analytics', { cookie: member });
    assert.equal(denied.status, 403, denied.text);
    assert.equal(denied.json.code, 'FORBIDDEN');
    assert.equal(denied.json.message, 'User analytics is only available to administrators.');

    ctx.users.provision({
      cognitoSub: 'sub-pending-usage',
      email: 'pending@example.com',
      displayName: 'Pending',
      role: 'user',
      status: 'pending',
      source: 'test',
    });
    ctx.users.provision({
      cognitoSub: 'sub-disabled-usage',
      email: 'disabled@example.com',
      displayName: 'Disabled',
      role: 'user',
      status: 'disabled',
      source: 'test',
    });

    // The legacy allowlist account is an admin and gets the full report.
    const { cookie: admin } = await loginOk(ctx, 'ben@example.com');
    const allowed = await call(ctx, 'GET', '/api/v1/user-analytics', { cookie: admin });
    assert.equal(allowed.status, 200, allowed.text);
    assert.equal(Value.Check(UserUsageSchema, allowed.json), true);
    assert.equal(allowed.json.accountsConfigured, true);
    assert.equal(allowed.json.totals.accounts, 4);
    const emails = allowed.json.users.map((user: { email: string | null }) => user.email);
    assert.ok(emails.includes('member@example.com'));
    assert.ok(emails.includes('ben@example.com'));
    assert.ok(emails.includes('pending@example.com'));
    assert.ok(emails.includes('disabled@example.com'));
    const week = await call(ctx, 'GET', '/api/v1/user-analytics?range=7&zone=America/Chicago', { cookie: admin });
    assert.equal(week.status, 200, week.text);
    assert.equal(week.json.range, '7');
    assert.equal(Value.Check(UserUsageSchema, week.json), true);

    // The role is resolved from the store on each request: promoting an account
    // takes effect on the next call, without signing in again.
    const memberRow = ctx.users.getByEmail('member@example.com');
    assert.ok(memberRow);
    ctx.users.setRole(memberRow.userId, 'admin');
    const promoted = await call(ctx, 'GET', '/api/v1/user-analytics', { cookie: member });
    assert.equal(promoted.status, 200, promoted.text);
    assert.equal(promoted.json.totals.accounts, 4);

    // The same cookie loses access as soon as the store role changes.
    ctx.users.setRole(memberRow.userId, 'user');
    const demoted = await call(ctx, 'GET', '/api/v1/user-analytics', { cookie: member });
    assert.equal(demoted.status, 403, demoted.text);
    assert.equal(demoted.json.code, 'FORBIDDEN');
    assert.equal(demoted.json.users, undefined);

    // A disabled admin is dropped by the session hook before the route runs.
    const adminRow = ctx.users.getByEmail('ben@example.com');
    assert.ok(adminRow);
    ctx.users.setStatus(adminRow.userId, 'disabled');
    const disabled = await call(ctx, 'GET', '/api/v1/user-analytics', { cookie: admin });
    assert.equal(disabled.status, 401, disabled.text);
    assert.equal(disabled.json.code, 'UNAUTHORIZED');
    assert.equal(disabled.json.users, undefined);
  } finally {
    await ctx.close();
  }
});

test('a legacy allowlist session with no user row can read user analytics', async () => {
  const ctx = await build('open');
  const original = globalThis.fetch;
  let pendingNonce = '';
  let currentEmail = 'outsider@example.com';
  globalThis.fetch = async (input) => {
    if (String(input) === 'https://auth.example.test/oauth2/token') {
      // No `sub`: verifiers that predate it issue an email-only session.
      const idToken = makeIdToken(currentEmail, true, { nonce: pendingNonce, sub: undefined });
      return new Response(
        JSON.stringify({
          id_token: idToken,
          access_token: `access:${currentEmail}`,
          refresh_token: `refresh:${currentEmail}`,
          expires_in: 3600,
        }),
        { status: 200 },
      );
    }
    return original(input);
  };
  try {
    async function callbackFlow() {
      const login = await call(ctx, 'GET', '/auth/login');
      assert.equal(login.status, 302);
      const pairs = login.cookies;
      const pair = (name: string) => (pairs.find((item) => item.startsWith(`${name}=`)) ?? '').split(';')[0] ?? '';
      pendingNonce = pair('ps_oauth_nonce').slice('ps_oauth_nonce='.length);
      const state = pair('ps_oauth_state').slice('ps_oauth_state='.length);
      return call(ctx, 'GET', `/auth/callback?code=abc&state=${state}`, {
        cookie: [pair('ps_oauth_state'), pair('ps_oauth_verifier'), pair('ps_oauth_nonce')].join('; '),
      });
    }

    const outsider = await callbackFlow();
    assert.equal(outsider.status, 401, outsider.text);
    assert.equal(ctx.users.getByEmail('outsider@example.com'), null);

    currentEmail = 'ben@example.com';
    const legacy = await callbackFlow();
    assert.equal(legacy.status, 302, legacy.text);
    assert.equal(ctx.users.getByEmail('ben@example.com'), null);
    const cookie = sessionPair(legacy);
    assert.ok(cookie.startsWith(`${COOKIE}=`));
    const allowed = await call(ctx, 'GET', '/api/v1/user-analytics', { cookie });
    assert.equal(allowed.status, 200, allowed.text);
    assert.equal(allowed.json.accountsConfigured, true);
    assert.equal(allowed.json.totals.accounts, 0);
  } finally {
    globalThis.fetch = original;
    await ctx.close();
  }
});
