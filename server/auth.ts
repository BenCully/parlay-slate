import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import '@fastify/cookie';
import { registerAccountApi } from './auth-routes.js';
import {
  type AuthSession,
  emailAllowed,
  hashIp,
  provisionForAuth,
  remember,
  revokeUserSessions,
  SESSION_MAX_AGE_MS,
  safeNextPath,
  sameToken,
  sessionCookieName,
  sessionLive,
  type VerifyIdToken,
} from './auth-session.js';
import type { CognitoAuthClient } from './cognito-client.js';
import type { CognitoConfig, RegistrationMode } from './exposure.js';
import { verifyCognitoIdToken } from './id-token.js';
import type { AppUser, UserStore } from './users/store.js';

export type { AuthSession, VerifyIdToken } from './auth-session.js';
export {
  dtoFromUser,
  hashIp,
  provisionForAuth,
  readSession,
  SESSION_CAP,
  SESSION_MAX_AGE_MS,
  safeNextPath,
  sameToken,
  sessionCookieName,
} from './auth-session.js';
export type { CognitoConfig } from './exposure.js';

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
  // The host restore script polls this with no session.
  '/api/v1/health',
  // Browser config only: web DSN, Umami origin, website id, replay flag.
  // Signed-out pages such as /login must be able to report a crash.
  '/api/v1/telemetry',
]);

const AUTH_PAGE_PATHS = new Set(['/login', '/register', '/confirm-email', '/forgot-password', '/reset-password']);

export async function registerAuth(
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

  function tokenCheck(nonce: string | null) {
    return {
      clientId: cognito.clientId,
      nonce,
      domain: cognito.domain,
      ...(cognito.userPoolId ? { userPoolId: cognito.userPoolId } : {}),
    };
  }

  function dropRequestSession(request: FastifyRequest) {
    const prior = request.cookies[cookieName];
    if (prior) sessions.delete(prior);
  }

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
    url.searchParams.set('scope', 'openid email');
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
    if (!query.code || !query.state || !expected || !verifier || !nonce || !sameToken(query.state, expected)) {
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
    const claims = json.id_token ? await verify(json.id_token, tokenCheck(nonce)).catch(() => null) : null;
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
      auditBestEffort(users, request, {
        userId: user.userId,
        emailNormalized: user.emailNormalized,
        type: 'login_success',
      });
      dropRequestSession(request);
      issue(reply, { userId: user.userId, role: user.role, email: user.email, ...tokenFields });
      return reply.redirect('/');
    }
    // Legacy allowlist path. Verifiers that predate `sub` (the existing
    // public-host test doubles) land here with an email-only session.
    if (!emailAllowed(claims.email, options.accountEmails)) {
      return reply.code(401).type('text/plain').send('Sign-in was rejected.');
    }
    dropRequestSession(request);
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
    revokeUserSessions(sessions, { userId: session.userId, email: session.email });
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
    await registerAccountApi(app, {
      sessions,
      cognito,
      secure: options.secure,
      origins: options.origins,
      verify,
      store,
      client: cognitoClient,
      registrationMode,
      legacyEmails,
      issue,
      audit: (request, event) => auditBestEffort(store, request, event),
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
    let session = id ? sessions.get(id) : undefined;
    if (id && session && !sessionLive(session)) {
      sessions.delete(id);
      session = undefined;
    }
    if (users && id && session?.userId && sessionLive(session)) {
      const row = users.getById(session.userId);
      if (row?.status !== 'active') {
        sessions.delete(id);
        session = undefined;
        reply.clearCookie(cookieName, {
          path: '/',
          httpOnly: true,
          sameSite: 'lax',
          secure: options.secure,
        });
      }
    }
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
