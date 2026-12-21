import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  type AuthSession,
  dtoFromUser,
  provisionByEmail,
  provisionForAuth,
  readSession,
  revokeUserSessions,
  safeNextPath,
  sameToken,
  sessionCookieName,
  type VerifyIdToken,
} from './auth-session.js';
import { readAvatar } from './avatar.js';
import type { CognitoAuthClient, CognitoTokens } from './cognito-client.js';
import type { CognitoConfig, RegistrationMode } from './exposure.js';
import { mfaQrDataUrl } from './mfa-qr.js';
import type { AppUser, UserStore } from './users/store.js';

type CookieReply = {
  setCookie: (name: string, value: string, options: Record<string, unknown>) => void;
  clearCookie: (name: string, options: Record<string, unknown>) => void;
  code: (status: number) => { type: (value: string) => { send: (body: string) => unknown } };
  redirect: (url: string) => unknown;
  send: (body: unknown) => unknown;
};

type AccountApiDeps = {
  sessions: Map<string, AuthSession>;
  cognito: CognitoConfig;
  secure: boolean;
  origins: () => Set<string>;
  verify: VerifyIdToken;
  store: UserStore;
  client: CognitoAuthClient;
  registrationMode: RegistrationMode;
  legacyEmails: readonly string[];
  issue: (
    reply: CookieReply,
    fields: {
      userId?: string;
      role?: string;
      email: string;
      accessToken?: string;
      refreshToken?: string;
      accessTokenExpiresAt?: number;
    },
  ) => void;
  audit: (
    request: FastifyRequest,
    event: { userId?: string | null; emailNormalized?: string; type: string; detail?: Record<string, unknown> },
  ) => void;
};

/** Same-origin /auth/api/* routes. Tokens stay on the session; the browser never sees them. */
export function registerAccountApi(app: FastifyInstance, deps: AccountApiDeps) {
  const { sessions, cognito, secure, origins, verify, store, client, registrationMode, legacyEmails, issue, audit } =
    deps;

  const avatarLimit = 96 * 1024;
  for (const type of ['image/jpeg', 'image/png', 'image/webp']) {
    app.addContentTypeParser(type, { parseAs: 'buffer', bodyLimit: avatarLimit }, (_request, body, done) => {
      done(null, body);
    });
  }

  function fail(
    request: FastifyRequest,
    reply: FastifyReply,
    status: number,
    code: string,
    message: string,
    retryable = false,
  ) {
    return reply.code(status).send({ code, message, requestId: request.id, retryable, runId: null });
  }

  function originOk(request: FastifyRequest) {
    const origin = typeof request.headers.origin === 'string' ? request.headers.origin : '';
    return origin.length > 0 && origins().has(origin);
  }

  function bodyRecord(body: unknown): Record<string, unknown> | null {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
    return body as Record<string, unknown>;
  }

  function stringField(body: Record<string, unknown>, key: string, maxLength: number): string | null {
    const value = body[key];
    return typeof value === 'string' && value.length >= 1 && value.length <= maxLength ? value : null;
  }

  function emailField(body: Record<string, unknown>): string | null {
    const raw = stringField(body, 'email', 254);
    if (!raw) return null;
    const normalized = raw.trim().toLowerCase();
    return normalized.length >= 3 && normalized.includes('@') ? normalized : null;
  }

  function displayNameField(body: Record<string, unknown>): { ok: true; value: string | null } | { ok: false } {
    const value = body.displayName;
    if (value === undefined || value === null) return { ok: true, value: null };
    if (typeof value !== 'string' || value.length > 80) return { ok: false };
    const trimmed = value.trim();
    return { ok: true, value: trimmed.length > 0 ? trimmed : null };
  }

  const buckets = new Map<string, number[]>();
  const RATE_CAP = 1000;

  function recentStamps(key: string, windowMs: number) {
    const now = Date.now();
    const recent = (buckets.get(key) ?? []).filter((stamp) => now - stamp < windowMs);
    if (recent.length > 0) buckets.set(key, recent);
    else buckets.delete(key);
    return recent;
  }
  function bucketCount(key: string, windowMs: number) {
    return recentStamps(key, windowMs).length;
  }
  function recordHit(key: string, windowMs: number) {
    const recent = recentStamps(key, windowMs);
    recent.push(Date.now());
    buckets.set(key, recent);
    while (buckets.size > RATE_CAP) {
      const oldest = buckets.keys().next().value;
      if (!oldest) break;
      buckets.delete(oldest);
    }
  }
  function tryRate(entries: { key: string; windowMs: number; limit: number }[]): boolean {
    for (const entry of entries) {
      if (bucketCount(entry.key, entry.windowMs) >= entry.limit) return false;
    }
    for (const entry of entries) recordHit(entry.key, entry.windowMs);
    return true;
  }
  function rateLimited(request: FastifyRequest, reply: FastifyReply) {
    return fail(request, reply, 429, 'RATE_LIMITED', 'Too many tries. Wait a moment and try again.', true);
  }
  function invalid(request: FastifyRequest, reply: FastifyReply, message = 'Check the details and try again.') {
    return fail(request, reply, 400, 'INVALID_OPTIONS', message);
  }
  function unavailable(request: FastifyRequest, reply: FastifyReply, message = 'Sign-in is unavailable. Try again.') {
    return fail(request, reply, 502, 'AUTH_UNAVAILABLE', message, true);
  }
  function badOrigin(request: FastifyRequest, reply: FastifyReply) {
    return fail(request, reply, 403, 'BAD_ORIGIN', 'This action only accepts the local application origin.');
  }
  function badCsrf(request: FastifyRequest, reply: FastifyReply) {
    return fail(request, reply, 403, 'CSRF', 'The session token did not match. Reload the page and try again.');
  }
  function unauthenticated(request: FastifyRequest, reply: FastifyReply) {
    return fail(request, reply, 401, 'UNAUTHORIZED', 'Sign in to use Parlay Slate.');
  }
  function relogin(request: FastifyRequest, reply: FastifyReply, message = 'Sign in again to change your password.') {
    return fail(request, reply, 401, 'UNAUTHORIZED', message);
  }
  function incorrectCredentials(request: FastifyRequest, reply: FastifyReply) {
    return fail(request, reply, 401, 'UNAUTHORIZED', 'Email or password is incorrect.');
  }

  async function validAccessToken(session: { id: string } & AuthSession): Promise<string | null> {
    const stored = sessions.get(session.id) ?? session;
    const now = Date.now();
    if (stored.accessToken && stored.accessTokenExpiresAt && stored.accessTokenExpiresAt > now + 30_000) {
      return stored.accessToken;
    }
    if (!stored.refreshToken) return stored.accessToken ?? null;
    const user = stored.userId ? store.getById(stored.userId) : null;
    const username = user?.cognitoSub ?? '';
    if (!username || username.startsWith('pending:')) return null;
    try {
      const result = await client.refreshTokens(stored.refreshToken, username);
      if (result.kind !== 'tokens') return null;
      stored.accessToken = result.tokens.accessToken;
      if (result.tokens.refreshToken) stored.refreshToken = result.tokens.refreshToken;
      stored.accessTokenExpiresAt =
        result.tokens.expiresIn > 0 ? Date.now() + result.tokens.expiresIn * 1000 : Date.now() + 3600_000;
      session.accessToken = stored.accessToken;
      session.refreshToken = stored.refreshToken;
      session.accessTokenExpiresAt = stored.accessTokenExpiresAt;
      return stored.accessToken;
    } catch {
      return null;
    }
  }

  function sessionUser(request: FastifyRequest, reply: FastifyReply): ({ id: string } & AuthSession) | null {
    const session = readSession(request, sessions, secure);
    if (!session?.userId) {
      unauthenticated(request, reply);
      return null;
    }
    const user = store.getById(session.userId);
    if (user?.status !== 'active') {
      sessions.delete(session.id);
      reply.clearCookie(sessionCookieName(secure), {
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        secure,
      });
      unauthenticated(request, reply);
      return null;
    }
    return session;
  }

  function dropRequestSession(request: FastifyRequest) {
    const prior = request.cookies[sessionCookieName(secure)];
    if (prior) sessions.delete(prior);
  }

  function csrfPasses(request: FastifyRequest, session: AuthSession): boolean {
    const token = typeof request.headers['x-csrf-token'] === 'string' ? request.headers['x-csrf-token'] : '';
    return token.length > 0 && sameToken(token, session.csrf);
  }

  const LOGIN_WINDOW_MS = 15 * 60 * 1000;
  const HOUR_MS = 60 * 60 * 1000;

  function recordLoginFailure(email: string) {
    recordHit(`login-email:${email}`, LOGIN_WINDOW_MS);
  }

  async function completeTokensLogin(
    request: FastifyRequest,
    reply: FastifyReply,
    tokens: CognitoTokens,
    emailNormalized: string,
    nextRaw: unknown,
  ) {
    let claims: { email: string; sub?: string; emailVerified?: boolean } | null = null;
    try {
      claims = await verify(tokens.idToken, {
        clientId: cognito.clientId,
        nonce: null,
        domain: cognito.domain,
        ...(cognito.userPoolId ? { userPoolId: cognito.userPoolId } : {}),
      });
    } catch {
      claims = null;
    }
    if (claims?.emailVerified !== true || !claims?.sub) {
      recordLoginFailure(emailNormalized);
      audit(request, { emailNormalized, type: 'login_failure', detail: { reason: 'unverified' } });
      return incorrectCredentials(request, reply);
    }
    let user: AppUser;
    try {
      user = provisionForAuth(store, registrationMode, legacyEmails, { sub: claims.sub, email: claims.email });
    } catch {
      recordLoginFailure(emailNormalized);
      audit(request, { emailNormalized, type: 'login_failure', detail: { reason: 'provisioning' } });
      return incorrectCredentials(request, reply);
    }
    if (user.status !== 'active') {
      recordLoginFailure(emailNormalized);
      audit(request, {
        userId: user.userId,
        emailNormalized,
        type: 'login_failure',
        detail: { reason: 'not_active', status: user.status },
      });
      return incorrectCredentials(request, reply);
    }
    buckets.delete(`login-email:${emailNormalized}`);
    dropRequestSession(request);
    audit(request, { userId: user.userId, emailNormalized, type: 'login_success' });
    try {
      store.touchLogin(user.userId);
    } catch {
      // Best-effort.
    }
    issue(reply, {
      userId: user.userId,
      role: user.role,
      email: user.email,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      accessTokenExpiresAt: tokens.expiresIn > 0 ? Date.now() + tokens.expiresIn * 1000 : undefined,
    });
    return reply.code(200).send({ ok: true, location: safeNextPath(nextRaw) });
  }

  async function handleAuthResult(
    request: FastifyRequest,
    reply: FastifyReply,
    result: Awaited<ReturnType<CognitoAuthClient['initiateAuth']>>,
    emailNormalized: string,
    nextRaw: unknown,
  ) {
    switch (result.kind) {
      case 'tokens':
        return completeTokensLogin(request, reply, result.tokens, emailNormalized, nextRaw);
      case 'new_password_required':
        return reply.code(200).send({
          challenge: 'new_password_required',
          challengeSession: result.challengeSession,
          email: emailNormalized,
        });
      case 'software_token_mfa':
        return reply.code(200).send({
          challenge: 'software_token_mfa',
          challengeSession: result.challengeSession,
          email: emailNormalized,
        });
      case 'mfa_setup':
        audit(request, { emailNormalized, type: 'login_failure', detail: { reason: 'mfa_setup' } });
        return fail(request, reply, 401, 'UNAUTHORIZED', 'Additional verification is not supported yet.');
      case 'invalid_credentials':
      case 'password_reset_required':
        recordLoginFailure(emailNormalized);
        audit(request, { emailNormalized, type: 'login_failure' });
        return incorrectCredentials(request, reply);
      default:
        return unavailable(request, reply);
    }
  }

  app.post('/auth/api/register', async (request, reply) => {
    if (!originOk(request)) return badOrigin(request, reply);
    if (registrationMode === 'closed') {
      return fail(request, reply, 403, 'REGISTRATION_CLOSED', 'Registration is closed.');
    }
    const body = bodyRecord(request.body);
    if (!body) return invalid(request, reply);
    const email = emailField(body);
    const password = stringField(body, 'password', 256);
    if (!email || !password) return invalid(request, reply);
    const name = displayNameField(body);
    if (!name.ok) return invalid(request, reply);
    if (
      !tryRate([
        { key: `register:ip:${request.ip}`, windowMs: HOUR_MS, limit: 5 },
        { key: `register:email:${email}`, windowMs: HOUR_MS, limit: 5 },
      ])
    )
      return rateLimited(request, reply);
    let result: Awaited<ReturnType<CognitoAuthClient['signUp']>>;
    try {
      result = await client.signUp(email, password, name.value);
    } catch {
      result = { kind: 'error' };
    }
    if (result.kind === 'invalid_password') {
      return fail(request, reply, 400, 'INVALID_PASSWORD', result.message || 'Invalid password.');
    }
    let userId: string | undefined;
    if (result.kind === 'ok') {
      try {
        if (!store.getByEmail(email)) {
          const provisioned = provisionByEmail(store, registrationMode, legacyEmails, email, name.value, result.userId);
          userId = provisioned.userId;
        } else {
          userId = store.getByEmail(email)?.userId;
        }
      } catch {
        userId = store.getByEmail(email)?.userId;
      }
    } else if (result.kind === 'exists') {
      userId = store.getByEmail(email)?.userId;
    }
    audit(request, {
      userId,
      emailNormalized: email,
      type: 'register',
      detail: { outcome: result.kind },
    });
    return reply.code(200).send({ ok: true });
  });

  app.post('/auth/api/confirm', async (request, reply) => {
    if (!originOk(request)) return badOrigin(request, reply);
    const body = bodyRecord(request.body);
    if (!body) return invalid(request, reply);
    const email = emailField(body);
    const codeRaw = stringField(body, 'code', 64);
    if (!email || !codeRaw) return invalid(request, reply);
    const code = codeRaw.trim();
    if (!code) return invalid(request, reply);
    if (
      !tryRate([
        { key: `confirm:ip:${request.ip}`, windowMs: LOGIN_WINDOW_MS, limit: 30 },
        { key: `confirm:email:${email}`, windowMs: LOGIN_WINDOW_MS, limit: 10 },
      ])
    )
      return rateLimited(request, reply);
    let result: Awaited<ReturnType<CognitoAuthClient['confirmSignUp']>>;
    try {
      result = await client.confirmSignUp(email, code);
    } catch {
      result = { kind: 'error' };
    }
    if (result.kind === 'code_mismatch') {
      return fail(request, reply, 400, 'CODE_MISMATCH', "That code didn't match. Try again.");
    }
    if (result.kind === 'expired_code') {
      return fail(request, reply, 400, 'CODE_EXPIRED', 'That code has expired. Request a new one.');
    }
    if (result.kind === 'invalid_password') {
      return fail(request, reply, 400, 'INVALID_PASSWORD', result.message || 'Invalid password.');
    }
    if (result.kind === 'error') return unavailable(request, reply, 'Confirmation is unavailable. Try again.');
    let userId = store.getByEmail(email)?.userId;
    if (!userId) {
      try {
        userId = provisionByEmail(store, registrationMode, legacyEmails, email).userId;
      } catch {
        userId = undefined;
      }
    }
    audit(request, { userId, emailNormalized: email, type: 'confirm' });
    return reply.code(200).send({ ok: true });
  });

  app.post('/auth/api/resend-code', async (request, reply) => {
    if (!originOk(request)) return badOrigin(request, reply);
    const body = bodyRecord(request.body);
    if (!body) return invalid(request, reply);
    const email = emailField(body);
    if (!email) return invalid(request, reply);
    if (
      !tryRate([
        { key: `resend:ip:${request.ip}`, windowMs: HOUR_MS, limit: 5 },
        { key: `resend:email:${email}`, windowMs: HOUR_MS, limit: 5 },
      ])
    )
      return rateLimited(request, reply);
    try {
      await client.resendConfirmationCode(email);
    } catch {
      // Generic-ok regardless.
    }
    audit(request, {
      userId: store.getByEmail(email)?.userId,
      emailNormalized: email,
      type: 'resend_code',
    });
    return reply.code(200).send({ ok: true });
  });

  app.post('/auth/api/login', async (request, reply) => {
    if (!originOk(request)) return badOrigin(request, reply);
    const body = bodyRecord(request.body);
    if (!body) return invalid(request, reply);
    const email = emailField(body);
    if (!email) return invalid(request, reply);
    const challengeSession = stringField(body, 'challengeSession', 4096);
    const password = stringField(body, 'password', 256);
    const newPassword = stringField(body, 'newPassword', 256);
    const totpCode = stringField(body, 'totpCode', 32);
    let mode: 'password' | 'new_password' | 'mfa';
    if (body.challengeSession !== undefined) {
      if (!challengeSession) return invalid(request, reply);
      if (newPassword) mode = 'new_password';
      else if (totpCode) mode = 'mfa';
      else return invalid(request, reply);
    } else if (password) {
      mode = 'password';
    } else {
      return invalid(request, reply);
    }
    if (bucketCount(`login-email:${email}`, LOGIN_WINDOW_MS) >= 10) return rateLimited(request, reply);
    if (!tryRate([{ key: `login:ip:${request.ip}`, windowMs: LOGIN_WINDOW_MS, limit: 30 }])) {
      return rateLimited(request, reply);
    }
    let result: Awaited<ReturnType<CognitoAuthClient['initiateAuth']>>;
    try {
      if (mode === 'password') {
        result = await client.initiateAuth(email, password as string);
      } else if (mode === 'new_password') {
        result = await client.respondChallenge(email, challengeSession as string, 'NEW_PASSWORD_REQUIRED', {
          NEW_PASSWORD: newPassword as string,
        });
      } else {
        result = await client.respondChallenge(email, challengeSession as string, 'SOFTWARE_TOKEN_MFA', {
          SOFTWARE_TOKEN_MFA_CODE: totpCode as string,
        });
      }
    } catch {
      result = { kind: 'error' };
    }
    return handleAuthResult(request, reply, result, email, body.next);
  });

  app.post('/auth/api/forgot', async (request, reply) => {
    if (!originOk(request)) return badOrigin(request, reply);
    const body = bodyRecord(request.body);
    if (!body) return invalid(request, reply);
    const email = emailField(body);
    if (!email) return invalid(request, reply);
    if (
      !tryRate([
        { key: `forgot:ip:${request.ip}`, windowMs: HOUR_MS, limit: 5 },
        { key: `forgot:email:${email}`, windowMs: HOUR_MS, limit: 5 },
      ])
    )
      return rateLimited(request, reply);
    try {
      await client.forgotPassword(email);
    } catch {
      // Generic-ok regardless.
    }
    audit(request, {
      userId: store.getByEmail(email)?.userId,
      emailNormalized: email,
      type: 'forgot_requested',
    });
    return reply.code(200).send({ ok: true });
  });

  app.post('/auth/api/reset', async (request, reply) => {
    if (!originOk(request)) return badOrigin(request, reply);
    const body = bodyRecord(request.body);
    if (!body) return invalid(request, reply);
    const email = emailField(body);
    const codeRaw = stringField(body, 'code', 64);
    const password = stringField(body, 'password', 256);
    if (!email || !codeRaw || !password) return invalid(request, reply);
    const code = codeRaw.trim();
    if (!code) return invalid(request, reply);
    if (
      !tryRate([
        { key: `reset:ip:${request.ip}`, windowMs: LOGIN_WINDOW_MS, limit: 30 },
        { key: `reset:email:${email}`, windowMs: LOGIN_WINDOW_MS, limit: 10 },
      ])
    )
      return rateLimited(request, reply);
    let result: Awaited<ReturnType<CognitoAuthClient['confirmForgotPassword']>>;
    try {
      result = await client.confirmForgotPassword(email, code, password);
    } catch {
      result = { kind: 'error' };
    }
    if (result.kind === 'invalid_password') {
      return fail(request, reply, 400, 'INVALID_PASSWORD', result.message || 'Invalid password.');
    }
    if (result.kind === 'code_mismatch') {
      return fail(request, reply, 400, 'CODE_MISMATCH', "That code didn't match. Try again.");
    }
    if (result.kind === 'expired_code' || result.kind === 'already_confirmed') {
      return fail(request, reply, 400, 'CODE_EXPIRED', 'That code has expired. Request a new one.');
    }
    if (result.kind === 'error') return unavailable(request, reply, 'Password reset is unavailable. Try again.');
    const resetUser = store.getByEmail(email);
    revokeUserSessions(sessions, { userId: resetUser?.userId, email });
    audit(request, {
      userId: resetUser?.userId,
      emailNormalized: email,
      type: 'password_reset',
    });
    return reply.code(200).send({ ok: true });
  });

  app.get('/auth/api/me', async (request, reply) => {
    // Browsers omit Origin on a same-origin GET. The session cookie is SameSite=Lax.
    const session = sessionUser(request, reply);
    if (!session) return;
    const user = store.getById(session.userId as string);
    if (!user) return unauthenticated(request, reply);
    return reply.code(200).send(dtoFromUser(user));
  });

  app.patch('/auth/api/me', async (request, reply) => {
    if (!originOk(request)) return badOrigin(request, reply);
    const session = sessionUser(request, reply);
    if (!session) return;
    if (!csrfPasses(request, session)) return badCsrf(request, reply);
    const body = bodyRecord(request.body);
    if (!body) return invalid(request, reply);
    const name = displayNameField(body);
    if (!name.ok || typeof body.displayName !== 'string') return invalid(request, reply);
    const token = await validAccessToken(session).catch(() => null);
    if (token) {
      try {
        await client.updateUserAttributes(token, name.value);
      } catch {
        // Best-effort: the DB update below always runs.
      }
    }
    const user = store.updateDisplayName(session.userId as string, name.value);
    if (!user) return unauthenticated(request, reply);
    audit(request, {
      userId: user.userId,
      emailNormalized: user.emailNormalized,
      type: 'profile_updated',
    });
    return reply.code(200).send(dtoFromUser(user));
  });

  app.get('/auth/api/me/avatar', async (request, reply) => {
    const session = sessionUser(request, reply);
    if (!session) return;
    const avatar = store.getAvatar(session.userId as string);
    if (!avatar) return reply.code(404).type('text/plain').send('Not found');
    return reply.type(avatar.type).send(avatar.bytes);
  });

  app.post('/auth/api/me/avatar', { bodyLimit: avatarLimit }, async (request, reply) => {
    if (!originOk(request)) return badOrigin(request, reply);
    const session = sessionUser(request, reply);
    if (!session) return;
    if (!csrfPasses(request, session)) return badCsrf(request, reply);
    const bytes = Buffer.isBuffer(request.body)
      ? request.body
      : request.body instanceof Uint8Array
        ? Buffer.from(request.body)
        : null;
    const header = typeof request.headers['content-type'] === 'string' ? request.headers['content-type'] : undefined;
    const avatar = bytes ? readAvatar(header, bytes) : null;
    if (!avatar) {
      return fail(request, reply, 400, 'UNSUPPORTED_IMAGE', 'Use a JPEG, PNG, or WebP image under 96 KB.');
    }
    const user = store.setAvatar(session.userId as string, avatar);
    if (!user) return unauthenticated(request, reply);
    audit(request, {
      userId: user.userId,
      emailNormalized: user.emailNormalized,
      type: 'avatar_updated',
    });
    return reply.code(200).send(dtoFromUser(user));
  });

  app.delete('/auth/api/me/avatar', async (request, reply) => {
    if (!originOk(request)) return badOrigin(request, reply);
    const session = sessionUser(request, reply);
    if (!session) return;
    if (!csrfPasses(request, session)) return badCsrf(request, reply);
    const user = store.setAvatar(session.userId as string, null);
    if (!user) return unauthenticated(request, reply);
    audit(request, {
      userId: user.userId,
      emailNormalized: user.emailNormalized,
      type: 'avatar_removed',
    });
    return reply.code(200).send(dtoFromUser(user));
  });

  app.post('/auth/api/change-password', async (request, reply) => {
    if (!originOk(request)) return badOrigin(request, reply);
    const session = sessionUser(request, reply);
    if (!session) return;
    if (!csrfPasses(request, session)) return badCsrf(request, reply);
    const body = bodyRecord(request.body);
    if (!body) return invalid(request, reply);
    const currentPassword = stringField(body, 'currentPassword', 256);
    const newPassword = stringField(body, 'newPassword', 256);
    if (!currentPassword || !newPassword) return invalid(request, reply);
    const token = await validAccessToken(session).catch(() => null);
    if (!token) return relogin(request, reply);
    let result: Awaited<ReturnType<CognitoAuthClient['changePassword']>>;
    try {
      result = await client.changePassword(token, currentPassword, newPassword);
    } catch {
      result = { kind: 'error' };
    }
    if (result.kind === 'invalid_password') {
      return fail(request, reply, 400, 'INVALID_PASSWORD', result.message || 'Invalid password.');
    }
    if (result.kind === 'unauthorized') return relogin(request, reply);
    if (result.kind === 'error') return unavailable(request, reply, 'Password change is unavailable. Try again.');
    revokeUserSessions(sessions, { userId: session.userId, email: session.email }, session.id);
    audit(request, {
      userId: session.userId,
      emailNormalized: session.email,
      type: 'password_changed',
    });
    return reply.code(200).send({ ok: true });
  });

  app.post('/auth/api/mfa/setup', async (request, reply) => {
    if (!originOk(request)) return badOrigin(request, reply);
    const session = sessionUser(request, reply);
    if (!session) return;
    if (!csrfPasses(request, session)) return badCsrf(request, reply);
    const token = await validAccessToken(session).catch(() => null);
    if (!token) return relogin(request, reply);
    let result: Awaited<ReturnType<CognitoAuthClient['associateSoftwareToken']>>;
    try {
      result = await client.associateSoftwareToken(token);
    } catch {
      result = { kind: 'error' };
    }
    if (result.kind === 'unauthorized') return relogin(request, reply);
    if (result.kind === 'error') return unavailable(request, reply, 'MFA setup is unavailable. Try again.');
    const user = store.getById(session.userId as string);
    const emailAddress = user?.email ?? session.email ?? '';
    const otpauthUri = `otpauth://totp/Parlay%20Slate:${encodeURIComponent(emailAddress)}?secret=${result.secretCode}&issuer=Parlay%20Slate`;
    let qrCodeDataUrl: string;
    try {
      qrCodeDataUrl = mfaQrDataUrl(otpauthUri);
    } catch {
      return unavailable(request, reply, 'MFA setup is unavailable. Try again.');
    }
    audit(request, {
      userId: session.userId,
      emailNormalized: user?.emailNormalized ?? session.email,
      type: 'mfa_setup_started',
    });
    return reply.code(200).send({
      secretCode: result.secretCode,
      otpauthUri,
      qrCodeDataUrl,
    });
  });

  app.post('/auth/api/mfa/verify-setup', async (request, reply) => {
    if (!originOk(request)) return badOrigin(request, reply);
    const session = sessionUser(request, reply);
    if (!session) return;
    if (!csrfPasses(request, session)) return badCsrf(request, reply);
    const body = bodyRecord(request.body);
    if (!body) return invalid(request, reply);
    const codeRaw = stringField(body, 'code', 64);
    if (!codeRaw) return invalid(request, reply);
    const code = codeRaw.trim();
    if (!code) return invalid(request, reply);
    const token = await validAccessToken(session).catch(() => null);
    if (!token) return relogin(request, reply);
    let result: Awaited<ReturnType<CognitoAuthClient['verifySoftwareToken']>>;
    try {
      result = await client.verifySoftwareToken(token, code);
    } catch {
      result = { kind: 'error' };
    }
    if (result.kind === 'unauthorized') return relogin(request, reply);
    if (result.kind !== 'ok') {
      return fail(request, reply, 400, 'CODE_MISMATCH', "That code didn't match.");
    }
    let preference: Awaited<ReturnType<CognitoAuthClient['setSoftwareTokenPreference']>>;
    try {
      preference = await client.setSoftwareTokenPreference(token, true);
    } catch {
      preference = { kind: 'error' };
    }
    if (preference.kind === 'unauthorized')
      return relogin(request, reply, 'Sign in again to change authenticator settings.');
    if (preference.kind !== 'ok') return unavailable(request, reply, 'MFA setup is unavailable. Try again.');
    store.setMfaEnabled(session.userId as string, true);
    audit(request, {
      userId: session.userId,
      emailNormalized: session.email,
      type: 'mfa_enabled',
    });
    return reply.code(200).send({ ok: true });
  });

  app.post('/auth/api/mfa/disable', async (request, reply) => {
    if (!originOk(request)) return badOrigin(request, reply);
    const session = sessionUser(request, reply);
    if (!session) return;
    if (!csrfPasses(request, session)) return badCsrf(request, reply);
    const body = bodyRecord(request.body);
    if (!body) return invalid(request, reply);
    const currentPassword = stringField(body, 'currentPassword', 256);
    if (!currentPassword) return invalid(request, reply, 'Enter your current password.');
    const account = store.getById(session.userId as string);
    const email = account?.email ?? session.email;
    if (!email) return relogin(request, reply, 'Sign in again to change authenticator settings.');
    let proof: Awaited<ReturnType<CognitoAuthClient['initiateAuth']>>;
    try {
      proof = await client.initiateAuth(email, currentPassword);
    } catch {
      proof = { kind: 'error' };
    }
    if (proof.kind === 'invalid_credentials' || proof.kind === 'password_reset_required') {
      return fail(request, reply, 401, 'UNAUTHORIZED', 'Current password is incorrect.');
    }
    if (
      proof.kind !== 'tokens' &&
      proof.kind !== 'software_token_mfa' &&
      proof.kind !== 'new_password_required' &&
      proof.kind !== 'mfa_setup'
    ) {
      return unavailable(request, reply, 'MFA change is unavailable. Try again.');
    }
    const token = await validAccessToken(session).catch(() => null);
    if (!token) return relogin(request, reply, 'Sign in again to change authenticator settings.');
    let preference: Awaited<ReturnType<CognitoAuthClient['setSoftwareTokenPreference']>>;
    try {
      preference = await client.setSoftwareTokenPreference(token, false);
    } catch {
      preference = { kind: 'error' };
    }
    if (preference.kind === 'unauthorized')
      return relogin(request, reply, 'Sign in again to change authenticator settings.');
    if (preference.kind !== 'ok') return unavailable(request, reply, 'MFA change is unavailable. Try again.');
    store.setMfaEnabled(session.userId as string, false);
    audit(request, {
      userId: session.userId,
      emailNormalized: session.email,
      type: 'mfa_disabled',
    });
    return reply.code(200).send({ ok: true });
  });
}
