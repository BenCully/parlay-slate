import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../../server/app.js';
import { hashIp, provisionForAuth, safeNextPath } from '../../server/auth.js';
import { provisionByEmail } from '../../server/auth-session.js';
import type { CognitoAuthClient, SignUpResult, SimpleResult } from '../../server/cognito-client.js';
import type { RegistrationMode } from '../../server/exposure.js';
import { mfaQrDataUrl } from '../../server/mfa-qr.js';
import { createMemoryUserStore } from '../../server/users/store.js';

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
  return { app, users, behavior, port, close };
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
    const png = Buffer.alloc(20 * 1024, 0x01);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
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

    const removed = await call(ctx, 'DELETE', '/auth/api/me/avatar', { cookie, csrf });
    assert.equal(removed.status, 200, removed.text);
    assert.equal(removed.json.avatarRevision, null);
    assert.equal((await call(ctx, 'GET', '/auth/api/me/avatar', { cookie })).status, 404);
  } finally {
    await ctx.close();
  }
});
