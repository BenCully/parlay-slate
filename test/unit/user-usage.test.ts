import assert from 'node:assert/strict';
import test from 'node:test';
import { Value } from '@sinclair/typebox/value';
import { buildUserUsage, type UsageAccount, type UsageRun } from '../../server/user-usage.js';
import { createSqliteUserStore } from '../../server/users/sqlite-store.js';
import { createMemoryUserStore } from '../../server/users/store.js';
import { UserUsageSchema } from '../../shared/user-usage.js';

const NOW = '2026-12-20T18:00:00.000Z';

function run(over: Partial<UsageRun> & Pick<UsageRun, 'id'>): UsageRun {
  return {
    status: 'succeeded',
    modelLabel: 'Jev',
    sourceLabel: 'All books',
    scopeLabel: 'Football, Soccer',
    savedAt: NOW,
    startedAt: NOW,
    inputTokens: 100,
    outputTokens: 20,
    usageKnown: true,
    actorUserId: null,
    actorName: null,
    ...over,
  };
}

function account(over: Partial<UsageAccount> = {}): UsageAccount {
  return {
    userId: 'user-ada',
    email: 'ada@example.com',
    displayName: 'Ada',
    status: 'active',
    createdAt: '2026-12-01T00:00:00.000Z',
    lastLoginAt: '2026-12-20T12:00:00.000Z',
    hasAvatar: true,
    avatarRevision: '2026-12-20T12:00:00.000Z',
    signIns: 3,
    ...over,
  };
}

test('user usage attributes runs to the live account and keeps unsigned saves apart', () => {
  const report = buildUserUsage({
    now: NOW,
    range: 'all',
    accountsConfigured: true,
    failedSignIns: 2,
    accounts: [
      account(),
      account({
        userId: 'user-ben',
        email: 'ben@example.com',
        displayName: null,
        signIns: 1,
        status: 'pending',
        hasAvatar: false,
        avatarRevision: null,
      }),
    ],
    runs: [
      run({
        id: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        actorUserId: 'user-ada',
        actorName: 'Old Ada',
        scope: ['Football/NFL', 'Hockey/NHL'],
        inputTokens: 1000,
        outputTokens: 50,
      }),
      run({
        id: 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        actorUserId: 'user-ada',
        status: 'partial',
        savedAt: '2026-12-10T00:00:00.000Z',
        modelLabel: 'Tail-Jev',
        usageKnown: false,
        inputTokens: 9,
        outputTokens: 9,
      }),
      run({ id: 'run_cccccccccccccccccccccccccccccccc', actorUserId: null, status: 'failed' }),
      run({
        id: 'run_dddddddddddddddddddddddddddddddd',
        actorUserId: '550e8400-e29b-41d4-a716-446655440000',
        actorName: null,
        status: 'cancelled',
      }),
    ],
  });
  const errors = [...Value.Errors(UserUsageSchema, report)].map((error) => error.path).join(',');
  assert.equal(Value.Check(UserUsageSchema, report), true, errors);
  assert.equal(report.totals.runs, 4);
  assert.equal(report.totals.attributedRuns, 3);
  assert.equal(report.totals.unattributedRuns, 1);
  assert.equal(report.totals.accounts, 2);
  assert.equal(report.totals.activeAccounts, 1);
  assert.equal(report.totals.signIns, 4);
  assert.equal(report.totals.inputTokens, 1000 + 100 + 100);
  assert.equal(report.totals.runsWithUsage, 3);
  assert.equal(report.failedSignIns, 2);
  const ada = report.users.find((user) => user.userId === 'user-ada');
  assert.equal(ada?.displayName, 'Ada');
  assert.equal(ada?.email, 'ada@example.com');
  assert.equal(ada?.runs, 2);
  assert.equal(ada?.succeeded, 1);
  assert.equal(ada?.partial, 1);
  assert.equal(ada?.inputTokens, 1000);
  assert.equal(ada?.outputTokens, 50);
  assert.deepEqual(
    ada?.sports.map((sport) => sport.label),
    ['Football', 'Hockey', 'Soccer'],
  );
  assert.equal(ada?.models[0]?.label, 'Jev');
  assert.equal(ada?.recent[0]?.id, 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  const member = report.users.find((user) => user.userId === '550e8400-e29b-41d4-a716-446655440000');
  assert.equal(member?.displayName, null);
  assert.equal(member?.accountStatus, 'unknown');
  assert.equal(member?.other, 1);
  const quiet = report.users.find((user) => user.userId === 'user-ben');
  assert.equal(quiet?.runs, 0);
  assert.equal(quiet?.signIns, 1);
  assert.equal(report.unattributed?.accountStatus, 'unrecorded');
  assert.equal(report.unattributed?.runs, 1);
  assert.equal(report.unattributed?.failed, 1);
});

test('a bounded range drops older runs and keeps the account', () => {
  const report = buildUserUsage({
    now: NOW,
    range: '7',
    accountsConfigured: true,
    failedSignIns: 0,
    accounts: [account()],
    runs: [
      run({ id: 'run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', actorUserId: 'user-ada', savedAt: NOW }),
      run({
        id: 'run_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        actorUserId: 'user-ada',
        savedAt: '2026-11-01T00:00:00.000Z',
      }),
      run({ id: 'run_cccccccccccccccccccccccccccccccc', savedAt: null, startedAt: null }),
    ],
  });
  // The November run is outside the window. The undated save stays, so it does
  // not vanish when switching off All time.
  assert.equal(report.totals.runs, 2);
  assert.equal(report.users[0]?.runs, 1);
  assert.equal(report.unattributed?.runs, 1);
});

test('the day chart buckets a late-evening Central run on the local calendar day', () => {
  const report = buildUserUsage({
    now: NOW,
    range: 'all',
    zone: 'America/Chicago',
    accountsConfigured: true,
    failedSignIns: 0,
    accounts: [],
    runs: [
      run({
        id: 'run_eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
        actorUserId: 'user-ada',
        // 2026-12-21T03:30:00Z is 9:30 PM CST on Dec 20.
        savedAt: '2026-12-21T03:30:00.000Z',
      }),
    ],
  });
  const ada = report.users.find((user) => user.userId === 'user-ada');
  assert.deepEqual(
    ada?.days.map((day) => day.day),
    ['2026-12-20'],
  );
});

test('a saved timestamp with an offset is compared by instant, not by string', () => {
  const report = buildUserUsage({
    now: NOW,
    range: '7',
    accountsConfigured: true,
    failedSignIns: 0,
    accounts: [],
    runs: [
      run({
        id: 'run_dddddddddddddddddddddddddddddddd',
        actorUserId: 'user-ada',
        savedAt: '2026-12-13T12:00:00-06:00',
      }),
    ],
  });
  // 2026-12-13T12:00:00-06:00 is exactly 2026-12-13T18:00:00.000Z, the
  // start of the 7-day window, so the run is on the boundary and counts.
  // A lexicographic compare of the raw strings would drop it: '-06:00' sorts
  // before '.000Z' at the same instant.
  assert.equal(report.totals.runs, 1);
  assert.equal(report.totals.attributedRuns, 1);
});

test('a malformed run id drops out before slicing, so eight recent slots stay filled', () => {
  // The malformed id is the newest, so it sorts first. Slicing before filtering
  // would let it consume one of the eight slots and return only seven runs.
  const report = buildUserUsage({
    now: NOW,
    range: 'all',
    accountsConfigured: true,
    failedSignIns: 0,
    accounts: [],
    runs: [
      run({ id: 'NOT-A-VALID-RUN-ID', actorUserId: 'user-ada', savedAt: NOW }),
      ...Array.from({ length: 8 }, (_, i) =>
        run({
          id: `run_${String(i).padStart(32, '0')}`,
          actorUserId: 'user-ada',
          savedAt: `2026-12-${String(19 - i).padStart(2, '0')}T00:00:00.000Z`,
        }),
      ),
    ],
  });
  const ada = report.users.find((user) => user.userId === 'user-ada');
  assert.equal(ada?.recent.length, 8);
  assert.ok(ada?.recent.every((entry) => /^run_[a-z0-9_]+$/.test(entry.id)));
});

test('the memory account store counts sign-ins without listing rejected attempts', () => {
  const users = createMemoryUserStore();
  const ada = users.provision({
    cognitoSub: 'sub-ada',
    email: 'ada@example.com',
    displayName: 'Ada',
    role: 'user',
    status: 'active',
    source: 'test',
  });
  users.audit({ userId: ada.userId, type: 'login_success' });
  users.audit({ userId: ada.userId, type: 'login_success' });
  users.audit({ type: 'login_failure', emailNormalized: 'ada@example.com' });
  const facts = users.loginFacts(null);
  assert.equal(facts.failedSignIns, 1);
  assert.equal(facts.signIns.length, 1);
  assert.equal(facts.signIns[0]?.userId, ada.userId);
  assert.equal(facts.signIns[0]?.count, 2);
  assert.equal(users.loginFacts('2999-01-01T00:00:00.000Z').signIns.length, 0);
});

test('the sqlite account store answers loginFacts unbounded and bounded', () => {
  const users = createSqliteUserStore(':memory:');
  try {
    const ada = users.provision({
      cognitoSub: 'sub-ada-sqlite',
      email: 'ada@example.com',
      displayName: 'Ada',
      role: 'user',
      status: 'active',
      source: 'test',
    });
    users.audit({ userId: ada.userId, type: 'login_success' });
    users.audit({ userId: ada.userId, type: 'login_success' });
    users.audit({ type: 'login_failure', emailNormalized: 'ada@example.com' });
    const facts = users.loginFacts(null);
    assert.equal(facts.failedSignIns, 1);
    assert.equal(facts.signIns.length, 1);
    assert.equal(facts.signIns[0]?.userId, ada.userId);
    assert.equal(facts.signIns[0]?.count, 2);
    assert.ok(facts.signIns[0]?.lastAt);
    // A window past every event counts nothing; a window before all of them
    // counts everything, matching the memory store.
    const future = users.loginFacts('2999-01-01T00:00:00.000Z');
    assert.equal(future.failedSignIns, 0);
    assert.equal(future.signIns.length, 0);
    const past = users.loginFacts('2000-01-01T00:00:00.000Z');
    assert.equal(past.failedSignIns, 1);
    assert.equal(past.signIns.length, 1);
    assert.equal(past.signIns[0]?.count, 2);
  } finally {
    users.close();
  }
});

test('more than 100 accounts omit the extras and keep the first 100 in sort order', () => {
  const accounts = Array.from({ length: 101 }, (_, index) =>
    account({
      userId: `user-${String(index).padStart(3, '0')}`,
      email: `u${String(index).padStart(3, '0')}@example.com`,
      displayName: `User ${index}`,
      lastLoginAt: '2026-12-01T00:00:00.000Z',
      signIns: 0,
      hasAvatar: false,
      avatarRevision: null,
    }),
  );
  const report = buildUserUsage({
    now: NOW,
    range: 'all',
    accountsConfigured: true,
    failedSignIns: 0,
    accounts,
    runs: [],
  });
  assert.equal(report.omittedAccounts, 1);
  assert.equal(report.users.length, 100);
  assert.equal(report.users[0]?.email, 'u000@example.com');
  assert.equal(report.users[99]?.email, 'u099@example.com');
  assert.equal(
    report.users.some((user) => user.email === 'u100@example.com'),
    false,
  );
});
