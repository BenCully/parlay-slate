import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import '@fastify/cookie';
import type { AuthMeDto } from '../shared/auth-contracts.js';
import type { CognitoAuthClient, CognitoTokens } from './cognito-client.js';
import type { CognitoConfig, RegistrationMode } from './exposure.js';
import { type IdTokenCheck, verifyCognitoIdToken } from './id-token.js';
import type { AppUser, UserStore } from './users/store.js';

export type { CognitoConfig, RegistrationMode } from './exposure.js';

export type AuthSession = {
  csrf: string;
  email?: string;
  createdAt: number;
  userId?: string;
  role?: string;
  accessToken?: string;
  refreshToken?: string;
  accessTokenExpiresAt?: number;
};

export const SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000;
export const SESSION_CAP = 20;

const OPEN_PATHS = new Set([
  '/auth/login',
  '/auth/callback',
  '/auth/logout',
  '/auth/api/login',
  '/auth/api/register',
  '/auth/api/confirm',
  '/auth/api/resend-code',
  '/auth/api/forgot',
  '/auth/api/reset',
]);

const AUTH_PAGE_PATHS = new Set(['/login', '/register', '/confirm-email', '/forgot-password', '/reset-password']);

export type VerifyIdToken = (
  token: string,
  expected: IdTokenCheck,
) => Promise<{ email: string; sub?: string; emailVerified?: boolean } | null>;

export function sessionCookieName(secure: boolean) {
  return secure ? '__Host-ps_session' : 'ps_session';
}

export function sameToken(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function sessionLive(session: AuthSession | undefined, now = Date.now()) {
  return !!session && now - session.createdAt < SESSION_MAX_AGE_MS;
}

export function safeNextPath(raw: unknown): string {
  if (typeof raw !== 'string') return '/';
  if (!raw.startsWith('/') || raw.startsWith('//')) return '/';
  if (raw.includes('\\')) return '/';
  for (const char of raw) {
    const code = char.charCodeAt(0);
    if (code <= 31 || code === 127) return '/';
  }
  return raw;
}

export function hashIp(ip: string): string {
  return createHash('sha256').update(ip).digest('hex').slice(0, 32);
}

function remember(sessions: Map<string, AuthSession>, id: string, session: AuthSession) {
  sessions.set(id, session);
  while (sessions.size > SESSION_CAP) {
    const oldest = sessions.keys().next().value;
    if (!oldest) break;
    sessions.delete(oldest);
  }
}

function emailAllowed(email: string, allowed: readonly string[]) {
  const value = email.trim().toLowerCase();
  return value.length > 0 && allowed.includes(value);
}

export function dtoFromUser(user: AppUser): AuthMeDto {
  return {
    userId: user.userId,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    status: user.status,
    mfaEnabled: user.mfaEnabled,
  };
}

function provisionRow(
  users: UserStore,
  mode: RegistrationMode,
  legacyEmails: readonly string[],
  cognitoSub: string,
  email: string,
  displayName?: string | null,
): AppUser {
  const bySub = cognitoSub ? users.getBySub(cognitoSub) : null;
  if (bySub) return bySub;
  const byEmail = users.getByEmail(email);
  if (byEmail) return byEmail;
  const normalizedEmail = email.trim().toLowerCase();
  const legacy = legacyEmails.some((entry) => entry.trim().toLowerCase() === normalizedEmail);
  try {
    return users.provision({
      cognitoSub,
      email,
      displayName: displayName ?? null,
      role: legacy ? 'admin' : 'user',
      status: legacy ? 'active' : mode === 'open' ? 'active' : 'pending',
      source: legacy ? 'legacy_allowlist' : 'self_signup',
    });
  } catch {
    const racedSub = cognitoSub ? users.getBySub(cognitoSub) : null;
    if (racedSub) return racedSub;
    const racedEmail = users.getByEmail(email);
    if (racedEmail) return racedEmail;
    throw new Error('provisioning failed');
  }
}

export function provisionForAuth(
  users: UserStore,
  mode: RegistrationMode,
  legacyEmails: readonly string[],
  claims: { sub: string; email: string },
  displayName?: string | null,
): AppUser {
  return provisionRow(users, mode, legacyEmails, claims.sub, claims.email, displayName);
}

function provisionByEmail(
  users: UserStore,
  mode: RegistrationMode,
  legacyEmails: readonly string[],
  email: string,
  displayName?: string | null,
  subHint?: string,
): AppUser {
  // Sign-up returns the Cognito sub as userId when known. A client (or test
  // double) that omits it still gets a pending row keyed by email; the first
  // real login re-reads by email, so the placeholder sub never misdirects.
  const sub = subHint && subHint.length > 0 ? subHint : `pending:${email.trim().toLowerCase()}`;
  return provisionRow(users, mode, legacyEmails, sub, email, displayName);
}

type CookieReply = {
  setCookie: (name: string, value: string, options: Record<string, unknown>) => void;
  clearCookie: (name: string, options: Record<string, unknown>) => void;
  code: (status: number) => { type: (value: string) => { send: (body: string) => unknown } };
  redirect: (url: string) => unknown;
  send: (body: unknown) => unknown;
};

type AuthOptions = {
  secure: boolean;
  accountEmails: readonly string[];
  origins: () => Set<string>;
  verifyIdToken?: VerifyIdToken;
  users?: UserStore | null;
  cognitoClient?: CognitoAuthClient | null;
  registrationMode?: RegistrationMode;
};

export function registerAuth(
  app: FastifyInstance,
  sessions: Map<string, AuthSession>,
  cognito: CognitoConfig,
  options: AuthOptions,
) {
  const cookieName = sessionCookieName(options.secure);
  const cookieBase = {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: options.secure,
    path: '/',
  };
  const verify = options.verifyIdToken ?? verifyCognitoIdToken;
  const users = options.users ?? null;
  const cognitoClient = options.cognitoClient ?? null;
  const registrationMode: RegistrationMode = options.registrationMode ?? 'approval';
  const legacyEmails = options.accountEmails;

  function issue(
    reply: CookieReply,
    fields: {
      userId?: string;
      role?: string;
      email: string;
      accessToken?: string;
      refreshToken?: string;
      accessTokenExpiresAt?: number;
    },
  ) {
    const id = randomBytes(24).toString('hex');
    const csrf = randomBytes(24).toString('hex');
    remember(sessions, id, {
      csrf,
      email: fields.email,
      createdAt: Date.now(),
      userId: fields.userId,
      role: fields.role,
      accessToken: fields.accessToken,
      refreshToken: fields.refreshToken,
      accessTokenExpiresAt: fields.accessTokenExpiresAt,
    });
    reply.setCookie(cookieName, id, { ...cookieBase, maxAge: SESSION_MAX_AGE_MS / 1000 });
  }

  function auditBestEffort(
    store: UserStore,
    request: FastifyRequest,
    event: { userId?: string | null; emailNormalized?: string; type: string; detail?: Record<string, unknown> },
  ) {
    try {
      store.audit({
        userId: event.userId ?? null,
        emailNormalized: event.emailNormalized,
        type: event.type,
        ipHash: hashIp(request.ip ?? ''),
        detail: event.detail ?? null,
      });
    } catch {
      // Audit writes never block auth.
    }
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
    return origin.length > 0 && options.origins().has(origin);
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

  app.get('/auth/login', async (_request, reply) => {
    const state = randomBytes(16).toString('hex');
    const verifier = randomBytes(32).toString('base64url');
    const nonce = randomBytes(16).toString('hex');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const oauth = { ...cookieBase, path: '/auth', maxAge: 600 };
    reply.setCookie('ps_oauth_state', state, oauth);
    reply.setCookie('ps_oauth_verifier', verifier, oauth);
    reply.setCookie('ps_oauth_nonce', nonce, oauth);
    const url = new URL(`${cognito.domain}/oauth2/authorize`);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', cognito.clientId);
    url.searchParams.set('redirect_uri', cognito.redirectUri);
    url.searchParams.set('scope', 'openid email offline_access');
    url.searchParams.set('state', state);
    url.searchParams.set('nonce', nonce);
    url.searchParams.set('code_challenge', challenge);
    url.searchParams.set('code_challenge_method', 'S256');
    return reply.redirect(url.toString());
  });

  app.get('/auth/callback', async (request, reply) => {
    const query = request.query as { code?: string; state?: string; error?: string };
    const expected = request.cookies.ps_oauth_state;
    const verifier = request.cookies.ps_oauth_verifier;
    const nonce = request.cookies.ps_oauth_nonce;
    reply.clearCookie('ps_oauth_state', { path: '/auth' });
    reply.clearCookie('ps_oauth_verifier', { path: '/auth' });
    reply.clearCookie('ps_oauth_nonce', { path: '/auth' });
    if (!query.code || !query.state || !verifier || !nonce || query.state !== expected) {
      return reply.code(400).type('text/plain').send('The sign-in attempt did not match. Start again.');
    }
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code: query.code,
      redirect_uri: cognito.redirectUri,
      client_id: cognito.clientId,
      code_verifier: verifier,
    });
    let token: Response;
    try {
      token = await fetch(`${cognito.domain}/oauth2/token`, {
        method: 'POST',
        redirect: 'manual',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          authorization: `Basic ${Buffer.from(`${cognito.clientId}:${cognito.clientSecret}`).toString('base64')}`,
        },
        body,
      });
    } catch {
      return reply.code(401).type('text/plain').send('Sign-in was rejected.');
    }
    if (token.status >= 300 && token.status < 400)
      return reply.code(401).type('text/plain').send('Sign-in was rejected.');
    if (!token.ok) return reply.code(401).type('text/plain').send('Sign-in was rejected.');
    const json = (await token.json()) as {
      id_token?: string;
      access_token?: string;
      refresh_token?: string;
      expires_in?: unknown;
    };
    const claims = json.id_token
      ? await verify(json.id_token, { clientId: cognito.clientId, nonce, domain: cognito.domain }).catch(() => null)
      : null;
    if (!claims) {
      return reply.code(401).type('text/plain').send('Sign-in was rejected.');
    }
    const accessTokenExpiresAt =
      typeof json.expires_in === 'number' && json.expires_in > 0 ? Date.now() + json.expires_in * 1000 : undefined;
    const tokenFields = {
      accessToken: typeof json.access_token === 'string' ? json.access_token : undefined,
      refreshToken: typeof json.refresh_token === 'string' ? json.refresh_token : undefined,
      accessTokenExpiresAt,
    };
    if (users && claims.sub) {
      let user: AppUser;
      try {
        user = provisionForAuth(users, registrationMode, legacyEmails, { sub: claims.sub, email: claims.email });
      } catch {
        return reply.code(401).type('text/plain').send('Sign-in was rejected.');
      }
      if (user.status !== 'active') {
        return reply.code(401).type('text/plain').send('Sign-in was rejected.');
      }
      try {
        users.touchLogin(user.userId);
      } catch {
        // Best-effort.
      }
      issue(reply, { userId: user.userId, role: user.role, email: user.email, ...tokenFields });
      return reply.redirect('/');
    }
    // Legacy allowlist path. Verifiers that predate `sub` (the existing
    // public-host test doubles) land here with an email-only session.
    if (!emailAllowed(claims.email, options.accountEmails)) {
      return reply.code(401).type('text/plain').send('Sign-in was rejected.');
    }
    issue(reply, { email: claims.email, ...tokenFields });
    return reply.redirect('/');
  });

  app.get('/auth/logout', async (_request, reply) => {
    return reply.code(405).type('text/plain').send('Sign out from the account control.');
  });

  app.post('/auth/logout', async (request, reply) => {
    const origin = typeof request.headers.origin === 'string' ? request.headers.origin : '';
    if (!origin || !options.origins().has(origin)) {
      return reply.code(403).type('text/plain').send('Sign-out was rejected.');
    }
    const type = typeof request.headers['content-type'] === 'string' ? request.headers['content-type'] : '';
    if (!type.startsWith('application/json')) {
      return reply.code(415).type('text/plain').send('Sign-out was rejected.');
    }
    const id = request.cookies[cookieName];
    const session = id ? sessions.get(id) : undefined;
    const token = typeof request.headers['x-csrf-token'] === 'string' ? request.headers['x-csrf-token'] : '';
    if (!id || !sessionLive(session) || !session || !sameToken(token, session.csrf)) {
      return reply.code(403).type('text/plain').send('Sign-out was rejected.');
    }
    sessions.delete(id);
    reply.clearCookie(cookieName, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: options.secure,
    });
    if (users && session.userId) {
      auditBestEffort(users, request, { userId: session.userId, emailNormalized: session.email, type: 'logout' });
    }
    if (cognitoClient && session.accessToken) {
      try {
        await cognitoClient.globalSignOut(session.accessToken);
      } catch {
        // Best-effort: the local session is already gone.
      }
    }
    const url = new URL(`${cognito.domain}/logout`);
    url.searchParams.set('client_id', cognito.clientId);
    url.searchParams.set('logout_uri', new URL('/', cognito.redirectUri).toString());
    return reply.send({ location: url.toString() });
  });

  if (users && cognitoClient) {
    const store = users;
    const client = cognitoClient;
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
    function relogin(request: FastifyRequest, reply: FastifyReply) {
      return fail(request, reply, 401, 'UNAUTHORIZED', 'Sign in again to change your password.');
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
      try {
        const result = await client.refreshTokens(stored.refreshToken, stored.email ?? '');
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
      const session = readSession(request, sessions, options.secure);
      if (!session?.userId) {
        unauthenticated(request, reply);
        return null;
      }
      return session;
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
        claims = await verify(tokens.idToken, { clientId: cognito.clientId, nonce: null, domain: cognito.domain });
      } catch {
        claims = null;
      }
      if (claims?.emailVerified !== true || !claims?.sub) {
        recordLoginFailure(emailNormalized);
        auditBestEffort(store, request, { emailNormalized, type: 'login_failure', detail: { reason: 'unverified' } });
        return incorrectCredentials(request, reply);
      }
      let user: AppUser;
      try {
        user = provisionForAuth(store, registrationMode, legacyEmails, { sub: claims.sub, email: claims.email });
      } catch {
        recordLoginFailure(emailNormalized);
        auditBestEffort(store, request, { emailNormalized, type: 'login_failure', detail: { reason: 'provisioning' } });
        return incorrectCredentials(request, reply);
      }
      if (user.status !== 'active') {
        recordLoginFailure(emailNormalized);
        auditBestEffort(store, request, {
          userId: user.userId,
          emailNormalized,
          type: 'login_failure',
          detail: { reason: 'not_active', status: user.status },
        });
        return incorrectCredentials(request, reply);
      }
      buckets.delete(`login-email:${emailNormalized}`);
      auditBestEffort(store, request, { userId: user.userId, emailNormalized, type: 'login_success' });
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
          auditBestEffort(store, request, { emailNormalized, type: 'login_failure', detail: { reason: 'mfa_setup' } });
          return fail(request, reply, 401, 'UNAUTHORIZED', 'Additional verification is not supported yet.');
        case 'invalid_credentials':
        case 'password_reset_required':
          recordLoginFailure(emailNormalized);
          auditBestEffort(store, request, { emailNormalized, type: 'login_failure' });
          return incorrectCredentials(request, reply);
        default:
          return unavailable(request, reply);
      }
    }

    app.post('/auth/api/register', async (request, reply) => {
      if (!originOk(request)) return badOrigin(request, reply);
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
            const provisioned = provisionByEmail(
              store,
              registrationMode,
              legacyEmails,
              email,
              name.value,
              result.userId,
            );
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
      auditBestEffort(store, request, {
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
      auditBestEffort(store, request, { userId, emailNormalized: email, type: 'confirm' });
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
      auditBestEffort(store, request, {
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
      auditBestEffort(store, request, {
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
      auditBestEffort(store, request, {
        userId: store.getByEmail(email)?.userId,
        emailNormalized: email,
        type: 'password_reset',
      });
      return reply.code(200).send({ ok: true });
    });

    app.get('/auth/api/me', async (request, reply) => {
      if (!originOk(request)) return badOrigin(request, reply);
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
      auditBestEffort(store, request, {
        userId: user.userId,
        emailNormalized: user.emailNormalized,
        type: 'profile_updated',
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
      auditBestEffort(store, request, {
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
      auditBestEffort(store, request, {
        userId: session.userId,
        emailNormalized: user?.emailNormalized ?? session.email,
        type: 'mfa_setup_started',
      });
      return reply.code(200).send({
        secretCode: result.secretCode,
        otpauthUri: `otpauth://totp/Parlay%20Slate:${encodeURIComponent(emailAddress)}?secret=${result.secretCode}&issuer=Parlay%20Slate`,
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
      try {
        await client.setSoftwareTokenPreference(token, true);
      } catch {
        // The verified enrollment still records below.
      }
      store.setMfaEnabled(session.userId as string, true);
      auditBestEffort(store, request, {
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
      const token = await validAccessToken(session).catch(() => null);
      if (token) {
        try {
          await client.setSoftwareTokenPreference(token, false);
        } catch {
          // Best-effort.
        }
      }
      store.setMfaEnabled(session.userId as string, false);
      auditBestEffort(store, request, {
        userId: session.userId,
        emailNormalized: session.email,
        type: 'mfa_disabled',
      });
      return reply.code(200).send({ ok: true });
    });
  }

  app.addHook('onRequest', async (request, reply) => {
    const path = request.url.split('?')[0] ?? '/';
    if (OPEN_PATHS.has(path)) return;
    const usersMode = !!users;
    if (
      usersMode &&
      (AUTH_PAGE_PATHS.has(path) ||
        path.startsWith('/assets/') ||
        path === '/favicon.svg' ||
        path === '/apple-touch-icon.png')
    )
      return;
    const id = request.cookies[cookieName];
    const session = id ? sessions.get(id) : undefined;
    if (id && session && !sessionLive(session)) sessions.delete(id);
    const legacySession = !!session?.email && emailAllowed(session.email, legacyEmails);
    const valid = sessionLive(session) && (usersMode ? !!session?.userId || legacySession : !!session?.email);
    if (valid) return;
    if (path.startsWith('/api/') || path.startsWith('/auth/api/')) {
      return reply.code(401).send({
        code: 'UNAUTHORIZED',
        message: 'Sign in to use Parlay Slate.',
        requestId: request.id,
        retryable: false,
        runId: null,
      });
    }
    return reply.redirect(usersMode ? `/login?next=${encodeURIComponent(safeNextPath(path))}` : '/auth/login');
  });
}

export function readSession(
  request: { cookies: Record<string, string | undefined> },
  sessions: Map<string, AuthSession>,
  secure: boolean,
) {
  const id = request.cookies[sessionCookieName(secure)];
  const session = id ? sessions.get(id) : undefined;
  if (!id || !sessionLive(session) || !session) {
    if (id && session) sessions.delete(id);
    return null;
  }
  return { id, ...session };
}
