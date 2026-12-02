import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import '@fastify/cookie';

export type AuthSession = { csrf: string; email?: string };

export type CognitoConfig = {
  domain: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
};

const OPEN_PATHS = new Set(['/auth/login', '/auth/callback', '/auth/logout']);

export function cognitoFromEnv(): CognitoConfig | null {
  const domain = process.env.COGNITO_DOMAIN?.trim().replace(/\/$/, '') ?? '';
  const clientId = process.env.COGNITO_CLIENT_ID?.trim() ?? '';
  const clientSecret = process.env.COGNITO_CLIENT_SECRET?.trim() ?? '';
  const redirectUri = process.env.COGNITO_REDIRECT_URI?.trim() ?? '';
  if (!domain && !clientId && !clientSecret && !redirectUri) return null;
  if (!domain || !clientId || !clientSecret || !redirectUri) return null;
  return { domain, clientId, clientSecret, redirectUri };
}

function payload(token: string): { aud?: string; email?: string } | null {
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as { aud?: string; email?: string };
  } catch {
    return null;
  }
}

export function registerAuth(app: FastifyInstance, sessions: Map<string, AuthSession>, cognito: CognitoConfig, secure: boolean) {
  const cookieBase = { httpOnly: true, sameSite: 'lax' as const, secure };

  function issue(reply: { setCookie: Function }, email: string) {
    const id = randomBytes(24).toString('hex');
    const csrf = randomBytes(24).toString('hex');
    sessions.set(id, { csrf, email });
    reply.setCookie('ps_session', id, { ...cookieBase, path: '/' });
  }

  app.get('/auth/login', async (_request, reply) => {
    const state = randomBytes(16).toString('hex');
    reply.setCookie('ps_oauth_state', state, { ...cookieBase, path: '/auth', maxAge: 600 });
    const url = new URL(`${cognito.domain}/oauth2/authorize`);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', cognito.clientId);
    url.searchParams.set('redirect_uri', cognito.redirectUri);
    url.searchParams.set('scope', 'openid email');
    url.searchParams.set('state', state);
    return reply.redirect(url.toString());
  });

  app.get('/auth/callback', async (request, reply) => {
    const query = request.query as { code?: string; state?: string; error?: string };
    const expected = request.cookies.ps_oauth_state;
    reply.clearCookie('ps_oauth_state', { path: '/auth' });
    if (!query.code || !query.state || query.state !== expected) {
      return reply.code(400).type('text/plain').send('The sign-in attempt did not match. Start again.');
    }
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code: query.code,
      redirect_uri: cognito.redirectUri,
      client_id: cognito.clientId,
    });
    const token = await fetch(`${cognito.domain}/oauth2/token`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        authorization: `Basic ${Buffer.from(`${cognito.clientId}:${cognito.clientSecret}`).toString('base64')}`,
      },
      body,
    });
    if (!token.ok) return reply.code(401).type('text/plain').send('Sign-in was rejected.');
    const json = await token.json() as { id_token?: string };
    const claims = json.id_token ? payload(json.id_token) : null;
    if (!claims || claims.aud !== cognito.clientId || !claims.email) {
      return reply.code(401).type('text/plain').send('Sign-in was rejected.');
    }
    issue(reply, claims.email);
    return reply.redirect('/');
  });

  app.get('/auth/logout', async (request, reply) => {
    const id = request.cookies.ps_session;
    if (id) sessions.delete(id);
    reply.clearCookie('ps_session', { path: '/', httpOnly: true, sameSite: 'lax', secure });
    const url = new URL(`${cognito.domain}/logout`);
    url.searchParams.set('client_id', cognito.clientId);
    url.searchParams.set('logout_uri', new URL('/', cognito.redirectUri).toString());
    return reply.redirect(url.toString());
  });

  app.addHook('onRequest', async (request, reply) => {
    const path = request.url.split('?')[0] ?? '/';
    if (OPEN_PATHS.has(path)) return;
    const id = request.cookies.ps_session;
    const session = id ? sessions.get(id) : undefined;
    if (session?.email) return;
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
