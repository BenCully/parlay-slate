import type { FastifyInstance } from 'fastify';
import { envValue } from '../../core/env.js';
import type { DataPaths } from '../../core/paths.js';
import { assertRiskAllowed, defaultRisk } from '../../core/risk-env.js';
import { normalizeModelName } from '../../decisions/judge.js';
import {
  AcceptedRunSchema,
  type ApiError,
  type ProgressDto,
  RunListSchema,
  type RunRequest,
  RunRequestSchema,
  RunSummarySchema,
  SlateSchema,
} from '../../shared/contracts.js';
import { isCalendarDay } from '../../shared/time.js';
import { SPORTS } from '../../sports/index.js';
import { type CatalogEntry, listCatalog, pageRuns, slateFor } from '../catalog.js';
import type { JobRecord, JobSupervisor } from '../jobs.js';
import { seal } from '../seal.js';

export type ActorLive = {
  displayName: string | null;
  hasAvatar: boolean;
  avatarRevision: string | null;
};

export type RunsRouteDeps = {
  paths: DataPaths;
  jobs: JobSupervisor;
  heartbeatMs: number;
  streams: Map<string, number>;
  requireMutation: (request: unknown, reply: unknown) => { id: string; userId?: string; email?: string } | null;
  /** Live account fields. `null` means that account is gone. */
  actorFor?: (userId: string) => ActorLive | null;
  getAvatar?: (userId: string) => { type: string; bytes: Buffer } | null;
  openSession?: (
    request: { cookies: Record<string, string | undefined> },
    reply: { setCookie: (name: string, value: string, options: Record<string, unknown>) => void },
  ) => { userId?: string } | null;
  ranByFor?: (session: { userId?: string; email?: string }) => { userId: string; displayName: string | null } | null;
  apiError: (code: string, message: string, requestId: string, retryable?: boolean, runId?: string | null) => ApiError;
  entryById: (id: string) => Promise<CatalogEntry | undefined>;
};

export const SOURCE_LABELS: Record<string, string> = {
  books: 'All books',
  fanduel: 'FanDuel',
  draftkings: 'DraftKings',
  betmgm: 'BetMGM',
  caesars: 'Caesars',
  'the-odds-api': 'The Odds API',
};

export function modelChoices() {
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

export function sportCatalog() {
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
      ...(body.weather === true ? { weather: true } : {}),
      ...(body.propContext === true ? { propContext: true } : {}),
      risk,
    },
  };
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
    actorUserId: job.ranBy?.userId ?? null,
    actorName: job.ranBy?.displayName ?? null,
    actorHasAvatar: false,
    actorAvatarRevision: null,
    invalid: false,
  };
}

export function registerRunsRoutes(app: FastifyInstance, deps: RunsRouteDeps) {
  const {
    paths,
    jobs,
    heartbeatMs,
    streams,
    requireMutation,
    entryById,
    apiError,
    actorFor,
    getAvatar,
    openSession,
    ranByFor,
  } = deps;

  function withActor<
    T extends {
      actorUserId?: string | null;
      actorName?: string | null;
      actorHasAvatar?: boolean;
      actorAvatarRevision?: string | null;
    },
  >(summary: T, cache: Map<string, ActorLive | null>): T {
    const userId = summary.actorUserId;
    if (!userId || !actorFor) return summary;
    let live: ActorLive | null;
    if (cache.has(userId)) live = cache.get(userId) ?? null;
    else {
      live = actorFor(userId);
      cache.set(userId, live);
    }
    if (!live) return { ...summary, actorHasAvatar: false, actorAvatarRevision: null };
    return {
      ...summary,
      actorName: live.displayName,
      actorHasAvatar: live.hasAvatar,
      actorAvatarRevision: live.avatarRevision,
    };
  }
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
    const actors = new Map<string, ActorLive | null>();
    return seal(RunListSchema, { ...page, runs: page.runs.map((run) => withActor(run, actors)) }, 'runs');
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
      if (entry) return seal(RunSummarySchema, withActor(entry.summary, new Map()), 'run');
      if (!job) return reply.code(404).send(apiError('RUN_NOT_FOUND', 'No saved run uses that id.', request.id));
    }
    return seal(RunSummarySchema, withActor(jobSummary(job), new Map()), 'run');
  });

  app.get('/api/v1/actors/:userId/avatar', async (request, reply) => {
    if (!openSession?.(request, reply)) {
      return reply.code(401).send(apiError('UNAUTHORIZED', 'Sign in to use Parlay Slate.', request.id));
    }
    const { userId } = request.params as { userId: string };
    if (!/^[\w.@:-]{1,80}$/.test(userId)) {
      return reply.code(404).type('text/plain').send('Not found');
    }
    const avatar = getAvatar?.(userId);
    if (!avatar) return reply.code(404).type('text/plain').send('Not found');
    return reply.header('Cross-Origin-Resource-Policy', 'same-origin').type(avatar.type).send(avatar.bytes);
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
    const session = requireMutation(request, reply);
    if (!session) return;
    const key = typeof request.headers['idempotency-key'] === 'string' ? request.headers['idempotency-key'] : '';
    if (!key)
      return reply
        .code(400)
        .send(apiError('IDEMPOTENCY_REQUIRED', 'Start analysis includes a submission key.', request.id));
    const normalized = normalizeRequest(request.body as RunRequest);
    if ('error' in normalized)
      return reply.code(400).send(apiError('INVALID_OPTIONS', normalized.error ?? 'Invalid options.', request.id));
    const runRequest = normalized.request;
    if (!runRequest) return reply.code(400).send(apiError('INVALID_OPTIONS', 'Invalid options.', request.id));
    const choice = modelChoices().find((model) => model.id === runRequest.model);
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
    const admitted = await jobs.admit(key, runRequest, ranByFor?.(session) ?? null);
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
}
