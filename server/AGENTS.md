# Server rules

Local Fastify API (`server/`) serving the web app and running slates in a
forked worker. Browser contracts live in `shared/contracts.ts` and
`shared/saved-slate.ts`.

## Entrypoints and env

- `server/index.ts` listens on `HOST` (default 127.0.0.1) and `PORT`
  (default 8787) and logs `Offline mode: on/off` at startup.
- `PARLAY_DATA_ROOT` roots runs/snapshots/caches (Docker uses `/data`).
  `PARLAY_PUBLIC_HOST`, `PARLAY_API_ORIGIN`, and `PARLAY_DEV_ORIGIN` wire
  exposure and the Vite proxy.
- Startup validates exposure (`assertExposure`) and risk env once
  (`core/risk-env.ts`); scheduled and API runs use the level they are
  given, or the default, never a remembered value.

## Auth and exposure

- Cognito-backed auth lives here. `auth.ts` is the hosted-UI session.
  `auth-session.ts` is the session record and the user row.
  `auth-routes.ts` is `/auth/api/*`. `id-token.ts` verifies id tokens
  against the issuer JWKS (`webcrypto.JsonWebKey`). Never log a token,
  key, or a URL containing one.
- Loopback by default. Public exposure requires the configured host and
  account allow-list; the exposure assert fails startup closed.

## Worker

- The slate worker is forked with an env allow-list: it always receives
  `PARLAY_REVIEW_DB=0` and never `PARLAY_RISK_DEFAULT`/`PARLAY_RISK_MAX`.
  Keep secrets out of the worker env unless a run truly needs them.
- `PARLAY_ENGINE=fake` runs the fake engine (demo and e2e); it needs no
  keys and makes no paid calls.
- The worker holds `runs/slate.lock` only while it executes, then exits.
  The CLI holds the same lock for the whole run including the screen.

## Checks

- `npm run test:api` covers the API and worker offline. `npm run build:web`
  compiles `server/tsconfig.build.json` (CI asserts `build/scripts/review.js`
  and `build/review/db.js` exist).
