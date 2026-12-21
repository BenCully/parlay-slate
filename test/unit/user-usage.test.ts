import assert from 'node:assert/strict';
import test from 'node:test';
import { Value } from '@sinclair/typebox/value';
import { buildUserUsage, type UsageAccount, type UsageRun } from '../../server/user-usage.js';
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
  assert.equal(report.totals.runs, 1);
  assert.equal(report.users[0]?.runs, 1);
  assert.equal(report.unattributed, null);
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
