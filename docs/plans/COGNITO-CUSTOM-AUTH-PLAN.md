# Plan: own login and registration UI on Cognito, with a user database

## Implementation status (2026-12-20)

The app on `cognito-auth-plan` uses SQLite (`users.sqlite` via `server/users/sqlite-store.ts`), not DynamoDB. Sections below that specify a DynamoDB table, GSIs, or `PARLAY_USERS_TABLE` are the original proposal. They were not built. Do not implement them.

Shipped in the app:

- Same-origin register, confirm, login, forgot, reset, account, and optional TOTP.
- Approval mode by default. `closed` refuses `POST /auth/api/register` before Cognito. `open` activates new accounts.
- Legacy `PARLAY_ACCOUNT_EMAIL` addresses become active admins on first sign-in.
- Operator CLI: `docker exec parlay node build/scripts/auth-admin.js`.
- A non-active user loses the session on the next request. Password change, reset, and sign-out drop that account's server sessions.

Shipped in infra (`bensaws-infra` `cognito-auth`), not applied yet:

- Password policy, optional TOTP, `ALLOW_USER_PASSWORD_AUTH`, `prevent_user_existence_errors`, deletion protection.
- `allow_admin_create_user_only` stays `true` until a later cutover.
- Standard-attribute `schema` blocks are not declared. Cognito already has `email`, `name`, and `email_verified`.
- `users.sqlite` is included in the S3 backup and restore under `parlay-users/`.

Deferred:

- SES and a custom auth domain.
- Removing the email allowlist.
- Flipping `allow_admin_create_user_only` to `false`.
- DynamoDB, and any checklist item below that exists only to create it.

The rest of this file is the 2026-12-15 design, kept so the decisions stay readable. Where it disagrees with the status above, the status wins.

Companion repos:

- `parlay-slate` (this repo): the Fastify server, the React web app, scripts, tests.
- `bensaws-infra` (Terraform, account `147630197635`, `us-east-1`, profile `bensaws`):
  `stacks/parlays` already owns the Cognito pool, the EC2 host, ECR, backups, and DNS.
  This plan puts every AWS change in that stack. No new stack.

Read first: `plan files/wip/SECURITY-PLAN.md` (the hardening that produced the current
auth code), `docs/web-app.md`, `stacks/parlays/cognito.tf`, `server/auth.ts`,
`server/exposure.ts`, `server/id-token.ts`.

---

## 1. Recommendation in one paragraph

Keep Cognito as the identity backend and the existing server-side session model
(confidential client, PKCE code flow, `httpOnly` session cookie, CSRF token bootstrap,
JWKS-verified id token — all already built and tested). Add first-party React pages for
register / confirm-email / log in / forgot / reset, backed by new same-origin BFF
endpoints (`/auth/api/*`) that call Cognito's `SignUp`, `ConfirmSignUp`, `InitiateAuth`,
`ForgotPassword`, and `ConfirmForgotPassword` APIs from the server. Provision an
application user row in DynamoDB the first time a confirmed Cognito user appears, keyed
by a server-generated UUID, with the Cognito `sub` stored as a unique lookup. Gate app
access on a row status (`pending` until approved) instead of the
`PARLAY_ACCOUNT_EMAIL` allowlist, so opening Cognito self-signup does not silently make
every registrant an admin of a shared data directory. Migrate the existing two pool
users to `active`/`admin` rows, then retire the allowlist env var. Verification email
stays on Cognito's default sender in phase 1 and moves to SES with a `bencully.com`
identity in phase 2. No tokens ever enter browser storage; passwords are submitted only
to our own `/auth/api/*` endpoints over TLS and are never logged.

Decisions that need Ben's pick before phase 3 (the cutover) are listed in §11. The
recommendations there are: approval-gated registration, DynamoDB over a new SQLite file,
BFF password auth over a public Amplify client, SES deferred to phase 2.

## 2. Current state (verified 2026-12-15)

From Terraform (`bensaws-infra/stacks/parlays`) and live reads with
`aws --profile bensaws --region us-east-1`. No secrets were read or printed.

### 2.1 AWS today

| Thing | State |
| --- | --- |
| User pool | `parlay-bencully` (`us-east-1_SQXQ5CFaG`), one pool in the account, created 2026-12-02 |
| Signup | `allow_admin_create_user_only = true`; only admin-created users can exist |
| Users | 2 users in the pool (the addresses listed in `PARLAY_ACCOUNT_EMAIL` in `compute.tf` user data) |
| Username | email (`username_attributes = ["email"]`), email auto-verified on signup path |
| Password policy | minimum 12, no uppercase/lowercase/number/symbol requirement |
| Recovery | `verified_email` only |
| Verification mail | `COGNITO_DEFAULT` sender, `CONFIRM_WITH_CODE`; SES has **zero** email identities in this account today |
| Login UI | Cognito Hosted UI on the prefix domain `parlay-bencully.auth.us-east-1.amazoncognito.com` (ManagedLogin v1, `ACTIVE`). No custom domain. This is AWS's page, not ours. |
| App client | one confidential client `parlay-web` (`generate_secret = true`), code flow only, scopes `openid email`, flows `ALLOW_REFRESH_TOKEN_AUTH` + `ALLOW_USER_SRP_AUTH`, callback `https://parlay.bencully.com/auth/callback`, `prevent_user_existence_errors` not set in Terraform |
| Lambda triggers | none (`LambdaConfig` empty). Account has 0 Lambda functions. |
| Deletion protection | pool `INACTIVE`; Terraform has `prevent_destroy` only |
| Advanced security | not enabled (`UserPoolAddOns` null) |
| Database | **none**: DynamoDB has 0 tables, RDS has 0 instances. The only database is the on-box SQLite review DB (`runs/review/parlay-review.sqlite`, `node:sqlite`, migrations in `review/migrations.ts`). |
| Host | one running `t4g.small` (`parlay-bencully`), Caddy in front of the app container on `127.0.0.1:8787`, data volume at `/data`, daily DLM snapshots + host-timer S3 backups (`parlay-slate-backups-147630197635`) |
| Instance role from container | **blocked on purpose**: IMDSv2 hop limit is 1 and the app container is on a bridge network, so the container cannot use instance-role credentials. The host fetches Secrets Manager values into `/etc/parlay/env` instead (`user-data.sh.tpl`). Any in-container AWS SDK use has to reckon with this (§5.4). |

### 2.2 parlay-slate today

- `server/exposure.ts` — fail-closed boot: a public host or partial Cognito config
  refuses to listen until `COGNITO_DOMAIN`, `COGNITO_CLIENT_ID`,
  `COGNITO_CLIENT_SECRET`, `COGNITO_REDIRECT_URI`, and `PARLAY_ACCOUNT_EMAIL` are all
  set and valid. This is good and stays.
- `server/auth.ts` — `registerAuth` implements `/auth/login` (redirect to Hosted UI
  with PKCE S256 + nonce), `/auth/callback` (code exchange with the client secret,
  JWKS id-token verification, **email allowlist check**, session issue), and
  `POST /auth/logout` (Origin + CSRF checked, returns the Cognito logout URL).
  Sessions are an in-memory `Map`, capped at 20, 8-hour absolute life, cookie
  `__Host-ps_session` when secure. A container restart (every deploy) logs everyone
  out. `AuthSession` is `{ csrf, email?, createdAt }` — no user id, no role.
- `server/id-token.ts` — verifies signature (JWKS, 10-min cache), `iss`, `aud`,
  `exp`, `token_use=id`, and `nonce`; returns only `{ email }`. It requires a nonce
  match, which suits the code flow but not a direct-auth login (no nonce is sent
  there). It does not return `sub` or check `email_verified`.
- `server/app.ts` — builds the sessions map, registers auth only when Cognito and
  account emails are present, and mints anonymous loopback sessions when Cognito is
  off (local dev). The auth hook redirects unauthenticated page requests to
  `/auth/login` and returns `401 { code: 'UNAUTHORIZED', ... }` for `/api/`.
- `web/` — React 19 + Vite SPA served by the same Fastify process. Routes live in
  `web/src/app/App.tsx` behind `AppShell`; there is no `/login` route. The shell
  shows the account email and Sign out when bootstrap data includes one
  (`web/src/app/AppShell.tsx`, `signOut()` in `web/src/app/api.ts`). The CSRF token
  rides in memory from `/api/v1/bootstrap` (`CapabilitiesDto` in
  `shared/contracts.ts`); nothing token-like is in `localStorage`.
- Tests: `test/api/public-host.test.ts`, `exposure.test.ts`, `id-token.test.ts`,
  `http.test.ts` cover the current gate. `verifyIdToken` is injectable in
  `createApp` options — the seam the new tests should reuse.

### 2.3 The constraint that shapes everything

`SECURITY-PLAN.md` §2: "There is still one data directory after this. … Do not add a
second person without splitting `runs/` by account." Every signed-in account today can
start slate runs (spending the shared TypeSafe/Autojev budget), read every saved slate,
and change display settings. The box also enforces one slate run at a time
(`runs/slate.lock`), so a second active user is a denial-of-service on the operator
even before data concerns. **Opening registration therefore requires an authorization
gate in front of the existing session**, not just a prettier login page. §4 and §6
design that gate; per-user data splitting is explicitly out of scope (§3).

## 3. Goals and non-goals

Goals:

1. First-party login, registration, email confirmation, forgot/reset password, and
   (while signed in) profile-name edit and password change — our pages, our styling,
   Cognito doing credential storage, verification, and recovery.
2. An application user record per pool user: UUID primary key, email, display name,
   role, status, timestamps, auth audit. Stored in a Terraform-managed database.
3. Registration that cannot by itself grant app access: new accounts are `pending`
   until activated (approval mode), so the allowlist's protection survives the move
   into the database.
4. No regression to the hardened properties: fail-closed boot, confidential client,
   server-held tokens, generic auth errors, no secrets or passwords in logs,
   loopback-without-Cognito local mode unchanged, CLI (`npm start`) untouched.
5. A cutover that keeps the two existing users working throughout, with a one-flag
   rollback.

Non-goals (phase 4 candidates, noted where they belong):

- Per-user data isolation (splitting `runs/`, snapshots, review DB by owner). The
  schema carries `role`/`status` so this can be added later; the file layout cannot
  be fixed by this plan.
- Social sign-in (Google etc. via an identity provider), MFA/TOTP, passkeys.
- Email change flow, account deletion self-service (admin CLI only in v1).
- Moving the review SQLite DB or slate files off the box.
- Replacing the Hosted UI domain with a custom domain (optional phase 2, §5.3).

## 4. Target architecture

```text
Browser (our React pages)                Fastify on EC2 (existing process)
─────────────────────────                ────────────────────────────────
/login /register /confirm-email    ──►    POST /auth/api/login | register
/forgot-password /reset-password          confirm | resend-code | forgot | reset
      │  JSON only, same origin                │  server-side, confidential client
      │  no CSRF token pre-login               ▼
      │                                  Cognito APIs (SignUp / InitiateAuth /
      │                                  ConfirmSignUp / ForgotPassword ...)
      │                                        │
      └──────────────  tokens stay here  ◄─────┘  id_token verified with JWKS
                     (never sent to browser)

Signed-in request flow (unchanged shape, stronger session):
  cookie session ─► auth hook ─► session { userId, email, role, csrf, createdAt }
                              └─► profile lookup on login issues it; status != active ⇒ no session
  /api/v1/bootstrap ─► + user { userId, email, displayName, role } for AppShell

AWS:  Cognito pool ──(sub, email)──► Fastify ──(TransactWriteItems)──► DynamoDB parlay-slate-users
      SES (phase 2) sends Cognito's verification/reset codes from bencully.com identity
```

Flow decisions:

- **BFF endpoints, not browser-direct Cognito calls.** The browser only ever talks to
  our origin. The server uses the existing confidential client (secret stays in
  `/etc/parlay/env`, fetched from Secrets Manager by the host as today) and computes
  `SECRET_HASH` itself. Passwords transit our server inside TLS to Cognito and Cognito
  one hop further; they are never logged (Fastify runs with `logger: false`, bodies
  are not logged — keep it that way and add scrub coverage, §9). The alternative
  (public client + Amplify SRP in the browser, then the server verifies a
  browser-obtained id token) keeps passwords off our server but puts Cognito tokens
  into browser storage (Amplify's default), adds a second client and a large
  dependency, and needs a nonce-less verification path anyway. Rejected for v1; see
  §11 D4 for the revisit trigger.
- **Login uses `InitiateAuth` with `USER_PASSWORD_AUTH`** from the server, not SRP.
  SRP's client proof would have to be computed server-side, which means implementing
  or importing an SRP client for no gain over TLS + `SECRET_HASH` on our own box.
  Enabling `ALLOW_USER_PASSWORD_AUTH` on the client is the one deliberate weakening;
  it is scoped to this one confidential client and Cognito still enforces throttling,
  lockout-after-failures behavior, and password policy. Challenge handling in v1:
  `NEW_PASSWORD_REQUIRED` (admin-created temp-password users — completes via the
  reset-password page shape) is supported; any MFA challenge returns a generic
  "additional verification is not supported yet" because MFA is off (§11 D7).
- **The Hosted UI code flow stays as a fallback.** `/auth/login` → `/auth/callback`
  keeps working and now provisions/looks up the same profile row. This preserves an
  escape hatch if a BFF auth bug ships: point the shell's Sign in link back at
  `/auth/login`. It also covers the day the custom domain lands (§5.3).
- **Provisioning is server-side and idempotent**, not a PostConfirmation Lambda
  (rejected for v1: a Lambda adds a runtime, IAM, log group, and a second codebase to
  test, for a write the server must be able to do transactionally anyway on first
  login). Provisioning runs at confirm-email success and, as a safety net, on every
  successful authentication when no profile exists for the `sub`. Existing pool users
  are picked up by the same path, auto-activated because their email is in the legacy
  allowlist during the transition (§8).
- **Authorization lives in the session, sourced from the row.** At login the server
  loads the profile; only `status = active` gets a session. The session carries
  `userId` and `role` (snapshot at login; a role/status change takes effect at next
  login — acceptable at this scale, and the admin CLI can force it sooner by also
  documenting "ask the user to sign out/in"). The auth hook's email check becomes a
  user-id check. `pending`/`disabled` sign-ins get the same generic rejection the
  allowlist produces today ("Sign-in was rejected."), so the API does not reveal
  account state. The web UI shows a friendlier local message only where Cognito
  itself already confirmed the credentials and the code (confirmation) succeeded —
  i.e. after confirm-email, "your account is waiting for approval" is safe to say.

## 5. Terraform changes — `bensaws-infra/stacks/parlays`

One PR to `bensaws-infra` for §5.1–§5.2 (+ bootstrap IAM, §5.5), merged and applied
before the parlay-slate cutover PR. SES and the custom domain are separate follow-up
PRs (§5.3) because they need DNS records and a manual SES production-access step that
must not block the auth launch.

Keep the stack's existing conventions: `default_tags`, `prevent_destroy` on the pool,
state key `parlays/terraform.tfstate`, PR plan / merge-to-apply via
`.github/workflows/terraform.yml`. Note the README's bootstrap rule: IAM policy
changes in `bootstrap/` must be applied **locally first** or CI `apply parlays` will
fail on permissions while `plan parlays` stays green.

### 5.1 Cognito pool and client (`cognito.tf` edits)

```hcl
resource "aws_cognito_user_pool" "parlay" {
  name = "parlay-bencully"

  username_attributes      = ["email"]
  auto_verified_attributes = ["email"]

  # SCHEMA (additive only — attributes cannot be removed once created):
  schema {
    name                = "email"
    attribute_data_type = "String"
    mutable             = true
    required            = true
  }
  schema {
    name                = "name"            # display name, optional at signup
    attribute_data_type = "String"
    mutable             = true
    required            = false
  }
  schema {
    name                = "email_verified"
    attribute_data_type = "Boolean"
    mutable             = true
    required            = false
  }
  # No custom:app_user_id. The UUID ↔ sub mapping lives in DynamoDB (§6);
  # a Cognito custom attribute would be a second source of truth to sync.

  admin_create_user_config {
    # Phase 1–2: leave true. Flip to false in the cutover (§10, phase 3)
    # only when the server gate is live, so the pool never accepts a signup
    # the app would strand.
    allow_admin_create_user_only = true
  }

  password_policy {
    minimum_length                   = 12
    require_uppercase                = true   # was false
    require_lowercase                = true   # was false
    require_numbers                  = true   # was false
    require_symbols                  = false
    temporary_password_validity_days = 7
  }

  account_recovery_setting { /* unchanged: verified_email */ }

  verification_message_template {
    default_email_option = "CONFIRM_WITH_CODE"
    email_subject        = "Your Parlay Slate verification code"
    email_message        = "Your verification code is {##CODE##}."
  }

  deletion_protection = "ACTIVE"   # was INACTIVE live; prevent_destroy already set

  lifecycle { prevent_destroy = true }
}
```

Client edits (same file): add `ALLOW_USER_PASSWORD_AUTH` to `explicit_auth_flows`
(keep `ALLOW_REFRESH_TOKEN_AUTH`; `ALLOW_USER_SRP_AUTH` can stay, harmless, or be
dropped — dropping it is cleaner once nothing uses SRP; decide at apply time and note
that existing users' SRP sessions are all long expired). Set
`prevent_user_existence_errors = "ENABLED"` explicitly (it is the default for newer
clients but must not drift). Add scope `profile` only if the Account page wants
Cognito-side name sync via the hosted flow — the BFF uses self APIs with the access
token, which needs no extra scope; skip it. Callback/logout URLs unchanged. Token
validity stays at pool defaults (BFF discards tokens after issuing our session,
except the access/refresh pair kept in memory for self APIs, §7.3).

What does **not** change: pool id, domain prefix, client id/secret (already in
Secrets Manager as `parlay-slate/cognito`), callback URL. Zero user migration.

### 5.2 User database (`users.tf`, new file in `stacks/parlays`)

Resource inventory:

- `aws_dynamodb_table.parlay_users` — `parlay-slate-users`, on-demand, PITR,
  deletion protection, TTL on `ttl`, one GSI (`status-created-index`), SSE with the
  AWS-owned key (CMK is available later via `server_side_encryption.kms_key_arn`).
- IAM: extend the existing `parlay-runtime` instance policy in `compute.tf` with a
  DynamoDB statement scoped to this table and its index (actions in §6.4). No new
  role. Cognito self APIs (`SignUp`, `InitiateAuth`, …) are unauthenticated public
  APIs — the instance role needs **no** `cognito-idp:*` permissions for the BFF,
  which is a deliberate least-privilege win over the admin-API alternative.
- Outputs: `users_table_name`, `users_table_arn` (the stack already outputs
  `backup_bucket` etc. — follow suit).
- Variables: none needed; table name is a literal like the bucket name in
  `backup.tf` (which derives the account suffix — do the same with
  `data.aws_caller_identity` so a forked account does not collide).

Sketch (full item design in §6):

```hcl
resource "aws_dynamodb_table" "parlay_users" {
  name                        = "parlay-slate-users-${data.aws_caller_identity.current.account_id}"
  billing_mode                = "PAY_PER_REQUEST"
  hash_key                    = "PK"
  range_key                   = "SK"
  deletion_protection_enabled = true

  point_in_time_recovery { enabled = true }

  ttl {
    attribute_name = "ttl"
    enabled        = true
  }

  global_secondary_index {
    name            = "status-created-index"
    hash_key        = "GSI1PK"
    range_key       = "GSI1SK"
    projection_type = "ALL"
  }

  server_side_encryption { enabled = true }

  lifecycle { prevent_destroy = true }
}
```

On-demand is the right mode at this scale (a handful of users; provisioned RCU/WCU
would sit idle and need autoscaling policy for nothing). Cost is pennies (§12).

### 5.3 Phase 2 (separate PRs, do not block launch)

- **SES identity for `bencully.com`** (us-east-1): `aws_sesv2_email_identity` for the
  domain, DKIM CNAMEs + MAIL FROM (`bounce.bencully.com`) + SPF/DMARC records in the
  Route53 zone already used by this stack (`Z06307781H5LTR0F8MJ9S` in `compute.tf`),
  then `email_configuration { email_sending_account = "SES", source_arn = <identity>,
  from_email_address = "Parlay Slate <no-reply@bencully.com>" }` on the pool.
  Manual gate: request SES **production access** (out of the sandbox) — until then
  Cognito can only send to verified addresses, which is exactly wrong for public
  registration. Cognito's default sender allows 50 messages/day, fine for phase 1,
  and its from-address reputation is AWS's problem, not ours. Also confirm the
  existing zone's SPF/DMARC state before adding records (not read for this plan).
- **Custom auth domain** `auth.parlay.bencully.com`: ACM certificate in us-east-1
  (DNS-validated in the same zone), `aws_cognito_user_pool_domain` with
  `certificate_arn`, Route53 alias to the CloudFront distribution Cognito returns.
  Only affects the Hosted UI fallback and `/logout` redirects; the custom pages do
  not need it. Worth doing with SES in one "branding" PR.

### 5.4 The container-credentials problem (must decide at apply time)

The app container cannot use the instance role today (IMDS hop limit 1, bridge
network). DynamoDB access from Fastify needs credentials in the container. Options:

1. **Raise `http_put_response_hop_limit` to 2** on the instance (`metadata_options`
   in `compute.tf`), put a table-scoped DynamoDB policy on the instance role, and let
   the AWS SDK for JS v3 use the default credential chain (IMDS) in the container.
   Blast radius: a container compromise gains fresh credentials for the instance
   role's existing permissions (read two Secrets Manager secrets — which the
   container already holds in its env file — ECR pull, SSM core, S3 backup prefixes)
   plus the new DynamoDB table. The backup.tf comment flags hop-limit-1 as
   deliberate container isolation, so this is a conscious weakening, mitigated by
   scoping the DynamoDB statement to one table ARN and by everything else already in
   the role being read-mostly. Requires an instance metadata-options change; Terraform
   can apply it without replacing the instance.
2. **Host-side credential broker**: a small host process
   that mints short-lived STS credentials scoped to DynamoDB and injects them via
   the env file at deploy. Credentials would expire mid-life (≤12 h session tokens,
   redeploy refreshes), which breaks long-running processes unless the app refreshes
   through the broker. More moving parts than the problem deserves at this scale.
3. **Avoid AWS from the container**: SQLite user store on `/data` (§11 D3). Zero
   credential change; the DynamoDB design in §6 ports to SQL almost mechanically.

Recommendation: option 1 for v1, with the scoped policy and an explicit note in
`compute.tf` that hop limit 2 exists for the user table. If that tradeoff is a
non-starter, D3 flips to SQLite and §5.2/§6 collapse to one `users.sqlite` file added
to the existing backup script — the rest of the plan is unchanged.

### 5.5 CI roles (`bensaws-infra/bootstrap/main.tf`)

The plan/apply GitHub roles (`bensaws-infra-parlay-*` policies) need DynamoDB (and,
in phase 2, SES/ACM) permissions or `terraform plan` on the PR will fail at refresh
and `apply` will fail at create — the exact failure mode README line 40 warns about
for backups. Add, following the existing statement style:

- `parlay_read`: `dynamodb:DescribeTable`, `dynamodb:ListTables`,
  `dynamodb:DescribeContinuousBackups`, `dynamodb:DescribeTimeToLive`,
  `dynamodb:ListTagsOfResource` on `*` (read APIs that do not support resource ARNs
  cleanly; same pattern as the existing `cognito-idp:Describe*`).
- `parlay_write`: `dynamodb:*` scoped to
  `arn:aws:dynamodb:us-east-1:147630197635:table/parlay-slate-users-*` and
  `…:table/parlay-slate-users-*/index/*`.
- Phase 2 adds `sesv2:*`/`acm:*` scoped statements when those resources land; do not
  pre-grant them now.

Apply bootstrap locally first (`cd bootstrap && terraform apply` with
`AWS_PROFILE=bensaws`), verify the five-ish additions, then merge the stack PR.

### 5.6 Host wiring (`compute.tf` + `user-data.sh.tpl`)

- `metadata_options.http_put_response_hop_limit = 2` (per §5.4 option 1).
- Instance policy gains the DynamoDB statement (§5.2).
- `parlay-env` values gain `PARLAY_USERS_TABLE` and
  `PARLAY_REGISTRATION_MODE=approval`. `PARLAY_ACCOUNT_EMAIL` stays during the
  transition (§8) and is removed from user data in phase 4 once the server no longer
  needs it.
- Nothing else on the host changes. The deploy script, Caddyfile, backup timer, and
  instance type are untouched. (If D3 flips to SQLite, this bullet and hop-limit go
  away and `parlay-backup.sh.tpl` gains the users file instead — one-line template
  change in `backup-host.tf`'s inputs.)

## 6. Database design

### 6.1 Logical tables

Four logical tables, one physical DynamoDB table (single-table design). If D3 flips
to SQLite/Postgres, these map 1:1 to SQL tables with the UUID as primary key.

**`users`** — one row per person. The table Ben asked for.

| Column | Type | Notes |
| --- | --- | --- |
| `user_id` | UUID (v4, `crypto.randomUUID()`) | Primary key. Generated by the server at provisioning. This is the id every other table and every API contract uses. |
| `cognito_sub` | string, UNIQUE | Cognito `sub` from the id token / SignUp response. Immutable per pool user. |
| `email` | string | As registered, trimmed. Display only. |
| `email_normalized` | string, UNIQUE | Lower-cased email. Lookup key; Cognito username is case-insensitive but we normalize everywhere. |
| `display_name` | string? | Optional; from the `name` attribute. Editable on the Account page. |
| `role` | `admin` \| `user` | App-level role. Default `user`. Source of truth is this row, not Cognito groups (§11, considered). |
| `status` | `pending` \| `active` \| `disabled` | `pending` = registered, not yet approved (approval mode). `disabled` = operator-revoked. Only `active` gets a session. |
| `registration_source` | `self_signup` \| `admin_created` \| `backfill` \| `legacy_allowlist` | Provenance for audit. |
| `created_at`, `updated_at` | ISO 8601 UTC | |
| `last_login_at` | ISO 8601 UTC? | Updated best-effort at login (a failed update never blocks sign-in). |
| `terms_accepted_at` | ISO 8601 UTC? | Set at signup if/when a terms checkbox ships. Include the column now, null in v1 — cheaper than a later migration debate. |
| `deleted_at` | ISO 8601 UTC? | Soft-delete tombstone. Hard deletion is the admin CLI (§7.5) and removes the row plus Cognito user together. |
| `schema_version` | number | `1` in v1. The review DB's `schema_migrations` pattern is the precedent if this ever needs migrations. |

**`user_sessions`** — phase 2, designed now, built later (§7.3). One row per
server session if/when sessions move out of the in-memory map so deploys stop logging
everyone out: `session_id` (random 32-byte hex, the cookie value's id — store only its
SHA-256 hash), `user_id`, `csrf_token_hash`? (today's comparison is timing-safe
against the in-memory value; hashed-at-rest is fine since the token is high-entropy),
`created_at`, `expires_at` + Dynamo TTL. Deliberately **no Cognito tokens in this
table** (§7.3 explains why in-memory tokens are the v1 boundary).

**`user_audit_events`** — append-only: `event_id` (UUID), `user_id` (nullable for
pre-account events like failed logins by email), `email_normalized` (nullable),
`type` (`register`, `confirm`, `resend_code`, `login_success`, `login_failure`,
`logout`, `forgot_requested`, `password_reset`, `password_changed`, `profile_updated`,
`admin_activate`, `admin_disable`, `admin_create`), `at`, `ip_hash` (SHA-256 of the
client IP with a server-side pepper from env — useful for stuffing investigations
without storing raw IPs), `detail` (small JSON, no secrets/passwords/codes ever).
TTL 400 days. Written best-effort: an audit write failure logs and continues; auth
must not fail because the audit row did.

**`user_preferences`** — deliberately **not** a v1 table. Display preferences already
live in the browser (`localStorage`, per `docs/web-app.md`). If server-side prefs are
ever needed they are a `PREFS#<user_id>` item in the same table; designing a table
now for a feature nobody asked for is how schemas rot. Listed here so the decision is
explicit.

### 6.2 The UUID question

`user_id` is our own UUIDv4, generated at provisioning, stored back nowhere in
Cognito. The Cognito `sub` is also UUID-shaped and stable, so "use the sub as the
primary key" was considered and rejected because: (a) the app's foreign keys, URLs, audit rows, and
future per-user data ownership should not embed an IdP-internal identifier — swapping
or re-creating the pool would orphan every row; (b) the requirement was an app UUID on
the user record; (c) the cost is three index items written in one transaction (§6.3),
which is cheap and testable. The `cognito_sub` UNIQUE constraint is enforced by the
`SUB#` index item's conditional put inside the same `TransactWriteItems`, so duplicate
provisioning races resolve to the existing row (read the `SUB#` item, return it). The
admin CLI and backfill script use the same code path (`server/users/provision.ts`),
never a second implementation. If we later add a second IdP or social login, the
`SUB#` key gains a provider prefix (`SUB#cognito#…`, `SUB#google#…`) and nothing else
changes.

### 6.3 Physical DynamoDB layout (one table, `parlay-slate-users-<account>`)

Keys: `PK` (hash), `SK` (range), both strings. GSI `status-created-index`:
`GSI1PK = STATUS#<status>`, `GSI1SK = <created_at>#<user_id>`, projection ALL
(admin list-by-status; also serves "newest users" with `begins_with STATUS#`).

| Item | PK | SK | Contents |
| --- | --- | --- | --- |
| Profile (the `users` row) | `USER#<uuid>` | `PROFILE` | All §6.1 columns; `GSI1PK/GSI1SK`; no `ttl` |
| Email index | `EMAIL#<email_normalized>` | `USER#<uuid>` | `user_id` only (pointer) |
| Sub index | `SUB#<cognito_sub>` | `USER#<uuid>` | `user_id` only (pointer) |
| Audit event | `USER#<uuid>` (or `EMAIL#<normalized>` pre-account) | `AUDIT#<at>#<event_uuid>` | §6.1 audit columns; `ttl = at + 400d` |

Example profile item:

```json
{
  "PK": "USER#9c2f…-…-…-…-…………", "SK": "PROFILE",
  "entityType": "user", "schema_version": 1,
  "user_id": "9c2f…", "cognito_sub": "11111111-2222-3333-4444-555555555555",
  "email": "person@example.com", "email_normalized": "person@example.com",
  "display_name": "Person",
  "role": "user", "status": "pending",
  "registration_source": "self_signup",
  "created_at": "2026-12-15T14:03:11Z", "updated_at": "2026-12-15T14:03:11Z",
  "last_login_at": null,
  "GSI1PK": "STATUS#pending", "GSI1SK": "2026-12-15T14:03:11Z#9c2f…"
}
```

Provisioning transaction (all conditions must hold or the whole thing aborts and we
re-read):

1. `Put` profile with `attribute_not_exists(PK)` **and** `attribute_not_exists(SK)`.
2. `Put` email-index with `attribute_not_exists(PK)`.
3. `Put` sub-index with `attribute_not_exists(PK)`.

On `TransactionCanceledException`, read `SUB#` → existing profile → return it
(idempotent). Email collision with a *different* sub (Cognito allows email change, we
don't expose it in v1) aborts provisioning and logs — that state should be impossible
while email change is unsupported, and loud is correct.

Status/role changes are single-item `UpdateItem`s that also rewrite `GSI1PK` when
status changes (keep both GSI attrs in the same update expression; test this — a
stale GSI is the classic single-table bug).

### 6.4 Access patterns the code needs (and the IAM they imply)

| Access pattern | Call | Used by |
| --- | --- | --- |
| Get profile by `sub` (login, callback) | `GetItem` on `SUB#`, then `GetItem` profile | server auth |
| Get profile by email (register duplicate check, audit) | `GetItem` on `EMAIL#`, then profile | BFF register/forgot |
| Provision new user | `TransactWriteItems` (3 puts) | provisioning |
| Update status/role/display_name/last_login | `UpdateItem` profile | login, Account page, admin CLI |
| List pending / recent users | `Query` GSI `status-created-index` (scan-free) | admin CLI |
| Audit append | `PutItem` audit item | BFF endpoints |
| (Phase 2) session CRUD | `GetItem`/`PutItem`/`DeleteItem` on `SESSION#` | auth hook |

Instance-role DynamoDB actions: `GetItem`, `PutItem`, `UpdateItem`, `DeleteItem`
(phase 2/admin-in-server only; the admin CLI runs from the operator's laptop with the
`bensaws` profile, not the instance role — but the server needs `DeleteItem` only if a
future in-app admin action lands; grant it scoped anyway or omit until needed —
recommend omit in v1, add when the first call site exists), `Query`,
`TransactGetItems`, `TransactWriteItems`. Resource: table ARN and
`…/index/status-created-index`. No `Scan` (the GSI exists precisely to avoid it), no
`Describe*`/`ListTables` for the runtime role (Terraform's CI roles have those, §5.5).

Backups: PITR (35-day restore window) plus the existing account habit — export on
demand to `parlay-slate-backups-147630197635` before destructive admin operations
(`aws dynamodb export-table-to-point-in-time`). A scheduled export is phase 4 if the
user count ever justifies it; PITR + `prevent_destroy`/deletion-protection covers v1.

## 7. parlay-slate changes

Branch/PR shape: one PR for server (§7.1–7.4) and one for web (§7.6), or a single PR
if preferred — the web pages are useless without the endpoints and vice versa, and
the repo's convention is small PRs (`account-emails`, `security/hardening` went
separately). Recommend two PRs: server first (tests green against fakes), then web.

### 7.1 New server modules

- `server/users/store.ts` — the `UserStore` interface (methods = §6.4 access
  patterns), a DynamoDB implementation (`DynamoUserStore`, using
  `@aws-sdk/client-dynamodb` + `@aws-sdk/lib-dynamodb` DocumentClient), and an
  in-memory implementation implementing the same conditional/transact semantics for
  tests and for local no-Cognito mode (where the store is simply unused).
- `server/users/provision.ts` — `provisionUser(store, { sub, email, displayName,
  source, initialStatus, initialRole })`: the §6.3 transaction + conflict re-read.
  Single implementation shared by BFF register, hosted-flow callback, first-login
  safety net, backfill script, and admin CLI.
- `server/cognito-client.ts` — thin wrapper over
  `@aws-sdk/client-cognito-identity-provider` (`SignUpCommand`, `ConfirmSignUpCommand`,
  `ResendConfirmationCodeCommand`, `InitiateAuthCommand`, `RespondToAuthChallengeCommand`,
  `ForgotPasswordCommand`, `ConfirmForgotPasswordCommand`, `ChangePasswordCommand`,
  `UpdateUserAttributesCommand`, `GetUserCommand`, `GlobalSignOutCommand`) with
  `SecretHash` computed via HMAC-SHA256 (`base64(HMAC(secret, clientId + username))`,
  `node:crypto` — three lines, and the reason the signing helper gets its own unit
  test). Behind an interface `CognitoAuthClient` with a fake for tests, mirroring the
  existing `verifyIdToken` injection precedent in `createApp` options. Every method
  maps Cognito's typed exceptions to a small internal result union; raw AWS errors
  (with request ids) go to server logs via the existing scrub path, never to clients.
- `server/users/types.ts` (or fold into `store.ts`) — `AppUser`, `UserStatus`,
  `UserRole` types matching §6.1. Keep browser-safe copies in
  `shared/auth-contracts.ts` (§7.4), following the `analytics-contracts.ts` /
  `review-contracts.ts` precedent.

Dependencies: `@aws-sdk/client-cognito-identity-provider`,
`@aws-sdk/client-dynamodb`, `@aws-sdk/lib-dynamodb` (pinned exact-ish per repo habit,
e.g. `jev-recipes: 0.9.17` style; check `allowScripts` — AWS SDK v3 is pure JS, no
install scripts, so no `allowScripts` change). Run `npm audit --omit=dev` as the
check workflow does. No Amplify, no `aws-sdk` v2.

### 7.2 `server/auth.ts` changes

- `AuthSession` gains `userId: string` and `role: 'admin' | 'user'` (required when
  Cognito is on; anonymous local sessions keep the current shape via a union or
  optional fields — prefer making the session type discriminated rather than piling
  optionals). Access/refresh tokens: see §7.3.
- `issue(reply, user)` takes the profile instead of an email string.
- `/auth/callback`: after id-token verification, extract `sub`; provision-if-missing
  (source `legacy_allowlist` + `active`/`admin` when the email matches the
  transitional allowlist, else `pending` — and `pending` is rejected for session
  purposes, same generic 401 as today); load profile; require `status = active`;
  then the existing issue + redirect `/`. Best-effort `last_login_at` update.
- `registerAuth` gains the BFF routes (§7.3) and an injected `users` store +
  `cognitoClient`. `OPEN_PATHS` gains the pre-auth API paths (they do their own
  Origin + rate-limit checks instead of the session hook).
- The `onRequest` hook: unauthenticated page requests redirect to
  `/login?next=<validated-path>` instead of `/auth/login` (validate `next`:
  same-origin absolute path only, no `//`, no backslash tricks — the
  `contained()`-style paranoia this codebase already applies to file paths applies
  here too). `/api/` keeps returning the existing `401 UNAUTHORIZED` JSON contract.
- `POST /auth/logout`: unchanged checks (Origin, JSON content type, CSRF timing-safe
  compare); additionally best-effort `GlobalSignOut` when a refresh/access token is
  held (§7.3), then the existing `{ location }` Cognito logout redirect so Hosted UI
  cookies also clear.

### 7.3 BFF endpoints (`server/auth.ts` or new `server/auth-routes.ts`)

All JSON, same origin, `Cache-Control: no-store` (the existing hook already sets it
for `/api/`; extend to `/auth/api/`). Pre-login endpoints have no session, so CSRF
token checks do not apply; instead each requires a same-site `Origin` from the
existing `origins()` set (the logout handler's pattern) plus per-IP/per-email rate
limits (§9). Signed-in endpoints (`PATCH /auth/api/me`, password change) ride the
normal session + CSRF middleware in `app.ts`. Body limit stays 16 KB.

| Endpoint | Auth | Input | Cognito call | On success |
| --- | --- | --- | --- | --- |
| `POST /auth/api/register` | pre-auth, Origin, rate-limited | `{ email, password, displayName? }` | `SignUp` (attrs: email, name) | provision `pending` (approval) / `active` (open mode); generic `202`-style `{ ok: true }` regardless of account existence |
| `POST /auth/api/confirm` | pre-auth | `{ email, code }` | `ConfirmSignUp` | provision-if-missing as `active` only in open mode; in approval mode the row stays `pending` (created at register). `{ ok: true }` |
| `POST /auth/api/resend-code` | pre-auth | `{ email }` | `ResendConfirmationCode` | generic `{ ok: true }` always |
| `POST /auth/api/login` | pre-auth | `{ email, password }` or `{ email, newPassword }` for the challenge step | `InitiateAuth` (`USER_PASSWORD_AUTH`), then `RespondToAuthChallenge` if `NEW_PASSWORD_REQUIRED` | verify id token (nonce-less variant, §7.4), provision-if-missing, require `active`, issue session, return `{ location: next }` + set cookies via headers (JSON body mirrors logout's shape) |
| `POST /auth/api/forgot` | pre-auth | `{ email }` | `ForgotPassword` | generic `{ ok: true }` always (with `prevent_user_existence_errors=ENABLED`, Cognito itself returns success-shaped responses) |
| `POST /auth/api/reset` | pre-auth | `{ email, code, password }` | `ConfirmForgotPassword` | `{ ok: true }`; UI sends the user to `/login` (no auto-login — fresh password, fresh session, cleaner threat story) |
| `GET /auth/api/me` | session | — | — (`GetUser` refresh if access token expired, see below) | `AuthMeDto` (§7.4) |
| `PATCH /auth/api/me` | session + CSRF | `{ displayName }` | `UpdateUserAttributes` (name) | updated profile; `updated_at` bump |
| `POST /auth/api/change-password` | session + CSRF | `{ currentPassword, newPassword }` | `ChangePassword` (needs a valid access token) | `{ ok: true }` |

Token handling for self APIs: the login response's access + refresh tokens are kept
**only in the in-memory session record** (never in the cookie, never in DynamoDB in
v1), used for `ChangePassword`/`UpdateUserAttributes`/`GlobalSignOut`, and refreshed
via `InitiateAuth` with `REFRESH_TOKEN_AUTH` when a self-API call returns
`NotAuthorizedException`. Access tokens live 1 hour; the 8-hour session outlives them,
so the refresh path is required, not optional. If a refresh fails, the self-API
returns a re-login error; the app session itself does not depend on Cognito tokens
after issuance (same as today). Phase-2 DB sessions (§6.1) must not persist these
tokens in plaintext — that phase needs its own design (KMS-encrypted attributes via
the SDK's encryption client, or drop self APIs to admin APIs with a scoped IAM role);
flagged, not solved, here.

Error mapping (client-visible messages are generic; details server-side only):

| Cognito exception | UI message (register/login/forgot surfaces) |
| --- | --- |
| `UserNotFoundException`, `NotAuthorizedException` (bad password), `PasswordResetRequiredException` | "Email or password is incorrect." (login); register/forgot stay generic-ok |
| `UsernameExistsException` | register: still generic-ok (do not confirm the account exists); the "check your email for a code" copy covers both cases |
| `CodeMismatchException` | "That code didn't match. Try again." (safe: code entry implies the mailbox) |
| `ExpiredCodeException` | "That code has expired. Request a new one." |
| `InvalidPasswordException` | Cognito's policy message is safe to surface (it describes the policy, not the account) — map from the exception message, scrubbed |
| `LimitExceededException` / throttling | "Too many tries. Wait a moment and try again." (`retryable: true` in the standard error shape) |
| `NEW_PASSWORD_REQUIRED` challenge | login endpoint returns `{ challenge: 'new_password_required' }`; UI swaps the password field to "choose a new password" and resubmits |
| Anything else / MFA challenge | generic 500-shaped auth error; logged with request id |

Audit: every endpoint writes its §6.1 audit event(s) best-effort. Login success also
updates `last_login_at`.

### 7.4 `server/exposure.ts`, `server/id-token.ts`, `server/app.ts`, `server/index.ts`

- `exposure.ts`: staged change. Phase 1–3 keep requiring `PARLAY_ACCOUNT_EMAIL`
  (transitional allowlist auto-activates legacy users) — do **not** loosen the
  fail-closed boot in the same PR that adds the store. Phase 4 removes the
  requirement (public boot then requires `COGNITO_*` + `PARLAY_USERS_TABLE` +
  `PARLAY_REGISTRATION_MODE`), and `parseAccountEmails`/`accountEmails` plumbing is
  deleted rather than left as dead config. New env parsing here:
  `PARLAY_USERS_TABLE` (required when Cognito is on), `PARLAY_REGISTRATION_MODE`
  (`closed` \| `approval` \| `open`, default `approval`; validate the enum at boot —
  a typo must fail closed to `closed`, not open).
- `id-token.ts`: return `{ email, sub }`; add an `expected.nonce` optional path —
  when the caller passes no nonce (BFF login), skip the nonce check but keep every
  other check identical (signature, iss shape, aud, exp with the existing 60 s
  skew, `token_use=id`). Also return `email_verified` and let the BFF login path
  require it `true` (code-flow path keeps today's behavior to avoid breaking the
  fallback before it is proven — or just require it in both; existing users are
  verified, so requiring it everywhere is safe and simpler. Recommend everywhere.)
- `app.ts`: construct the `UserStore` + `CognitoAuthClient` when Cognito is
  configured (fail boot on a public host if `DescribeTable`… — the DocumentClient
  has no cheap describe; do a startup `GetItem` against a sentinel key or
  `DescribeTable` via the low-level client, catch → refuse to listen with the
  missing-names message style). Pass them into `registerAuth`. Keep anonymous
  loopback sessions exactly as-is when Cognito is off. Worker processes: the forked
  slate worker already receives a scrubbed env (`PARLAY_REVIEW_DB=0` precedent in
  `jobs.ts`); ensure `PARLAY_USERS_TABLE`-adjacent AWS env never reaches the worker
  (it does not need it) and that the worker still gets `PARLAY_REVIEW_DB=0`.
- `index.ts`: thread the new env values through `Exposure` result; update the
  `AppOptions` surface (`users` store injectable for tests next to `verifyIdToken`).

### 7.5 Scripts (operator-run, use the laptop's `bensaws` profile — never printed)

- `scripts/auth-admin.ts` (`npm run auth -- …`): `list [--status pending|active|…]`,
  `activate <email>`, `disable <email>`, `promote/demote <email>`, `show <email>`.
  Uses the same `UserStore`/`provision.ts` with the SDK's default chain
  (`AWS_PROFILE=bensaws`). This is the approval tool for phase 3 and the incident
  tool forever after. No mutations over HTTP in v1 — an admin web page is phase 4
  only if user count ever justifies it.
- `scripts/auth-backfill.ts` (`npm run auth-backfill`): `ListUsers` on the pool →
  provision each confirmed user (`registration_source: backfill`,
  `status: active`, `role: admin` for emails in the transitional allowlist, else
  `user` — decision D2), print counts only (no emails in logs beyond operator's own
  terminal… the script's stdout is the operator's screen; still prefer counts +
  user_ids). Idempotent; safe to re-run. Running it is part of cutover verification
  (§10), not a prerequisite — first-login provisioning covers the same users lazily.

CLI/TUI (`npm start`) are untouched: they never had auth and still don't.

### 7.6 Contracts and web UI

`shared/auth-contracts.ts` (new, TypeBox schemas in the house style):

```ts
AuthMeDto        { userId, email, displayName: string|null, role, status }
RegisterRequest  { email, password, displayName? }
ConfirmRequest   { email, code }
LoginRequest     { email, password } | { email, newPassword }  (challenge step)
ForgotRequest    { email }
ResetRequest     { email, code, password }
MeUpdateRequest  { displayName }
ChangePasswordRequest { currentPassword, newPassword }
AuthOkDto        { ok: true }  /  LoginChallengeDto { challenge: 'new_password_required' }
```

`shared/contracts.ts`: add `user: AuthMeDto | null` and `authRequired: boolean` to
`CapabilitiesSchema` (additive; old clients ignore). Keep `accountEmail` during the
transition, delete it in phase 4 with the allowlist.

`web/src/features/auth/` (new): `LoginPage`, `RegisterPage`, `ConfirmEmailPage`,
`ForgotPasswordPage`, `ResetPasswordPage`, `AccountPage`, each with
`*.module.css` following `features/settings` and `features/runs` form patterns, and
components from `web/src/components/` (`Button`, inputs per existing patterns).
Pages render **outside** `AppShell` (no sidebar, no bootstrap query — bootstrap 401s
when signed out). Routing in `App.tsx`:

```tsx
<Route path="/login" element={<LoginPage />} />
<Route path="/register" element={<RegisterPage />} />
<Route path="/confirm-email" element={<ConfirmEmailPage />} />
<Route path="/forgot-password" element={<ForgotPasswordPage />} />
<Route path="/reset-password" element={<ResetPasswordPage />} />
<Route path="/account" element={<AccountPage />} />   // inside AppShell
```

Guard behavior: `AppShell`'s `useBootstrap` on `401` (only when the server says
auth is required — bootstrap is unreachable signed-out, so the guard is: page request
was redirected by the server to `/login?next=…` in the first place; §7.2) — i.e. the
server-side redirect is the guard for page loads, and the existing `401` JSON
handling covers in-app expiry. If bootstrap gains an unauthenticated variant later
(`authRequired: true, user: null` with `200`), the shell can render a sign-in prompt
instead of bouncing; not needed in v1.

UI requirements, non-negotiable bits:

- `autocomplete` attributes (`current-password` / `new-password` / `email` /
  `one-time-code` for codes), `type="password"`, no password in URL/query/storage,
  forms clear password fields on submit.
- `next` param honored only if it passes the same validation as §7.2 (client checks
  before navigate; server already validated at redirect time).
- Register page: email, password (+ policy hint text matching the TF policy),
  optional display name, submit → confirm-email page (email carried in router state,
  not the URL). Confirm page: code input + resend button + countdown copy ("codes
  expire; Cognito throttles resends").
- Approval copy after confirm (approval mode): "Email confirmed. Your account is
  waiting for approval — you'll be able to sign in once it's activated." Login with a
  `pending` account shows the generic incorrect-credentials message from the API, but
  the confirm page may say approval-pending because the mailbox owner just proved
  control. Keep the two consistent and do not leak status to unauthenticated callers
  beyond that.
- Account page (inside shell): email (read-only), display name edit, change password,
  role badge if admin, Sign out (existing `signOut()`), and a note that account
  deletion is by contacting the operator (v1).
- `web/src/app/api.ts`: `register()`, `confirmEmail()`, `login()`, `forgotPassword()`,
  `resetPassword()` — plain `fetch` with `credentials: 'same-origin'`, **no**
  `X-CSRF-Token` header pre-login (there is no session yet); `me()`,
  `updateMe()`, `changePassword()` use the existing CSRF machinery. `AppShell`
  account block: show `displayName ?? email` + email sub-line when both exist, keep
  the Sign out button/test ids.
- Local mode (Cognito off): `/login` etc. render a "sign-in is not configured on this
  server" notice and the shell behaves exactly as today. E2E (`test:e2e`, loopback
  fake engine, no Cognito) must not regress — the guard keys off server redirects
  that only happen when Cognito is on.

### 7.7 Tests

- `test/api/auth.test.ts` (new): fake `CognitoAuthClient` + in-memory `UserStore` +
  injected `verifyIdToken` (existing seam). Cases: register→confirm→pending→login
  rejected (generic); activate→login→session+bootstrap user; legacy-allowlist email
  auto-active on first login; disabled user rejected; wrong password generic;
  `NEW_PASSWORD_REQUIRED` challenge completion; forgot/reset generic-ok; rate-limit
  trip; Origin rejection; callback-path provisioning parity with BFF login.
- `test/api/users-store.test.ts` (new): transaction conditions, conflict re-read
  returning the existing row, GSI status rewrite on status change, email/sub index
  lookups. Against the in-memory store; the Dynamo impl gets a `-tags`-gated live
  test only if trivial (repo tests are offline by rule — `npm test` does no network;
  keep the live check a manual cutover step, §10).
- `test/api/id-token.test.ts`: `sub` returned, nonce-less verification path accepts
  a valid token and still rejects bad aud/exp/use.
- `test/api/public-host.test.ts` / `exposure.test.ts`: new env requirements fail
  closed; bad `PARLAY_REGISTRATION_MODE` fails closed; phase-4 allowlist removal
  covered when it lands.
- `web` tests (`test:web`): each auth page with mocked `fetch` (house pattern,
  cf. `NewRunForm.test.tsx`): submit shapes, generic-error rendering, challenge
  swap, `next` validation, Account page. `AppShell.test.tsx`: display name/email
  rendering, local-mode unchanged.
- `test:e2e`: unchanged expectations on loopback; optionally one spec that boots
  the fake-auth test server… defer — the API tests cover the flows, Playwright here
  is for layout. Rendering check at phone width per the mobile plan's habits.
- Gates are not touched: no `shared/risk.ts` change, no 0.60/0.80 movement
  (on `origin/main` these are still literals — the `dynamic-gates` branch owns that
  refactor; this plan must rebase cleanly onto it, touching neither).

## 8. Migration of the two existing users

1. Ship server + web with `PARLAY_REGISTRATION_MODE=approval` and the transitional
   `PARLAY_ACCOUNT_EMAIL` still set (both addresses from `compute.tf` user data —
   already in the repo, not repeated here). Pool still `allow_admin_create_user_only
   = true` until cutover (§10 phase 3).
2. On their next sign-in (either flow), provisioning creates rows with
   `registration_source: legacy_allowlist`, `status: active`, `role: admin`
   (both, pending D2 — the second account has been a full operator for the life of
   this pool; demoting it is a behavior change to decide explicitly, not by
   accident). Sessions continue uninterrupted except for the one deploy restart.
3. Run `npm run auth-backfill` from the laptop against prod (read-verify): expect
   2 rows, both active/admin; cross-check `ListUsers` count = Dynamo profile count.
4. Phase 4 (separate PR, after ≥1 stable week): remove `PARLAY_ACCOUNT_EMAIL` from
   `exposure.ts`/`app.ts`/`index.ts`, `.env.example`, and `compute.tf` user data;
   `assertExposure` then requires `COGNITO_*` + `PARLAY_USERS_TABLE` +
   `PARLAY_REGISTRATION_MODE` on a public host. Update `docs/web-app.md`'s auth
   paragraph in the same PRs (it currently documents the allowlist and 8-hour
   session).

## 9. Security considerations

Inherited, unchanged: fail-closed boot, confidential client, PKCE + nonce +
JWKS-verify on the code flow, `__Host-` httpOnly session cookie, timing-safe CSRF,
Origin checks on mutations, `logger: false`, scrubbed errors, gitleaks. This plan
must not regress any of them; `SECURITY-PLAN.md` remains the baseline document.

New surface and mitigations:

- **Pre-auth endpoints are internet-facing by design.** Mitigations: same-site
  `Origin` requirement (existing `origins()` set), JSON-only bodies under the 16 KB
  limit, `Cache-Control: no-store`, content-type enforcement, and rate limits keyed
  on client IP + normalized email (login: 10 failures/15 min/IP and 5/email;
  register: 5/hour/IP; resend/forgot: 5/hour/IP+email). The existing `noteHit`
  buckets in `app.ts` are per-session; add IP/email buckets with the same bounded-map
  discipline (cap entries, prune expired — an unbounded IP map is its own DoS).
  Cognito's service-side throttling and temporary lockout after repeated failures
  are the second layer; ours exists so generic-error timing does not leak which
  layer answered.
- **Enumeration.** `prevent_user_existence_errors=ENABLED`, generic-ok register/
  forgot/resend responses, generic login failure message, and audit rows keyed by
  email (the audit log is server-side only, so it may record what the UI must not
  say). Timing: keep response shapes constant; do not chase perfect timing parity.
- **Pending-account abuse.** In approval mode a pending account gets no session, so
  the shared TypeSafe/Autojev budget, the single `slate.lock`, and all saved data
  stay behind the approval gate. If D1 flips to open registration, this protection
  disappears and per-user budgets/quotas become phase-1 work instead of phase 4 —
  say so in the PR that flips it.
- **Password handling.** Passwords exist only in the register/login/reset request
  bodies, in memory, for the TLS hop to Cognito. Never logged (no body logging
  anywhere; add `password`, `currentPassword`, `newPassword`, `code` to the scrub
  list in `scripts/scrub.ts` as defense in depth), never in audit `detail`, never
  in error messages. `autocomplete` attributes set; forms clear fields on submit.
- **Session tokens.** Access/refresh tokens live only in the server's memory
  session record (§7.3). The 8-hour session outliving the 1-hour access token is
  handled by the refresh grant, not by extending token validity. `GlobalSignOut`
  on logout is best-effort.
- **SES deliverability (phase 2).** A compromised or spoofable sender domain turns
  reset codes into an account-takeover vector, so the phase-2 PR ships DKIM + SPF +
  MAIL FROM together and verifies with a real mailbox test before flipping
  `email_sending_account`. Until then, Cognito's default sender is the safer choice
  despite its 50/day cap — sufficient until user count says otherwise.
- **Instance role.** §5.4 option 1 widens container reach to IMDS. The mitigation
  is scoping (one DynamoDB table ARN; existing secret reads unchanged) plus the
  fact that the container already carries the same secrets in env. Document the
  tradeoff in `compute.tf` next to the hop-limit line so a future reader does not
  "fix" it back to 1 and break auth in prod.
- **Admin CLI.** Runs from the operator's laptop under `bensaws`; every mutation
  writes an audit event with `type: admin_*`. There is no HTTP admin surface to
  attack in v1.

## 10. Rollout

| Phase | Repo | Change | Gate to proceed |
| --- | --- | --- | --- |
| 0 | bensaws-infra | Bootstrap IAM (DynamoDB statements) applied **locally**; then `stacks/parlays` PR: users table (§5.2), Cognito schema/policy/`prevent_user_existence_errors` (§5.1, signup still admin-only), instance DynamoDB policy + hop limit 2 + env vars (§5.6) | `terraform plan` clean on PR; merge applies; read-back checks below |
| 1 | parlay-slate | Server: store + provisioning + Cognito client + BFF endpoints + session/profile wiring (§7.1–7.5), transitional allowlist retained, `registration_mode=approval` in host env but pool still admin-only so no public signup exists yet | `npm run typecheck`, `npm test`, `npm run test:api` green; deploy image publishes |
| 2 | parlay-slate | Web: auth pages, routes, guard, Account page, AppShell user block (§7.6) + `test:web` | typecheck + `test:web` + `test:e2e` green; visual check on saved run (no paid run to test auth) |
| 3 | bensaws-infra + parlay-slate env | **Cutover**: flip `allow_admin_create_user_only = false`; confirm host env `PARLAY_REGISTRATION_MODE=approval`; run backfill; smoke matrix (§13) | Existing two users sign in; a fresh test registration lands `pending`; admin CLI activation works |
| 4 | both | Remove allowlist env (both repos); SES identity + production access (manual step) + pool `email_configuration` flip; optional custom auth domain; DB-backed sessions; per-user data/budget design | ≥1 stable week at phase 3; SES mailbox test passes before sender flip |

Deploy mechanics are existing ones: parlay-slate merges publish the ECR image and
`parlay-deploy` restarts the container; bensaws-infra merges apply Terraform only
for merged PRs whose plan passed. Note `compute.tf`'s `ignore_changes =
[ami, user_data]` on the instance: the hop-limit change is a `metadata_options`
update (applies without replacement), but the new user-data env vars only reach the
host via the SSM deploy association re-running `parlay-env` — verify
`aws ssm get-association-execution` / just read `/etc/parlay/env` key names (not
values) over SSM session after phase 0, or trigger `parlay-deploy` manually. This
is the one step in the plan most likely to confuse; call it out in the PR
description.

Rollback at any phase: (1) set `PARLAY_REGISTRATION_MODE=closed` and flip
`allow_admin_create_user_only` back to `true` (Terraform), (2) roll the app image
back to the previous `:main` digest (prior image is pruned on deploy — pin the
digest in the release notes before cutover, or accept redeploying the previous
commit). Pending rows created during the incident are harmless; Cognito users
created during it can be left dormant or deleted with the admin CLI + console.
Existing users keep signing in via the Hosted UI fallback throughout — that path
never depends on the new pages.

## 11. Decisions needed from Ben

| # | Decision | Recommendation | If you pick otherwise |
| --- | --- | --- | --- |
| D1 | Registration openness | **Approval-gated** (`pending` until `npm run auth -- activate`). Preserves today's allowlist protection after the allowlist becomes a database column. | `open`: flips a flag, but makes every registrant an admin of shared `/data` and the shared model budget (§2.3) — per-user scoping becomes urgent phase-1 work. `closed`: registration page exists but creates nothing; keep only if custom UI is for polish, not growth. |
| D2 | Role for the second existing account | **Admin** (both legacy users). It has full access today; demotion is a behavior change. | `user`: one-line backfill difference; do it deliberately via admin CLI after cutover if wanted. |
| D3 | User store engine | **DynamoDB** (§6) — matches the Terraform-managed ask, PITR independent of the EC2 disk, ~$0 at this scale. Cost: IMDS hop-limit change (§5.4). | **SQLite on `/data`**: consistent with the review DB precedent (`node:sqlite`, hand migrations, host-timer backup), zero new AWS surface, but user identity shares the box's fate and backup path. Schema in §6.1 ports directly. **Postgres/RDS**: relational comfort at ~$15–30/mo minimum plus VPC/SG work in the default VPC — unjustified for four logical tables at this scale. |
| D4 | Custom-UI auth mechanism | **BFF + `USER_PASSWORD_AUTH`** from the server (§4). Reuses the confidential client, secret, session, and JWKS code; no browser token storage. | **Public client + Amplify SRP**: passwords never touch our server, but tokens land in browser storage by default (XSS surface), plus a second client and a heavy dependency. Revisit if "password must not transit our process" becomes a hard requirement. |
| D5 | Verification email sender | **Cognito default in v1** (50/day cap is fine at this scale), SES in phase 2 (§5.3). | SES first: delays launch on DNS + manual production-access approval for a nicer from-address. |
| D6 | Display name at signup | **Optional, editable later** on the Account page. | Required: one more validation case, no functional gain in v1. |
| D7 | MFA / passkeys in v1 | **No.** Challenge handler returns generic unsupported; account lockout + rate limits + approval gate carry v1. | TOTP via Cognito MFA is additive later (pool `mfa_configuration`, client `SOFTWARE_TOKEN_MFA` flow, one more challenge page). |
| D8 | Custom auth domain | **Phase 2 with SES** (§5.3). The custom pages do not need it. | Do it in phase 0 if the Hosted UI fallback's amazoncognito.com hostname bothers you sooner. |

## 12. Cost (steady state, handful of users)

| Item | Cost |
| --- | --- |
| Cognito Essentials (well under 50k MAU free tier) | $0 |
| DynamoDB on-demand (profile reads/writes at login scale) + PITR | ~$0 (cents/month) |
| SES (phase 2, verification/reset mail) | $0.10 per 1,000 emails |
| ACM certificate (phase 2) | $0 |
| Everything else | unchanged (existing `t4g.small`, ECR, backup bucket) |

Advanced security (`UserPoolAddOns`) is not enabled by this plan. If D7 ever flips,
verify current per-MAU pricing for compromised-credential detection before setting
`ENFORCED` — do not enable it on a guess.

## 13. File-level checklist

**bensaws-infra** (PR 1 = phases 0+3 Terraform; PR 2 = phase 4):

- [ ] `bootstrap/main.tf` — DynamoDB read/write statements (§5.5); apply locally first
- [ ] `stacks/parlays/cognito.tf` — schema, password policy, verification template,
      `deletion_protection`, client auth flows + `prevent_user_existence_errors`;
      `allow_admin_create_user_only` flip in the cutover commit only
- [ ] `stacks/parlays/users.tf` (new) — table, GSI, PITR, TTL, outputs (§5.2)
- [ ] `stacks/parlays/compute.tf` — instance DynamoDB policy, `http_put_response_hop_limit = 2`
- [ ] `stacks/parlays/user-data.sh.tpl` — `PARLAY_USERS_TABLE`, `PARLAY_REGISTRATION_MODE`
      (and, phase 4, drop `PARLAY_ACCOUNT_EMAIL`)
- [ ] `stacks/parlays/ses.tf` + `auth-domain.tf` (phase 4, new) — SES identity, DNS
      records, custom domain + ACM (§5.3)
- [ ] `README.md` — parlays stack row already lists the directory; add the users
      table + auth note to the stack description; `CHANGELOG.md` entry per repo habit

**parlay-slate** (server PR, then web PR; phase-4 PRs flagged):

- [ ] `package.json` — AWS SDK v3 deps (§7.1); no `allowScripts` change expected
- [ ] `server/users/store.ts`, `server/users/provision.ts`, `server/cognito-client.ts` (new)
- [ ] `server/auth.ts` — profile-backed sessions, callback provisioning, BFF routes,
      `next` validation, logout GlobalSignOut (§7.2–7.3)
- [ ] `server/exposure.ts` — new env vars, fail-closed registration mode (§7.4)
- [ ] `server/id-token.ts` — `sub`, nonce-less path, `email_verified` (§7.4)
- [ ] `server/app.ts`, `server/index.ts` — store/client wiring, startup table check (§7.4)
- [ ] `shared/auth-contracts.ts` (new), `shared/contracts.ts` — `CapabilitiesDto.user/authRequired`
- [ ] `web/src/features/auth/*` (new pages), `web/src/app/App.tsx` routes,
      `web/src/app/api.ts` auth calls, `web/src/app/AppShell.tsx` account block (§7.6)
- [ ] `scripts/auth-admin.ts`, `scripts/auth-backfill.ts` (new) + `package.json` scripts
- [ ] `scripts/scrub.ts` — password/code fields (§9)
- [ ] `.env.example` — `PARLAY_USERS_TABLE`, `PARLAY_REGISTRATION_MODE` (allowlist
      lines removed in phase 4)
- [ ] Tests per §7.7; `docs/web-app.md` auth rewrite; `changelog.md` entry when the
      change lands (docs-only plan file: no entry)
- [ ] Phase 4: delete allowlist plumbing, DB-backed sessions (§6.1 `user_sessions`),
      optional in-app admin page

**Cutover smoke matrix** (phase 3, real pool, test mailbox Ben controls):

1. Existing user 1 signs in via `/login` → session → slate loads; sign out → back at
   `/login`. Hosted fallback `/auth/login` also works.
2. Register throwaway mailbox → code arrives → confirm → lands `pending` → login
   rejected generically. `npm run auth -- activate` → login succeeds → `/account`
   shows profile; rename works; change password works; old password rejected.
3. Forgot/reset round-trip on the throwaway account; wrong-code and expired-code
   messages; five bad logins trip our rate limit (generic message, audit rows show
   `login_failure`).
4. `npm run auth-backfill` counts match `ListUsers`; Dynamo GSI query for
   `STATUS#pending` returns the throwaway row (proves the index, the classic
   single-table bug, is wired correctly).
5. Local regression: `npm run dev:web` with no Cognito env → app opens with no
   login (unchanged), `/login` shows the not-configured notice.
6. CLI regression: `npm run slate` on a saved day still works (no auth involvement
   by design; cheap to confirm nothing in boot paths changed for operators).

## 14. Open questions / unverified

- SES production-access approval timeline is AWS-controlled; phase 2's date is not
  in our hands. Cognito-default sending covers the gap.
- Existing Route53 zone SPF/DMARC state not read for this plan (phase-2 PR must
  read before writing records).
- Whether `ALLOW_USER_SRP_AUTH` can be dropped from the client without surprising
  any forgotten integration — check by dropping it in phase 0 and watching pool
  auth logs (`CloudTrail` cognito events) for a day before cutover; restore if
  anything complains. Nothing in either repo uses SRP today.
- Cognito's exact lockout behavior under repeated bad passwords (service-side
  temporary lock) interacts with our IP/email buckets; verify during smoke test 3
  that a locked-out throwaway account recovers via reset, and tune bucket sizes if
  the two layers fight.
- Per-user data isolation (the real second-user enabler, §2.3) is designed-for
  (`user_id` everywhere from day one) but not built here. Say so plainly to anyone
  approved in phase 3: approval means trusted-operator access today.

## 15. Sample answers — cheapest-AWS path (added 2026-12-15)

Picked to minimize the AWS bill first. At personal scale most picks are $0 vs $0;
the deltas called out are the ones with real money or real work attached. Total
incremental AWS cost of this column: **$0/month** (existing box/zone unchanged).

| # | Sample answer | AWS cost | Why / what it avoids |
| --- | --- | --- | --- |
| D1 | **Approval-gated** registration (`pending` until activated) | $0 (same as open/closed under Cognito's free MAU tier) | Not an AWS saving — it protects the non-AWS spend (shared TypeSafe/Autojev budget) and the single-box data. Open registration is also $0 on AWS and is the expensive one in practice. |
| D2 | **Both existing accounts stay `admin`** | $0 | Zero-change option; no demotion work, no risk of locking out the operator account. |
| D3 | **SQLite on `/data`** (`users.sqlite`, `node:sqlite`, existing host-timer backup) | **$0 marginal** — no new service, and the §5.4 IMDS hop-limit change (and its bootstrap IAM) drops out entirely | Avoids the only real candidate costs: RDS `db.t4g.micro` ≈ $13–15/mo with storage (rejected outright), or DynamoDB on-demand at pennies/month (roughly <$1/mo at this scale — the near-free managed alternative if PITR-independent-of-the-box is worth pennies). ⚠️ This flips §6's recommendation for absolute-cheapest; the §6.1 logical schema ports unchanged, §5.2/§5.6 table resources drop out, and `parlay-backup.sh.tpl` gains the users file instead. |
| D4 | **BFF + `USER_PASSWORD_AUTH`** (existing confidential client) | $0 | Reuses the client/secret/session/JWKS code that already exists — cheapest in build and maintenance. A public Amplify client is also $0 on AWS but adds a second client and browser token storage for no saving. |
| D5 | **Stay on Cognito-default email sender; defer SES indefinitely** | $0 (SES would be ~$0.10/1,000 emails; the saving is effort, not money) | Cognito's default allows ~50 messages/day — ample until registration volume says otherwise. Deferring skips DNS records and the manual SES production-access request. Revisit only if daily signups/reset mail approach the cap or the from-address matters. |
| D6 | **Display name optional** at signup, editable in Account | $0 | Least validation code; no functional loss in v1. |
| D7 | **No MFA / passkeys in v1** | $0 | SMS MFA is per-message billed; TOTP is free-ish but adds challenge UI. Keeping MFA off avoids both. Revisit as a deliberate v2 feature. |
| D8 | **No custom auth domain** | $0 (ACM/Route53 alias would also be ~$0; skipping saves work, not money) | The custom pages never reference the Cognito hostname. Add it only with SES if branding ever matters. |

Also keep off, for cost: Cognito Advanced Security (`ENFORCED` has per-MAU-priced
features past free allowances — verify pricing before ever enabling), Lambda
triggers ($0 at this volume but pure overhead; provisioning is server-side), and any
provisioned DynamoDB capacity (on-demand only, if D3 flips to DynamoDB).

Revisit triggers for the cheap path: sustained >~40 verification/reset emails/day
(→ SES, D5), a second app instance or box-independent identity durability (→
DynamoDB, D3), or a second *untrusted* user needing real isolation (→ per-user data
split, §14 — a design project, not a purchase).
