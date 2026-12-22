import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DataPaths } from '../core/paths.js';
import type { ApiError } from '../shared/contracts.js';
import { UserUsageSchema } from '../shared/user-usage.js';
import { type AuthSession, emailAllowed, readSession } from './auth-session.js';
import { listCatalog } from './catalog.js';
import { seal } from './seal.js';
import { buildUserUsage, resolveUsageZone, type UsageAccount } from './user-usage.js';
import type { UserStatus, UserStore } from './users/store.js';

const RANGES = new Set(['all', '7', '30', '90']);
const STATUSES: readonly UserStatus[] = ['active', 'pending', 'disabled'];

function accountsOf(users: UserStore): { accounts: UsageAccount[]; failedSignIns: number } {
  const facts = users.loginFacts(null);
  const signIns = new Map(facts.signIns.map((fact) => [fact.userId, fact.count]));
  const accounts = STATUSES.flatMap((status) =>
    users.listByStatus(status).map((user) => ({
      userId: user.userId,
      email: user.email,
      displayName: user.displayName,
      status: user.status,
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt,
      hasAvatar: user.hasAvatar,
      avatarRevision: user.hasAvatar ? user.updatedAt : null,
      signIns: signIns.get(user.userId) ?? 0,
    })),
  );
  return { accounts, failedSignIns: facts.failedSignIns };
}

export function registerUserUsageRoutes(
  app: FastifyInstance,
  options: {
    paths: DataPaths;
    users: UserStore | null;
    /** Session map, so the admin check resolves the role from the store, never from a cached session. */
    sessions: Map<string, AuthSession>;
    secure: boolean;
    /** Legacy allowlist emails. A session without a user row is only valid for these. */
    legacyEmails: readonly string[];
    apiError: (code: string, message: string, requestId: string, retryable?: boolean) => ApiError;
  },
) {
  /**
   * The report lists every account's email, status, and sign-in audit totals,
   * so with an account store configured only an admin session may read it.
   * The role is resolved from the store on each request, so a demoted account
   * loses access on the next call, not at the next sign-in.
   */
  function isAdmin(request: FastifyRequest): boolean {
    const session = readSession(request, options.sessions, options.secure);
    if (!session) return false;
    if (session.userId) {
      const user = options.users?.getById(session.userId);
      return user != null && user.role === 'admin' && user.status === 'active';
    }
    // A legacy allowlist session has no user row; the allowlist is the trusted account list.
    return emailAllowed(session.email ?? '', options.legacyEmails);
  }

  app.get('/api/v1/user-analytics', async (request, reply) => {
    if (options.users && !isAdmin(request)) {
      return reply
        .code(403)
        .send(options.apiError('FORBIDDEN', 'User analytics is only available to administrators.', request.id));
    }
    const query = request.query as { range?: string; zone?: string };
    const range = query.range ?? 'all';
    if (!RANGES.has(range)) {
      return reply.code(400).send(options.apiError('INVALID_OPTIONS', 'Range must be all, 7, 30, or 90.', request.id));
    }
    const zone = resolveUsageZone(query.zone);
    const entries = await listCatalog(options.paths);
    const directory = options.users ? accountsOf(options.users) : { accounts: [], failedSignIns: 0 };
    return seal(
      UserUsageSchema,
      buildUserUsage({
        now: new Date().toISOString(),
        range: range as 'all' | '7' | '30' | '90',
        zone,
        accountsConfigured: options.users != null,
        failedSignIns: directory.failedSignIns,
        accounts: directory.accounts,
        runs: entries.map((entry) => ({
          id: entry.id,
          status: entry.summary.status,
          modelLabel: entry.summary.modelLabel,
          sourceLabel: entry.summary.sourceLabel,
          scopeLabel: entry.summary.scopeLabel,
          scope: entry.summary.scope,
          savedAt: entry.summary.savedAt,
          startedAt: entry.summary.startedAt,
          inputTokens: entry.summary.inputTokens,
          outputTokens: entry.summary.outputTokens,
          usageKnown: entry.summary.usageKnown,
          actorUserId: entry.summary.actorUserId ?? null,
          actorName: entry.summary.actorName ?? null,
        })),
      }),
      'user-analytics',
    );
  });
}
