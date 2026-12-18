import { envRaw } from '../core/env.js';

/** Names whose values must not appear in a printed error or a saved board note. */
const SECRET_VARS = [
  'TYPESAFE_API_KEY',
  'AUTOJEV_API_KEY',
  'AUTOJEV_URL',
  'ODDS_API_KEY',
  'COGNITO_CLIENT_SECRET',
] as const;

/** Replace keys, a bearer token, a Cognito secret, a BetMGM access id, and a tailnet address before the text is printed or saved. */
export function scrubText(text: string) {
  let next = text.replace(/apiKey=[^&\s]+/gi, 'apiKey=***');
  next = next.replace(/x-bwin-accessid=[^&\s]+/gi, 'x-bwin-accessid=***');
  next = next.replace(/client_secret=[^&\s]+/gi, 'client_secret=***');
  for (const name of SECRET_VARS) {
    const value = envRaw(name);
    if (!value || value.length < 8) continue;
    next = next.split(value).join(name);
  }
  return next.replace(/Bearer \S+/g, 'Bearer ***');
}

/** Strip secrets from an error before it is printed. */
export function scrubError(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : fallback;
  return scrubText(message);
}
