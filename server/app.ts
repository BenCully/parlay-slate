import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import type { Dirent } from 'node:fs';
import { access, lstat, readdir, readFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { promisify } from 'node:util';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import Fastify, { type FastifyReply } from 'fastify';
import { envIs, envSnapshot, envValue, setEnv } from '../core/env.js';
import { type DataPaths, resolveDataPaths } from '../core/paths.js';
import { defaultRisk, riskCeiling } from '../core/risk-env.js';
import { playwrightState } from '../intelligence/browser-resolver.js';
import type { ReviewDb } from '../review/db.js';
import type { AuthMeDto } from '../shared/auth-contracts.js';
import { type ApiError, CapabilitiesSchema, HealthSchema } from '../shared/contracts.js';
import { TelemetryConfigSchema } from '../shared/telemetry-contracts.js';
import { registerAnalyticsRoutes } from './analytics-routes.js';
import {
  type AuthSession,
  dtoFromUser,
  readSession,
  registerAuth,
  SESSION_CAP,
  SESSION_MAX_AGE_MS,
  sameToken,
  sessionCookieName,
  type VerifyIdToken,
} from './auth.js';
import { trustHostProxy } from './auth-session.js';
import { type CatalogEntry, listCatalog } from './catalog.js';
import { type CognitoAuthClient, createCognitoAuthClient } from './cognito-client.js';
import {
  type CognitoConfig,
  cognitoDomainError,
  cognitoFields,
  isLoopbackHost,
  isNodeTest,
  parseAccountEmails,
  parseRegistrationMode,
  type RegistrationMode,
  redirectUriError,
} from './exposure.js';
import { registerParlayRoutes } from './intelligence-routes.js';
import { CLOCK_SKEW_MS, JobSupervisor, SUBMISSION_TTL_MS } from './jobs.js';
import { registerReviewRoutes } from './review-routes.js';
import { modelChoices, registerRunsRoutes, sportCatalog } from './routes/runs.js';
import { registerSavedRoutes } from './routes/saved.js';
import { seal } from './seal.js';
import { captureServerError } from './telemetry.js';
import {
  browserTelemetryConfig,
  contentSecurityPolicy,
  injectTelemetryMeta,
  publishTelemetryFlag,
  telemetryConfigured,
  telemetryOrigins,
} from './telemetry-config.js';
import { registerUserUsageRoutes } from './user-usage-routes.js';
import { createSqliteUserStore } from './users/sqlite-store.js';
import type { UserStore } from './users/store.js';

const execFileAsync = promisify(execFile);

type CookieReply = {
  setCookie: (
    name: string,
    value: string,
    options: { httpOnly: boolean; sameSite: 'lax'; path: string; secure: boolean; maxAge: number },
  ) => unknown;
};

type MutationReply = CookieReply & {
  code: (status: number) => { send: (body: unknown) => unknown };
};

/** Paths the browser app renders. One segment, matching web/src/app/App.tsx. */
const CLIENT_EXACT = new Set([
  '/',
  '/runs',
  '/runs/new',
  '/compare',
  '/saved-odds',
  '/settings',
  // /settings/ui-lab is a Vite-only scratch pad. It stays off this list so the built server 404s it.
  '/parlay-intelligence',
  '/review',
  '/analytics',
  '/user-analytics',
  '/account',
  '/login',
  '/register',
  '/confirm-email',
  '/forgot-password',
  '/reset-password',
]);
const CLIENT_ONE = [
  /^\/runs\/[^/]+$/,
  /^\/parlay-intelligence\/[^/]+$/,
  /^\/review\/runs\/[^/]+$/,
  /^\/analytics\/(football|soccer|hockey|basketball|baseball|f1)$/,
];

function isClientRoute(path: string) {
  const clean = path.length > 1 ? path.replace(/\/+$/, '') : path;
  if (CLIENT_EXACT.has(clean)) return true;
  return CLIENT_ONE.some((pattern) => pattern.test(clean));
}

async function sendPublicFile(reply: FastifyReply, file: string, type: string) {
  try {
    const body = await readFile(file);
    return reply.type(type).header('Cache-Control', 'public, max-age=86400').send(body);
  } catch {
    return reply.code(404).type('text/plain').send('Not found');
  }
}

type Session = AuthSession;

export type AppOptions = {
  dataRoot?: string;
  devOrigin?: string | null;
  publicHost?: string | null;
  cognito?: CognitoConfig | null;
  // Test-only escape hatch for the public-host-without-Cognito refusal in
  // createApp. Production callers (server/index.ts) must never set this.
  allowPublicHostWithoutAuth?: boolean;
  accountEmail?: string | null;
  accountEmails?: readonly string[] | null;
  verifyIdToken?: VerifyIdToken;
  webRoot?: string | null;
  engine?: 'real' | 'fake';
  heartbeatMs?: number;
  users?: UserStore | null;
  cognitoClient?: CognitoAuthClient | null;
  registrationMode?: RegistrationMode;
  usersDbFile?: string;
};

/** `parlay.auth.us-east-1.amazoncognito.com` -> `us-east-1`. Test hosts return null. */
function regionFromDomain(domain: string): string | null {
  try {
    const host = new URL(domain).hostname.toLowerCase();
    const match = /.*\.auth\.([a-z0-9-]+)\.amazoncognito\.com$/.exec(host);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

function dtoForSessionUser(users: UserStore | null, userId: string | undefined): AuthMeDto | null {
  if (!users || !userId) return null;
  const user = users.getById(userId);
  return user ? dtoFromUser(user) : null;
}

/** ngrok's public host. A lookalike such as ngrok-free.app.evil.example does not match. */
function isTunnelHost(host: string) {
  const name = host.replace(/:\d+$/, '').toLowerCase();
  return /^(?:[a-z0-9-]+\.)+(?:ngrok-free\.app|ngrok-free\.dev|ngrok\.app|ngrok\.io|ngrok\.dev)$/.test(name);
}

function isTunnelOrigin(origin: string) {
  try {
    const url = new URL(origin);
    return (
      url.protocol === 'https:' &&
      isTunnelHost(url.host) &&
      url.username === '' &&
      url.pathname === '/' &&
      url.search === ''
    );
  } catch {
    return false;
  }
}

function configuredCognito(options: AppOptions, publicHost: string): CognitoConfig | null {
  if (options.cognito === null) return null;
  const fields = cognitoFields(envSnapshot());
  const cognito =
    options.cognito === undefined
      ? fields.COGNITO_DOMAIN && fields.COGNITO_CLIENT_ID && fields.COGNITO_CLIENT_SECRET && fields.COGNITO_REDIRECT_URI
        ? {
            domain: fields.COGNITO_DOMAIN,
            clientId: fields.COGNITO_CLIENT_ID,
            clientSecret: fields.COGNITO_CLIENT_SECRET,
            redirectUri: fields.COGNITO_REDIRECT_URI,
          }
        : null
      : options.cognito;
  if (!cognito) {
    const names = ['COGNITO_DOMAIN', 'COGNITO_CLIENT_ID', 'COGNITO_CLIENT_SECRET', 'COGNITO_REDIRECT_URI'] as const;
    const present = names.filter((name) => fields[name]);
    const missing = names.filter((name) => !fields[name]);
    if (present.length && missing.length)
      throw new Error(`Refusing to start. Cognito is only partly set. Missing ${missing.join(', ')}.`);
    return null;
  }
  const domainError = cognitoDomainError(cognito.domain);
  if (domainError) throw new Error(domainError);
  if (publicHost) {
    const redirectError = redirectUriError(cognito.redirectUri, publicHost);
    if (redirectError) throw new Error(redirectError);
  }
  return cognito;
}

/** A leftover PARLAY_ENGINE=fake on a public host must not skip the books and the model. */
function selectEngine(options: AppOptions, publicHost: string): 'real' | 'fake' {
  if (options.engine) return options.engine;
  if (!envIs('PARLAY_ENGINE', 'fake')) return 'real';
  const loopback = isLoopbackHost(envValue('HOST') || '127.0.0.1');
  const test = envIs('PARLAY_E2E', '1') || isNodeTest();
  if (!publicHost && loopback && test) return 'fake';
  console.error('Ignoring PARLAY_ENGINE=fake. The fake engine runs only in a local test.');
  return 'real';
}

function apiError(
  code: string,
  message: string,
  requestId: string,
  retryable = false,
  runId: string | null = null,
): ApiError {
  return { code, message, requestId, retryable, runId };
}

async function curlState() {
  try {
    await execFileAsync('curl', ['--version'], { timeout: 2000 });
    return 'present' as const;
  } catch {
    return 'missing' as const;
  }
}

/** Newest top-level file mtime in a cache dir, as ISO, or null when missing/empty/unreadable. */
async function newestMtimeIso(dir: string): Promise<string | null> {
  // Bootstrap runs on every page load; cache dirs hold thousands of files.
  // The diagnostics value only feeds the Settings page, so a short memo is
  // honest enough and keeps the scan off the bootstrap hot path. Null
  // results are never memoized: an empty cache dir fills up on the first
  // run, and the next bootstrap must see that immediately.
  const cached = newestMtimeCache.get(dir);
  if (cached && cached.value !== null && Date.now() - cached.at < 15_000) return cached.value;
  let entries: Dirent[];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  let newest: number | null = null;
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.isSymbolicLink() || !entry.isFile()) continue;
    try {
      const stat = await lstat(join(dir, entry.name));
      if (stat.isFile()) newest = newest === null ? stat.mtimeMs : Math.max(newest, stat.mtimeMs);
    } catch {
      // A file that disappears during the scan is not counted.
    }
  }
  const value = newest === null ? null : new Date(newest).toISOString();
  if (value !== null) newestMtimeCache.set(dir, { at: Date.now(), value });
  return value;
}

const newestMtimeCache = new Map<string, { at: number; value: string | null }>();

/** Loopback names keep a non-Secure session cookie; isLoopbackHost in
 *  exposure.ts covers the host names, including `.localhost` suffixes here. */
function publicHostIsLoopback(host: string) {
  const name = host
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, '')
    .replace(/^\[|\]$/g, '');
  return name === 'localhost' || name === '127.0.0.1' || name === '::1' || name.endsWith('.localhost');
}

export async function createApp(options: AppOptions = {}) {
  publishTelemetryFlag();
  // Validate the risk default and ceiling once at startup, before any request.
  const startupRiskDefault = defaultRisk();
  const startupRiskMax = riskCeiling();
  const paths: DataPaths = resolveDataPaths(options.dataRoot);
  setEnv('PARLAY_DATA_ROOT', paths.root);
  if (!envValue('ODDS_CACHE_DIR')) setEnv('ODDS_CACHE_DIR', paths.oddsCache);
  if (!envValue('ESPN_CACHE_DIR')) setEnv('ESPN_CACHE_DIR', paths.espnCache);
  const devOrigin = options.devOrigin ?? envValue('PARLAY_DEV_ORIGIN') ?? null;
  const publicHost = (options.publicHost ?? envValue('PARLAY_PUBLIC_HOST') ?? '').replace(/:\d+$/, '');
  const cognito = configuredCognito(options, publicHost);
  if (publicHost && !cognito && !options.allowPublicHostWithoutAuth) {
    throw new Error(
      'Refusing to start. A public host requires Cognito authentication, but no Cognito config is set. Configure Cognito before serving on a public host.',
    );
  }
  const accountEmails = options.accountEmails
    ? parseAccountEmails(options.accountEmails.join(','))
    : parseAccountEmails(options.accountEmail ?? cognitoFields(envSnapshot()).PARLAY_ACCOUNT_EMAIL);
  if (cognito && !accountEmails.length) throw new Error('Refusing to start. Missing PARLAY_ACCOUNT_EMAIL.');
  const registrationMode: RegistrationMode =
    options.registrationMode ?? parseRegistrationMode(envValue('PARLAY_REGISTRATION_MODE'));
  let users: UserStore | null = null;
  let ownsUsers = false;
  let cognitoClient: CognitoAuthClient | null = null;
  if (cognito) {
    try {
      users =
        options.users ??
        createSqliteUserStore(
          options.usersDbFile ?? (envValue('PARLAY_USERS_DB')?.trim() || join(paths.root, 'users.sqlite')),
        );
      ownsUsers = !options.users;
    } catch {
      throw new Error('Refusing to start. The user store could not be opened.');
    }
    cognitoClient =
      options.cognitoClient ??
      createCognitoAuthClient({
        clientId: cognito.clientId,
        clientSecret: cognito.clientSecret,
        region: regionFromDomain(cognito.domain) ?? 'us-east-1',
      });
  }
  const engine = selectEngine(options, publicHost);
  const jobs = new JobSupervisor(paths, engine);
  await jobs.reconcile();
  const sessions = new Map<string, Session>();
  const [curl, playwright] = await Promise.all([curlState(), playwrightState()]);
  let storage: 'ready' | 'unavailable' = 'ready';
  try {
    await access(paths.root);
  } catch {
    storage = 'unavailable';
  }
  let reviewReady = false;
  let reviewDb: ReviewDb | null = null;
  let stopReview = () => {};
  if (!envIs('PARLAY_REVIEW_DB', '0')) {
    try {
      const { openReview } = await import('../review/import.js');
      reviewDb = openReview(paths);
      reviewReady = reviewDb != null;
    } catch {
      reviewReady = false;
    }
    if (reviewReady && !isNodeTest()) {
      const { startReviewRuntime } = await import('../review/runtime.js');
      stopReview = startReviewRuntime(paths, () => jobs.activeJob() != null);
    }
  }
  // A Secure cookie is dropped by a browser on http://127.0.0.1, so the cookie
  // is only secure when the public host is not loopback.
  const secureCookie = publicHost.length > 0 && !publicHostIsLoopback(publicHost);
  const cookieName = sessionCookieName(secureCookie);
  const heartbeatMs = options.heartbeatMs ?? 15_000;
  const hits = new Map<string, number[]>();
  const analyzeHits = new Map<string, number[]>();
  const streams = new Map<string, number>();

  const app = Fastify({
    // Caddy is the only proxy, and it connects from loopback. Docker's port
    // proxy presents that hop as the bridge gateway. trustHostProxy accepts
    // those peers and nothing else.
    trustProxy: publicHost ? trustHostProxy : false,
    logger: false,
    bodyLimit: 16 * 1024,
    ajv: { customOptions: { allErrors: true, removeAdditional: false, coerceTypes: false } },
  }).withTypeProvider<TypeBoxTypeProvider>();

  await app.register(cookie);

  const allowedHost = () => {
    const address = app.server.address();
    const port = address && typeof address === 'object' ? address.port : 0;
    const hosts = new Set([`127.0.0.1:${port}`]);
    if (publicHost) {
      hosts.add(publicHost);
      hosts.add(`${publicHost}:${port}`);
    }
    if (devOrigin) {
      try {
        hosts.add(new URL(devOrigin).host);
      } catch {
        // Ignore a bad dev origin rather than opening the host check.
      }
    }
    return hosts;
  };

  const allowedOrigin = () => {
    const address = app.server.address();
    const port = address && typeof address === 'object' ? address.port : 0;
    const origins = new Set([`http://127.0.0.1:${port}`]);
    if (publicHost) origins.add(`https://${publicHost}`);
    if (devOrigin) origins.add(devOrigin);
    return origins;
  };

  const tunnelOpen = () => {
    if (!envIs('PARLAY_TUNNEL', '1') || cognito) return false;
    const address = app.server.address();
    if (address && typeof address === 'object') {
      return address.address === '127.0.0.1' || address.address === '::1' || address.address === '::ffff:127.0.0.1';
    }
    return isLoopbackHost(envValue('HOST') || '127.0.0.1');
  };

  app.addHook('onRequest', async (request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    // blob: is the chosen profile photo while the account page decodes it.
    // data: is the authenticator QR. https://a.espncdn.com is team crests.
    reply.header('Content-Security-Policy', contentSecurityPolicy(telemetryOrigins()));
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (secureCookie) reply.header('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
    const host = request.headers.host;
    const tunnel = tunnelOpen() && !!host && isTunnelHost(host);
    if (!host || (!allowedHost().has(host) && !tunnel)) {
      return reply
        .code(400)
        .send(apiError('BAD_HOST', 'This server only accepts its configured local host.', request.id));
    }
    const cachePath = request.url.split('?')[0] ?? '';
    reply.header(
      'Cache-Control',
      cachePath.startsWith('/api/') || cachePath.startsWith('/auth/') ? 'no-store' : 'no-cache',
    );
  });

  // Installed before routes. A route keeps the handler that was current when
  // it was added, so a later setErrorHandler would miss /auth.
  app.setErrorHandler((error: unknown, request, reply) => {
    const err = error as {
      validation?: unknown;
      statusCode?: number;
      name?: string;
      message?: string;
    };
    if (err.name === 'ContractError') console.error(err.message);
    const validation = Boolean(err.validation);
    const status = validation ? 400 : err.statusCode && err.statusCode >= 400 ? err.statusCode : 500;
    if (status >= 500) {
      const reported = error instanceof Error ? error : new Error('request failed');
      captureServerError(reported, {
        requestId: request.id,
        route: request.routeOptions?.url,
        method: request.method,
      });
    }
    let code = 'INTERNAL';
    let message = 'The server could not complete that request.';
    if (validation) {
      code = 'INVALID_OPTIONS';
      let validationMessage = 'The request did not match the expected fields.';
      if (Array.isArray(err.validation)) {
        const entries = err.validation
          .map((entry) => {
            const item = entry as { instancePath?: unknown; message?: unknown; keyword?: unknown } | null;
            return {
              field: typeof item?.instancePath === 'string' ? item.instancePath.replace(/^\/+/, '').slice(0, 80) : '',
              detail: typeof item?.message === 'string' ? item.message.slice(0, 120) : '',
              keyword: typeof item?.keyword === 'string' ? item.keyword : '',
            };
          })
          .filter((item) => item.field || item.detail);
        // A Type.Union reports failing branches too; prefer a concrete range
        // error (maximum/minimum) over a branch's type/additional-property note.
        const priority = (keyword: string) => {
          if (keyword === 'maximum' || keyword === 'minimum') return 0;
          if (keyword === 'type' || keyword === 'enum' || keyword === 'pattern') return 1;
          return 2;
        };
        entries.sort((a, b) => priority(a.keyword) - priority(b.keyword) || b.field.length - a.field.length);
        const first = entries[0];
        if (first) {
          validationMessage =
            `The request did not match the expected fields: ${[first.field, first.detail].filter(Boolean).join(' ')}.`.slice(
              0,
              400,
            );
        }
      }
      message = validationMessage;
    } else if (status === 404) {
      code = 'NOT_FOUND';
      message = 'That resource was not found.';
    } else if (status === 413) {
      code = 'PAYLOAD_TOO_LARGE';
      message = 'That file is too large.';
    } else if (status === 415) {
      code = 'UNSUPPORTED_MEDIA';
      message = 'That content type is not supported.';
    }
    reply.code(status).send(apiError(code, message, request.id, false, null));
  });

  if (cognito && accountEmails.length) {
    await registerAuth(app, sessions, cognito, {
      secure: secureCookie,
      accountEmails,
      origins: allowedOrigin,
      users,
      cognitoClient,
      registrationMode,
      ...(options.verifyIdToken ? { verifyIdToken: options.verifyIdToken } : {}),
    });
  }

  function sessionFor(request: { cookies: Record<string, string | undefined> }, reply: CookieReply) {
    const current = readSession(request, sessions, secureCookie);
    if (current) return current;
    if (cognito) return null;
    while (sessions.size >= SESSION_CAP) {
      const oldest = sessions.keys().next().value;
      if (!oldest) break;
      sessions.delete(oldest);
    }
    const id = randomBytes(24).toString('hex');
    const csrf = randomBytes(24).toString('hex');
    sessions.set(id, { csrf, createdAt: Date.now() });
    reply.setCookie(cookieName, id, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: secureCookie,
      maxAge: SESSION_MAX_AGE_MS / 1000,
    });
    return { id, csrf, createdAt: Date.now() };
  }

  function noteHit(id: string, bucket: Map<string, number[]>, windowMs: number, limit: number, cap: number) {
    const now = Date.now();
    const recent = (bucket.get(id) ?? []).filter((stamp) => now - stamp < windowMs);
    if (recent.length >= limit) {
      bucket.set(id, recent);
      return false;
    }
    recent.push(now);
    bucket.set(id, recent);
    while (bucket.size > cap) {
      const oldest = bucket.keys().next().value;
      if (!oldest) break;
      bucket.delete(oldest);
    }
    return true;
  }

  function requireMutation(
    request: {
      headers: Record<string, string | string[] | undefined>;
      cookies: Record<string, string | undefined>;
      id: string;
    },
    reply: MutationReply,
  ) {
    const origin = typeof request.headers.origin === 'string' ? request.headers.origin : '';
    const tunnelOrigin = tunnelOpen() && isTunnelOrigin(origin);
    if (!origin || (!allowedOrigin().has(origin) && !tunnelOrigin)) {
      reply
        .code(403)
        .send(apiError('BAD_ORIGIN', 'This action only accepts the local application origin.', request.id));
      return null;
    }
    const type = typeof request.headers['content-type'] === 'string' ? request.headers['content-type'] : '';
    if (!type.startsWith('application/json')) {
      reply.code(415).send(apiError('UNSUPPORTED_MEDIA', 'Send the request as JSON.', request.id));
      return null;
    }
    const session = sessionFor(request, reply);
    if (!session) {
      reply.code(401).send(apiError('UNAUTHORIZED', 'Sign in to use Parlay Slate.', request.id));
      return null;
    }
    const token = typeof request.headers['x-csrf-token'] === 'string' ? request.headers['x-csrf-token'] : '';
    if (!sameToken(token, session.csrf)) {
      reply
        .code(403)
        .send(apiError('CSRF', 'The session token did not match. Reload the page and try again.', request.id));
      return null;
    }
    if (!noteHit(session.id, hits, 60_000, 30, 100)) {
      reply
        .code(429)
        .send(apiError('RATE_LIMITED', 'Too many run requests. Wait a minute and try again.', request.id, true));
      return null;
    }
    return session;
  }

  function claimAnalyze(id: string) {
    return noteHit(id, analyzeHits, 60 * 60 * 1000, 6, SESSION_CAP);
  }

  async function entryById(id: string): Promise<CatalogEntry | undefined> {
    if (!/^[a-z][a-z0-9_]{7,79}$/.test(id)) return undefined;
    const entries = await listCatalog(paths);
    return entries.find((entry) => entry.id === id);
  }

  app.get('/api/v1/health', async () =>
    seal(
      HealthSchema,
      {
        ok: storage === 'ready',
        storage,
        schemaVersion: 1,
        curl,
      },
      'health',
    ),
  );

  // Public so a crash on /login can still be reported. The body is only the
  // browser DSN, the Umami origin, and the website id.
  app.get('/api/v1/telemetry', async () => seal(TelemetryConfigSchema, browserTelemetryConfig(), 'telemetry'));

  app.get('/api/v1/bootstrap', async (request, reply) => {
    const session = sessionFor(request, reply);
    if (!session) return reply.code(401).send(apiError('UNAUTHORIZED', 'Sign in to use Parlay Slate.', request.id));
    const entries = storage === 'ready' ? await listCatalog(paths) : [];
    const latest = entries.find((entry) => entry.summary.alias === 'last') ?? entries[0];
    const [oddsCacheNewestAt, espnCacheNewestAt] = await Promise.all([
      newestMtimeIso(paths.oddsCache),
      newestMtimeIso(paths.espnCache),
    ]);
    return seal(
      CapabilitiesSchema,
      {
        schemaVersion: 1,
        serverTime: new Date().toISOString(),
        models: modelChoices(),
        sources: [
          { id: 'books', label: 'All books', live: true },
          { id: 'fanduel', label: 'FanDuel', live: true },
          { id: 'draftkings', label: 'DraftKings', live: true },
          { id: 'betmgm', label: 'BetMGM', live: true },
          { id: 'caesars', label: 'Caesars', live: true },
          { id: 'the-odds-api', label: 'The Odds API', live: false },
        ],
        sports: sportCatalog(),
        actions: reviewReady
          ? ['browse', 'start-run', 'cancel', 'compare', 'export', 'review', 'analytics']
          : ['browse', 'start-run', 'cancel', 'compare', 'export'],
        activeRunId: jobs.activeJob()?.id ?? null,
        latestRunId: latest?.id ?? null,
        csrfToken: session.csrf,
        accountEmail: session.email ?? null,
        authRequired: !!cognito,
        user: dtoForSessionUser(users, session.userId),
        submissionTtlMs: SUBMISSION_TTL_MS,
        clockSkewMs: CLOCK_SKEW_MS,
        riskDefault: startupRiskDefault,
        riskMax: startupRiskMax,
        curl,
        playwright,
        storage,
        diagnostics: {
          dataRootName: (basename(paths.root) || 'data').slice(0, 80),
          oddsCacheNewestAt,
          espnCacheNewestAt,
        },
      },
      'bootstrap',
    );
  });

  registerRunsRoutes(app, {
    paths,
    jobs,
    heartbeatMs,
    streams,
    requireMutation: requireMutation as (
      request: unknown,
      reply: unknown,
    ) => { id: string; userId?: string; email?: string } | null,
    entryById,
    apiError,
    actorFor: (userId: string) => {
      const user = users?.getById(userId);
      if (!user) return null;
      const name = user.displayName?.trim();
      return {
        displayName: name ? name.slice(0, 80) : null,
        hasAvatar: user.hasAvatar,
        avatarRevision: user.hasAvatar ? user.updatedAt : null,
      };
    },
    getAvatar: (userId: string) => users?.getAvatar(userId) ?? null,
    openSession: (request, reply) => sessionFor(request, reply),
    ranByFor: (session) => {
      if (!session.userId) return null;
      const user = users?.getById(session.userId);
      if (!user) return { userId: session.userId, displayName: null };
      const name = user.displayName?.trim();
      return { userId: user.userId, displayName: name ? name.slice(0, 80) : null };
    },
  });
  registerSavedRoutes(app, { paths, entryById, apiError });
  registerParlayRoutes(app, {
    runsDir: paths.runs,
    oddsDir: paths.oddsCache,
    engine,
    apiError,
    requireMutation: requireMutation as (request: unknown, reply: unknown) => { id: string } | null,
    claimAnalyze,
  });
  registerReviewRoutes(app, {
    paths,
    db: reviewDb,
    engine,
    apiError,
    requireMutation: requireMutation as (request: unknown, reply: unknown) => { id: string } | null,
    claimAnalyze,
    activeRunId: () => jobs.activeJob()?.id ?? null,
  });
  registerAnalyticsRoutes(app, { db: reviewDb, apiError });
  registerUserUsageRoutes(app, {
    paths,
    users,
    sessions,
    secure: secureCookie,
    legacyEmails: accountEmails,
    apiError,
  });

  const webRoot = options.webRoot === undefined ? null : options.webRoot;
  if (webRoot) {
    await app.register(fastifyStatic, {
      root: join(webRoot, 'assets'),
      prefix: '/assets/',
      dotfiles: 'deny',
      index: false,
    });
    // The asset plugin only serves /assets/. These two files live at the web root.
    app.get('/favicon.svg', async (_request, reply) =>
      sendPublicFile(reply, join(webRoot, 'favicon.svg'), 'image/svg+xml'),
    );
    app.get('/apple-touch-icon.png', async (_request, reply) =>
      sendPublicFile(reply, join(webRoot, 'apple-touch-icon.png'), 'image/png'),
    );
    app.setNotFoundHandler(async (request, reply) => {
      if (request.url.startsWith('/api/'))
        return reply.code(404).send(apiError('NOT_FOUND', 'That resource was not found.', request.id));
      const path = request.url.split('?')[0] ?? '/';
      if (extname(path)) return reply.code(404).type('text/plain').send('Not found');
      const html = await readFile(join(webRoot, 'index.html'));
      // Known client routes stay 200. Anything else is a real 404 that still boots the app.
      // New pages in web/src/app/App.tsx have to be added to isClientRoute.
      const status = isClientRoute(path) ? 200 : 404;
      const body = telemetryConfigured() ? injectTelemetryMeta(html.toString('utf8')) : html;
      return reply.code(status).type('text/html').header('Cache-Control', 'no-cache').send(body);
    });
  }

  app.addHook('onClose', async () => {
    try {
      if (ownsUsers) users?.close();
    } catch {
      // The store is already closed.
    }
    stopReview();
    const { closeReviewDb } = await import('../review/db.js');
    closeReviewDb();
    await jobs.shutdown();
  });

  if (!webRoot) {
    app.setNotFoundHandler((request, reply) => {
      reply.code(404).send(apiError('NOT_FOUND', 'That resource was not found.', request.id));
    });
  }

  return Object.assign(app, { paths, jobs });
}
