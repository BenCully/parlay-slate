import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import '@fastify/cookie';
import { verifyCognitoIdToken, type IdTokenCheck } from './id-token.js';

export type { CognitoConfig } from './exposure.js';
import type { CognitoConfig } from './exposure.js';

export type AuthSession = { csrf: string; email?: string; createdAt: number };

export const SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000;
export const SESSION_CAP = 20;

const OPEN_PATHS = new Set(['/auth/login', '/auth/callback', '/auth/logout']);

export type VerifyIdToken = (token: string, expected: IdTokenCheck) => Promise<{ email: string } | null>;

export function sessionCookieName(secure: boolean) {
  return secure ? '__Host-ps_session' : 'ps_session';
}

export function sameToken(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function sessionLive(session: AuthSession | undefined, now = Date.now()) {
  return !!session && now - session.createdAt < SESSION_MAX_AGE_MS;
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

type CookieReply = {
  setCookie: (name: string, value: string, options: Record<string, unknown>) => void;
  clearCookie: (name: string, options: Record<string, unknown>) => void;
  code: (status: number) => { type: (value: string) => { send: (body: string) => unknown } };
  redirect: (url: string) => unknown;
  send: (body: unknown) => unknown;
};

export function registerAuth(
  app: FastifyInstance,
  sessions: Map<string, AuthSession>,
  cognito: CognitoConfig,
  options: {
    secure: boolean;
    accountEmails: readonly string[];
    origins: () => Set<string>;
    verifyIdToken?: VerifyIdToken;
  },
) {
  const cookieName = sessionCookieName(options.secure);
  const cookieBase = {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: options.secure,
    path: '/',
  };
  const verify = options.verifyIdToken ?? verifyCognitoIdToken;

  function issue(reply: CookieReply, email: string) {
    const id = randomBytes(24).toString('hex');
    const csrf = randomBytes(24).toString('hex');
    remember(sessions, id, { csrf, email, createdAt: Date.now() });
    reply.setCookie(cookieName, id, { ...cookieBase, maxAge: SESSION_MAX_AGE_MS / 1000 });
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
    const json = (await token.json()) as { id_token?: string };
    const claims = json.id_token
      ? await verify(json.id_token, { clientId: cognito.clientId, nonce, domain: cognito.domain })
      : null;
    if (!claims || !emailAllowed(claims.email, options.accountEmails)) {
      return reply.code(401).type('text/plain').send('Sign-in was rejected.');
    }
    issue(reply, claims.email);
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
    const url = new URL(`${cognito.domain}/logout`);
    url.searchParams.set('client_id', cognito.clientId);
    url.searchParams.set('logout_uri', new URL('/', cognito.redirectUri).toString());
    return reply.send({ location: url.toString() });
  });

  app.addHook('onRequest', async (request, reply) => {
    const path = request.url.split('?')[0] ?? '/';
    if (OPEN_PATHS.has(path)) return;
    const id = request.cookies[cookieName];
    const session = id ? sessions.get(id) : undefined;
    if (session && !sessionLive(session)) sessions.delete(id!);
    if (sessionLive(session) && session?.email) return;
    if (path.startsWith('/api/')) {
      return reply.code(401).send({
        code: 'UNAUTHORIZED',
        message: 'Sign in to use Parlay Slate.',
        requestId: request.id,
        retryable: false,
        runId: null,
      });
    }
    return reply.redirect('/auth/login');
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
