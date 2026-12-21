// Checks a Cognito id token before a session is issued. The signature, issuer,
// audience, expiry, token use, and nonce all have to match. A decoded payload is not enough.
import { createPublicKey, verify as cryptoVerify, type webcrypto } from 'node:crypto';

// @types/node 26 dropped the top-level JsonWebKey export from node:crypto;
// the JWK shape now lives on the webcrypto namespace.
type CognitoJwk = webcrypto.JsonWebKey & { kid?: string };

export type IdTokenCheck = {
  clientId: string;
  nonce: string | null;
  domain: string;
  userPoolId?: string;
};

type JwtHeader = { alg?: string; kid?: string };
type JwtClaims = {
  iss?: string;
  aud?: string | string[];
  exp?: number;
  token_use?: string;
  email?: string;
  email_verified?: boolean | string;
  sub?: string;
  nonce?: string;
};

const TENANT_HOST = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.auth\.([a-z0-9-]+)\.amazoncognito\.com$/;
const JWKS_TTL_MS = 10 * 60 * 1000;
const keysCache = new Map<string, { keys: CognitoJwk[]; at: number }>();

function jsonPart<T>(part: string): T | null {
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

function regionOf(domain: string) {
  let url: URL;
  try {
    url = new URL(domain);
  } catch {
    return null;
  }
  const match = TENANT_HOST.exec(url.hostname.toLowerCase());
  return match?.[1] ?? null;
}

function audienceMatches(aud: JwtClaims['aud'], clientId: string) {
  if (typeof aud === 'string') return aud === clientId;
  return Array.isArray(aud) && aud.includes(clientId);
}

async function fetchJwks(issuer: string): Promise<CognitoJwk[]> {
  const cached = keysCache.get(issuer);
  if (cached && Date.now() - cached.at < JWKS_TTL_MS) return cached.keys;
  const response = await fetch(`${issuer}/.well-known/jwks.json`, {
    redirect: 'error',
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) return [];
  const body = (await response.json()) as { keys?: CognitoJwk[] };
  const keys = Array.isArray(body.keys) ? body.keys : [];
  keysCache.set(issuer, { keys, at: Date.now() });
  return keys;
}

export async function verifyCognitoIdToken(
  token: string,
  expected: IdTokenCheck,
  loadKeys: (issuer: string) => Promise<CognitoJwk[]> = fetchJwks,
  now = Date.now(),
): Promise<{ email: string; sub: string; emailVerified: boolean } | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [encodedHeader, encodedClaims, encodedSignature] = parts;
  if (!encodedHeader || !encodedClaims || !encodedSignature) return null;
  const header = jsonPart<JwtHeader>(encodedHeader);
  const claims = jsonPart<JwtClaims>(encodedClaims);
  if (!header || !claims || header.alg !== 'RS256' || !header.kid) return null;
  const region = regionOf(expected.domain);
  if (!region || !claims.iss) return null;
  const issuer = `https://cognito-idp.${region}.amazonaws.com/`;
  const pool = claims.iss.startsWith(issuer) ? claims.iss.slice(issuer.length) : '';
  if (pool.includes('/')) return null;
  if (expected.userPoolId) {
    if (pool !== expected.userPoolId) return null;
  } else if (!new RegExp(`^${region}_[A-Za-z0-9]+$`).test(pool)) return null;
  if (!audienceMatches(claims.aud, expected.clientId)) return null;
  if (typeof claims.exp !== 'number' || claims.exp * 1000 < now - 60_000) return null;
  if (claims.token_use !== 'id') return null;
  if (expected.nonce !== null && claims.nonce !== expected.nonce) return null;
  if (typeof claims.email !== 'string' || !claims.email.includes('@')) return null;
  if (typeof claims.sub !== 'string' || claims.sub.length === 0) return null;
  if (claims.email_verified !== true) return null;
  let keys: CognitoJwk[];
  try {
    keys = await loadKeys(claims.iss);
  } catch {
    return null;
  }
  const jwk = keys.find((key) => key.kid === header.kid && key.kty === 'RSA');
  if (!jwk) return null;
  try {
    const key = createPublicKey({ key: jwk, format: 'jwk' });
    const ok = cryptoVerify(
      'RSA-SHA256',
      Buffer.from(`${encodedHeader}.${encodedClaims}`),
      key,
      Buffer.from(encodedSignature, 'base64url'),
    );
    return ok
      ? {
          email: claims.email,
          sub: claims.sub,
          emailVerified: claims.email_verified === true,
        }
      : null;
  } catch {
    return null;
  }
}
