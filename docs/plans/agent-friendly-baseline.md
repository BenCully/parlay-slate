# Agent-friendly refactor baseline

Measured 2026-12-15 (America/Chicago) on `main` at `7fc7bf3`
(PR #35 merged 619d327, PR #37 merged), Node v24.22.1, this worktree.
No paid calls were made; no `.env` is present in the worktree.

## Test counts and timings

| Script | Result | Time |
|---|---|---|
| `npm test` | 340 pass, 0 fail | ~19 s |
| `npm run typecheck` | pass | ~1 s |
| `npm run test:api` | 26 pass, 0 fail | ~11 s |
| `npm run test:web` | 287 pass (39 files) | ~7 s |
| `npm run build:web` | pass (vite built in 270 ms) | ~1-3 s |
| `npm run test:e2e` | not run: ports 5173 and 8787 were held by the other agent's dev server in the main checkout (`reuseExistingServer: false`) | — |

Golden parity: `test/golden-board.test.ts` + `test/risk-parity.test.ts`
exist from PR #35 and pass (3 tests, ~1 s). Fixtures:
`test/fixtures/golden/boards.json`, `test/fixtures/golden/props.json`.

## Docs and repo size

- Root `AGENTS.md`: 34,704 bytes, 158 lines, longest line 2,015 chars.
  (Over the Codex 32 KiB budget; PR #35 version.)
- `changelog.md`: 138,041 bytes, 1,005 lines, 187 entries, earliest
  2026-11-15 (all entries are within 60 days of the baseline date).
- Tracked files: 564; tracked bytes: 32,549,238.
- `plan files/` is 26 MB (108 tracked files, 74+ mobile screenshots);
  `plan files/wip/screenshots/` alone is 25 MB. Tracked PNGs: 112,
  about 28 MB of the tracked total.
- `docs/screenshots/` is 1.8 MB (23 tracked PNGs).
- `.DS_Store` is already untracked and gitignored (PR #35); the only
  tracked junk left is `test-results/.last-run.json`.

## Largest files (lines)

| Lines | File |
|---|---|
| 5,255 | `test/pure.test.ts` |
| 4,524 | `package-lock.json` |
| 2,863 | `test/fixtures/golden/boards.json` |
| 1,543 | `test/board.test.ts` |
| 1,389 | `slate/board.ts` |
| 1,067 | `test/pace.test.ts` |
| 1,047 | `odds/fanduel.ts` |
| 1,045 | `props/board.ts` |
| 1,011 | `server/review-routes.ts` |
| 860 | `server/app.ts` |
| 815 | `odds/cache.ts` |
| 784 | `web/src/features/intelligence/ParlayIntelligenceView.tsx` |
| 704 | `shared/contracts.ts` |
| 703 | `sports/football/pace.ts` |
| 678 | `decisions/judge.ts` |

## knip summary (unconfigured, via npx)

- Unused files (2): `server/index.ts`, `server/worker.ts` — entrypoints,
  false positives without config.
- Unused devDependencies (1): `@testing-library/jest-dom`.
- Unlisted dependencies (1): `@typesafe-ai/sdk` (imported by
  `intelligence/judge.ts`, installed only transitively via `jev-recipes`).
- Unused exports (147) — inflated by test-only exports, since no test
  entry points are configured.

## Env vars

Code reads `process.env.*` in 69 places. The app's own names (excluding
Node/tooling/runtime names like `PATH`, `NODE_ENV`, `CI*`): AUTOJEV_API_KEY,
AUTOJEV_URL, BOOK_LANG, ESPN_CACHE_DIR, HOST, MY_SERVER_PORT, ODDS_CACHE,
ODDS_CACHE_DIR, ODDS_CACHE_HOURS, ODDS_SOURCE, PARLAY_API_ORIGIN,
PARLAY_DATA_ROOT, PARLAY_DEV_ORIGIN, PARLAY_E2E, PARLAY_ENGINE,
PARLAY_EXIT_FILE, PARLAY_FAKE_MS, PARLAY_PUBLIC_HOST, PARLAY_REVIEW_AUTOFETCH,
PARLAY_REVIEW_DB, PARLAY_REVIEW_KEEP_RAW, PARLAY_RISK_DEFAULT,
PARLAY_RISK_MAX, PARLAY_TUNNEL, PORT, QUOTA_LOG, QUOTA_LOG_PATH,
TYPESAFE_API_KEY, plus PARLAY_COGNITO_TEST_DOMAIN in tests. `.env.example`
and `.env.settings.example` list only part of this set.

## After (measured 2026-12-15, branch `agent-friendly-repo` final commit series)

Measured on this machine (Node v26 via `.nvmrc`), same method as the
baseline above. `npm run check:full` also passed in a clean
`node:26-bookworm` container (see the Phase 6 CHANGELOG entry); CI was
not run from here.

| Metric | Before (baseline) | After |
|---|---|---|
| `npm test` | 340 pass, ~19 s | 351 pass (in `npm run check`, ~35 s total; 347 at branch completion, +2 PR #38 review hook tests, +2 Cursor wrapper tests 2026-12-15) |
| `npm run test:api` | 26 pass, ~11 s | 26 pass |
| `npm run typecheck` | pass, ~1 s | pass (stricter: `noUncheckedIndexedAccess` etc.) |
| `npm run test:web` | 287 pass, ~7 s | 287 pass |
| `npm run build:web` | pass | pass; gzip main 132,733 B (was 132,810 B; 132,747 B at branch completion, re-measured on current main 2026-12-16) |
| `npm run test:e2e` | not run (ports held) | 16/16 pass |
| `npm run check` | did not exist | green in ~35 s (<= 45 s budget) |
| `npm run check:full` | did not exist | green locally in ~69 s; green in clean container |
| Root `AGENTS.md` | 34,704 bytes, 158 lines, longest 2,015 chars | 8,842 bytes, 143 lines, longest 125 chars (PR #38 review fix restored dropped rules after the 6,184-byte slimming) |
| Tracked files / bytes | 564 files, 32,549,238 bytes | 540 files, 5242333 bytes |
| Source files > 500 / 600 / 900 lines | 22 non-test > 500 (plan audit); 4 over 900 | 28 / 21 / 0 |
| Test files > 1,500 lines | 3 (`pure` 5,255, `board` 1,543+) | 0 (largest 1245) |
| knip issues | 147 unused exports + 1 unlisted + 1 unused devDep (unconfigured) | 0 |
| Env names vs documented | 28 read, 16 listed in examples | 43 registered in `core/env.ts`; env/settings/runtime groups all covered by examples (guard test) |
| Golden risk-50 parity | green (3 tests) | green, unchanged fixtures |

Size-budget allow-list is empty; `npm run check` enforces
600 warn / 900 fail (source), 1,500 fail (tests), 400-char lines.

## Follow-up 2026-12-15 (`agent-friendly-followups`, after PR #38)

Measured on this machine, Node v26.10.0, no paid calls (no `.env` in
the worktree; `PARLAY_OFFLINE=1` slate smoke exits 1 with the offline
message before any network):

- `npm run check`: 351 unit pass, 26 API pass, lint 205 warnings,
  size-budget ok, ~35 s.
- `npm run check:full` (ports 5199/8899): + 287 web pass (39 files),
  build/gzip pass, e2e 16/16, knip 0 issues, 66 s.
- Devcontainer verification: clean tar of the tree (542 files from
  `git ls-files` plus the new Cursor wrapper) in
  `mcr.microsoft.com/devcontainers/typescript-node:26-bookworm`,
  extracted and run as the non-root `node` user: `npm ci`,
  `npx playwright install --with-deps chromium`, then
  `npm run check:full` — exit 0, same counts as local (351/26/287,
  e2e 16/16 in 26.8 s). `devcontainer.json` needed no change.
- Cursor hook: `.cursor/hooks/block-paid.sh` translates the shared
  Claude script's deny into Cursor's `preToolUse` schema; pinned by
  2 new tests in `test/hook-paid.test.ts` (suite now 4 tests). Live
  Cursor verification remains outstanding (installed `cursor agent`
  CLI reports itself outdated; no headless hook mode) — see ADR 0006.
- Lefthook `ai:` rechecked 2026-12-15: still labelled beta upstream,
  skip stands (ADR 0006).
- Web Biome inventory under `web/**` (57 warnings total): the
  `warn`-override groups are `useExhaustiveDependencies` 16,
  `noArrayIndexKey` 5, and a11y 9 (`useSemanticElements` 3,
  `useAriaPropsSupportedByRole` 2, `noNoninteractiveTabindex` 2,
  `useKeyWithClickEvents` 1, `noSvgWithoutTitle` 1). Inventory only;
  semantics belong to the UI polish plan.
- Tracked files before this follow-up: 541 files, 5,179,085 bytes by
  contents (`git ls-files`); this follow-up adds 1 file (the Cursor
  wrapper). Root `AGENTS.md` unchanged: 8,842 bytes, 143 lines,
  longest line 125 chars. Golden risk-50 parity unchanged.
