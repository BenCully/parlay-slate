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

## After (filled in at the end, §9 of the plan)

- `npm run check` time: TBD
- `npm run check:full` time: TBD
- Root `AGENTS.md` bytes/lines/longest line: TBD
- Tracked bytes: TBD
- Files over 500 / 600 / 900 lines: TBD
- knip issues: TBD
- Env names vs documented: TBD
- Test counts per suite: TBD
