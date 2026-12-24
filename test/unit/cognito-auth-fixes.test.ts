import assert from 'node:assert/strict';
import test from 'node:test';
import {
  type AuthSession,
  remember,
  SESSION_CAP,
  SESSION_MAX_AGE_MS,
  trustHostProxy,
} from '../../server/auth-session.js';
import { cognitoSecretHash, mapConfirmError } from '../../server/cognito-client.js';
import { createSqliteUserStore } from '../../server/users/sqlite-store.js';

test('cognitoSecretHash matches the AWS username-then-clientId vector', () => {
  const username = 'jane@example.com';
  const clientId = '1exampleclientid';
  const clientSecret = 'example-client-secret';
  assert.equal(cognitoSecretHash(clientId, clientSecret, username), 'NQ73YIS/szPiGa0rearRaDmYF3O8lySWcT3UgolVDIs=');
  assert.notEqual(cognitoSecretHash(clientId, clientSecret, username), 'oIbjomdWBKYDTftsuu/xX7MvQHDpHt1PwpGIsMx8DzE=');
});

test('confirmForgotPassword does not treat NotAuthorizedException as an expired code', () => {
  const error = new Error('nope');
  error.name = 'NotAuthorizedException';
  assert.equal(mapConfirmError(error, 'signup').kind, 'already_confirmed');
  assert.equal(mapConfirmError(error, 'reset').kind, 'error');
});

test('trustHostProxy accepts loopback and the Docker bridge only', () => {
  assert.equal(trustHostProxy('127.0.0.1'), true);
  assert.equal(trustHostProxy('::1'), true);
  assert.equal(trustHostProxy('::ffff:127.0.0.1'), true);
  assert.equal(trustHostProxy('172.17.0.1'), true);
  assert.equal(trustHostProxy('::ffff:172.18.0.1'), true);
  assert.equal(trustHostProxy('10.0.0.1'), false);
  assert.equal(trustHostProxy('192.168.1.1'), false);
  assert.equal(trustHostProxy('203.0.113.9'), false);
  assert.equal(trustHostProxy('not-an-ip'), false);
});

test('remember drops expired sessions before it evicts a live one', () => {
  const sessions = new Map<string, AuthSession>();
  const now = Date.now();
  remember(sessions, 'expired', { csrf: 'e', createdAt: now - SESSION_MAX_AGE_MS - 1 }, now);
  for (let i = 0; i < SESSION_CAP; i += 1) {
    remember(sessions, `live-${i}`, { csrf: 'c', createdAt: now }, now);
  }
  assert.equal(sessions.has('expired'), false);
  assert.equal(sessions.size, SESSION_CAP);
  assert.equal(sessions.has('live-0'), true);
  remember(sessions, 'one-more', { csrf: 'n', createdAt: now }, now);
  assert.equal(sessions.has('live-0'), false);
  assert.equal(sessions.has('one-more'), true);
  assert.equal(sessions.size, SESSION_CAP);
});

test('sqlite store replaces a pending cognito sub', () => {
  const store = createSqliteUserStore(':memory:');
  try {
    const user = store.provision({
      cognitoSub: 'pending:a@example.com',
      email: 'a@example.com',
      role: 'user',
      status: 'pending',
      source: 'self_signup',
    });
    const updated = store.setCognitoSub(user.userId, 'real-sub');
    assert.equal(updated?.cognitoSub, 'real-sub');
    assert.equal(store.getBySub('real-sub')?.userId, user.userId);
    assert.equal(store.getBySub('pending:a@example.com'), null);
    const other = store.provision({
      cognitoSub: 'taken-sub',
      email: 'b@example.com',
      role: 'user',
      status: 'active',
      source: 'self_signup',
    });
    assert.equal(store.setCognitoSub(user.userId, other.cognitoSub), null);
    assert.equal(store.getById(user.userId)?.cognitoSub, 'real-sub');
  } finally {
    store.close();
  }
});
