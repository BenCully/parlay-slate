import { randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import type { Dirent } from 'node:fs';
import { access, lstat, readFile, readdir } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { promisify } from 'node:util';
import {
  cognitoDomainError,
  cognitoFields,
  isLoopbackHost,
  isNodeTest,
  parseAccountEmails,
  redirectUriError,
  type CognitoConfig,
} from './exposure.js';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { type TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import { resolveDataPaths, type DataPaths } from '../core/paths.js';
import { normalizeModelName } from '../decisions/judge.js';
import { assertRiskAllowed, defaultRisk, riskCeiling } from '../core/risk-env.js';
import { listSavedOdds } from '../odds/cache.js';
import { SPORTS } from '../sports/index.js';
import {
  AcceptedRunSchema,
  ApiErrorSchema,
  CapabilitiesSchema,
  CompareSchema,
  HealthSchema,
  RunListSchema,
  RunRequestSchema,
  RunSummarySchema,
  SavedOddsSchema,
  SlateSchema,
  type ApiError,
  type ProgressDto,
  type RunRequest,
} from '../shared/contracts.js';
import { isCalendarDay } from '../shared/time.js';
import { compareEntries, listCatalog, pageRuns, slateFor, type CatalogEntry } from './catalog.js';
import { CLOCK_SKEW_MS, JobSupervisor, SUBMISSION_TTL_MS, type JobRecord } from './jobs.js';
import { playwrightState } from '../intelligence/browser-resolver.js';
import { registerAnalyticsRoutes } from './analytics-routes.js';
import { registerParlayRoutes } from './intelligence-routes.js';
import { registerReviewRoutes } from './review-routes.js';
import type { ReviewDb } from '../review/db.js';
import {
  readSession,
  registerAuth,
  sameToken,
  sessionCookieName,
  SESSION_CAP,
  SESSION_MAX_AGE_MS,
  type AuthSession,
  type VerifyIdToken,
} from './auth.js';
import { seal } from './seal.js';
import { envIs, envSnapshot, envValue, setEnv } from '../core/env.js';

const execFileAsync = promisify(execFile);

/** Paths the browser app renders. One segment, matching web/src/app/App.tsx. */
const CLIENT_EXACT = new Set([
  '/',
  '/runs',
  '/runs/new',
  '/compare',
  '/saved-odds',
  '/settings',
  '/parlay-intelligence',
  '/review',
  '/analytics',
]);
const CLIENT_ONE = [
  /^\/runs\/[^/]+$/,
  /^\/parlay-intelligence\/[^/]+$/,
  /^\/review\/runs\/[^/]+$/,
  /^\/analytics\/(football|soccer|hockey|basketball|baseball|f1)$/,
];

export function isClientRoute(path: string) {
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
const SOURCE_LABELS: Record<string, string> = {
  books: 'All books',
  fanduel: 'FanDuel',
  draftkings: 'DraftKings',
  betmgm: 'BetMGM',
  caesars: 'Caesars',
  'the-odds-api': 'The Odds API',
};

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
};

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

function modelChoices() {
  const jevMissing = envValue('TYPESAFE_API_KEY') ? [] : ['TYPESAFE_API_KEY'];
  const tailMissing = [
    envValue('AUTOJEV_URL') ? '' : 'AUTOJEV_URL',
    envValue('AUTOJEV_API_KEY') ? '' : 'AUTOJEV_API_KEY',
  ].filter(Boolean);
  return [
    { id: 'jev' as const, label: 'Jev', configured: jevMissing.length === 0, missing: jevMissing },
    {
      id: 'tail-jev' as const,
      label: 'Tail-Jev',
      configured: tailMissing.length === 0,
      missing: tailMissing,
    },
  ];
}

function sportCatalog() {
  return SPORTS.map((sport) => {
    const leagues =
      sport.kind === 'leagues' ? sport.leagues : [{ label: sport.label, short: undefined, source: sport.source }];
    return {
      label: sport.label,
      leagues: leagues.map((league) => ({
        label: league.label,
        short: league.short ?? null,
        props: league.source.profile != null,
        fanduelOnly: league.source.oddsKey === 'motorsport_f1',
      })),
    };
  });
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

function normalizeRequest(body: RunRequest) {
  const model = normalizeModelName(body.model);
  if (!model) return { error: 'Unknown model. Use Jev or Tail-Jev.' };
  if (
    body.mode === 'odds-replay' &&
    body.source !== 'the-odds-api' &&
    body.source !== 'books' &&
    body.source !== 'fanduel' &&
    body.source !== 'draftkings' &&
    body.source !== 'betmgm' &&
    body.source !== 'caesars'
  ) {
    return { error: 'Unknown odds source.' };
  }
  if (body.source === 'the-odds-api' && body.mode !== 'odds-replay') {
    return { error: 'The Odds API is available only for a saved-odds replay.' };
  }
  const day = body.mode === 'day' ? body.day : body.mode === 'odds-replay' ? body.oddsDay : undefined;
  if (day && !isCalendarDay(day)) return { error: 'That date is not a real calendar day.' };
  if (body.scope.type === 'leagues') {
    const known = new Set(
      sportCatalog().flatMap((sport) => sport.leagues.map((league) => `${sport.label}/${league.label}`)),
    );
    for (const league of body.scope.leagues) {
      if (!known.has(`${league.sport}/${league.league}`))
        return { error: `Unknown league ${league.sport} / ${league.league}.` };
    }
  }
  let risk: number;
  try {
    risk = assertRiskAllowed(body.risk ?? defaultRisk());
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : 'That risk level is not allowed on this server.',
    };
  }
  return {
    request: {
      mode: body.mode,
      ...(body.mode === 'day' ? { day: body.day } : {}),
      ...(body.mode === 'odds-replay' ? { oddsDay: body.oddsDay } : {}),
      model,
      source: body.source,
      scope: body.scope,
      includeProps: body.includeProps,
      fresh: body.mode === 'odds-replay' ? false : body.fresh,
      risk,
    },
  };
}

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

/** Joined league labels for a scoped run, kept inside the DTO's 160-char seal. */
function scopeLabelFor(scope: JobRecord['request']['scope']): string {
  if (scope.type === 'all') return 'All sports';
  const names = scope.leagues.map((league) => league.league);
  const joined = names.join(', ');
  if (joined.length <= 160) return joined;
  // An explicit all-leagues scope joins to ~150 chars today; never let a
  // future league name push the live summary past the seal and 500.
  let label = '';
  for (const name of names) {
    const next = label ? `${label}, ${name}` : name;
    if (next.length > 140) break;
    label = next;
  }
  const shown = label.split(', ').length;
  return `${label}, +${names.length - shown} more`;
}

function scopeKeys(scope: JobRecord['request']['scope']) {
  if (scope.type === 'leagues') return scope.leagues.map((league) => `${league.sport}/${league.league}`);
  return sportCatalog().flatMap((sport) => sport.leagues.map((league) => `${sport.label}/${league.label}`));
}

function jobSummary(job: JobRecord) {
  return {
    id: job.id,
    alias: null,
    immutable: true,
    status: job.status,
    mode: job.request.mode,
    model: job.request.model,
    modelLabel: job.request.model === 'tail-jev' ? 'Tail-Jev' : 'Jev',
    source: job.request.source,
    sourceLabel: SOURCE_LABELS[job.request.source] ?? null,
    scopeLabel: scopeLabelFor(job.request.scope),
    scope: scopeKeys(job.request.scope),
    savedAt: job.finishedAt,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    oddsDay: job.request.oddsDay ?? null,
    quoteAt: null,
    quoteAge: null,
    warnings: job.warnings.length,
    usageKnown: false as const,
    inputTokens: null,
    outputTokens: null,
    invalid: false,
  };
}

export async function createApp(options: AppOptions = {}) {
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
    trustProxy: false,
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
    reply.header(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https://a.espncdn.com data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
    );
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
    reply.header('Cache-Control', request.url.startsWith('/api/') ? 'no-store' : 'no-cache');
  });

  if (cognito && accountEmails.length) {
    registerAuth(app, sessions, cognito, {
      secure: secureCookie,
      accountEmails,
      origins: allowedOrigin,
      ...(options.verifyIdToken ? { verifyIdToken: options.verifyIdToken } : {}),
    });
  }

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
    const code = validation ? 'INVALID_OPTIONS' : status === 404 ? 'NOT_FOUND' : 'INTERNAL';
    const message = validation
      ? 'The request did not match the expected fields.'
      : status === 404
        ? 'That resource was not found.'
        : 'The server could not complete that request.';
    reply.code(status).send(apiError(code, message, request.id, false, null));
  });

  function sessionFor(request: { cookies: Record<string, string | undefined> }, reply: { setCookie: Function }) {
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
    reply: { code: Function; send: Function; setCookie: Function },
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

  app.get('/api/v1/runs', async (request, reply) => {
    const query = request.query as {
      cursor?: string;
      limit?: string;
      model?: string;
      status?: string;
      source?: string;
    };
    const limit = Number(query.limit ?? 20);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      return reply.code(400).send(apiError('INVALID_OPTIONS', 'Limit must be an integer from 1 to 50.', request.id));
    }
    if (query.cursor && !/^[a-z][a-z0-9_]{7,79}$/.test(query.cursor)) {
      return reply.code(400).send(apiError('INVALID_OPTIONS', 'That page cursor is not valid.', request.id));
    }
    const entries = await listCatalog(paths);
    const filtered = entries.filter((entry) => {
      if (query.model && entry.summary.model !== query.model) return false;
      if (query.status && entry.summary.status !== query.status) return false;
      if (query.source && entry.summary.source !== query.source) return false;
      return true;
    });
    const page = pageRuns(filtered, query.cursor ?? null, limit);
    if ('error' in page)
      return reply
        .code(400)
        .send(apiError('INVALID_OPTIONS', page.error ?? 'That page cursor is not valid.', request.id));
    return seal(RunListSchema, page, 'runs');
  });

  app.get('/api/v1/runs/:runId', async (request, reply) => {
    const { runId } = request.params as { runId: string };
    const job = await jobs.getJob(runId);
    // A terminal job has a saved slate (markHistorySlate syncs its status),
    // so the catalog aggregate wins there: it carries the usage and counts
    // the job record never had. A live job keeps jobSummary precedence.
    const terminal = new Set(['succeeded', 'failed', 'cancelled', 'partial', 'interrupted']);
    if (!job || terminal.has(job.status)) {
      const entry = await entryById(runId);
      if (entry) return seal(RunSummarySchema, entry.summary, 'run');
      if (!job) return reply.code(404).send(apiError('RUN_NOT_FOUND', 'No saved run uses that id.', request.id));
    }
    return seal(RunSummarySchema, jobSummary(job), 'run');
  });

  app.get('/api/v1/runs/:runId/slate', async (request, reply) => {
    const { runId } = request.params as { runId: string };
    const query = request.query as { zone?: string };
    const zone = query.zone === 'local' ? 'local' : 'et';
    const entry = await entryById(runId);
    if (!entry) {
      const job = await jobs.getJob(runId);
      if (job)
        return reply
          .code(404)
          .send(apiError('SLATE_NOT_READY', 'That run has not saved a board yet.', request.id, true));
      return reply.code(404).send(apiError('RUN_NOT_FOUND', 'No saved run uses that id.', request.id));
    }
    if (entry.invalid)
      return reply.code(422).send(apiError('SAVED_DATA_INVALID', 'This saved file could not be read.', request.id));
    const slate = await slateFor(paths, entry, zone);
    if ('error' in slate) return reply.code(422).send(apiError('SAVED_DATA_INVALID', slate.error, request.id));
    return seal(SlateSchema, slate, 'slate');
  });

  app.get('/api/v1/runs/:runId/export', async (request, reply) => {
    const { runId } = request.params as { runId: string };
    const entry = await entryById(runId);
    if (!entry || entry.invalid)
      return reply.code(404).send(apiError('RUN_NOT_FOUND', 'No exportable run uses that id.', request.id));
    const slate = await slateFor(paths, entry, 'et');
    if ('error' in slate) return reply.code(422).send(apiError('SAVED_DATA_INVALID', slate.error, request.id));
    reply.header('Content-Disposition', `attachment; filename="${runId}.json"`);
    return seal(SlateSchema, slate, 'export');
  });

  app.post('/api/v1/runs', { schema: { body: RunRequestSchema } }, async (request, reply) => {
    if (!requireMutation(request, reply)) return;
    const key = typeof request.headers['idempotency-key'] === 'string' ? request.headers['idempotency-key'] : '';
    if (!key)
      return reply
        .code(400)
        .send(apiError('IDEMPOTENCY_REQUIRED', 'Start analysis includes a submission key.', request.id));
    const normalized = normalizeRequest(request.body);
    if ('error' in normalized)
      return reply.code(400).send(apiError('INVALID_OPTIONS', normalized.error ?? 'Invalid options.', request.id));
    const choice = modelChoices().find((model) => model.id === normalized.request?.model);
    if (choice && !choice.configured) {
      return reply
        .code(400)
        .send(
          apiError(
            'MODEL_NOT_CONFIGURED',
            `Set ${choice.missing.join(' and ')} in the server .env before this model can run.`,
            request.id,
          ),
        );
    }
    const admitted = await jobs.admit(key, normalized.request!);
    if (!admitted.ok)
      return reply
        .code(admitted.status)
        .send(apiError(admitted.code, admitted.message, request.id, admitted.code === 'RUN_BUSY', admitted.runId));
    return reply.code(admitted.created ? 202 : 200).send(
      seal(
        AcceptedRunSchema,
        {
          runId: admitted.job.id,
          status: admitted.job.status,
          eventsUrl: `/api/v1/runs/${admitted.job.id}/events`,
          slateUrl: `/api/v1/runs/${admitted.job.id}/slate`,
        },
        'accepted',
      ),
    );
  });

  app.post('/api/v1/runs/:runId/cancel', async (request, reply) => {
    if (!requireMutation(request, reply)) return;
    const { runId } = request.params as { runId: string };
    if (!/^run_[0-9a-f]{32}$/.test(runId))
      return reply.code(404).send(apiError('RUN_NOT_FOUND', 'No saved run uses that id.', request.id));
    const job = await jobs.cancel(runId);
    if (!job) return reply.code(404).send(apiError('RUN_NOT_FOUND', 'No saved run uses that id.', request.id));
    const terminal = ['succeeded', 'partial', 'failed', 'cancelled', 'interrupted'].includes(job.status);
    return reply.code(terminal ? 200 : 202).send(seal(RunSummarySchema, jobSummary(job), 'cancel'));
  });

  app.get('/api/v1/runs/:runId/events', async (request, reply) => {
    const { runId } = request.params as { runId: string };
    if (!/^run_[0-9a-f]{32}$/.test(runId))
      return reply.code(404).send(apiError('RUN_NOT_FOUND', 'No saved run uses that id.', request.id));
    const query = request.query as { after?: string };
    const header = request.headers['last-event-id'];
    const raw = query.after ?? (typeof header === 'string' ? header : '0');
    if (!/^\d+$/.test(raw))
      return reply
        .code(400)
        .send(apiError('INVALID_OPTIONS', 'The event cursor must be a sequence number.', request.id));
    if ((streams.get(runId) ?? 0) >= 1) {
      return reply
        .code(429)
        .send(apiError('RATE_LIMITED', 'That run already has a live progress stream.', request.id, true));
    }
    streams.set(runId, (streams.get(runId) ?? 0) + 1);
    let released = false;
    const releaseStream = () => {
      if (released) return;
      released = true;
      const left = (streams.get(runId) ?? 1) - 1;
      if (left <= 0) streams.delete(runId);
      else streams.set(runId, left);
    };
    const after = Number(raw);
    const job = await jobs.getJob(runId);
    if (!job) {
      releaseStream();
      return reply.code(404).send(apiError('RUN_NOT_FOUND', 'No saved run uses that id.', request.id));
    }
    // Subscribe before reading the stored events: a terminal event fired during
    // that read would otherwise be neither sent nor replayed.
    const seen = new Set<number>();
    const buffered: ProgressDto[] = [];
    let live = false;
    const handle = (event: ProgressDto) => {
      if (seen.has(event.sequence)) return;
      seen.add(event.sequence);
      if (!live) {
        buffered.push(event);
        return;
      }
      if (!send('progress', event, event.sequence) || event.terminal) {
        reply.raw.end();
        close();
      }
    };
    let unsubscribe = jobs.subscribe(runId, handle);
    const replay = await jobs.eventsAfter(runId, after);
    reply.hijack();
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
    });
    let writes = 0;
    const send = (event: string, data: unknown, id?: number) => {
      if (reply.raw.writableEnded || reply.raw.destroyed) return false;
      const idLine = id != null ? `id: ${id}\n` : '';
      const ok = reply.raw.write(`${idLine}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      writes += 1;
      if (!ok || writes > 500) {
        reply.raw.end();
        return false;
      }
      return true;
    };
    let heart: ReturnType<typeof setInterval> | undefined;
    const close = () => {
      releaseStream();
      if (heart) clearInterval(heart);
      heart = undefined;
      unsubscribe();
      unsubscribe = () => {};
    };
    if (replay.reset) {
      send('reset', { runId });
      reply.raw.end();
      close();
      return;
    }
    for (const event of replay.events) {
      seen.add(event.sequence);
      if (!send('progress', event, event.sequence)) break;
    }
    // Deliver what arrived during the replay read, then hand the subscription
    // over to direct sends.
    live = true;
    for (const event of buffered) {
      if (!send('progress', event, event.sequence) || event.terminal) {
        reply.raw.end();
        close();
        return;
      }
    }
    if (replay.events.at(-1)?.terminal || buffered.at(-1)?.terminal || reply.raw.writableEnded) {
      reply.raw.end();
      close();
      return;
    }
    heart = setInterval(() => {
      if (reply.raw.writableEnded || reply.raw.destroyed || !reply.raw.write(': heartbeat\n\n')) {
        reply.raw.end();
        close();
      }
    }, heartbeatMs);
    request.raw.on('close', close);
    reply.raw.on('close', close);
  });

  app.get('/api/v1/saved-odds', async () => {
    const days = await listSavedOdds();
    return seal(
      SavedOddsSchema,
      {
        days: days.map((day) => ({
          day: day.day,
          source: day.source,
          sourceLabel: SOURCE_LABELS[day.source] ?? day.source,
          slates: day.slates.map((slate) => ({
            sport: slate.sport,
            games: slate.games,
            from: slate.from || null,
            to: slate.to || null,
          })),
          props: day.props,
          f1Note: 'Formula 1 prices stay on FanDuel, including when this day was saved from another source.',
        })),
      },
      'saved-odds',
    );
  });

  app.get('/api/v1/compare', async (request, reply) => {
    const query = request.query as { left?: string; right?: string; zone?: string };
    if (!query.left || !query.right)
      return reply.code(400).send(apiError('INVALID_OPTIONS', 'Compare needs left and right run ids.', request.id));
    const [left, right] = await Promise.all([entryById(query.left), entryById(query.right)]);
    if (!left || !right)
      return reply.code(404).send(apiError('RUN_NOT_FOUND', 'One of those saved runs was not found.', request.id));
    if (left.invalid || right.invalid)
      return reply
        .code(422)
        .send(apiError('SAVED_DATA_INVALID', 'One of those saved files could not be read.', request.id));
    const compared = await compareEntries(paths, left, right, query.zone === 'local' ? 'local' : 'et');
    if ('error' in compared) return reply.code(422).send(apiError('SAVED_DATA_INVALID', compared.error, request.id));
    return seal(CompareSchema, compared, 'compare');
  });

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
      return reply.code(status).type('text/html').header('Cache-Control', 'no-cache').send(html);
    });
  }

  app.addHook('onClose', async () => {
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

export type ParlayApp = FastifyInstance & { paths: DataPaths; jobs: JobSupervisor };
