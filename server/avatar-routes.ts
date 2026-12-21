import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { type AuthSession, dtoFromUser } from './auth-session.js';
import { readAvatar } from './avatar.js';
import type { UserStore } from './users/store.js';

type Session = { id: string } & AuthSession;

export type AvatarRouteDeps = {
  originOk: (request: FastifyRequest) => boolean;
  sessionUser: (request: FastifyRequest, reply: FastifyReply) => Session | null;
  csrfPasses: (request: FastifyRequest, session: AuthSession) => boolean;
  fail: (
    request: FastifyRequest,
    reply: FastifyReply,
    status: number,
    code: string,
    message: string,
    retryable?: boolean,
  ) => unknown;
  tryRate: (entries: { key: string; windowMs: number; limit: number }[]) => boolean;
  rateLimited: (request: FastifyRequest, reply: FastifyReply) => unknown;
  badOrigin: (request: FastifyRequest, reply: FastifyReply) => unknown;
  badCsrf: (request: FastifyRequest, reply: FastifyReply) => unknown;
  unauthenticated: (request: FastifyRequest, reply: FastifyReply) => unknown;
  store: UserStore;
  audit: (
    request: FastifyRequest,
    event: { userId?: string | null; emailNormalized?: string; type: string; detail?: Record<string, unknown> },
  ) => void;
};

const AVATAR_LIMIT = 96 * 1024;
const AVATAR_WINDOW_MS = 15 * 60 * 1000;
const AVATAR_WRITES = 20;

/**
 * Image parsers live on this plugin only. The root server keeps its 16 KB
 * JSON limit, so a login request cannot submit a 96 KB image body.
 */
export function registerAvatarRoutes(app: FastifyInstance, deps: AvatarRouteDeps) {
  return app.register(async function avatarRoutes(avatarApp) {
    for (const type of ['image/jpeg', 'image/png', 'image/webp']) {
      avatarApp.addContentTypeParser(type, { parseAs: 'buffer', bodyLimit: AVATAR_LIMIT }, (_request, body, done) => {
        done(null, body);
      });
    }

    function allowWrite(request: FastifyRequest, reply: FastifyReply, userId: string) {
      const allowed = deps.tryRate([
        { key: `avatar:user:${userId}`, windowMs: AVATAR_WINDOW_MS, limit: AVATAR_WRITES },
      ]);
      if (!allowed) deps.rateLimited(request, reply);
      return allowed;
    }

    avatarApp.get('/auth/api/me/avatar', async (request, reply) => {
      const session = deps.sessionUser(request, reply);
      if (!session?.userId) return;
      const avatar = deps.store.getAvatar(session.userId);
      if (!avatar) return reply.code(404).type('text/plain').send('Not found');
      return reply.header('Cross-Origin-Resource-Policy', 'same-origin').type(avatar.type).send(avatar.bytes);
    });

    avatarApp.post('/auth/api/me/avatar', { bodyLimit: AVATAR_LIMIT }, async (request, reply) => {
      if (!deps.originOk(request)) return deps.badOrigin(request, reply);
      const session = deps.sessionUser(request, reply);
      if (!session?.userId) return;
      if (!deps.csrfPasses(request, session)) return deps.badCsrf(request, reply);
      if (!allowWrite(request, reply, session.userId)) return;
      const bytes = Buffer.isBuffer(request.body)
        ? request.body
        : request.body instanceof Uint8Array
          ? Buffer.from(request.body)
          : null;
      const header = typeof request.headers['content-type'] === 'string' ? request.headers['content-type'] : undefined;
      const avatar = bytes ? readAvatar(header, bytes) : null;
      if (!avatar) {
        return deps.fail(request, reply, 400, 'UNSUPPORTED_IMAGE', 'Use a JPEG, PNG, or WebP image under 96 KB.');
      }
      const user = deps.store.setAvatar(session.userId, avatar);
      if (!user) return deps.unauthenticated(request, reply);
      deps.audit(request, {
        userId: user.userId,
        emailNormalized: user.emailNormalized,
        type: 'avatar_updated',
      });
      return reply.code(200).send(dtoFromUser(user));
    });

    avatarApp.delete('/auth/api/me/avatar', async (request, reply) => {
      if (!deps.originOk(request)) return deps.badOrigin(request, reply);
      const session = deps.sessionUser(request, reply);
      if (!session?.userId) return;
      if (!deps.csrfPasses(request, session)) return deps.badCsrf(request, reply);
      if (!allowWrite(request, reply, session.userId)) return;
      const user = deps.store.setAvatar(session.userId, null);
      if (!user) return deps.unauthenticated(request, reply);
      deps.audit(request, {
        userId: user.userId,
        emailNormalized: user.emailNormalized,
        type: 'avatar_removed',
      });
      return reply.code(200).send(dtoFromUser(user));
    });
  });
}
