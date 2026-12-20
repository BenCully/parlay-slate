import { envSnapshot, envValue } from '../core/env.js';

// Decides whether this process may listen. A public bind with a partial Cognito
// setup used to serve the API with no login. That path now refuses to start.

const COGNITO_NAMES = ['COGNITO_DOMAIN', 'COGNITO_CLIENT_ID', 'COGNITO_CLIENT_SECRET', 'COGNITO_REDIRECT_URI'] as const;

const TENANT_HOST = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.auth\.[a-z0-9-]+\.amazoncognito\.com$/;

export type CognitoConfig = {
  domain: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  userPoolId?: string;
};

const USER_POOL_ID = /^[a-z0-9-]+_[A-Za-z0-9]+$/;

/** Empty is allowed. A set value has to be a Cognito pool id such as `us-east-1_AbCdEf`. */
export function cognitoUserPoolIdError(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  if (!USER_POOL_ID.test(value)) return 'COGNITO_USER_POOL_ID must look like us-east-1_AbCdEf.';
  return null;
}

export type RegistrationMode = 'closed' | 'approval' | 'open';

/** Unset defaults to approval. A set-but-invalid value fails closed to `closed`. */
export function parseRegistrationMode(raw: string | undefined | null): RegistrationMode {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (value === 'closed' || value === 'approval' || value === 'open') return value;
  return value ? 'closed' : 'approval';
}

export function isLoopbackHost(host: string) {
  const name = host
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  return name === '127.0.0.1' || name === '::1' || name === 'localhost';
}

export function isNodeTest() {
  if (process.execArgv.includes('--test') || process.argv.includes('--test')) return true;
  // The test runner's child process does not keep --test. It sets this instead.
  return Boolean(envValue('NODE_TEST_CONTEXT'));
}

/** The public-host tests use auth.example.test. Production never honors this flag. */
function allowTestCognitoDomain(env: NodeJS.ProcessEnv = envSnapshot()) {
  return env.PARLAY_COGNITO_TEST_DOMAIN === '1' && isNodeTest();
}

function blank(value: string | undefined) {
  return value?.trim() ?? '';
}

export function cognitoFields(env: NodeJS.ProcessEnv) {
  return {
    COGNITO_DOMAIN: blank(env.COGNITO_DOMAIN).replace(/\/$/, ''),
    COGNITO_CLIENT_ID: blank(env.COGNITO_CLIENT_ID),
    COGNITO_CLIENT_SECRET: blank(env.COGNITO_CLIENT_SECRET),
    COGNITO_REDIRECT_URI: blank(env.COGNITO_REDIRECT_URI),
    COGNITO_USER_POOL_ID: blank(env.COGNITO_USER_POOL_ID),
    PARLAY_ACCOUNT_EMAIL: blank(env.PARLAY_ACCOUNT_EMAIL),
    PARLAY_REGISTRATION_MODE: blank(env.PARLAY_REGISTRATION_MODE),
    PARLAY_USERS_DB: blank(env.PARLAY_USERS_DB),
  };
}

/** One address, or several separated by commas. Comparison is case-insensitive. */
export function parseAccountEmails(raw: string) {
  const emails: string[] = [];
  const seen = new Set<string>();
  for (const part of raw.split(',')) {
    const email = part.trim().toLowerCase();
    if (!email || seen.has(email)) continue;
    seen.add(email);
    emails.push(email);
  }
  return emails;
}

function httpsOrigin(raw: string): { url: URL } | { error: string } {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { error: 'not a URL' };
  }
  if (url.protocol !== 'https:' || url.username || url.password || (url.port !== '' && url.port !== '443')) {
    return { error: 'not https without a username, password, or extra port' };
  }
  return { url };
}

export function cognitoDomainError(raw: string, env: NodeJS.ProcessEnv = envSnapshot()) {
  const parsed = httpsOrigin(raw);
  if ('error' in parsed) return 'COGNITO_DOMAIN must be https on one tenant under amazoncognito.com.';
  const host = parsed.url.hostname.toLowerCase();
  if (allowTestCognitoDomain(env) && host === 'auth.example.test') return null;
  if (parsed.url.pathname !== '/' && parsed.url.pathname !== '') {
    return 'COGNITO_DOMAIN must be https on one tenant under amazoncognito.com.';
  }
  if (!TENANT_HOST.test(host)) return 'COGNITO_DOMAIN must be https on one tenant under amazoncognito.com.';
  return null;
}

export function redirectUriError(raw: string, publicHost: string) {
  const parsed = httpsOrigin(raw);
  if ('error' in parsed) return `COGNITO_REDIRECT_URI must be https://${publicHost}/auth/callback.`;
  const host = parsed.url.hostname.toLowerCase();
  if (
    host !== publicHost.toLowerCase() ||
    parsed.url.pathname !== '/auth/callback' ||
    parsed.url.search ||
    parsed.url.hash
  ) {
    return `COGNITO_REDIRECT_URI must be https://${publicHost}/auth/callback.`;
  }
  return null;
}

export type Exposure =
  | {
      ok: true;
      cognito: CognitoConfig | null;
      accountEmail: string | null;
      accountEmails: string[];
      registrationMode: RegistrationMode;
    }
  | { ok: false; message: string };

/** Refuse a non-loopback bind, or any public host, until Cognito and the account email are complete. */
export function assertExposure(input: { host: string; publicHost: string; env?: NodeJS.ProcessEnv }): Exposure {
  const env = input.env ?? envSnapshot();
  const fields = cognitoFields(env);
  const accountEmails = parseAccountEmails(fields.PARLAY_ACCOUNT_EMAIL);
  const publicHost = input.publicHost.trim().replace(/:\d+$/, '');
  const reachable = publicHost.length > 0 || !isLoopbackHost(input.host);
  const present = COGNITO_NAMES.filter((name) => fields[name]);
  const missing: string[] = COGNITO_NAMES.filter((name) => !fields[name]);
  if (!accountEmails.length && (reachable || present.length > 0)) missing.push('PARLAY_ACCOUNT_EMAIL');
  if (!present.length && !reachable) {
    return {
      ok: true,
      cognito: null,
      accountEmail: null,
      accountEmails: [],
      registrationMode: parseRegistrationMode(fields.PARLAY_REGISTRATION_MODE),
    };
  }
  if (missing.length) {
    return { ok: false, message: `Refusing to listen. Missing ${missing.join(', ')}.` };
  }
  const poolError = cognitoUserPoolIdError(fields.COGNITO_USER_POOL_ID);
  if (poolError) return { ok: false, message: `Refusing to listen. ${poolError}` };
  const domainError = cognitoDomainError(fields.COGNITO_DOMAIN, env);
  if (domainError) return { ok: false, message: `Refusing to listen. ${domainError}` };
  if (publicHost) {
    const redirectError = redirectUriError(fields.COGNITO_REDIRECT_URI, publicHost);
    if (redirectError) return { ok: false, message: `Refusing to listen. ${redirectError}` };
  }
  return {
    ok: true,
    cognito: {
      domain: fields.COGNITO_DOMAIN,
      clientId: fields.COGNITO_CLIENT_ID,
      clientSecret: fields.COGNITO_CLIENT_SECRET,
      redirectUri: fields.COGNITO_REDIRECT_URI,
      ...(fields.COGNITO_USER_POOL_ID ? { userPoolId: fields.COGNITO_USER_POOL_ID } : {}),
    },
    accountEmail: accountEmails[0] ?? null,
    accountEmails,
    registrationMode: parseRegistrationMode(fields.PARLAY_REGISTRATION_MODE),
  };
}
