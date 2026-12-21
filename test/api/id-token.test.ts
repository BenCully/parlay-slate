import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, type webcrypto } from 'node:crypto';
import test from 'node:test';
import { verifyCognitoIdToken } from '../../server/id-token.js';

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = publicKey.export({ format: 'jwk' }) as webcrypto.JsonWebKey & {
  kid?: string;
  alg?: string;
  use?: string;
};
jwk.kid = 'test-key';
jwk.alg = 'RS256';
jwk.use = 'sig';

const domain = 'https://parlay.auth.us-east-1.amazoncognito.com';
const issuer = 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_abc123';

function token(claims: Record<string, unknown>, header: Record<string, unknown> = { alg: 'RS256', kid: 'test-key' }) {
  const encodedHeader = Buffer.from(JSON.stringify(header)).toString('base64url');
  const encodedClaims = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const signature = sign('RSA-SHA256', Buffer.from(`${encodedHeader}.${encodedClaims}`), privateKey).toString(
    'base64url',
  );
  return `${encodedHeader}.${encodedClaims}.${signature}`;
}

const claims = {
  iss: issuer,
  aud: 'client',
  exp: Math.floor(Date.now() / 1000) + 600,
  token_use: 'id',
  email: 'ben@example.com',
  email_verified: true,
  sub: '11111111-2222-3333-4444-555555555555',
  nonce: 'nonce-1',
};

test('a signed Cognito id token is accepted and a forged one is not', async () => {
  const keys = async () => [jwk];
  const expected = { clientId: 'client', nonce: 'nonce-1', domain };
  const ok = await verifyCognitoIdToken(token(claims), expected, keys);
  assert.equal(ok?.email, 'ben@example.com');
  assert.equal(ok?.sub, '11111111-2222-3333-4444-555555555555');
  assert.equal(ok?.emailVerified, true);
  const parts = token(claims).split('.');
  const signature = parts[2] ?? '';
  const forged = `${parts[0]}.${parts[1]}.${signature.slice(0, 8)}${signature[8] === 'A' ? 'B' : 'A'}${signature.slice(9)}`;
  assert.equal(await verifyCognitoIdToken(forged, expected, keys), null);
  assert.equal(await verifyCognitoIdToken(token({ ...claims, token_use: 'access' }), expected, keys), null);
  assert.equal(await verifyCognitoIdToken(token({ ...claims, nonce: 'other' }), expected, keys), null);
  assert.equal(await verifyCognitoIdToken(token({ ...claims, aud: 'other' }), expected, keys), null);
  assert.equal(
    await verifyCognitoIdToken(token({ ...claims, exp: Math.floor(Date.now() / 1000) - 120 }), expected, keys),
    null,
  );
  assert.equal(await verifyCognitoIdToken(token({ ...claims, email: '' }), expected, keys), null);
  assert.equal(await verifyCognitoIdToken(token({ ...claims, email_verified: undefined }), expected, keys), null);
  assert.equal(await verifyCognitoIdToken(token({ ...claims, email_verified: false }), expected, keys), null);
  assert.equal(await verifyCognitoIdToken(token({ ...claims, email_verified: 'true' }), expected, keys), null);
  assert.equal(
    await verifyCognitoIdToken(token({ ...claims, iss: 'https://evil.example/pool' }), expected, keys),
    null,
  );
});

test('a null expected nonce skips the nonce check but keeps the other checks', async () => {
  const keys = async () => [jwk];
  const expected = { clientId: 'client', nonce: null, domain };
  const ok = await verifyCognitoIdToken(token({ ...claims, nonce: 'anything' }), expected, keys);
  assert.equal(ok?.email, 'ben@example.com');
  assert.equal(ok?.sub, claims.sub);
  assert.equal(await verifyCognitoIdToken(token({ ...claims, nonce: 'anything', aud: 'other' }), expected, keys), null);
  assert.equal(
    await verifyCognitoIdToken(token({ ...claims, nonce: 'anything', token_use: 'access' }), expected, keys),
    null,
  );
  assert.equal(
    (await verifyCognitoIdToken(token({ ...claims, nonce: undefined }), expected, keys))?.email,
    'ben@example.com',
  );
});

test('email_verified and sub shape the returned claims', async () => {
  const keys = async () => [jwk];
  const expected = { clientId: 'client', nonce: 'nonce-1', domain };
  assert.equal(await verifyCognitoIdToken(token({ ...claims, email_verified: 'true' }), expected, keys), null);
  assert.equal(await verifyCognitoIdToken(token({ ...claims, email_verified: false }), expected, keys), null);
  assert.equal(await verifyCognitoIdToken(token({ ...claims, email_verified: 'false' }), expected, keys), null);
  assert.equal(await verifyCognitoIdToken(token({ ...claims, email_verified: undefined }), expected, keys), null);
  assert.equal(await verifyCognitoIdToken(token({ ...claims, sub: undefined }), expected, keys), null);
  assert.equal(await verifyCognitoIdToken(token({ ...claims, sub: '' }), expected, keys), null);
  const pinned = { ...expected, userPoolId: 'us-east-1_abc123' };
  assert.equal((await verifyCognitoIdToken(token(claims), pinned, keys))?.sub, claims.sub);
  assert.equal(await verifyCognitoIdToken(token(claims), { ...expected, userPoolId: 'us-east-1_other' }, keys), null);
});
