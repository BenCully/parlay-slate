import { randomUUID } from 'node:crypto';
import type { AvatarImage } from '../avatar.js';

export type UserRole = 'admin' | 'user';
export type UserStatus = 'pending' | 'active' | 'disabled';

export interface AppUser {
  userId: string;
  cognitoSub: string;
  email: string;
  emailNormalized: string;
  displayName: string | null;
  role: UserRole;
  status: UserStatus;
  source: string;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
  mfaEnabled: boolean;
  hasAvatar: boolean;
}

export interface NewUser {
  cognitoSub: string;
  email: string;
  displayName?: string | null;
  role: UserRole;
  status: UserStatus;
  source: string;
}

export interface AuditEvent {
  userId?: string | null;
  emailNormalized?: string | null;
  type: string;
  ipHash?: string | null;
  detail?: Record<string, unknown> | null;
}

export interface LoginFact {
  userId: string;
  count: number;
  lastAt: string | null;
}

/** Successful sign-ins grouped by account, plus a count of rejected attempts. */
export interface LoginFacts {
  signIns: LoginFact[];
  failedSignIns: number;
}

export interface UserStore {
  provision(input: NewUser): AppUser;
  getBySub(sub: string): AppUser | null;
  getById(userId: string): AppUser | null;
  getByEmail(emailNormalized: string): AppUser | null;
  updateDisplayName(userId: string, displayName: string | null): AppUser | null;
  setAvatar(userId: string, avatar: AvatarImage | null): AppUser | null;
  getAvatar(userId: string): AvatarImage | null;
  setStatus(userId: string, status: UserStatus): AppUser | null;
  setRole(userId: string, role: UserRole): AppUser | null;
  setMfaEnabled(userId: string, enabled: boolean): AppUser | null;
  setCognitoSub(userId: string, cognitoSub: string): AppUser | null;
  touchLogin(userId: string, at?: string): void;
  listByStatus(status: UserStatus, limit?: number): AppUser[];
  /** `since` is an ISO timestamp. Null counts the whole audit log. */
  loginFacts(since: string | null): LoginFacts;
  audit(event: AuditEvent): void;
  close(): void;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function nowIso(): string {
  return new Date().toISOString();
}

function copy(user: AppUser): AppUser {
  return { ...user };
}

export function createMemoryUserStore(): UserStore & { auditEvents: AuditEvent[] } {
  const byId = new Map<string, AppUser>();
  const bySub = new Map<string, AppUser>();
  const byEmail = new Map<string, AppUser>();
  const avatars = new Map<string, AvatarImage>();
  const auditEvents: AuditEvent[] = [];
  const auditAt: string[] = [];

  const store: UserStore & { auditEvents: AuditEvent[] } = {
    auditEvents,

    provision(input: NewUser): AppUser {
      const existing = bySub.get(input.cognitoSub);
      if (existing) return copy(existing);

      const emailNormalized = normalizeEmail(input.email);
      if (byEmail.has(emailNormalized)) {
        throw new Error(`email_normalized already exists: ${emailNormalized}`);
      }

      const at = nowIso();
      const user: AppUser = {
        userId: randomUUID(),
        cognitoSub: input.cognitoSub,
        email: input.email.trim(),
        emailNormalized,
        displayName: input.displayName ?? null,
        role: input.role,
        status: input.status,
        source: input.source,
        createdAt: at,
        updatedAt: at,
        lastLoginAt: null,
        mfaEnabled: false,
        hasAvatar: false,
      };
      byId.set(user.userId, user);
      bySub.set(user.cognitoSub, user);
      byEmail.set(user.emailNormalized, user);
      return copy(user);
    },

    getBySub(sub: string): AppUser | null {
      const user = bySub.get(sub);
      return user ? copy(user) : null;
    },

    getById(userId: string): AppUser | null {
      const user = byId.get(userId);
      return user ? copy(user) : null;
    },

    getByEmail(emailNormalized: string): AppUser | null {
      const user = byEmail.get(normalizeEmail(emailNormalized));
      return user ? copy(user) : null;
    },

    updateDisplayName(userId: string, displayName: string | null): AppUser | null {
      const user = byId.get(userId);
      if (!user) return null;
      user.displayName = displayName;
      user.updatedAt = nowIso();
      return copy(user);
    },

    setAvatar(userId: string, avatar: AvatarImage | null): AppUser | null {
      const user = byId.get(userId);
      if (!user) return null;
      if (avatar) avatars.set(userId, { type: avatar.type, bytes: Buffer.from(avatar.bytes) });
      else avatars.delete(userId);
      user.hasAvatar = avatar !== null;
      user.updatedAt = nowIso();
      return copy(user);
    },

    getAvatar(userId: string): AvatarImage | null {
      const avatar = avatars.get(userId);
      return avatar ? { type: avatar.type, bytes: Buffer.from(avatar.bytes) } : null;
    },

    setStatus(userId: string, status: UserStatus): AppUser | null {
      const user = byId.get(userId);
      if (!user) return null;
      user.status = status;
      user.updatedAt = nowIso();
      return copy(user);
    },

    setRole(userId: string, role: UserRole): AppUser | null {
      const user = byId.get(userId);
      if (!user) return null;
      user.role = role;
      user.updatedAt = nowIso();
      return copy(user);
    },

    setMfaEnabled(userId: string, enabled: boolean): AppUser | null {
      const user = byId.get(userId);
      if (!user) return null;
      user.mfaEnabled = enabled;
      user.updatedAt = nowIso();
      return copy(user);
    },

    setCognitoSub(userId: string, cognitoSub: string): AppUser | null {
      const user = byId.get(userId);
      if (!user) return null;
      if (user.cognitoSub === cognitoSub) return copy(user);
      const taken = bySub.get(cognitoSub);
      if (taken && taken.userId !== userId) return null;
      bySub.delete(user.cognitoSub);
      user.cognitoSub = cognitoSub;
      user.updatedAt = nowIso();
      bySub.set(cognitoSub, user);
      return copy(user);
    },

    touchLogin(userId: string, at?: string): void {
      const user = byId.get(userId);
      if (!user) return;
      const stamp = at ?? nowIso();
      user.lastLoginAt = stamp;
      user.updatedAt = stamp;
    },

    loginFacts(since: string | null): LoginFacts {
      let failedSignIns = 0;
      const byUser = new Map<string, { count: number; lastAt: string }>();
      for (let index = 0; index < auditEvents.length; index += 1) {
        const event = auditEvents[index];
        const at = auditAt[index] ?? '';
        if (!event || (since && at < since)) continue;
        if (event.type === 'login_failure') {
          failedSignIns += 1;
          continue;
        }
        if (event.type !== 'login_success' || !event.userId) continue;
        const current = byUser.get(event.userId);
        if (!current) byUser.set(event.userId, { count: 1, lastAt: at });
        else {
          current.count += 1;
          if (at > current.lastAt) current.lastAt = at;
        }
      }
      return {
        failedSignIns,
        signIns: [...byUser.entries()].map(([userId, fact]) => ({
          userId,
          count: fact.count,
          lastAt: fact.lastAt || null,
        })),
      };
    },

    listByStatus(status: UserStatus, limit?: number): AppUser[] {
      const rows = [...byId.values()]
        .filter((user) => user.status === status)
        .sort((a, b) => {
          if (a.createdAt < b.createdAt) return -1;
          if (a.createdAt > b.createdAt) return 1;
          return 0;
        })
        .map(copy);
      if (limit === undefined) return rows;
      return rows.slice(0, Math.max(0, Math.floor(limit)));
    },

    audit(event: AuditEvent): void {
      auditEvents.push({ ...event });
      auditAt.push(nowIso());
    },

    close(): void {
      // In-memory store holds no external resources.
    },
  };

  return store;
}
