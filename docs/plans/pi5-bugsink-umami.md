# Parlay Slate: self-hosted usage analytics, RUM, and crash reporting on a Raspberry Pi 5 (Bugsink + Umami 3.x)

- **Repo:** `BenCully/parlay-slate` (`main` at `fea5e11a`, read on 2026-12-24)
- **Hardware:** Ben's spare Raspberry Pi 5, 16 GB RAM, at home
- **Stack on the Pi:** Bugsink 2.7.3 (crash/error reporting) + Umami 3.5.1 (usage analytics, Core Web Vitals, session replay) + PostgreSQL 17 + Cloudflare Tunnel
- **Written:** 2026-12-24 (America/Chicago)
- **Scope:** Part A is the Pi setup Ben does by hand. Part B is the Parlay Slate code change, written so a coding agent can do it phase by phase.

---

## 0. Progress tracker

Tick a box in the same commit as the work it covers. Part A is Ben's hardware work. Part B is the repo work.

**Part A: Raspberry Pi 5**
- [ ] A1 Pi prepared (64-bit OS, SSD/NVMe boot, Docker Engine + Compose plugin, time sync)
- [ ] A2 Compose folder, `.env`, and `docker-compose.yml` in place; all four containers healthy
- [ ] A3 Cloudflare Tunnel created; `errors.<domain>` and `analytics.<domain>` route to the containers
- [ ] A4 (Optional) Cloudflare Access locks the dashboards while ingest paths stay public
- [ ] A5 Bugsink projects `parlay-slate-web` and `parlay-slate-api` created; DSNs saved in a password manager
- [ ] A6 Umami website created; replays on with strict masking; Website ID saved; default `admin` password changed
- [ ] A7 Daily backup cron installed and one restore rehearsed

**Part B: Parlay Slate code**
- [x] B1 Dependencies and env config (`core/env.ts`, `.env.example`, `shared/telemetry-contracts.ts`, `server/telemetry-config.ts`, route)
- [x] B2 Fastify backend crash/error reporting (`server/telemetry.ts`, `server/index.ts`, `server/app.ts`)
- [x] B3 React frontend crash/error reporting (`web/src/telemetry/*`, `web/src/main.tsx`)
- [x] B4 Umami analytics, Core Web Vitals, session replay, typed events (`web/src/telemetry/usage.ts` + call sites)
- [x] B5 Tests and verification (`npm run check`, `test:web`, `build:web`, gzip budgets, e2e/visual parity with telemetry off)
- [x] B6 `CHANGELOG.md` entry per phase, America/Chicago ISO heading
- [ ] B7 Manual smoke test against the live Pi (after Part A)

---

## 1. Overview and architecture

### 1.1 What this adds

| Need | Tool | Where it runs |
| --- | --- | --- |
| Crash and error reporting for the React app (with source maps later) | **Bugsink** project `parlay-slate-web`, via `@sentry/react` | Pi |
| Crash and error reporting for the Fastify API and run supervisor | **Bugsink** project `parlay-slate-api`, via `@sentry/node` | Pi |
| Usage metrics: page views, visitors, devices, custom events (runs started, tabs viewed, bet details opened, weather toggled) | **Umami** tracker `/script.js` | Pi |
| Real-user performance (Core Web Vitals: LCP, INP, CLS, FCP, TTFB) | **Umami** `data-performance="true"` (since 3.1) | Pi |
| Session replay | **Umami** `/recorder.js` (since 3.1), strict masking | Pi |

### 1.2 Diagram

```
                 Internet
   ┌───────────────────────────────────┐        ┌─────────────────────────────────────────┐
   │ Browser (Parlay Slate React app)  │        │ AWS EC2 t4g (arm64): Parlay Slate        │
   │  - lazy @sentry/react  ───────────┼──┐     │  Fastify 5 on :8787, serves build/web    │
   │  - Umami script.js     ───────────┼──┤     │  - lazy @sentry/node ─────────────────┐  │
   │  - Umami recorder.js   ───────────┼──┤     │  - GET /api/v1/telemetry (config)      │  │
   │  - GET /api/v1/telemetry ─────────┼──┼────►│                                        │  │
   └───────────────────────────────────┘  │     └────────────────────────────────────────┼──┘
                                          │                                              │
                     HTTPS via Cloudflare │                                              │ HTTPS
                                          ▼                                              ▼
                         ┌────────────────────────────────────────────────────────────────┐
                         │ Cloudflare edge: errors.<domain>, analytics.<domain>           │
                         │ (optional Access on dashboard paths only; ingest paths public) │
                         └──────────────────────────────┬─────────────────────────────────┘
                                                        │ outbound-only tunnel
   Home network  ┌──────────────────────────────────────▼─────────────────────────────────┐
                 │ Raspberry Pi 5 (16 GB), Docker Compose                                  │
                 │   cloudflared ──► bugsink:8000   (SQLite on volume, /data)               │
                 │              └──► umami:3000 ──► umami-db (postgres:17-alpine)          │
                 └────────────────────────────────────────────────────────────────────────┘
```

Key points:

- **No router ports are opened.** `cloudflared` makes an outbound connection to Cloudflare.
- **The browser talks to the Pi directly** for frontend errors, page views, vitals, and replays. The AWS server talks to the Pi only for backend errors.
- **Every send is fire-and-forget.** If the Pi, the tunnel, or home internet is down, requests fail quietly in the background and Parlay Slate behaves exactly as it does today.
- **Telemetry is off unless configured.** With no telemetry env vars set, the app makes no telemetry request at all, not even to its own `/api/v1/telemetry`.

### 1.3 How this complements the existing admin tabs

Parlay Slate already has two in-app analytics pages. Neither is replaced.

| Existing page | What it answers | Source of truth |
| --- | --- | --- |
| `/analytics` (`web/src/features/analytics/AnalyticsPage.tsx`) | Model/pick results: hit ratio by sport | Review DB |
| `/user-analytics` (`web/src/features/usage/UsagePage.tsx`, API `GET /api/v1/user-analytics` in `server/user-usage-routes.ts`, admin-only when accounts exist) | **Who**: every account's email, status, sign-ins, failed sign-ins, runs per account, token usage | `users.sqlite` + saved run catalog |

Umami and Bugsink answer different questions: **what people do in the UI** (which tabs, which bets they open, whether weather gets turned on), **how fast the UI feels** (Web Vitals), **what the screen looked like** before a problem (replay), and **what broke** (stack traces). 

Because the in-app tab already ties accounts to runs, **Umami and Bugsink must never receive emails, names, user IDs, or account data.** No `Sentry.setUser`, no `umami.identify()`, no `data-distinct-id`. The two systems stay separate on purpose.

---

## 2. Verified facts (checked 2026-12-24)

### 2.1 Images (all publish `linux/arm64`, so they run natively on the Pi 5)

| Service | Image to pin | Checked |
| --- | --- | --- |
| Bugsink | `bugsink/bugsink:2.7.3` | Latest release 2.7.3 (published 2026-12-18); tags `2.7.3`, `2.7`, `2`, `latest` all arm64. Digest `sha256:661e8796…b1ad` |
| Umami | `ghcr.io/umami-software/umami:3.5.1` | Latest release v3.5.1 (2026-12-02). `3.5.1`, `3.5`, `3`, `latest`, and `postgresql-latest` all resolve to the same index digest `sha256:3a7d6bc4…22a0`, arm64 included |
| PostgreSQL | `postgres:17-alpine` | arm64 published. Umami needs PostgreSQL 12.14+ |
| cloudflared | `cloudflare/cloudflared:2026.12.2` | arm64 published. Digest `sha256:1984c699…87e4` |

**Tag gotcha:** Umami 3.x dropped the `postgresql-` prefix for version tags. `postgresql-v3.5.1` returns 404. Use `3.5.1`. `postgresql-latest` still exists and currently equals 3.5.1, but pin the version so an unattended `pull` cannot jump a major version.

### 2.2 Bugsink

- Single container. **SQLite is the default and is production-ready**, stored at `DATABASE_PATH` (default `/data/db.sqlite3`). The image runs as user `bugsink` and declares `/data` as its volume. SQLite runs in WAL mode.
- Docker env vars (from the official settings docs and compose sample): `SECRET_KEY` (random, at least 50 chars), `CREATE_SUPERUSER` (`email:password`, only used when no users exist), `PORT` (default 8000), `BASE_URL` (also sets allowed hosts), `BEHIND_HTTPS_PROXY` (`"True"` behind Cloudflare), `SINGLE_USER`, `PHONEHOME` (default `True`), `DATABASE_URL` (only for Postgres/MySQL).
- Health endpoints exist (`/health/ready` is used by the official sample's healthcheck).
- **Sentry SDK compatible, errors only.** Bugsink "intentionally does not support traces", and recommends `tracesSampleRate: 0`. Do not enable Sentry tracing, profiling, or replay integrations.
- **Ingest paths** (from `ingest/urls.py`): `POST /api/<project_pk>/envelope/` and `POST /api/<project_pk>/store/`. Ingest responses send `Access-Control-Allow-Origin: *`, so browser SDKs on another origin work.
- **Source maps are supported** (since Bugsink 1.5) through debug IDs, uploaded with `sentry sourcemap upload` (Sentry CLI v4 renamed `sentry-cli` to `sentry`) or `@sentry/vite-plugin`. See Phase 3 for the decision.

### 2.3 Umami 3.x

- Official compose runs Umami + `postgres:15-alpine` with `DATABASE_URL`, `APP_SECRET` (`openssl rand -hex 32`), and optional `TWO_FACTOR_ENCRYPTION_KEY`. Healthcheck: `curl http://localhost:3000/api/heartbeat`.
- First login is `admin` / `umami`. Since 3.5.0 the default password must be changed before continuing.
- **Core Web Vitals:** add `data-performance="true"` to the tracker script (3.1+).
- **Session replay:** turn on **Websites → Edit → Replays & Heatmaps → Replays**, and add a second script `/recorder.js` with the same `data-website-id`. Options: sample rate (default 0.15), mask level (`moderate` masks inputs, `strict` masks inputs and all text), max duration (default 5 min), block selector. Self-hosted replays are **not deleted automatically**, so plan retention.
- **Tracker options used here:** `data-website-id`, `data-host-url`, `data-domains`, `data-performance`, `data-exclude-search`, `data-do-not-track`. `data-errors` exists since 3.5.0 but stays **off**, because Bugsink owns error reporting.
- **Dynamic injection works** when `window.umamiConfig` sets `websiteId` (and `hostUrl`), because a script injected by code leaves `document.currentScript` empty. This is what lets `web/index.html` stay untouched.
- Custom events: `window.umami?.track('event-name', { key: 'value' })`.
- **Public collection paths:** `/script.js`, `/recorder.js`, `POST /api/send`, `POST /api/batch`, `POST /api/record` (replay upload), plus `/api/websites/<id>/recorder` (recorder config). Collection responses send `Access-Control-Allow-Origin: *`.

### 2.4 Cloudflare Tunnel

- Remotely managed tunnel in Docker: `cloudflare/cloudflared … tunnel --no-autoupdate run` with `TUNNEL_TOKEN` in the environment. Public hostnames and their services are set in the Cloudflare dashboard, and the container reaches other containers by Compose service name. No `ports:` needed.

### 2.5 Parlay Slate repo facts that shape the design

| Fact | Where | Consequence |
| --- | --- | --- |
| **Strict CSP:** `default-src 'self'; script-src 'self'; … connect-src 'self'; …` on every response | `server/app.ts` `onRequest` hook (around line 402-412) | The browser **blocks** the Umami scripts and every send to `errors.<domain>`/`analytics.<domain>` unless the CSP is widened. Widen it **only** for the configured origins. |
| `web/index.html` has no third-party tags | `web/index.html` | Keep it that way. Inject Umami scripts from code only when telemetry is on. |
| Production image builds the web app inside `docker build` with no build args | `Dockerfile`, `.github/workflows/deploy.yml` | **`VITE_*` values are baked in at build time and would be empty in the deployed image.** Runtime config must come from the server. |
| `/api/v1/bootstrap` needs a session (401 otherwise) and is sealed with `CapabilitiesSchema` (`additionalProperties: false`) | `server/app.ts`, `shared/contracts.ts` | Do not hang telemetry config off bootstrap. Crashes on `/login` would be missed, and the contract would change. Use a separate public endpoint. |
| Every app env var must be in `ENV_REGISTRY`; `process.env` may only be read in `core/env.ts`/`core/risk-env.ts`; example files must list every registered name | `core/env.ts`, `test/env-registry.test.ts` | Register new names through `envValue`/`envIs`. |
| Gzip budgets: main chunk ≤ 175,000 bytes; chunks whose name has the token `analytics` are summed against a 35,000-byte ceiling and 4,000-byte floor | `scripts/ci/gzip-budget.mjs` | Load Sentry lazily in its own chunk. **Do not name any telemetry module `analytics…`** or its chunk counts toward the analytics budget. |
| Worker gets an env allow-list | `server/jobs.ts` `WORKER_ENV` | Do not add telemetry vars to `WORKER_ENV`. The worker needs no DSN. |
| Existing secret scrubber | `scripts/scrub.ts` (`scrubText`) | Reuse it inside `beforeSend`. |
| Production host is an AWS t4g (arm64) | `.github/workflows/deploy.yml` | Backend events leave AWS over HTTPS to the tunnel hostname. |
| Weather feature is merged (weather toggle "Factor weather into decisions", weather badges/panels) | `CHANGELOG.md` 2026-12-24T12:02:19-06:00, `web/src/features/runs/NewRunForm.tsx`, `web/src/features/SlateView.tsx` | Weather events are part of the taxonomy. |

---

## 3. Hard invariants and standing rules

1. **Opt-in by env.** Telemetry is enabled only when its env var is set **and** none of the off switches below is active.
   - Backend errors: `BUGSINK_DSN`.
   - Frontend errors: `VITE_BUGSINK_DSN` (build-time, local dev) or `BUGSINK_WEB_DSN` (runtime, served to the browser).
   - Umami: `VITE_UMAMI_URL` + `VITE_UMAMI_WEBSITE_ID` (build-time) or `UMAMI_URL` + `UMAMI_WEBSITE_ID` (runtime).
   - Optional release label: `SENTRY_RELEASE` / `VITE_APP_VERSION`.
2. **Completely disabled** (no SDK import, no SDK init, no network call, CSP unchanged) when any of these is true: `PARLAY_OFFLINE=1`, `PARLAY_ENGINE=fake`, `PARLAY_E2E=1`, the Node test runner (`isNodeTest()`), or Vitest (`import.meta.env.MODE === 'test'`).
3. **Zero changes** to `shared/risk.ts`, `core/risk-env.ts`, `DECISION_PROMPT_VERSION`, `PROPS_PROMPT_VERSION`, decision evidence, or anything that feeds a pick. Risk-50 baseline output must stay identical.
4. **No paid calls.** Tests and checks run with `PARLAY_OFFLINE=1` or fixtures only. Never run `npm run slate`, a dated `npm start`, a real-engine web run, or `npm run review -- fetch`.
5. **No PII or secrets leave the app.**
   - Sentry `beforeSend`/`beforeBreadcrumb`: drop cookies and `Authorization`, `Cookie`, `X-CSRF-Token` headers; strip query strings and fragments from URLs; scrub request bodies; run every string through the secret scrubber; never attach user identity.
   - Umami: no emails, names, user IDs, bet notes, or share-link text in event names or data. `data-exclude-search="true"` drops query strings. Replay uses `strict` masking.
6. **Fire-and-forget.** Telemetry never blocks a request, a render, or shutdown. SDK sends are async with short timeouts; failures are swallowed. Server shutdown flushes for at most 2 seconds.
7. **No behavior or UI change when telemetry is off.** Same DOM, same headers (including CSP), same visual baselines.
8. **Repo rules still apply:** read env only via `core/env.ts`; NodeNext imports with `.js` suffixes; `verbatimModuleSyntax`; never `--no-verify`; do not commit or push unless Ben asks; changelog entry in the same change; tick plan boxes in the same commit.
9. **GitHub stays read-only** for reviewing agents: no pushes, comments, approvals, or merges on PRs unless Ben asks.

---

## 4. Part A: Raspberry Pi 5 16 GB setup (Ben's hardware)

### A1. Prepare the Pi

- [ ] Use **Raspberry Pi OS Lite (64-bit)** or Ubuntu Server 24.04 arm64. 64-bit is required for arm64 images.
- [ ] **Storage:** boot from a USB SSD or NVMe HAT if possible. Postgres and SQLite write constantly, and cheap microSD cards wear out and corrupt under that load. If it must be microSD, use a high-endurance card and keep the daily backups (A7) somewhere else.
- [ ] Install Docker Engine and the Compose plugin from Docker's official apt repo (not the `docker.io` distro package if it lacks Compose v2). Add your user to the `docker` group.
- [ ] Keep the clock synced (`timedatectl` shows NTP active). Event timestamps depend on it.
- [ ] Optional: give the Pi a fixed LAN IP in the router (only for your own SSH convenience; the tunnel does not need it).

### A2. Compose folder, env, and stack

- [ ] Create the folder:

```bash
sudo mkdir -p /opt/telemetry && sudo chown "$USER":"$USER" /opt/telemetry
cd /opt/telemetry
mkdir -p backups
```

- [ ] Create `/opt/telemetry/.env` from this template (`chmod 600 .env`):

```dotenv
# /opt/telemetry/.env  (never commit this file)

# Your domain on Cloudflare, e.g. bencully.com
TELEMETRY_DOMAIN=example.com

# Bugsink
# openssl rand -base64 50
BUGSINK_SECRET_KEY=
# Only used on first start, when no users exist. Use a real email and a strong password.
BUGSINK_SUPERUSER=you@example.com:change-me-now

# Umami Postgres
UMAMI_DB_PASSWORD=
# openssl rand -hex 32
UMAMI_APP_SECRET=

# Cloudflare Tunnel token (Zero Trust > Networks > Tunnels > your tunnel)
TUNNEL_TOKEN=
```

- [ ] Create `/opt/telemetry/docker-compose.yml`:

```yaml
name: telemetry

services:
  bugsink:
    image: bugsink/bugsink:2.7.3
    restart: unless-stopped
    environment:
      SECRET_KEY: ${BUGSINK_SECRET_KEY:?set BUGSINK_SECRET_KEY}
      CREATE_SUPERUSER: ${BUGSINK_SUPERUSER:-}
      PORT: "8000"
      BASE_URL: https://errors.${TELEMETRY_DOMAIN:?set TELEMETRY_DOMAIN}
      BEHIND_HTTPS_PROXY: "True"
      SINGLE_USER: "True"
      PHONEHOME: "False"
      DATABASE_PATH: /data/db.sqlite3
    volumes:
      - bugsink-data:/data
    healthcheck:
      test: ["CMD-SHELL", "python -c 'import requests; requests.get(\"http://localhost:8000/health/ready\").raise_for_status()'"]
      interval: 30s
      timeout: 20s
      retries: 5
      start_period: 20s
    networks: [telemetry]

  umami-db:
    image: postgres:17-alpine
    restart: unless-stopped
    environment:
      POSTGRES_DB: umami
      POSTGRES_USER: umami
      POSTGRES_PASSWORD: ${UMAMI_DB_PASSWORD:?set UMAMI_DB_PASSWORD}
      TZ: UTC
      PGTZ: UTC
    volumes:
      - umami-db-data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U umami -d umami"]
      interval: 10s
      timeout: 5s
      retries: 5
    networks: [telemetry]

  umami:
    image: ghcr.io/umami-software/umami:3.5.1
    restart: unless-stopped
    depends_on:
      umami-db:
        condition: service_healthy
    environment:
      DATABASE_URL: postgresql://umami:${UMAMI_DB_PASSWORD}@umami-db:5432/umami
      APP_SECRET: ${UMAMI_APP_SECRET:?set UMAMI_APP_SECRET}
      DISABLE_TELEMETRY: "1"
      # cloudflared sets CF-Connecting-IP; lets Umami see real visitor IPs for country stats
      CLIENT_IP_HEADER: cf-connecting-ip
    healthcheck:
      test: ["CMD-SHELL", "curl -fsS http://localhost:3000/api/heartbeat || exit 1"]
      interval: 30s
      timeout: 5s
      retries: 5
      start_period: 30s
    networks: [telemetry]

  cloudflared:
    image: cloudflare/cloudflared:2026.12.2
    restart: unless-stopped
    command: tunnel --no-autoupdate run
    environment:
      TUNNEL_TOKEN: ${TUNNEL_TOKEN:?set TUNNEL_TOKEN}
    depends_on:
      - bugsink
      - umami
    networks: [telemetry]

networks:
  telemetry:

volumes:
  bugsink-data:
  umami-db-data:
```

Notes:
- No service publishes a host port. Only `cloudflared` can reach Bugsink and Umami, over the internal network.
- `CLIENT_IP_HEADER` is optional. Without it, country stats show Cloudflare/tunnel addresses.
- `PHONEHOME: "False"` stops Bugsink's install ping to bugsink.com.

- [ ] Start and check:

```bash
cd /opt/telemetry
docker compose config >/dev/null && echo "compose ok"
docker compose pull
docker compose up -d
docker compose ps
docker compose logs --tail=50 bugsink umami cloudflared
# From the Pi, through the internal network:
docker compose exec cloudflared sh -c 'wget -qO- http://bugsink:8000/health/ready || true'
docker compose exec umami sh -c 'curl -fsS http://localhost:3000/api/heartbeat'
```

### A3. Cloudflare Tunnel

- [ ] The domain must be on Cloudflare (free plan is fine). `bencully.com` works if it is.
- [ ] In **Cloudflare Zero Trust → Networks → Tunnels → Create a tunnel**, choose **Cloudflared**, name it `pi5-telemetry`, and copy the token into `TUNNEL_TOKEN` in `.env`.
- [ ] Add two **public hostnames** on that tunnel:

| Public hostname | Service |
| --- | --- |
| `errors.<domain>` | `http://bugsink:8000` |
| `analytics.<domain>` | `http://umami:3000` |

- [ ] `docker compose up -d` again so `cloudflared` picks up the token. The tunnel shows **Healthy**.
- [ ] Check from any machine:

```bash
curl -sI https://errors.<domain>/health/ready | head -1
curl -sI https://analytics.<domain>/api/heartbeat | head -1
```

### A4. Optional: lock the dashboards with Cloudflare Access

Both dashboards have their own logins, so this is extra hardening, not required. If you add it, **ingest paths must stay public**, or browsers and the AWS server cannot send events (they would get an Access login redirect instead).

- [ ] Create an Access **self-hosted application** per hostname with an **Allow** policy for your email only.
- [ ] Add **Bypass** policies (Include: Everyone) for the ingest paths. Put each path on its own more specific Access application, or use path-scoped rules if your dashboard offers them:

| Host | Must stay public (Bypass) | Why |
| --- | --- | --- |
| `errors.<domain>` | `/api/*` | Sentry envelope ingest `/api/<id>/envelope/` and `/api/<id>/store/` |
| `analytics.<domain>` | `/script.js`, `/recorder.js`, `/api/send`, `/api/batch`, `/api/record`, `/api/websites/*` | Tracker, recorder, event/vital posts, replay uploads, recorder config |

- [ ] If you plan to upload source maps later (Phase 3), the upload API lives under `/api/0/` on `errors.<domain>`, which the `/api/*` bypass already covers. Protect it with the project upload token, not Access.
- [ ] Verify from outside: `curl -si https://analytics.<domain>/script.js | head -1` returns `200`, and `curl -si -X POST https://analytics.<domain>/api/send` is not redirected to a login page. Opening `https://analytics.<domain>/` in a browser asks for Access.

### A5. Bugsink projects

- [ ] Sign in at `https://errors.<domain>` with `BUGSINK_SUPERUSER`. After the first start you can remove `CREATE_SUPERUSER` from `.env`.
- [ ] Create project **`parlay-slate-web`** (platform JavaScript/React). Copy its DSN, e.g. `https://<key>@errors.<domain>/<id>`.
- [ ] Create project **`parlay-slate-api`** (platform Node.js). Copy its DSN.
- [ ] Store both DSNs in your password manager. A DSN is not an admin secret, but there is no reason to publish it.
- [ ] Optional: set project alert emails only if you configure SMTP; otherwise check the UI.

### A6. Umami website

- [ ] Sign in at `https://analytics.<domain>` as `admin` / `umami` and set a new password when asked.
- [ ] **Websites → Add website**: name `Parlay Slate`, domain = the public host Parlay Slate is served from (its `PARLAY_PUBLIC_HOST`).
- [ ] Open the website's **Edit → Replays & Heatmaps**, turn **Replays** on, set **Mask level = strict**, keep the sample rate modest (0.15 to start), leave max duration at 5 minutes. Heatmaps are optional.
- [ ] Copy the **Website ID** (Tracking code tab).
- [ ] Self-hosted replays are not auto-deleted. Once a month, delete old replays from the Replays screen, or accept the disk growth (a Pi SSD handles it easily at this traffic).

### A7. Daily backups

- [ ] Install `sqlite3` on the Pi if missing (`sudo apt-get install -y sqlite3`).
- [ ] Create `/opt/telemetry/backup.sh`:

```bash
#!/usr/bin/env bash
# Daily consistent backups of Bugsink (SQLite) and Umami (Postgres). Keeps 14 days.
set -euo pipefail
cd /opt/telemetry
STAMP=$(TZ=America/Chicago date +%Y%m%d-%H%M%S)
OUT=/opt/telemetry/backups
mkdir -p "$OUT"

# Bugsink: online .backup is safe while the app runs (WAL mode).
docker compose exec -T bugsink python -c "
import sqlite3
src = sqlite3.connect('/data/db.sqlite3')
dst = sqlite3.connect('/tmp/bugsink-backup.sqlite3')
src.backup(dst)
dst.close(); src.close()
"
docker compose cp bugsink:/tmp/bugsink-backup.sqlite3 "$OUT/bugsink-$STAMP.sqlite3"
docker compose exec -T bugsink rm -f /tmp/bugsink-backup.sqlite3
gzip -f "$OUT/bugsink-$STAMP.sqlite3"

# Umami: logical dump.
docker compose exec -T umami-db pg_dump -U umami -d umami --format=custom > "$OUT/umami-$STAMP.dump"

find "$OUT" -type f -mtime +14 -delete
echo "backup ok $STAMP"
```

- [ ] `chmod 700 backup.sh` and add a cron entry (`crontab -e`):

```cron
15 3 * * * /opt/telemetry/backup.sh >> /opt/telemetry/backups/backup.log 2>&1
```

- [ ] Copy backups off the Pi now and then (another computer or cloud storage). A backup on the same disk does not survive the disk.
- [ ] Rehearse one restore on a scratch volume before relying on it.

### A8. Updating

- [ ] Update on purpose, not automatically: edit the pinned tags, `docker compose pull && docker compose up -d`, then check `docker compose ps` and both dashboards. Back up first. Postgres major upgrades need a dump/restore, so stay on 17 until you plan one.

---

## 5. Part B: Parlay Slate codebase integration (agent-ready phases)

### 5.0 Design decisions (read before starting)

1. **Runtime config endpoint, not build-time `VITE_*` alone.** The production image is built by `docker build` with no build args, so `VITE_*` values are not present in the deployed bundle. The server therefore exposes `GET /api/v1/telemetry`, which returns only public values (DSNs and the website ID are public by design). The browser reads build-time `VITE_*` first (handy for local `npm run dev:web`), then falls back to the endpoint.
2. **The browser only calls `/api/v1/telemetry` when a build flag says telemetry might be on.** The server sets `PARLAY_TELEMETRY_CONFIGURED=1` in its own process when any telemetry value is configured and no off switch applies. When the compiled server serves `index.html`, it injects `<meta name="parlay-telemetry" content="on">` into the HTML it sends. When Vite serves the page (dev or demo/e2e), a tiny plugin injects the same tag only if the build-time `VITE_*` values exist. **With telemetry off, no meta tag is sent, no request is made, and the HTML is byte-identical to today.**
3. **Lazy SDKs.** `@sentry/react` and `@sentry/node` load through dynamic `import()` only after the gating check passes, so they sit in separate chunks and the main bundle barely grows.
4. **CSP widened per request, only when configured.** The `onRequest` hook adds the configured telemetry origins to `script-src` and `connect-src`. With telemetry off, the header string is exactly today's.
5. **Module names avoid `analytics`.** Put browser telemetry in `web/src/telemetry/`, not `web/src/lib/analytics.ts`, because `scripts/ci/gzip-budget.mjs` sums every chunk whose name contains the token `analytics` against the 35 KB analytics budget.
6. **Server-side Node loads Sentry with `--import`.** `@sentry/node` instruments best when loaded before Fastify. `server/index.ts` checks the gate first; only if it passes does it call `module.register('@sentry/node/import', …)` (`@sentry/node` 11.x exports `./import`, an ESM loader hook; it has no `./preload` export) and then import `./telemetry.js`. When telemetry is off, `@sentry/node` is never loaded.

### Phase B1: Dependencies and env config

- [x] Install pinned current majors (checked 2026-12-24: `@sentry/node` 11.29.0 and `@sentry/react` 11.29.0; React 19 is supported):
  ```bash
  npm install @sentry/node@^11 @sentry/react@^11
  ```
  Umami needs no npm package; it is a script tag.
- [x] `core/env.ts`: add to `ENV_REGISTRY` (group `env`, documented in `.env.example`):
  - `BUGSINK_DSN`: backend error DSN for project `parlay-slate-api`.
  - `BUGSINK_WEB_DSN`: browser error DSN for project `parlay-slate-web`, served to the browser at runtime.
  - `UMAMI_URL`: Umami origin, e.g. `https://analytics.<domain>`.
  - `UMAMI_WEBSITE_ID`: Umami website ID.
  - `UMAMI_REPLAY`: `1` to also load the Umami replay recorder.
  - `SENTRY_RELEASE`: optional release label (e.g. the deploy git SHA).
  - `VITE_BUGSINK_DSN`, `VITE_UMAMI_URL`, `VITE_UMAMI_WEBSITE_ID`, `VITE_UMAMI_REPLAY`, `VITE_APP_VERSION`: group `runtime`, build-time only, for local Vite dev. Register them so the registry stays the single list, and read them in server code only through `envValue`.
  - `PARLAY_TELEMETRY_CONFIGURED`: group `runtime`, set by the server in its own process; documented as a comment.
- [x] `.env.example`: document each new name (commented, empty values), following the file's existing style.
- [x] New `shared/telemetry-contracts.ts`:
  ```ts
  export const TelemetryConfigSchema = Type.Object(
    {
      schemaVersion: Type.Literal(1),
      enabled: Type.Boolean(),
      bugsinkWebDsn: Type.Union([Type.String({ maxLength: 300 }), Type.Null()]),
      umamiUrl: Type.Union([Type.String({ maxLength: 300 }), Type.Null()]),
      umamiWebsiteId: Type.Union([Type.String({ maxLength: 64 }), Type.Null()]),
      umamiReplay: Type.Boolean(),
      release: Type.Union([Type.String({ maxLength: 100 }), Type.Null()]),
      environment: Type.String({ maxLength: 40 }),
    },
    { additionalProperties: false },
  );
  ```
  Add it to the knip entry list only if knip flags it (it is imported by the server and web, so it should not be).
- [x] New `server/telemetry-config.ts` (pure, unit-testable):
  - `telemetryOff(env)`: true when `PARLAY_OFFLINE=1`, `PARLAY_E2E=1`, `PARLAY_ENGINE=fake`, or `isNodeTest()`.
  - `browserTelemetryConfig()`: built only from the runtime values (`BUGSINK_WEB_DSN`, `UMAMI_URL`, `UMAMI_WEBSITE_ID`, `UMAMI_REPLAY`, `SENTRY_RELEASE`); the browser bundle reads `VITE_*` itself. Validate URLs: must be `https:` (allow `http://127.0.0.1`/`localhost` only when not public), no path other than `/`, no credentials. Invalid values count as unset and log one warning without printing the value.
  - `telemetryOrigins()`: the distinct origins to add to CSP.
  - `telemetryConfigured()`: any valid browser or backend value and not off.
- [x] `server/app.ts`:
  - Register `GET /api/v1/telemetry` returning the sealed config (`enabled: false` with nulls when off or unconfigured). No session required, so errors on `/login` can be reported. `Cache-Control: no-store` already applies to `/api/`.
  - In the `onRequest` hook, build the CSP string: start from today's exact string; if `telemetryConfigured()`, append the telemetry origins to `script-src` and `connect-src`.
  - Where the compiled server sends `index.html` (the not-found handler that serves the SPA), inject `<meta name="parlay-telemetry" content="on">` before `</head>` only when `telemetryConfigured()`.
- [x] `web/vite.config.ts`: add a small plugin (`transformIndexHtml`) that injects the same meta tag during `vite` dev/demo only when `VITE_BUGSINK_DSN` or `VITE_UMAMI_URL` is set in the Vite env. Demo/e2e set neither, so nothing changes there.
- [x] Add `web/src/telemetry/config.ts`: reads the meta tag; if absent, returns "off" without any fetch. If present, uses build-time `import.meta.env.VITE_*` when set, else fetches `/api/v1/telemetry` with a 3 s `AbortController` timeout and treats any failure as off.
- [x] Do **not** modify `server/jobs.ts` `WORKER_ENV`.

### Phase B2: Fastify backend crash/error reporting

- [x] New `server/telemetry.ts`:
  - `initServerTelemetry()`: returns immediately if `telemetryOff()` or `BUGSINK_DSN` is unset. Otherwise `Sentry.init({ dsn, tracesSampleRate: 0, sendDefaultPii: false, release, environment, beforeSend, beforeBreadcrumb, shutdownTimeout: 2000 })`. No tracing, profiling, or replay integrations (Bugsink ignores traces).
  - `beforeSend`: delete `request.cookies`; delete headers `authorization`, `cookie`, `x-csrf-token` (the CSRF header the web app sends is `X-CSRF-Token`), and any other custom auth header found in `server/auth*.ts`; strip `?`… and `#`… from `request.url`; drop `request.data` (bodies can hold passwords on `/auth/api/*`); remove `user`; scrub every message, exception value, and breadcrumb message with `scrubText` from `scripts/scrub.ts`, plus a pattern for JWTs (`eyJ…`) and emails.
  - `beforeBreadcrumb`: drop `console` breadcrumbs that include auth paths; strip query strings from HTTP breadcrumbs.
  - `captureServerError(error, context)`: no-op when not initialized; never throws.
  - `flushServerTelemetry(ms = 2000)`.
- [x] `server/index.ts`: before `createApp`, if the gate passes, register the preload and init:
  ```ts
  if (serverTelemetryWanted()) {
    const { register } = await import('node:module');
    register('@sentry/node/import', import.meta.url);
    const { initServerTelemetry } = await import('./telemetry.js');
    await initServerTelemetry();
  }
  ```
  Confirm the `@sentry/node/import` hook loads under Node 26 ESM; if not, fall back to `await import('@sentry/node')` before `createApp` and note it in the changelog.
- [x] `server/app.ts` error handler (installed before routes, around line 429): after computing `status`, if `status >= 500`, call `captureServerError(error, { requestId: request.id, route: request.routeOptions?.url, method: request.method })`. Keep the response body exactly as it is today. 4xx validation errors are not reported.
- [x] Run failures: in the supervisor path in `server/jobs.ts` where a worker finishes with `status: 'failed'` or exits unexpectedly, report a scrubbed message (no request bodies, no evidence text). Do not change run behavior.
- [x] Process-level: `process.on('unhandledRejection')` and `process.on('uncaughtExceptionMonitor')` report through `captureServerError` without changing Node's default exit behavior.
- [x] Shutdown: in the `SIGINT`/`SIGTERM` handler in `server/index.ts`, `await flushServerTelemetry(2000)` after `app.close()`, bounded so a dead Pi cannot hold shutdown.
- [x] Log one startup line when backend telemetry is on: `Error reporting: on` (never print the DSN).

### Phase B3: React frontend crash/error reporting

- [x] New `web/src/telemetry/errors.ts`:
  - `startErrorReporting(config)`: dynamic `import('@sentry/react')`, then `init({ dsn, tracesSampleRate: 0, sendDefaultPii: false, release, environment, beforeSend, beforeBreadcrumb })`. Default integrations only; no replay, no tracing.
  - Same scrubbing rules as the server, in `web/src/telemetry/scrub.ts` (shared by tests). Strip query strings from `request.url` and breadcrumb URLs (auth callbacks can carry `code=`).
  - `reportBoundaryError(error, info)` for the boundary below.
- [x] New `web/src/telemetry/TelemetryBoundary.tsx`: a class error boundary (or `Sentry.ErrorBoundary` from the lazily loaded module). **When telemetry is off it renders children unchanged.** When on and a render crashes, show a small fallback using existing components (`StateView`, `Button`): "Something went wrong." with a **Reload** button. Keep it accessible (`role="alert"`).
- [x] `web/src/main.tsx`: keep the current render path. After `createRoot(root).render(...)`, call a new `startTelemetry()` from `web/src/telemetry/index.ts` that resolves config and starts error reporting and Umami. Wrap `<App />` in `TelemetryBoundary` only in a way that does not change DOM when off (the boundary renders no element of its own).
- [x] Unhandled errors outside React are caught by Sentry's default global handlers once initialized.
- [x] **Source maps: decision.** Ship Phase B3 **without** source-map upload. Reasons: the production build runs inside `Dockerfile` on the arm64 deploy runner; uploading needs a Bugsink project token with `debug-files:upload` stored as a CI secret and network access to `errors.<domain>`; and `build.sourcemap: true` would put `.map` files in `build/web/assets`, which is served publicly unless deleted. Stack traces will show minified frames until this is added.
  - [ ] Optional follow-up (separate change, needs Ben's OK for the CI secret): `build.sourcemap: 'hidden'`, `@sentry/vite-plugin` with `url: BUGSINK_URL`, `org: 'bugsinkhasnoorgs'`, `project: BUGSINK_PROJECT_SLUG`, `authToken: BUGSINK_AUTH_TOKEN`, `telemetry: false`, `release: { create: false, finalize: false, inject: false }`, and `sourcemaps.filesToDeleteAfterUpload: ['./build/web/**/*.map']`. Run it only when the token is present so normal builds are unchanged.

### Phase B4: Umami analytics, Core Web Vitals, session replay, typed events

- [x] New `web/src/telemetry/usage.ts`:
  - `startUsageTracking(config)`: sets `window.umamiConfig = { websiteId, hostUrl: umamiUrl, domains: [location.hostname], performance: true, excludeSearch: true, doNotTrack: true }` **before** appending the script. Then appends `<script defer src="${umamiUrl}/script.js" data-website-id=…>`. If `umamiReplay`, also appends `${umamiUrl}/recorder.js` with the same website ID.
  - Script `onerror` is ignored. Nothing retries in a loop.
  - Typed helper:
    ```ts
    export type UsageEvent =
      | { name: 'run_started'; data: { mode: string; sport_count: number; weather: boolean; props: boolean } }
      | { name: 'run_finished'; data: { status: 'done' | 'failed' | 'cancelled' } }
      | { name: 'slate_tab_viewed'; data: { tab: 'games' | 'props' | 'tickets' } }
      | { name: 'bet_detail_opened'; data: { decision: 'take' | 'lean' | 'pass' | 'no_call'; sport: string } }
      | { name: 'weather_toggled'; data: { on: boolean } }
      | { name: 'weather_panel_opened'; data: { place: 'header' | 'detail' } }
      | { name: 'saved_run_opened'; data: { source: 'history' | 'home' } }
      | { name: 'compare_opened'; data: Record<string, never> }
      | { name: 'share_link_copied'; data: Record<string, never> };
    export function trackUsage<E extends UsageEvent>(name: E['name'], data: E['data']): void;
    ```
    `trackUsage` is a no-op until Umami has loaded and whenever telemetry is off. It never throws. Event data holds only enums, booleans, and counts: no team names are needed, and never emails, user IDs, notes, or pasted slip text.
- [x] Event taxonomy (adjust names to match the code, keep data free of PII):

| Event | Fire when | File (verify on `main`) |
| --- | --- | --- |
| `run_started` | New run submitted | `web/src/features/runs/NewRunForm.tsx` |
| `run_finished` | Run progress reaches a final state | `web/src/features/runs/RunProgress.tsx` or `use-run-events.ts` |
| `slate_tab_viewed` | Games / Props / Tickets tab chosen | `web/src/features/SlateView.tsx` (`TabBar` around lines 393-400) |
| `bet_detail_opened` | A bet card opens `DetailDialog` | `web/src/features/SlateView.tsx` (`openRow`, `DetailDialog` around line 602) |
| `weather_toggled` | "Factor weather into decisions" changes | `web/src/features/runs/NewRunForm.tsx` (around line 486) |
| `weather_panel_opened` | Matchup weather header or detail weather opened | `web/src/features/slate/DecisionList.tsx`, `web/src/features/slate/WeatherFacts.tsx` |
| `saved_run_opened` | A saved run is opened | `web/src/features/runs/RunHistory.tsx` |
| `compare_opened` | Compare page opens | `web/src/features/compare/ComparePage.tsx` |
| `share_link_copied` | Share link copied | `web/src/components/CopyButton.tsx` or the share UI |

  Page views for routes (`/runs`, `/analytics`, `/user-analytics`, `/review`, …) are automatic through Umami's history tracking in this single-page app. Do not add manual page views.
- [x] `web/index.html` stays unchanged.
- [x] CSP: `script-src` needs the Umami origin (scripts) and `connect-src` needs both the Umami origin (`/api/send`, `/api/record`) and the Bugsink origin (`/api/<id>/envelope/`). Both are covered by the Phase B1 CSP change. `img-src` does not need changes.
- [x] Privacy: `Referrer-Policy: no-referrer` means Umami sees no referrer. That is fine.

### Phase B5: Tests and verification

- [x] Unit tests (`test/unit/telemetry-config.test.ts`): unset → off; each off switch (`PARLAY_OFFLINE=1`, `PARLAY_ENGINE=fake`, `PARLAY_E2E=1`, test runner) → off even when DSNs are set; invalid URL → treated as unset; CSP origins list.
- [x] Unit tests (`test/unit/telemetry-scrub.test.ts`): `beforeSend` removes cookies, auth/CSRF headers, query strings, bodies, and user; scrubs secret env values, bearer tokens, JWTs, emails.
- [x] API tests (`test/api/telemetry.test.ts`): `GET /api/v1/telemetry` returns `enabled: false` under the offline preload; CSP header equals today's exact string when off; `index.html` has no meta tag when off; with telemetry env set **and** `PARLAY_OFFLINE=1`, still off.
- [x] Web tests (`web/src/telemetry/*.test.tsx`): no meta tag → no fetch, no script tags, children render unchanged; `trackUsage` no-op when off; boundary fallback renders only after a crash when on.
- [x] Confirm no test makes a network call to a telemetry host (the offline preload trap in `test/setup/offline.mjs` fails unstubbed non-loopback fetch in Node tests).
- [x] Run:
  ```bash
  PARLAY_OFFLINE=1 npm run check
  PARLAY_OFFLINE=1 npm run test:web
  PARLAY_OFFLINE=1 npm run build:web
  node scripts/ci/gzip-budget.mjs
  PARLAY_OFFLINE=1 npm run test:e2e
  npx --no-install knip
  ```
- [x] Gzip: record main-chunk gzip before and after. Sentry must land in its own lazy chunk, loaded only when telemetry is on. Analytics/review/compare budgets unchanged.
- [x] Visual parity: `npm run test:e2e:visual` passes with no baseline updates (telemetry off in demo/e2e).
- [x] Golden/risk parity: `test/golden-board.test.ts` and `test/risk-parity.test.ts` unchanged and green.

### Phase B6: Changelog

- [x] One `CHANGELOG.md` entry per phase, newest at top, heading `## YYYY-MM-DDTHH:MM:SS-06:00` (America/Chicago; `-05:00` in daylight time). Say what changed, that telemetry is off unless configured, that Risk-50 output is unchanged, real test counts, and "No paid call was made."

### Phase B7: Manual smoke test (after Part A is live)

- [ ] On a local build with `PARLAY_OFFLINE=1 PARLAY_ENGINE=fake` and telemetry vars set: confirm telemetry stays **off** (no meta tag, no requests).
- [ ] On a local non-offline server bound to loopback with `BUGSINK_DSN`, `BUGSINK_WEB_DSN`, `UMAMI_URL`, `UMAMI_WEBSITE_ID`, `UMAMI_REPLAY=1` set (no paid run needed; just browse saved runs or demo data through the real server entry, not the fake-engine demo):
  - [ ] Page source contains the meta tag; response CSP lists the two telemetry origins.
  - [ ] Umami realtime shows the visit; Performance tab shows vitals after a few loads; Replays shows a masked session.
  - [ ] Trigger a frontend error in dev tools (`setTimeout(() => { throw new Error('telemetry smoke web') }, 0)`) → appears in `parlay-slate-web`.
  - [ ] Trigger a backend 500 through a test-only route locally → appears in `parlay-slate-api`, with no cookies or auth headers in the event.
  - [ ] Fire each custom event once and see it under Umami Events.
- [ ] Pi down test: `docker compose stop cloudflared` on the Pi, reload the app, and confirm pages load at normal speed with only failed background requests in the console.
- [ ] Production: set the runtime env vars on the AWS host (Ben does this; deploying is his call), then repeat the visit and error checks.
- [ ] Signed out, `curl -s https://parlay.bencully.com/api/v1/telemetry` returns 200 with `enabled: true`, not 401. The route is on the auth open list so `/login` can still report a crash.

---

## 6. Gotchas found while researching

1. **CSP blocks everything by default.** `script-src 'self'; connect-src 'self'` in `server/app.ts` stops the Umami scripts and all sends to the Pi hostnames. The fix must be conditional so the off state keeps today's header.
2. **`VITE_*` is build-time.** The deploy image builds without those variables, so runtime config from the server is required for production.
3. **Gzip budget token.** A chunk named `analytics-*.js` counts toward the 35 KB analytics budget. Keep telemetry modules out of `analytics` naming.
4. **Cloudflare Access can silently break ingest.** If Access covers the whole hostname, SDK posts get a login redirect. Bypass the ingest paths listed in A4.
5. **Umami image tag naming changed in 3.x.** Use `3.5.1`, not `postgresql-v3.5.1`.
6. **Source maps.** Supported by Bugsink, but shipping maps publicly is a risk; keep them off until the upload step deletes them.
7. **Bugsink is errors only.** Leave tracing off (`tracesSampleRate: 0`).
8. **Replay privacy and retention.** Use strict masking; self-hosted replays are kept until deleted.
9. **Env registry guard.** Any direct `process.env` read outside `core/env.ts` fails `test/env-registry.test.ts`.
10. **Home internet outages are normal.** Keep every send async and bounded; never await telemetry on a request path.

---

## 7. Copy-paste agent kickoff prompt (Part B)

```text
Implement Part B of parlay_slate_pi5_bugsink_umami_plan.md in BenCully/parlay-slate on a new branch
from main (e.g. telemetry-bugsink-umami). Read the whole plan first, especially sections 2.5, 3, and 5.0.

Rules:
- Telemetry is opt-in by env and fully off (no SDK import/init, no network call, unchanged CSP and HTML)
  when unset or when PARLAY_OFFLINE=1, PARLAY_ENGINE=fake, PARLAY_E2E=1, the Node test runner, or Vitest.
- Use a public runtime endpoint GET /api/v1/telemetry plus a server-injected
  <meta name="parlay-telemetry" content="on"> so production (Docker build without VITE_* build args) works.
  web/index.html stays unchanged.
- Widen CSP script-src/connect-src only for configured telemetry origins.
- Lazy-load @sentry/react and @sentry/node. Put browser code in web/src/telemetry/ (never name it analytics*).
- Scrub PII/secrets in beforeSend/beforeBreadcrumb; never send emails, names, user IDs, cookies, auth headers,
  query strings, or request bodies. No Sentry.setUser, no umami.identify.
- Do not touch shared/risk.ts, core/risk-env.ts, prompt versions, decision evidence, or server/jobs.ts WORKER_ENV.
- Register every new env var in core/env.ts and document it in .env.example.
- No paid calls: PARLAY_OFFLINE=1 / fixtures only. Never run npm run slate, dated npm start, a real-engine
  web run, or npm run review -- fetch.
- Work phase by phase: B1 → B2 → B3 → B4 → B5 → B6. Tick the plan's checkboxes in the same commit as the work.
- Add one CHANGELOG.md entry per phase with an America/Chicago ISO heading (## YYYY-MM-DDTHH:MM:SS-06:00),
  stating telemetry is off unless configured, Risk-50 output is unchanged, real test counts, and
  "No paid call was made."
- Before finishing run: PARLAY_OFFLINE=1 npm run check; PARLAY_OFFLINE=1 npm run test:web;
  PARLAY_OFFLINE=1 npm run build:web; node scripts/ci/gzip-budget.mjs; PARLAY_OFFLINE=1 npm run test:e2e;
  npx --no-install knip. Visual baselines must pass without updates.
- Do not commit, push, or open a PR unless Ben asks. Do not change any Pi, Cloudflare, or AWS settings.

Report: files changed, test counts, main-chunk gzip before/after, CSP behavior on and off, and anything
you could not verify (e.g. live Pi smoke tests, which need Part A).
```
