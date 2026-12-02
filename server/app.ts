import { randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { access, readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { promisify } from 'node:util';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { type TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import Fastify, { type FastifyInstance } from 'fastify';
import { resolveDataPaths, type DataPaths } from '../core/paths.js';
import { normalizeModelName } from '../decisions/judge.js';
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
  type RunRequest,
} from '../shared/contracts.js';
import { isCalendarDay } from '../shared/time.js';
import { compareEntries, listCatalog, pageRuns, slateFor, type CatalogEntry } from './catalog.js';
import { CLOCK_SKEW_MS, JobSupervisor, SUBMISSION_TTL_MS, type JobRecord } from './jobs.js';
import { playwrightState } from '../intelligence/browser-resolver.js';
import { registerParlayRoutes } from './intelligence-routes.js';
import { cognitoFromEnv, registerAuth, type AuthSession, type CognitoConfig } from './auth.js';
import { seal } from './seal.js';

const execFileAsync = promisify(execFile);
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
    return url.protocol === 'https:' && isTunnelHost(url.host) && url.username === '' && url.pathname === '/' && url.search === '';
  } catch {
    return false;
  }
}

function apiError(code: string, message: string, requestId: string, retryable = false, runId: string | null = null): ApiError {
  return { code, message, requestId, retryable, runId };
}

function modelChoices() {
  const jevMissing = process.env.TYPESAFE_API_KEY?.trim() ? [] : ['TYPESAFE_API_KEY'];
  const tailMissing = [
    process.env.AUTOJEV_URL?.trim() ? '' : 'AUTOJEV_URL',
    process.env.AUTOJEV_API_KEY?.trim() ? '' : 'AUTOJEV_API_KEY',
  ].filter(Boolean);
  return [
    { id: 'jev' as const, label: 'Jev', configured: jevMissing.length === 0, missing: jevMissing },
    { id: 'tail-jev' as const, label: 'Tail-Jev', configured: tailMissing.length === 0, missing: tailMissing },
  ];
}

function sportCatalog() {
  return SPORTS.map((sport) => {
    const leagues = sport.kind === 'leagues' ? sport.leagues : [{ label: sport.label, short: undefined, source: sport.source }];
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

function normalizeRequest(body: RunRequest) {
  const model = normalizeModelName(body.model);
  if (!model) return { error: 'Unknown model. Use Jev or Tail-Jev.' };
  if (body.mode === 'odds-replay' && body.source !== 'the-odds-api' && body.source !== 'books' && body.source !== 'fanduel' && body.source !== 'draftkings' && body.source !== 'betmgm' && body.source !== 'caesars') {
    return { error: 'Unknown odds source.' };
  }
  if (body.source === 'the-odds-api' && body.mode !== 'odds-replay') {
    return { error: 'The Odds API is available only for a saved-odds replay.' };
  }
  const day = body.mode === 'day' ? body.day : body.mode === 'odds-replay' ? body.oddsDay : undefined;
  if (day && !isCalendarDay(day)) return { error: 'That date is not a real calendar day.' };
  if (body.scope.type === 'leagues') {
    const known = new Set(sportCatalog().flatMap((sport) => sport.leagues.map((league) => `${sport.label}/${league.label}`)));
    for (const league of body.scope.leagues) {
      if (!known.has(`${league.sport}/${league.league}`)) return { error: `Unknown league ${league.sport} / ${league.league}.` };
    }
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
    },
  };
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
    scopeLabel: job.request.scope.type === 'all' ? 'All sports' : job.request.scope.leagues.map((league) => league.league).join(', '),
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
  const paths: DataPaths = resolveDataPaths(options.dataRoot);
  process.env.PARLAY_DATA_ROOT = paths.root;
  if (!process.env.ODDS_CACHE_DIR) process.env.ODDS_CACHE_DIR = paths.oddsCache;
  if (!process.env.ESPN_CACHE_DIR) process.env.ESPN_CACHE_DIR = paths.espnCache;
  const engine = options.engine ?? (process.env.PARLAY_ENGINE === 'fake' ? 'fake' : 'real');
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
  const devOrigin = options.devOrigin ?? process.env.PARLAY_DEV_ORIGIN?.trim() ?? null;
  const publicHost = (options.publicHost ?? process.env.PARLAY_PUBLIC_HOST?.trim() ?? '').replace(/:\d+$/, '');
  const secureCookie = publicHost.length > 0;
  const heartbeatMs = options.heartbeatMs ?? 15_000;
  const hits = new Map<string, number[]>();

  const app = Fastify({
    trustProxy: false,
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

  app.addHook('onRequest', async (request, reply) => {
    const host = request.headers.host;
    if (!host || (!allowedHost().has(host) && !isTunnelHost(host))) {
      return reply.code(400).send(apiError('BAD_HOST', 'This server only accepts its configured local host.', request.id));
    }
    reply.header('Cache-Control', request.url.startsWith('/api/') ? 'no-store' : 'no-cache');
    reply.header('X-Content-Type-Options', 'nosniff');
  });

  const cognito = options.cognito === undefined ? cognitoFromEnv() : options.cognito;
  if (cognito) registerAuth(app, sessions, cognito, secureCookie);

  app.setErrorHandler((error: unknown, request, reply) => {
    const err = error as { validation?: unknown; statusCode?: number };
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
    const current = request.cookies.ps_session;
    const found = current ? sessions.get(current) : undefined;
    if (current && found) return { id: current, ...found };
    const id = randomBytes(24).toString('hex');
    const csrf = randomBytes(24).toString('hex');
    sessions.set(id, { csrf });
    reply.setCookie('ps_session', id, { httpOnly: true, sameSite: 'lax', path: '/', secure: secureCookie });
    return { id, csrf };
  }

  function requireMutation(request: { headers: Record<string, string | string[] | undefined>; cookies: Record<string, string | undefined>; id: string }, reply: { code: Function; send: Function; setCookie: Function }) {
    const origin = typeof request.headers.origin === 'string' ? request.headers.origin : '';
    if (!origin || (!allowedOrigin().has(origin) && !isTunnelOrigin(origin))) {
      reply.code(403).send(apiError('BAD_ORIGIN', 'This action only accepts the local application origin.', request.id));
      return null;
    }
    const type = typeof request.headers['content-type'] === 'string' ? request.headers['content-type'] : '';
    if (!type.startsWith('application/json')) {
      reply.code(415).send(apiError('UNSUPPORTED_MEDIA', 'Send the request as JSON.', request.id));
      return null;
    }
    const session = sessionFor(request, reply);
    const token = typeof request.headers['x-csrf-token'] === 'string' ? request.headers['x-csrf-token'] : '';
    if (!token || token !== session.csrf) {
      reply.code(403).send(apiError('CSRF', 'The session token did not match. Reload the page and try again.', request.id));
      return null;
    }
    const now = Date.now();
    const recent = (hits.get(session.id) ?? []).filter((stamp) => now - stamp < 60_000);
    if (recent.length >= 30) {
      reply.code(429).send(apiError('RATE_LIMITED', 'Too many run requests. Wait a minute and try again.', request.id, true));
      return null;
    }
    recent.push(now);
    hits.set(session.id, recent);
    return session;
  }

  async function entryById(id: string): Promise<CatalogEntry | undefined> {
    if (!/^[a-z][a-z0-9_]{7,79}$/.test(id)) return undefined;
    const entries = await listCatalog(paths);
    return entries.find((entry) => entry.id === id);
  }

  app.get('/api/v1/health', async () => seal(HealthSchema, {
    ok: storage === 'ready',
    storage,
    schemaVersion: 1,
    curl,
  }, 'health'));

  app.get('/api/v1/bootstrap', async (request, reply) => {
    const session = sessionFor(request, reply);
    const entries = storage === 'ready' ? await listCatalog(paths) : [];
    const latest = entries.find((entry) => entry.summary.alias === 'last') ?? entries[0];
    return seal(CapabilitiesSchema, {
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
      actions: ['browse', 'start-run', 'cancel', 'compare', 'export'],
      activeRunId: jobs.activeJob()?.id ?? null,
      latestRunId: latest?.id ?? null,
      csrfToken: session.csrf,
      accountEmail: session.email ?? null,
      submissionTtlMs: SUBMISSION_TTL_MS,
      clockSkewMs: CLOCK_SKEW_MS,
      curl,
      playwright,
      storage,
    }, 'bootstrap');
  });

  app.get('/api/v1/runs', async (request, reply) => {
    const query = request.query as { cursor?: string; limit?: string; model?: string; status?: string };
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
      return true;
    });
    const page = pageRuns(filtered, query.cursor ?? null, limit);
    if ('error' in page) return reply.code(400).send(apiError('INVALID_OPTIONS', page.error ?? 'That page cursor is not valid.', request.id));
    return seal(RunListSchema, page, 'runs');
  });

  app.get('/api/v1/runs/:runId', async (request, reply) => {
    const { runId } = request.params as { runId: string };
    const job = await jobs.getJob(runId);
    if (job) return seal(RunSummarySchema, jobSummary(job), 'run');
    const entry = await entryById(runId);
    if (!entry) return reply.code(404).send(apiError('RUN_NOT_FOUND', 'No saved run uses that id.', request.id));
    return seal(RunSummarySchema, entry.summary, 'run');
  });

  app.get('/api/v1/runs/:runId/slate', async (request, reply) => {
    const { runId } = request.params as { runId: string };
    const query = request.query as { zone?: string };
    const zone = query.zone === 'local' ? 'local' : 'et';
    const entry = await entryById(runId);
    if (!entry) {
      const job = await jobs.getJob(runId);
      if (job) return reply.code(404).send(apiError('SLATE_NOT_READY', 'That run has not saved a board yet.', request.id, true));
      return reply.code(404).send(apiError('RUN_NOT_FOUND', 'No saved run uses that id.', request.id));
    }
    if (entry.invalid) return reply.code(422).send(apiError('SAVED_DATA_INVALID', 'This saved file could not be read.', request.id));
    const slate = await slateFor(paths, entry, zone);
    if ('error' in slate) return reply.code(422).send(apiError('SAVED_DATA_INVALID', slate.error, request.id));
    return seal(SlateSchema, slate, 'slate');
  });

  app.get('/api/v1/runs/:runId/export', async (request, reply) => {
    const { runId } = request.params as { runId: string };
    const entry = await entryById(runId);
    if (!entry || entry.invalid) return reply.code(404).send(apiError('RUN_NOT_FOUND', 'No exportable run uses that id.', request.id));
    const slate = await slateFor(paths, entry, 'et');
    if ('error' in slate) return reply.code(422).send(apiError('SAVED_DATA_INVALID', slate.error, request.id));
    reply.header('Content-Disposition', `attachment; filename="${runId}.json"`);
    return seal(SlateSchema, slate, 'export');
  });

  app.post('/api/v1/runs', { schema: { body: RunRequestSchema } }, async (request, reply) => {
    if (!requireMutation(request, reply)) return;
    const key = typeof request.headers['idempotency-key'] === 'string' ? request.headers['idempotency-key'] : '';
    if (!key) return reply.code(400).send(apiError('IDEMPOTENCY_REQUIRED', 'Start analysis includes a submission key.', request.id));
    const normalized = normalizeRequest(request.body);
    if ('error' in normalized) return reply.code(400).send(apiError('INVALID_OPTIONS', normalized.error ?? 'Invalid options.', request.id));
    const choice = modelChoices().find((model) => model.id === normalized.request?.model);
    if (choice && !choice.configured) {
      return reply.code(400).send(apiError('MODEL_NOT_CONFIGURED', `Set ${choice.missing.join(' and ')} in the server .env before this model can run.`, request.id));
    }
    const admitted = await jobs.admit(key, normalized.request!);
    if (!admitted.ok) return reply.code(admitted.status).send(apiError(admitted.code, admitted.message, request.id, admitted.code === 'RUN_BUSY', admitted.runId));
    return reply.code(admitted.created ? 202 : 200).send(seal(AcceptedRunSchema, {
      runId: admitted.job.id,
      status: admitted.job.status,
      eventsUrl: `/api/v1/runs/${admitted.job.id}/events`,
      slateUrl: `/api/v1/runs/${admitted.job.id}/slate`,
    }, 'accepted'));
  });

  app.post('/api/v1/runs/:runId/cancel', async (request, reply) => {
    if (!requireMutation(request, reply)) return;
    const { runId } = request.params as { runId: string };
    if (!/^run_[0-9a-f]{32}$/.test(runId)) return reply.code(404).send(apiError('RUN_NOT_FOUND', 'No saved run uses that id.', request.id));
    const job = await jobs.cancel(runId);
    if (!job) return reply.code(404).send(apiError('RUN_NOT_FOUND', 'No saved run uses that id.', request.id));
    const terminal = ['succeeded', 'partial', 'failed', 'cancelled', 'interrupted'].includes(job.status);
    return reply.code(terminal ? 200 : 202).send(seal(RunSummarySchema, jobSummary(job), 'cancel'));
  });

  app.get('/api/v1/runs/:runId/events', async (request, reply) => {
    const { runId } = request.params as { runId: string };
    if (!/^run_[0-9a-f]{32}$/.test(runId)) return reply.code(404).send(apiError('RUN_NOT_FOUND', 'No saved run uses that id.', request.id));
    const query = request.query as { after?: string };
    const header = request.headers['last-event-id'];
    const raw = query.after ?? (typeof header === 'string' ? header : '0');
    if (!/^\d+$/.test(raw)) return reply.code(400).send(apiError('INVALID_OPTIONS', 'The event cursor must be a sequence number.', request.id));
    const after = Number(raw);
    const job = await jobs.getJob(runId);
    if (!job) return reply.code(404).send(apiError('RUN_NOT_FOUND', 'No saved run uses that id.', request.id));
    const replay = await jobs.eventsAfter(runId, after);
    reply.hijack();
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
    });
    let writes = 0;
    const send = (event: string, data: unknown, id?: number) => {
      if (id != null) reply.raw.write(`id: ${id}\n`);
      reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      writes += 1;
      if (writes > 500) reply.raw.end();
    };
    if (replay.reset) {
      send('reset', { runId });
      reply.raw.end();
      return;
    }
    for (const event of replay.events) send('progress', event, event.sequence);
    if (replay.events.at(-1)?.terminal) {
      reply.raw.end();
      return;
    }
    const unsubscribe = jobs.subscribe(runId, (event) => {
      if (event.sequence <= after) return;
      send('progress', event, event.sequence);
      if (event.terminal) reply.raw.end();
    });
    const heart = setInterval(() => {
      if (!reply.raw.write(': heartbeat\n\n')) reply.raw.end();
    }, heartbeatMs);
    const close = () => {
      clearInterval(heart);
      unsubscribe();
    };
    request.raw.on('close', close);
    reply.raw.on('close', close);
  });

  app.get('/api/v1/saved-odds', async () => {
    const days = await listSavedOdds();
    return seal(SavedOddsSchema, {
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
    }, 'saved-odds');
  });

  app.get('/api/v1/compare', async (request, reply) => {
    const query = request.query as { left?: string; right?: string; zone?: string };
    if (!query.left || !query.right) return reply.code(400).send(apiError('INVALID_OPTIONS', 'Compare needs left and right run ids.', request.id));
    const [left, right] = await Promise.all([entryById(query.left), entryById(query.right)]);
    if (!left || !right) return reply.code(404).send(apiError('RUN_NOT_FOUND', 'One of those saved runs was not found.', request.id));
    if (left.invalid || right.invalid) return reply.code(422).send(apiError('SAVED_DATA_INVALID', 'One of those saved files could not be read.', request.id));
    const compared = await compareEntries(paths, left, right, query.zone === 'local' ? 'local' : 'et');
    if ('error' in compared) return reply.code(422).send(apiError('SAVED_DATA_INVALID', compared.error, request.id));
    return seal(CompareSchema, compared, 'compare');
  });

  registerParlayRoutes(app, {
    runsDir: paths.runs,
    oddsDir: paths.oddsCache,
    engine,
    apiError,
    requireMutation: requireMutation as (request: unknown, reply: unknown) => unknown,
  });

  const webRoot = options.webRoot === undefined ? null : options.webRoot;
  if (webRoot) {
    await app.register(fastifyStatic, {
      root: join(webRoot, 'assets'),
      prefix: '/assets/',
      dotfiles: 'deny',
      index: false,
    });
    app.setNotFoundHandler(async (request, reply) => {
      if (request.url.startsWith('/api/')) return reply.code(404).send(apiError('NOT_FOUND', 'That resource was not found.', request.id));
      const path = request.url.split('?')[0] ?? '/';
      if (extname(path)) return reply.code(404).type('text/plain').send('Not found');
      const html = await readFile(join(webRoot, 'index.html'));
      return reply.type('text/html').header('Cache-Control', 'no-cache').send(html);
    });
  }

  app.addHook('onClose', async () => {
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
