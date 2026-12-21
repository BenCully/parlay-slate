import assert from 'node:assert/strict';
import test from 'node:test';
import { assertExposure, cognitoDomainError, cognitoUserPoolIdError } from '../../server/exposure.js';

const cognito = {
  COGNITO_DOMAIN: 'https://parlay.auth.us-east-1.amazoncognito.com',
  COGNITO_CLIENT_ID: 'client',
  COGNITO_CLIENT_SECRET: 'secret-value',
  COGNITO_REDIRECT_URI: 'https://parlay.bencully.com/auth/callback',
  PARLAY_ACCOUNT_EMAIL: 'Ben@Example.com',
};

test('a loopback server with no Cognito stays open', () => {
  const result = assertExposure({ host: '127.0.0.1', publicHost: '', env: {} });
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.cognito, null);
});

test('a public bind lists the missing Cognito names and does not start', () => {
  const result = assertExposure({
    host: '0.0.0.0',
    publicHost: 'parlay.bencully.com',
    env: { COGNITO_CLIENT_ID: 'client' },
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.match(result.message, /COGNITO_DOMAIN/);
    assert.match(result.message, /COGNITO_CLIENT_SECRET/);
    assert.match(result.message, /COGNITO_REDIRECT_URI/);
    assert.match(result.message, /PARLAY_ACCOUNT_EMAIL/);
    assert.equal(result.message.includes('client'), false);
  }
});

test('a partial Cognito setup is rejected on loopback', () => {
  const result = assertExposure({
    host: '127.0.0.1',
    publicHost: '',
    env: { COGNITO_DOMAIN: cognito.COGNITO_DOMAIN },
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.message, /COGNITO_CLIENT_ID/);
});

test('a complete public config is accepted and a foreign domain is not', () => {
  const result = assertExposure({
    host: '0.0.0.0',
    publicHost: 'parlay.bencully.com',
    env: cognito,
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.accountEmail, 'ben@example.com');
    assert.deepEqual(result.accountEmails, ['ben@example.com']);
  }
  assert.match(cognitoDomainError('https://auth.example.test') ?? '', /amazoncognito.com/);
  assert.match(
    cognitoDomainError('https://user:pass@parlay.auth.us-east-1.amazoncognito.com') ?? '',
    /amazoncognito.com/,
  );
  assert.equal(cognitoDomainError('https://parlay.auth.us-east-1.amazoncognito.com'), null);
  const redirect = assertExposure({
    host: '0.0.0.0',
    publicHost: 'parlay.bencully.com',
    env: { ...cognito, COGNITO_REDIRECT_URI: 'https://evil.example/auth/callback' },
  });
  assert.equal(redirect.ok, false);
  if (!redirect.ok) assert.match(redirect.message, /COGNITO_REDIRECT_URI/);
  const pinned = assertExposure({
    host: '0.0.0.0',
    publicHost: 'parlay.bencully.com',
    env: { ...cognito, COGNITO_USER_POOL_ID: 'us-east-1_AbCdEf' },
  });
  assert.equal(pinned.ok, true);
  if (pinned.ok) assert.equal(pinned.cognito?.userPoolId, 'us-east-1_AbCdEf');
  const badPool = assertExposure({
    host: '0.0.0.0',
    publicHost: 'parlay.bencully.com',
    env: { ...cognito, COGNITO_USER_POOL_ID: 'not a pool' },
  });
  assert.equal(badPool.ok, false);
  if (!badPool.ok) assert.match(badPool.message, /COGNITO_USER_POOL_ID/);
  assert.equal(cognitoUserPoolIdError(''), null);
});

test('a comma-separated account list keeps each address once', () => {
  const result = assertExposure({
    host: '0.0.0.0',
    publicHost: 'parlay.bencully.com',
    env: {
      ...cognito,
      PARLAY_ACCOUNT_EMAIL: ' Ben@Example.com, other@example.com, ben@example.com ',
    },
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.deepEqual(result.accountEmails, ['ben@example.com', 'other@example.com']);
    assert.equal(result.accountEmail, 'ben@example.com');
  }
  const blank = assertExposure({
    host: '0.0.0.0',
    publicHost: 'parlay.bencully.com',
    env: { ...cognito, PARLAY_ACCOUNT_EMAIL: ' , ' },
  });
  assert.equal(blank.ok, false);
  if (!blank.ok) assert.match(blank.message, /PARLAY_ACCOUNT_EMAIL/);
});
