import type { UserUsageAccountDto, UserUsageDto } from '../shared/user-usage.js';

const RUN_ID = /^[a-z][a-z0-9_]{7,79}$/;
const UUID_USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 86_400_000;

export type UsageRun = {
  id: string;
  status: string;
  modelLabel: string | null;
  sourceLabel: string | null;
  scopeLabel: string;
  scope?: readonly string[];
  savedAt: string | null;
  startedAt: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  usageKnown: boolean;
  actorUserId: string | null;
  actorName: string | null;
};

export type UsageAccount = {
  userId: string;
  email: string;
  displayName: string | null;
  status: 'active' | 'pending' | 'disabled';
  createdAt: string;
  lastLoginAt: string | null;
  hasAvatar: boolean;
  avatarRevision: string | null;
  signIns: number;
};

type Bucket = {
  userId: string | null;
  savedName: string | null;
  runs: UsageRun[];
};

function clip(value: string | null | undefined, max: number): string | null {
  const text = value?.trim() ?? '';
  if (!text) return null;
  return text.slice(0, max);
}

function whole(value: number | null | undefined): number | null {
  if (value == null || !Number.isInteger(value) || value < 0) return null;
  return value;
}

function runAt(run: UsageRun): string | null {
  return clip(run.savedAt, 40) ?? clip(run.startedAt, 40);
}

function inWindow(at: string | null, since: string | null): boolean {
  if (!since) return true;
  // A save with no timestamp (corrupt or legacy) cannot be placed in a window,
  // so it stays in every range instead of disappearing from 7/30/90 days.
  if (at == null) return true;
  // Compare parsed instants, not strings: a saved timestamp carrying an offset
  // (for example -06:00) sorts wrongly against a UTC Z string lexicographically.
  const atMs = Date.parse(at);
  const sinceMs = Date.parse(since);
  if (Number.isNaN(atMs) || Number.isNaN(sinceMs)) return at >= since;
  return atMs >= sinceMs;
}

const ZONE_NAME = /^[A-Za-z0-9_+\-/]{1,80}$/;

/** Accept a real IANA zone; anything else buckets in UTC. */
export function resolveUsageZone(raw: unknown): string {
  if (typeof raw !== 'string' || !ZONE_NAME.test(raw)) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: raw }).format(0);
    return raw;
  } catch {
    return 'UTC';
  }
}

/** Calendar day in `zone`, so the chart matches Last run / Recent runs. */
function dayInZone(at: string, zone: string): string | null {
  const ms = Date.parse(at);
  if (Number.isNaN(ms)) {
    const fallback = at.slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(fallback) ? fallback : null;
  }
  try {
    const day = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(ms));
    return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
  } catch {
    const fallback = at.slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(fallback) ? fallback : null;
  }
}

function sportsOf(run: UsageRun): string[] {
  const fromScope = (run.scope ?? [])
    .map((key) => clip(key.split('/')[0], 80))
    .filter((label): label is string => Boolean(label));
  if (fromScope.length) return [...new Set(fromScope)];
  const label = clip(run.scopeLabel, 160);
  if (!label || label === 'Saved slate') return [];
  return [
    ...new Set(
      label
        .split(',')
        .map((part) => clip(part, 80))
        .filter((part): part is string => Boolean(part)),
    ),
  ];
}

function ranked(counts: Map<string, number>, limit: number): { label: string; runs: number }[] {
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([label, runs]) => ({ label, runs }));
}

function accountOf(bucket: Bucket, accounts: Map<string, UsageAccount>, zone: string): UserUsageAccountDto {
  const account = bucket.userId ? accounts.get(bucket.userId) : undefined;
  const savedName = clip(bucket.savedName, 80);
  const liveName = clip(account?.displayName, 80);
  let displayName = liveName ?? savedName;
  if (!displayName && bucket.userId && !UUID_USER_ID.test(bucket.userId)) displayName = clip(bucket.userId, 80);
  let succeeded = 0;
  let partial = 0;
  let failed = 0;
  let other = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let firstRunAt: string | null = null;
  let lastRunAt: string | null = null;
  const models = new Map<string, number>();
  const sports = new Map<string, number>();
  const days = new Map<string, { runs: number; inputTokens: number }>();
  const recent: UsageRun[] = [];
  for (const run of bucket.runs) {
    if (run.status === 'succeeded') succeeded += 1;
    else if (run.status === 'partial') partial += 1;
    else if (run.status === 'failed') failed += 1;
    else other += 1;
    const input = run.usageKnown ? whole(run.inputTokens) : null;
    const output = run.usageKnown ? whole(run.outputTokens) : null;
    if (input != null) inputTokens += input;
    if (output != null) outputTokens += output;
    const at = runAt(run);
    if (at) {
      if (!firstRunAt || at < firstRunAt) firstRunAt = at;
      if (!lastRunAt || at > lastRunAt) lastRunAt = at;
      const day = dayInZone(at, zone);
      if (day) {
        const current = days.get(day) ?? { runs: 0, inputTokens: 0 };
        current.runs += 1;
        current.inputTokens += input ?? 0;
        days.set(day, current);
      }
    }
    const model = clip(run.modelLabel, 40) ?? 'Saved';
    models.set(model, (models.get(model) ?? 0) + 1);
    for (const sport of sportsOf(run)) sports.set(sport, (sports.get(sport) ?? 0) + 1);
    recent.push(run);
  }
  recent.sort((a, b) => (runAt(b) ?? '').localeCompare(runAt(a) ?? '') || b.id.localeCompare(a.id));
  return {
    userId: bucket.userId,
    displayName,
    email: clip(account?.email, 254),
    accountStatus: bucket.userId ? (account?.status ?? 'unknown') : 'unrecorded',
    hasAvatar: Boolean(account?.hasAvatar && account.avatarRevision),
    avatarRevision: account?.hasAvatar ? clip(account.avatarRevision, 40) : null,
    memberSince: clip(account?.createdAt, 40),
    lastLoginAt: clip(account?.lastLoginAt, 40),
    signIns: account?.signIns ?? 0,
    runs: bucket.runs.length,
    succeeded,
    partial,
    failed,
    other,
    inputTokens,
    outputTokens,
    firstRunAt,
    lastRunAt,
    models: ranked(models, 6),
    sports: ranked(sports, 8),
    days: [...days.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .slice(0, 21)
      .map(([day, value]) => ({ day, runs: value.runs, inputTokens: value.inputTokens })),
    // Filter on the id shape before slicing, so a malformed id drops out
    // instead of consuming one of the eight slots.
    recent: recent
      .filter((run) => RUN_ID.test(run.id))
      .slice(0, 8)
      .map((run) => ({
        id: run.id,
        at: runAt(run),
        status: clip(run.status, 40) ?? 'stored',
        modelLabel: clip(run.modelLabel, 40),
        sourceLabel: clip(run.sourceLabel, 120),
        scopeLabel: clip(run.scopeLabel, 160) ?? 'Saved slate',
        inputTokens: run.usageKnown ? whole(run.inputTokens) : null,
        outputTokens: run.usageKnown ? whole(run.outputTokens) : null,
      })),
  };
}

export function buildUserUsage(input: {
  now: string;
  range: UserUsageDto['range'];
  accountsConfigured: boolean;
  failedSignIns: number;
  runs: readonly UsageRun[];
  accounts: readonly UsageAccount[];
  /** IANA zone for the day chart. Omit to bucket in UTC. */
  zone?: string;
}): UserUsageDto {
  const zone = input.zone ?? 'UTC';
  const days = input.range === 'all' ? null : Number(input.range);
  const since = days == null ? null : new Date(Date.parse(input.now) - days * DAY_MS).toISOString();
  const runs = input.runs.filter((run) => inWindow(runAt(run), since));
  const byUser = new Map<string, Bucket>();
  const unattributed: Bucket = { userId: null, savedName: null, runs: [] };
  let attributedRuns = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let runsWithUsage = 0;
  for (const run of runs) {
    const userId = clip(run.actorUserId, 80);
    if (run.usageKnown && (whole(run.inputTokens) != null || whole(run.outputTokens) != null)) runsWithUsage += 1;
    const input = run.usageKnown ? whole(run.inputTokens) : null;
    const output = run.usageKnown ? whole(run.outputTokens) : null;
    if (input != null) inputTokens += input;
    if (output != null) outputTokens += output;
    if (!userId) {
      unattributed.runs.push(run);
      continue;
    }
    attributedRuns += 1;
    const bucket = byUser.get(userId) ?? { userId, savedName: null, runs: [] };
    if (!bucket.savedName) bucket.savedName = clip(run.actorName, 80);
    bucket.runs.push(run);
    byUser.set(userId, bucket);
  }
  const accounts = new Map(input.accounts.map((account) => [account.userId, account]));
  for (const account of input.accounts) {
    if (!byUser.has(account.userId)) {
      byUser.set(account.userId, { userId: account.userId, savedName: null, runs: [] });
    }
  }
  const users = [...byUser.values()]
    .map((bucket) => accountOf(bucket, accounts, zone))
    .sort((a, b) => {
      const left = a.lastRunAt ?? a.lastLoginAt ?? a.memberSince ?? '';
      const right = b.lastRunAt ?? b.lastLoginAt ?? b.memberSince ?? '';
      return right.localeCompare(left) || (a.email ?? '').localeCompare(b.email ?? '');
    });
  const activeAccounts = input.accounts.filter((account) => account.status === 'active').length;
  return {
    generatedAt: clip(input.now, 40) ?? input.now,
    range: input.range,
    accountsConfigured: input.accountsConfigured,
    omittedAccounts: Math.max(0, users.length - 100),
    failedSignIns: Math.max(0, input.failedSignIns),
    // `accounts` counts the configured account rows, while `users` also carries
    // unknown `actorUserId`s from saved runs, so the two can differ.
    totals: {
      accounts: input.accounts.length,
      activeAccounts,
      runs: runs.length,
      attributedRuns,
      unattributedRuns: unattributed.runs.length,
      inputTokens,
      outputTokens,
      runsWithUsage,
      signIns: input.accounts.reduce((sum, account) => sum + Math.max(0, account.signIns), 0),
    },
    users: users.slice(0, 100),
    unattributed: unattributed.runs.length ? accountOf(unattributed, accounts, zone) : null,
  };
}
