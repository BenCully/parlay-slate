import { createHash, timingSafeEqual } from 'node:crypto';
import type { AuthMeDto } from '../shared/auth-contracts.js';
import type { RegistrationMode } from './exposure.js';
import type { IdTokenCheck } from './id-token.js';
import type { AppUser, UserStore } from './users/store.js';

export type AuthSession = {
  csrf: string;
  email?: string;
  createdAt: number;
  userId?: string;
  role?: string;
  accessToken?: string;
  refreshToken?: string;
  accessTokenExpiresAt?: number;
};

export const SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000;
export const SESSION_CAP = 500;

export type VerifyIdToken = (
  token: string,
  expected: IdTokenCheck,
) => Promise<{ email: string; sub?: string; emailVerified?: boolean } | null>;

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

export function safeNextPath(raw: unknown): string {
  if (typeof raw !== 'string') return '/';
  if (!raw.startsWith('/') || raw.startsWith('//')) return '/';
  if (raw.includes('\\')) return '/';
  for (const char of raw) {
    const code = char.charCodeAt(0);
    if (code <= 31 || code === 127) return '/';
  }
  return raw;
}

export function hashIp(ip: string): string {
  return createHash('sha256').update(ip).digest('hex').slice(0, 32);
}

/**
 * Trust the host reverse proxy. Caddy on the host connects to the published
 * port. Inside Docker that peer is the bridge gateway (172.16.0.0/12), not
 * 127.0.0.1. A public address is never trusted, so a client cannot spoof
 * X-Forwarded-For by talking to the process directly.
 */
export function trustHostProxy(address: string): boolean {
  const raw = address.trim().toLowerCase();
  if (raw === '::1') return true;
  const ip = raw.startsWith('::ffff:') ? raw.slice('::ffff:'.length) : raw;
  if (ip === '127.0.0.1') return true;
  const parts = ip.split('.');
  if (parts.length !== 4) return false;
  const nums = parts.map((part) => Number(part));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const first = nums[0] ?? -1;
  const second = nums[1] ?? -1;
  return first === 172 && second >= 16 && second <= 31;
}

export function revokeUserSessions(
  sessions: Map<string, AuthSession>,
  match: { userId?: string; email?: string },
  exceptId?: string,
) {
  const email = match.email?.trim().toLowerCase();
  const userId = match.userId;
  for (const [id, session] of sessions) {
    if (exceptId && id === exceptId) continue;
    const byUser = Boolean(userId) && session.userId === userId;
    const byEmail = Boolean(email) && (session.email ?? '').trim().toLowerCase() === email;
    if (byUser || byEmail) sessions.delete(id);
  }
}

export function remember(sessions: Map<string, AuthSession>, id: string, session: AuthSession, now = Date.now()) {
  sessions.set(id, session);
  for (const [key, existing] of sessions) {
    if (!sessionLive(existing, now)) sessions.delete(key);
  }
  while (sessions.size > SESSION_CAP) {
    const oldest = sessions.keys().next().value;
    if (!oldest) break;
    sessions.delete(oldest);
  }
}

export function emailAllowed(email: string, allowed: readonly string[]) {
  const value = email.trim().toLowerCase();
  return value.length > 0 && allowed.includes(value);
}

export function dtoFromUser(user: AppUser): AuthMeDto {
  return {
    userId: user.userId,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    status: user.status,
    mfaEnabled: user.mfaEnabled,
    avatarRevision: user.hasAvatar ? user.updatedAt : null,
  };
}

function provisionRow(
  users: UserStore,
  mode: RegistrationMode,
  legacyEmails: readonly string[],
  cognitoSub: string,
  email: string,
  displayName?: string | null,
): AppUser {
  const bySub = cognitoSub ? users.getBySub(cognitoSub) : null;
  if (bySub) return bySub;
  const byEmail = users.getByEmail(email);
  if (byEmail) {
    if (cognitoSub && !cognitoSub.startsWith('pending:') && byEmail.cognitoSub.startsWith('pending:')) {
      return users.setCognitoSub(byEmail.userId, cognitoSub) ?? byEmail;
    }
    return byEmail;
  }
  const normalizedEmail = email.trim().toLowerCase();
  const legacy = legacyEmails.some((entry) => entry.trim().toLowerCase() === normalizedEmail);
  try {
    return users.provision({
      cognitoSub,
      email,
      displayName: displayName ?? null,
      role: legacy ? 'admin' : 'user',
      status: legacy ? 'active' : mode === 'open' ? 'active' : 'pending',
      source: legacy ? 'legacy_allowlist' : 'self_signup',
    });
  } catch {
    const racedSub = cognitoSub ? users.getBySub(cognitoSub) : null;
    if (racedSub) return racedSub;
    const racedEmail = users.getByEmail(email);
    if (racedEmail) return racedEmail;
    throw new Error('provisioning failed');
  }
}

export function provisionForAuth(
  users: UserStore,
  mode: RegistrationMode,
  legacyEmails: readonly string[],
  claims: { sub: string; email: string },
  displayName?: string | null,
): AppUser {
  return provisionRow(users, mode, legacyEmails, claims.sub, claims.email, displayName);
}

export function provisionByEmail(
  users: UserStore,
  mode: RegistrationMode,
  legacyEmails: readonly string[],
  email: string,
  displayName?: string | null,
  subHint?: string,
): AppUser {
  // Sign-up returns the Cognito sub as userId when known. A client (or test
  // double) that omits it still gets a pending row keyed by email. The first
  // login that knows the real sub replaces a `pending:` placeholder.
  const sub = subHint && subHint.length > 0 ? subHint : `pending:${email.trim().toLowerCase()}`;
  return provisionRow(users, mode, legacyEmails, sub, email, displayName);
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
