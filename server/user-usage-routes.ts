import type { FastifyInstance } from 'fastify';
import type { DataPaths } from '../core/paths.js';
import type { ApiError } from '../shared/contracts.js';
import { UserUsageSchema } from '../shared/user-usage.js';
import { listCatalog } from './catalog.js';
import { seal } from './seal.js';
import { buildUserUsage, type UsageAccount } from './user-usage.js';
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
    apiError: (code: string, message: string, requestId: string, retryable?: boolean) => ApiError;
  },
) {
  app.get('/api/v1/user-analytics', async (request, reply) => {
    const query = request.query as { range?: string };
    const range = query.range ?? 'all';
    if (!RANGES.has(range)) {
      return reply.code(400).send(options.apiError('INVALID_OPTIONS', 'Range must be all, 7, 30, or 90.', request.id));
    }
    const entries = await listCatalog(options.paths);
    const directory = options.users ? accountsOf(options.users) : { accounts: [], failedSignIns: 0 };
    return seal(
      UserUsageSchema,
      buildUserUsage({
        now: new Date().toISOString(),
        range: range as 'all' | '7' | '30' | '90',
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
