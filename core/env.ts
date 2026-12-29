// The env registry (Phase 3 of docs/plans/agent-friendly-repo-plan.md).
// Every app env var is declared here once: name, description, whether it
// is a secret, and which example file documents it. All `process.env`
// reads outside this file and `core/risk-env.ts` go through the helpers
// below (enforced by test/env-registry.test.ts).
//
// Groups:
// - 'env': documented in .env.example (loaded by start/slate/web/review).
// - 'settings': documented in .env.settings.example (cache settings).
// - 'runtime': set by the server, Docker, test preload, or demo scripts;
//   documented in .env.example comments, not as copyable keys.
// - 'host': inherited host passthrough (worker env), not app config.
// - 'legacy': named only so defensive scrubbing can find the value; the
//   app does not read it for configuration.
//
// The two PARLAY_RISK_* vars are deliberately not registered here: they
// are owned by core/risk-env.ts alone (gate-guard G4 enforces that), and
// documented in the root AGENTS.md Risk level section.

type EnvGroup = 'env' | 'settings' | 'runtime' | 'host' | 'legacy';

export type EnvDefinition = {
  name: string;
  description: string;
  secret?: boolean;
  group: EnvGroup;
};

export const ENV_REGISTRY = [
  {
    name: 'TYPESAFE_API_KEY',
    secret: true,
    group: 'env',
    description: 'TypeSafe key for jev-recipes (model=jev rerank + verify).',
  },
  {
    name: 'AUTOJEV_URL',
    secret: true,
    group: 'env',
    description: 'Autojev /v1 base URL for model=tail-jev. Tailnet only; keep in .env.',
  },
  {
    name: 'AUTOJEV_API_KEY',
    secret: true,
    group: 'env',
    description: 'Bearer token for the Autojev server (model=tail-jev).',
  },
  {
    name: 'ODDS_SOURCE',
    group: 'env',
    description: 'books (default merged read), fanduel, draftkings, betmgm, caesars, or the-odds-api (replay only).',
  },
  {
    name: 'PARLAY_PUBLIC_HOST',
    group: 'env',
    description: 'Public host for the hosted web UI; enables the Cognito requirement.',
  },
  {
    name: 'PARLAY_ACCOUNT_EMAIL',
    group: 'env',
    description: 'Comma-separated account emails allowed to sign in (hosted mode).',
  },
  {
    name: 'PARLAY_REGISTRATION_MODE',
    group: 'env',
    description: 'Who can create an account: closed, approval (default when unset), or open.',
  },
  {
    name: 'PARLAY_USERS_DB',
    group: 'env',
    description: 'SQLite file for the account store (default <data root>/users.sqlite).',
  },
  { name: 'COGNITO_DOMAIN', group: 'env', description: 'Cognito issuer domain (hosted mode).' },
  { name: 'COGNITO_CLIENT_ID', group: 'env', description: 'Cognito app client id (hosted mode).' },
  {
    name: 'COGNITO_CLIENT_SECRET',
    secret: true,
    group: 'env',
    description: 'Cognito app client secret (hosted mode).',
  },
  {
    name: 'COGNITO_REDIRECT_URI',
    group: 'env',
    description: 'OAuth redirect URI, https://<PARLAY_PUBLIC_HOST>/auth/callback.',
  },
  {
    name: 'COGNITO_USER_POOL_ID',
    group: 'env',
    description: 'Optional Cognito user pool id. When set, id tokens must come from that pool.',
  },
  {
    name: 'PARLAY_TUNNEL',
    group: 'env',
    description: 'Set to 1 so a loopback server with Cognito unset accepts an ngrok host.',
  },
  {
    name: 'BUGSINK_DSN',
    group: 'env',
    description: 'Bugsink DSN for the API project parlay-slate-api. Unset disables server error reporting.',
  },
  {
    name: 'BUGSINK_WEB_DSN',
    group: 'env',
    description: 'Bugsink DSN for the browser project parlay-slate-web. Served by GET /api/v1/telemetry.',
  },
  {
    name: 'UMAMI_URL',
    group: 'env',
    description: 'Umami origin, such as https://analytics.example.com. No path, query, or credentials.',
  },
  {
    name: 'UMAMI_WEBSITE_ID',
    group: 'env',
    description: 'Umami website id. Usage tracking stays off until UMAMI_URL is set too.',
  },
  {
    name: 'UMAMI_REPLAY',
    group: 'env',
    description: 'Set to 1 to also load the Umami session recorder. Requires the website id and URL.',
  },
  {
    name: 'SENTRY_RELEASE',
    group: 'env',
    description: 'Optional release label sent with error reports, such as the deploy git SHA.',
  },
  {
    name: 'ODDS_CACHE_HOURS',
    group: 'settings',
    description: 'How long a saved odds response is reused, in hours (default 168).',
  },
  {
    name: 'ODDS_CACHE',
    group: 'settings',
    description: 'Set to 0 to ignore the odds cache (--fresh does the same per run).',
  },
  {
    name: 'ODDS_CACHE_DIR',
    group: 'settings',
    description: 'Folder for saved odds responses (default <data root>/odds-cache).',
  },
  {
    name: 'ODDS_HISTORY_DAYS',
    group: 'settings',
    description: 'Days of append-only price history to keep under odds-cache/history (default 14).',
  },
  {
    name: 'STALE_HOURS',
    group: 'settings',
    description: 'Hours after which a saved quote is called old at view time (default 3). Not stored on the slate.',
  },
  {
    name: 'QUOTA_LOG',
    group: 'settings',
    description: 'Quota log switch: 0 off, 1 default file, a path is used as the file (prefer QUOTA_LOG_PATH).',
  },
  {
    name: 'QUOTA_LOG_PATH',
    group: 'settings',
    description: 'Quota log file path (default runs/quota.jsonl under the data root).',
  },
  {
    name: 'TIMING_LOG',
    group: 'settings',
    description: 'Stage timing log switch: 0 off, 1 default file (default runs/timing.jsonl under the data root).',
  },
  {
    name: 'TIMING_LOG_PATH',
    group: 'settings',
    description: 'Timing log file path (default runs/timing.jsonl under the data root).',
  },
  {
    name: 'TIMING_RUNS',
    group: 'settings',
    description: 'Runs npm run timing summarizes when no count argument is given (default 10).',
  },
  { name: 'HOST', group: 'runtime', description: 'Server bind host (default 127.0.0.1).' },
  { name: 'PORT', group: 'runtime', description: 'Server port (default 8787).' },
  {
    name: 'PARLAY_DATA_ROOT',
    group: 'runtime',
    description: 'Root for runs/, snapshots/, and caches (Docker: /data).',
  },
  {
    name: 'PARLAY_API_ORIGIN',
    group: 'runtime',
    description: 'API origin the Vite dev proxy forwards to (default http://127.0.0.1:8787).',
  },
  {
    name: 'PARLAY_DEV_ORIGIN',
    group: 'runtime',
    description: 'Web dev origin the server trusts for local development.',
  },
  {
    name: 'PARLAY_ENGINE',
    group: 'runtime',
    description: 'Set to fake for the fake engine (demo/e2e; no keys, no paid calls).',
  },
  {
    name: 'PARLAY_FAKE_MS',
    group: 'runtime',
    description: 'Fake-engine run duration in ms (worker env allow-list).',
  },
  {
    name: 'PARLAY_E2E',
    group: 'runtime',
    description: 'Set to 1 by the e2e/demo server for test-mode server behavior.',
  },
  {
    name: 'PARLAY_E2E_PORT',
    group: 'runtime',
    description: 'Demo/e2e Vite port override (default 5173).',
  },
  {
    name: 'PARLAY_E2E_API_PORT',
    group: 'runtime',
    description: 'Demo/e2e API port override (default 8787).',
  },
  {
    name: 'PARLAY_OFFLINE',
    group: 'runtime',
    description: 'Set to 1 to block paid calls in code (core/network.ts). Set by check/demo/tests.',
  },
  {
    name: 'PARLAY_OFFLINE_ESPN',
    group: 'runtime',
    description: 'Set to 1 to block free-evidence reads (ESPN/FotMob) in code (core/network.ts).',
  },
  {
    name: 'PARLAY_OFFLINE_WEATHER',
    group: 'runtime',
    description: 'Set to 1 to block weather reads (Open-Meteo, NWS, MET Norway) in code (core/network.ts).',
  },
  {
    name: 'PARLAY_WEATHER_FIXTURE',
    group: 'runtime',
    description: 'Directory of weather JSON fixtures. When set, weather reads that directory instead of the network.',
  },
  {
    name: 'PARLAY_SLATE_NO_ANIM',
    group: 'runtime',
    description: 'Set to anything but 0 to hold the launcher logo still instead of animating it.',
  },
  {
    name: 'ESPN_CACHE_DIR',
    group: 'runtime',
    description: 'Folder for ESPN cache (default <data root>/espn-cache).',
  },
  {
    name: 'PARLAY_REVIEW_DB',
    group: 'runtime',
    description: 'Review DB path, or 0 to disable (the slate worker always gets 0).',
  },
  {
    name: 'PARLAY_REVIEW_AUTOFETCH',
    group: 'runtime',
    description: 'Set to 0 to stop Review auto-fetching finished games.',
  },
  {
    name: 'PARLAY_REVIEW_KEEP_RAW',
    group: 'runtime',
    description: 'Set to 1 to keep the raw slate JSON inside imported Review rows.',
  },
  {
    name: 'PARLAY_COGNITO_TEST_DOMAIN',
    group: 'runtime',
    description: 'Test-only: accept the auth.example.test Cognito domain under the test runner.',
  },
  {
    name: 'PARLAY_TELEMETRY_CONFIGURED',
    group: 'runtime',
    description: 'Set to 1 by the server process when telemetry is configured. Not an input.',
  },
  {
    name: 'VITE_BUGSINK_DSN',
    group: 'runtime',
    description: 'Build-time browser DSN for Vite dev. Production reads BUGSINK_WEB_DSN at runtime.',
  },
  {
    name: 'VITE_UMAMI_URL',
    group: 'runtime',
    description: 'Build-time Umami origin for Vite dev. Production reads UMAMI_URL at runtime.',
  },
  {
    name: 'VITE_UMAMI_WEBSITE_ID',
    group: 'runtime',
    description: 'Build-time Umami website id for Vite dev. Production reads UMAMI_WEBSITE_ID at runtime.',
  },
  {
    name: 'VITE_UMAMI_REPLAY',
    group: 'runtime',
    description: 'Set to 1 so Vite dev also loads the Umami recorder. Production reads UMAMI_REPLAY.',
  },
  {
    name: 'VITE_APP_VERSION',
    group: 'runtime',
    description: 'Build-time release label for Vite dev. Production reads SENTRY_RELEASE at runtime.',
  },
  {
    name: 'PATH',
    group: 'host',
    description: 'Inherited host PATH (worker/subprocess passthrough).',
  },
  { name: 'HOME', group: 'host', description: 'Inherited host HOME (worker passthrough).' },
  {
    name: 'LANG',
    group: 'host',
    description: 'Inherited host LANG (worker/subprocess passthrough).',
  },
  { name: 'TZ', group: 'host', description: 'Inherited host TZ (worker passthrough).' },
  { name: 'TMPDIR', group: 'host', description: 'Inherited host TMPDIR (worker passthrough).' },
  {
    name: 'NODE_EXTRA_CA_CERTS',
    group: 'host',
    description: 'Inherited host CA bundle path (worker passthrough).',
  },
  {
    name: 'SSL_CERT_FILE',
    group: 'host',
    description: 'Inherited host CA file (worker/subprocess passthrough).',
  },
  {
    name: 'NO_COLOR',
    group: 'host',
    description: 'Inherited NO_COLOR presence disables TUI color.',
  },
  {
    name: 'NODE_TEST_CONTEXT',
    group: 'host',
    description: 'Set by the node test runner in child test processes.',
  },
  {
    name: 'ODDS_API_KEY',
    secret: true,
    group: 'legacy',
    description: 'Not read by the app (live Odds API call is gone); scrubbed defensively from errors.',
  },
] as const satisfies readonly EnvDefinition[];

export type EnvName = (typeof ENV_REGISTRY)[number]['name'];

/** Trimmed value, or undefined when unset/blank. The one read most call sites want. */
export function envValue(name: EnvName): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

/** Exact value, untrimmed (secret scrubbing, host passthrough, presence checks). */
export function envRaw(name: EnvName): string | undefined {
  return process.env[name];
}

export function envIs(name: EnvName, value: string): boolean {
  return envValue(name) === value;
}

export function setEnv(name: EnvName, value: string): void {
  process.env[name] = value;
}

export function deleteEnv(name: EnvName): void {
  delete process.env[name];
}

/** Whole-env copy for the few call sites that pass/spread the env object. */
export function envSnapshot(): NodeJS.ProcessEnv {
  return { ...process.env };
}
