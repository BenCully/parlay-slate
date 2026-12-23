# PR #50 Review — User Analytics, Runs Cards, Tables, Intelligence & Loading Field

Status: **closed** on `user-analytics` at `e5c93c2` (2026-12-21). The findings below were fixed in `11b693c` and `1c10b3c` before this note was committed. Risk gates were not moved.

`/user-analytics` stays out of the visual freeze. The loading-field plan keeps those shots on the settled key routes, and this page is already in the accessibility spec and the motion spec. A new freeze pair would also need Linux baselines from the Visual baselines workflow.

- **PR:** https://github.com/BenCully/parlay-slate/pull/50
- **Branch:** `user-analytics`
- **Reviewed commit:** `0564be5016c0dc778da785e149884ee0a9e19df8`
- **Closed at:** `e5c93c254aee9cda642375e2488de8911e9e4523`
- **Date:** 2026-12-21
- **CI status at review:** `check`, `e2e`, `label`, `scan` all passing. `shared/risk.ts` is untouched and no paid book/model calls were added.

---

## High

### 1. `/api/v1/user-analytics` exposes all account emails and audit data to non-admin users

- **Where:** `server/user-usage-routes.ts:13-30`, `server/user-usage-routes.ts:40-73`, `server/app.ts:672`, `server/auth.ts:311-355`
- **Problem:** `server/auth.ts` only requires *any* active session; `registerUserUsageRoutes` never checks `session.role === 'admin'`. When Cognito and the SQLite user store are enabled, any signed-in `user`-role account can fetch every account's email address, `pending` / `disabled` status, `memberSince`, `lastLoginAt`, sign-in count, and global `failedSignIns` count.
- **Comparison:** `actorFor` / `ranByFor` in `server/app.ts:633-651` intentionally expose only `displayName` and avatar to other users, never emails or pending/disabled accounts.
- **Fix:**
  - [x] Gate `/api/v1/user-analytics` (and the `User analytics` sidebar link) on `role === 'admin'` when auth/users is configured, **or** redact emails, pending/disabled accounts, and sign-in audit totals for non-admin sessions.
  - [x] Add an API test covering a non-admin session against `/api/v1/user-analytics`.

---

## Medium

### 2. Runs card bottom action bar is 40px tall (below the 44px touch-target floor)

- **Where:** `web/src/features/runs/runs.module.css:550-560`
- **Problem:** `:global(a).dockButton, :global(button).dockButton` sets `min-height: 40px;`. `web/AGENTS.md` requires touch targets to stay at least `44px` (`var(--touch-min)`).
- **Fix:**
  - [x] Change `min-height: 40px;` to `min-height: var(--touch-min);` (and re-adopt Runs visual baselines if needed).

### 3. `FieldSwap` `<ViewTransition>` does not trigger on TanStack Query loads, and `FieldMark.test.tsx` gives a false positive

- **Where:** `web/src/components/FieldMark.tsx:5`, `web/src/components/FieldMark.tsx:49-65`, `web/src/components/FieldMark.test.tsx:27-35`
- **Problem:**
  1. In React 19.3, `<ViewTransition>` only activates on async Transition updates (`startTransition`, `useDeferredValue`, Actions, or `<Suspense>` reveals). Every caller of `FieldSwap` (`RunHistory.tsx:413`, `AnalyticsPage.tsx:252`, `ComparePage.tsx:429`, `ParlayIntelligenceView.tsx:408`) passes `pending={query.isPending}` from TanStack Query (`useSyncExternalStore`), which commits synchronously — so those slots swap immediately instead of running the 180ms `.field-fade` cross-fade. (The `<Suspense>` wrappers in `App.tsx` and `RunReviewPage.tsx` do trigger.)
  2. In `FieldMark.test.tsx:27-35`, `expect(FIELD_FADE_MS).toBe(180)` asserts an unused constant (the CSS reads `var(--dur-hover)`), and `getComputedStyle(cloud).animationName === 'none'` passes unconditionally in jsdom even when `data-paused` is unset because Vitest does not process CSS modules in `web/vitest.config.ts`.
- **Fix:**
  - [x] Drive `FieldSwap` through a Transition (e.g., `useDeferredValue` / `startTransition`) or implement the 180ms fade in CSS so TanStack Query slots actually cross-fade.
  - [x] Remove the unused `FIELD_FADE_MS` constant (or wire it up) and verify Pause / reduced-motion animation freeze in Playwright where CSS rules are actually computed.

### 4. UI bugs in `UsagePage.tsx` and `usage.module.css`

- **Where:** `web/src/features/usage/UsagePage.tsx`, `web/src/features/usage/usage.module.css`
- **Problems & fixes:**
  - [x] **Stale avatar error state (`UsagePage.tsx:80-101, 110`):** `AccountMark` stores `const [failed, setFailed] = useState(false)` without resetting on `userId` / `avatarRevision` changes, and `<Detail>` renders `<AccountMark>` without a `key`. If one account's avatar fails to load, switching to another account keeps `failed === true` and hides the new account's photo. Key `AccountMark` by `${account.userId}:${account.avatarRevision}` or track `failedRevision !== revision` (matching `ActorChip` in `RunHistory.tsx:268-272`).
  - [x] **Blank detail pane after narrowing `Range` with `?account=unrecorded` (`UsagePage.tsx:240-245`):** When `requested === 'unrecorded'` and the new range has no unattributed runs (`body.unattributed === null`), `selected` becomes `null` instead of falling back to `body.users[0]`, hiding the detail panel. Change the ternary branch to `body.unattributed ?? body.users[0]`.
  - [x] **Row selection bar drawn on every cell (`usage.module.css:125`):** `.selected td { box-shadow: inset 3px 0 0 var(--accent); }` paints a left accent bar on all 4 columns instead of only the first cell. Scope it to `.selected td:first-child` (matching `analytics.module.css:183-186`).
  - [x] **`Range` filter unmounts while refetching (`UsagePage.tsx:209-225`):** Changing `Range` triggers an early return that unmounts `<select aria-label="Range">` and the intro text, losing keyboard focus and departing from the "titles and filters stay put" pattern used in `RunHistory` and `AnalyticsPage`. Keep the header/filter bar mounted and wrap the body in `FieldSwap`.

### 5. `createSqliteUserStore.loginFacts` is untested and scans `audit_events` without an index

- **Where:** `server/users/sqlite-store.ts:106-117`, `server/users/sqlite-store.ts:282-296`, `test/unit/user-usage.test.ts:147-166`
- **Problem:** `test/unit/user-usage.test.ts` only tests `createMemoryUserStore().loginFacts(...)`; the SQLite `loginFacts` queries have no test coverage. In addition, `audit_events` has no index on `(type, at)` or `(type, user_id)`, so each `/api/v1/user-analytics` request runs two full table scans.
- **Fix:**
  - [x] Add a unit test against `createSqliteUserStore(':memory:')` covering `loginFacts(null)` and bounded `loginFacts(since)`.
  - [x] Add `CREATE INDEX IF NOT EXISTS idx_audit_events_type_at ON audit_events(type, at)` in `createSqliteUserStore`.

---

## Low / Nits

- [x] **Offset timestamp comparison (`server/user-usage.ts:56-59, 182`):** `inWindow` compares `at >= since` lexicographically against a UTC `Z` string. Comparing `Date.parse(at) >= Date.parse(since)` (guarding `Number.isNaN`) avoids mis-bucketing if any saved slate ever records an offset timestamp (e.g., `-06:00`).
- [x] **Filter `RUN_ID` before slicing `recent` (`server/user-usage.ts:155-169`):** `recent.slice(0, 8).flatMap(...)` can return fewer than 8 items if an entry fails `RUN_ID`; filter before `.slice(0, 8)`.
- [x] **Clarify `totals.accounts` vs `users.length` (`server/user-usage.ts:225-239`):** `totals.accounts` counts `input.accounts.length`, while `users` also includes unknown `actorUserId`s from saved runs (and `omittedAccounts` uses `users.length - 100`). When no account store is configured, `Accounts` can show `0` even when user rows appear in the table.
- [x] **Invalidate `['user-usage']` after profile edits (`web/src/features/auth/AccountPage.tsx:54-59`):** Add `queryClient.invalidateQueries({ queryKey: ['user-usage'] })` alongside `auth-me`, `bootstrap`, `run-history`, and `run`.
- [x] **Keep chrome mounted on `SportAnalyticsPage` (`web/src/features/analytics/SportAnalyticsPage.tsx:174-182`):** Still returns early without the sport `TabBar` and `AnalyticsFilterBar` while `sport.isPending` is true.
- [x] **Visual freeze & plan status:** `docs/plans/LOADING-FIELD-PLAN.md` is marked done. `/user-analytics` stays in `web/e2e/a11y.spec.ts` and `web/e2e/motion.spec.ts`, and out of `web/e2e/visual.spec.ts`, matching the plan (the freeze shoots settled key routes).
