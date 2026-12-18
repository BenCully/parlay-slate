# Parlay Slate: Agent-Friendly Repo Plan

> **Repo:** `BenCully/parlay-slate`.
> **Audited:**
> - `main` at `f43fe3e` (Merge PR #36, "ui-upgrade-plan").
> - PR #35 `dynamic-gates` at `47a149e`: 81 files, +7032/−324 vs main, open.
>
> **Written:** Dec 15, 2026 (CST), by Ippa.
> **Evidence:** every number below was measured on the box. File:line references are at `f43fe3e` unless marked "PR #35".
> **Sources:** checked on Dec 15, 2026 and listed in §10.
>
> **How to use this plan:** work top to bottom. Tick each `- [ ]` in this file as you finish it, in the same commit as the work. Every phase ends with a CHANGELOG entry (format in §2, rule P9).

---

## 0. Hard rules (no exceptions)
1. **No paid Jev or LLM runs and no paid odds calls, ever.**
   - Allowed: offline tests, the fake engine (`PARLAY_ENGINE=fake`), the e2e fixture server, and saved runs.
   - Forbidden: `npm run slate`, `npm start -- <date>`, a web "New run" against the real engine, `npm run review -- fetch`, and anything that reaches TypeSafe, Autojev or The Odds API.
2. **Risk-50 behavior stays identical to `main`.** Every phase that touches engine code must pass the golden parity test (PR #35 adds goldens from `cc48944`; see Phase 0).
3. **Gates change only through the risk bounds in `shared/risk.ts`.** No refactor may move, copy or round a gate number.
4. **Keep this sentence in root `AGENTS.md` exactly as written:**
   "Do not start a paid run to check the look. Browse a saved run that has boards. The home slate can open on an empty NFL tab."
   A test (Phase 2) will enforce it.
5. **No PR merges and no PR comments.** Work on branch `agent-friendly-repo`, one commit per checkbox group, and push only that branch. Ben opens and merges the PR.
6. **Phase 0 waits until PR #35 has merged.** If it is still open, stop after Phase 0's baseline and report. Both PRs rewrite `AGENTS.md` and `changelog.md`.
7. **Worktree isolation (follow-up runs).** A follow-up agent works only in its own linked worktree, on its assigned non-`main` branch (see §11). It never edits the main checkout, never switches its worktree to `main`, and never runs `git stash`, `git worktree remove`, or `git branch -D` — those are shared across worktrees.
   Each worktree has its own `.env`, `node_modules/`, `runs/` and ports: never copy the main checkout's `.env` or secrets in, run `npm ci` in the worktree, and pick free `PARLAY_E2E_PORT` / `PARLAY_E2E_API_PORT` values before `npm run demo` or e2e.

---

## 1. Verdict

Parlay Slate's tests are well above average for agents, but its guidance is not:
- **Strengths:** a ~35-second offline core loop, a fake engine, a fixture e2e server, strict TypeScript 7, and pinned Actions.
- **The guidance is one 30 KB rulebook.** Root `AGENTS.md` is 30,011 bytes with lines up to 2,014 characters. It is nearly the whole Codex instruction budget (32 KiB) on main, and **already over it on PR #35 (34,704 bytes)**. The rules an agent most needs, like "don't spend money", are buried in prose instead of enforced by code.
- **No single "check" command.** There's no lint, no dead-code check, and no file-size budget.
- **Gaps in cost safety:**
  - Nothing in code stops an agent from making a paid call.
  - The offline unit tests depend on DNS behavior: a sandbox that resolves "stub" fails 5 tests on main.
  - The safe way to look at the UI (the e2e fixture server) has no npm script.
- **Clutter crowds out signal:**
  - 27 MB of plan screenshots and 3 root-level plan files (97 KB).
  - A 127 KB changelog.
  - Tracked `.DS_Store` and `test-results`.
  - A 5,116-line test file.

The fix is not more docs. It is:
- one short root rulebook plus nested rulebooks,
- one `check` command,
- a paid-call gate in code,
- a cleanup.

**Biggest single problem:** an agent cannot discover, in under a minute, how to work safely and verify its work. Phases 1–2 fix that and deliver about 80% of the value.

---

## 2. Principles (decided; not options)

- **P1. AGENTS.md is the only instruction file, and it is short.**
  - Root `AGENTS.md`: at most 150 lines, at most 16 KiB, no line over 400 characters.
  - Area rules go in nested `AGENTS.md` files.
  - No `CLAUDE.md`, `.cursor/rules` or `.github/copilot-instructions.md` duplicates. Cursor, Codex and Claude Code all read AGENTS.md (§10 [1][3][5][6]).
  - Keep the whole root-to-leaf chain under 24 KiB, so Codex's 32 KiB shared budget never truncates it [3].
- **P2. Enforce rules in code wherever possible; only write prose for what can't be checked.**
  - Anything that can be checked is a test, a hook or a code gate: paid calls, gate literals, file sizes, the preserved AGENTS sentence, and the env registry.
  - This follows Claude Code's split between deterministic and non-deterministic instructions [5].
- **P3. One entrypoint, two tiers.**
  - `npm run check` is the fast tier: typecheck, lint, unit and API tests, target ≤ 45 s. Agents run it after every change.
  - `npm run check:full` is the PR tier: adds web tests, build, gzip budget, e2e and knip. CI runs exactly the same scripts [12].
- **P4. Offline by default for agents; paid calls need an explicit opt-in in code.**
  - A single `core/network.ts` gate refuses TypeSafe, Autojev and Odds API calls when `PARLAY_OFFLINE=1`.
  - The check scripts, the test preload, the devcontainer and the demo all set it.
  - Production is untouched.
- **P5. Look at the UI with fixtures, never by starting a run.** `npm run demo` serves seeded saved runs on the fake engine.
- **P6. Files fit one read.**
  - Source files ≤ 600 lines (CI warns above 600 and fails above 900).
  - Test files ≤ 1,500 lines.
  - No line over 400 characters in code or docs.
  - Splits are behavior-neutral and go behind golden parity.
- **P7. Durable knowledge has one home each:**
  - **How to work:** AGENTS.md.
  - **Where things are:** `docs/ARCHITECTURE.md`, a matklad-style codemap [14].
  - **Why it is that way:** `docs/adr/` in MADR 4 format [13].
  - **What changed:** CHANGELOG.md.
  - **How to do a repeatable multi-step task:** `.agents/skills/<name>/SKILL.md`, in the Agent Skills format [7][8].
- **P8. The repo holds code and current docs, not working files.**
  - Plans that are finished, and their screenshots, leave the tree. Git history keeps them.
  - Active plans live in `docs/plans/`.
- **P9. `CHANGELOG.md` is the single change log.**
  - One entry per phase or change, newest first.
  - Headings are America/Chicago ISO time with an offset: `## 2026-12-16T09:30:00-06:00` (`-05:00` during daylight time).
  - Entries older than 60 days move to `docs/changelog/YYYY-MM.md`.
- **P10. Adopt current tools, skip fashions.**
  - **Adopt:** Biome v2 for lint and format; knip for dead code; Lefthook for git hooks; a devcontainer pinned to the prod Node major.
  - **Skip:** `llms.txt` (meant for websites, rarely read [9][10]), a repo MCP server, and a monorepo or workspaces conversion.

---

## 3. Findings (measured)

| # | Finding | Evidence | Fix (phase) |
|---|---|---|---|
| F1 | **Root AGENTS.md is too big to be reliably read.** | `AGENTS.md`: 134 lines, **30,011 bytes**, longest line **2,014 chars**. PR #35: **34,704 bytes**, over Codex's 32 KiB default `project_doc_max_bytes` [3]. Claude's guidance is under 200 lines per file, and longer files "reduce adherence" [6]. | Slim it, nest it, move tasks to skills (P2) |
| F2 | **There is no single check command, and no lint at all.** | `package.json:17-24` has `typecheck`, `test`, `test:api`, `test:web`, `build:web` and `test:e2e` only. There is no `lint`, `format`, `check` or `knip`. | `check`/`check:full` (P1), Biome and knip (P4) |
| F3 | **Nothing in code prevents paid calls.** | Paid endpoints are reached from 12 files (`decisions/judge.ts`, `intelligence/judge.ts`, `odds/cache.ts`, `props/board.ts`, `slate/board.ts`, `server/app.ts`, `server/jobs.ts`, `server/review-routes.ts`, `ui/tui/commands.ts`, …). The only switch is `PARLAY_ENGINE=fake` for the web worker (`server/app.ts:132-135`, `server/review-routes.ts:607`). `npm run slate` spends money immediately. | `core/network.ts` gate with `PARLAY_OFFLINE` (P1) |
| F4 | **"Offline" tests depend on DNS.** | Tests point Autojev at `http://stub/v1`. `assertTailnetBase` (`decisions/judge.ts:30-52`) resolves it. Where DNS resolves single-label names, **5 tests fail on base and 6 on PR #35** (measured on the box). They pass only with a lookup shim. | A test preload that stubs DNS and traps non-stubbed network (P1) |
| F5 | **The safe UI path has no script.** | `scripts/e2e-server.ts` already seeds saved runs and the fake engine. Only `web/playwright.config.ts:12-18` runs it. `runs/` is gitignored, so a fresh clone has nothing to browse. | `npm run demo` (P1) |
| F6 | **Tracked junk and working files.** | `.DS_Store`, `plan files/.DS_Store` and `test-results/.last-run.json` are tracked. `plan files/` is 109 files and 27 MB, including 74 mobile screenshots, and has a space in its name. Root has `ui-improvements-plan.md` (194 lines), `ui-polish-plan.md` (119) and `ui-upgrade-plan.md` (897). 112 PNGs make up **28.2 MB of 32.3 MB tracked bytes**. | Hygiene (P3) |
| F7 | **The changelog is 127 KB with UTC headings.** | `changelog.md`: 965 lines, 127,185 bytes, 177 entries. Headings are UTC `…Z` (`AGENTS.md:113-121`). Ben's standard is `CHANGELOG.md` in Chicago time. | Rename, archive, switch to the CST format (P3) |
| F8 | **Env vars are scattered and under-documented.** | Code reads **28** `process.env` names. `.env.example` and `.env.settings.example` list 16. Undocumented: `PARLAY_DATA_ROOT`, `PARLAY_REVIEW_DB`, `ESPN_CACHE_DIR`, `PARLAY_ENGINE`, `PARLAY_API_ORIGIN`, `PARLAY_REVIEW_KEEP_RAW`, `PARLAY_REVIEW_AUTOFETCH`, `PARLAY_FAKE_MS`, `PARLAY_E2E`, `PARLAY_DEV_ORIGIN`, `HOST`, `PORT`. PR #35 adds `PARLAY_RISK_DEFAULT`/`PARLAY_RISK_MAX`. | `core/env.ts` registry plus a test (P3) |
| F9 | **Three different Node versions.** | `.nvmrc` = `24` (CI uses it). `Dockerfile:6,16` = `node:26-bookworm` (prod). `package.json` `engines` = `>=22.23.4`. | One major everywhere (P3) |
| F10 | **Large files cost agents context.** | 30 TS/TSX files are over 500 lines, 22 of them non-test, out of 237 non-test sources. Top non-test: `slate/board.ts` 1,201 lines/51.7 KB, `props/board.ts` 1,025, `odds/fanduel.ts` 1,024, `server/review-routes.ts` 985, `server/app.ts` 847, `odds/cache.ts` 815, `ParlayIntelligenceView.tsx` 784. Worst test: `test/pure.test.ts` **5,116 lines / 243 KB**, with 33 lines over 200 chars. | Split behind parity (P5) |
| F11 | **Duplicated logic.** | Four implied-probability helpers: `slate/board.ts:60`, `props/board.ts:162`, `shared/parlay-math.ts:45`, `odds/fanduel.ts:429`. Gate constants are copied into `slate/board.ts:19-22` and `props/board.ts:17`; 52 gate-like literals sit outside a single source on main (PR #35 moves them into `shared/risk.ts`). | One helper (P4); PR #35 owns the gates |
| F12 | **Dead code and dependency drift.** | knip with no config reports 67 unused exports and an **unlisted dependency**: `intelligence/judge.ts:3` imports `@typesafe-ai/sdk`, which is installed only transitively through `jev-recipes@0.9.17`. It also reports an unused `@testing-library/jest-dom`. The 5 "unused files" are entrypoints, i.e. config false positives. | Configured knip, then fix (P4) |
| F13 | **TypeScript is strict, but not maximally.** | TS 7.0.2, `strict: true`. Measured error counts if enabled: `noUncheckedIndexedAccess` 56 root + 3 web; `noImplicitOverride` + `noFallthroughCasesInSwitch` **0**; `exactOptionalPropertyTypes` 35 + 16. | Turn on the free ones plus `noUncheckedIndexedAccess` (P4) |
| F14 | **No architecture map, no ADRs, no skills, no hooks, no devcontainer.** | None exist. Decisions live only in changelog prose and plan files. "Adding a sport" is a 12-line AGENTS section (`AGENTS.md:68-79`): a procedure, which suits a skill. | P2, P4, P6 |
| F15 | **CI duplicates logic inline.** | The gzip budget is a 35-line heredoc in `.github/workflows/check.yml`. CI runs 6 separate scripts that a local agent has to remember. | `scripts/ci/gzip-budget.mjs`; CI calls `check:full` (P1) |

**Measured loop (main `f43fe3e`, box, 8 cores, Node 24, TS 7.0.2):**

| Script | Time | Result |
|---|---|---|
| `npm test` | 19.9 s | 297/297 |
| `typecheck` | 2.1 s | pass |
| `test:api` | 12.6 s | 24/24 |
| `test:web` | 6.9 s | 282/282 |
| `build:web` | 2.6 s | pass |
| `test:e2e` (fake) | 29.8 s | 16/16 |

The fast tier (typecheck + unit + API) is **≈ 35 s**, and everything together is ≈ 74 s. Speed is not the problem; discoverability and enforcement are.

---

## 4. Target layout

```text
parlay-slate/
├── AGENTS.md                 # ≤150 lines: purpose, commands, hard rules, where to look
├── CHANGELOG.md              # renamed from changelog.md; last 60 days; CST headings
├── README.md                 # humans: what it is, quick start, links
├── package.json              # + check, check:full, lint, format, knip, demo, size
├── biome.json  knip.json  lefthook.yml
├── .nvmrc                    # single Node major (= Dockerfile)
├── .env.example              # generated/verified from core/env.ts
├── .devcontainer/devcontainer.json
├── .agents/skills/           # Agent Skills: add-sport, browse-ui-offline, risk-parity, changelog-entry
├── .github/workflows/check.yml   # runs npm run check:full
├── core/      env.ts network.ts paths.ts progress.ts run.ts …
├── decisions/ odds/ espn/ sports/ slate/ props/ intelligence/ review/ server/ ui/ shared/
│   └── AGENTS.md             # nested only where rules differ (see Phase 2)
├── scripts/   start.ts parlays.ts demo.ts (was e2e-server.ts) ci/gzip-budget.mjs ci/size-budget.mjs …
├── test/      unit/<area>.test.ts  api/  fixtures/  setup/offline.mjs
├── web/       AGENTS.md  src/  e2e/
└── docs/
    ├── ARCHITECTURE.md       # codemap + invariants
    ├── adr/0001-…md          # MADR 4
    ├── user-manual.md  web-app.md
    ├── plans/                # active plans only (ui-*.md move here)
    ├── changelog/YYYY-MM.md  # archived entries
    └── screenshots/          # only images the docs reference
```

---

## 5. Phased execution (ordered by impact)

Every phase:
- runs `npm run check` after each commit and `npm run check:full` before the phase ends;
- confirms risk-50 parity where engine files changed;
- ticks its boxes;
- adds one `CHANGELOG.md` entry headed with America/Chicago time (Phase 0 and Phase 1 still write to `changelog.md` until Phase 3 renames it, using the same CST heading format).

### Phase 0: Baseline (after PR #35 merges)
- [x] Confirm PR #35 is merged (`git log origin/main` shows it). If not, do only the next box and stop.
- [x] Record the baseline in `docs/plans/agent-friendly-baseline.md`: test counts and timings for all six scripts, AGENTS.md bytes, lines and longest line, the largest 15 files, tracked bytes, and a knip summary.
- [x] Confirm the PR #35 golden parity test exists and passes on main. If it does not exist, create `test/fixtures/golden/` from main's `buildBoard` with stubbed providers (NFL with spread and total, NBA, soccer 3-way, F1, props), plus `test/golden-parity.test.ts`.
- [x] Create branch `agent-friendly-repo` from `origin/main`.
- [x] CHANGELOG entry: "Baseline for agent-friendly refactor; no behavior change."

**Acceptance:** the baseline file exists, the golden parity test is green on main, and nothing else changed.

### Phase 1: Safety and one entrypoint (highest impact)
- [x] Add `core/network.ts` with `assertNetworkAllowed(kind: 'typesafe' | 'autojev' | 'odds' | 'espn')`. When `PARLAY_OFFLINE=1`, throw `OfflineError` for typesafe, autojev and odds. ESPN stays allowed only when `PARLAY_OFFLINE_ESPN!=1`.
- [x] Route every paid call through the gate:
  - the TypeSafe client construction in `decisions/judge.ts` and `intelligence/judge.ts`
  - `fetch` to Autojev
  - the Odds API and book fetchers in `odds/*.ts`
  - `props/board.ts`
- [x] Add a test that greps for `api.typesafe`, `the-odds-api.com`, `systemOne(` and `new TypeSafeClient` outside an allow-list and fails if they bypass the gate.
- [x] Add `test/setup/offline.mjs`, preloaded by `test` and `test:api`. It sets `PARLAY_OFFLINE=1`, stubs `dns.lookup` for single-label hosts (fixes F4), and makes any un-stubbed `fetch` to a non-loopback host throw with the URL.
- [x] Prove F4 is fixed: run `npm test` with a resolver that resolves everything, and it must still pass. Add this as a CI step or a test.
- [x] Add these scripts:
  - `check` = `typecheck && test && test:api`; lint joins in Phase 4
  - `check:full` = `check && test:web && build:web && node scripts/ci/gzip-budget.mjs && test:e2e`
  - `demo` = `node --import tsx scripts/demo.ts` (rename `scripts/e2e-server.ts`, and update `web/playwright.config.ts:13`)
- [x] Set `PARLAY_OFFLINE=1` in `check`, `check:full` and `demo`. Production scripts (`web`, `start`, `slate`, `review`) don't set it.
- [x] Move the gzip heredoc into `scripts/ci/gzip-budget.mjs`. CI's `check` job runs `npm ci && npm run check:full` minus e2e; the e2e job stays separate but runs the same script.
- [x] In AGENTS.md Commands, add `npm run check` (≈35 s, run after every change), `npm run check:full` (before a PR) and `npm run demo` (look at the UI with fixtures). Keep the preserved sentence verbatim.
- [x] CHANGELOG entry (CST heading): what the gate blocks, the new scripts, "risk-50 unchanged", and test counts.

**Acceptance:**
- With `PARLAY_OFFLINE=1`, `npm run slate -- 2026-12-20` exits non-zero before any network call, with the message "Offline: paid calls are disabled (PARLAY_OFFLINE=1)".
- `npm run check` is green in ≤ 45 s.
- `npm test` passes under an everything-resolves DNS.
- `npm run demo` serves the seeded runs on 127.0.0.1:5173.
- Golden parity is green.

### Phase 2: Instruction architecture
- [x] Rewrite root `AGENTS.md` to at most 150 lines and at most 16 KiB, with no line over 400 characters. Sections, in order:
  1. What this is (3 lines)
  2. Hard rules (no paid runs, gates only via risk, no secrets, changelog), with the preserved sentence verbatim
  3. Commands: `check`, `check:full`, `demo`, `test -- --test-name-pattern`
  4. Where to look (link ARCHITECTURE.md, the ADRs and the skills)
  5. Changelog rule
  6. Done means: check green, parity green, changelog entry
- [x] Move area rules out of root into nested files. Don't repeat root rules in them:
  - `web/AGENTS.md`: UI polish rules, screenshot rules, CSS modules, accessibility, bundle budgets; the current `AGENTS.md:99-106, 126-134` content except the preserved sentence, which stays in root
  - `odds/AGENTS.md`: book quirks, cache keys, credit costs, the "ask before adding markets" rule (currently around `AGENTS.md:53, 95`)
  - `review/AGENTS.md`: SQLite, migrations, JSON as the source of truth, Analytics rules
  - `server/AGENTS.md`: auth, worker env allowlist, fake engine
  - `decisions/AGENTS.md`: the Jev/Tail-Jev contract, prompt-version rules, the tailnet guard
- [x] Add a test that fails if root AGENTS.md exceeds 150 lines or 16 KiB, if any AGENTS.md line exceeds 400 characters, if the root + deepest nested chain exceeds 24 KiB, or if the preserved sentence is missing or altered.
- [x] Add `docs/ARCHITECTURE.md` (≤ 250 lines) in matklad's form [14]: bird's-eye view; a codemap per top-level directory (what it owns, entry points, key types); the run pipeline (odds → favorites → rerank → verify → tickets → save → Review import); invariants (JSON slates are the source of truth, gates only from `shared/risk.ts`, offline gate, worker env allowlist); and boundaries (web ↔ server API contracts in `shared/contracts.ts`).
- [x] Add `docs/adr/` with the MADR 4 template [13] and these ADRs, each "accepted" and dated from the changelog:
  - 0001 SQLite Review DB with JSON as the source of truth
  - 0002 Risk levels and fixed bounds
  - 0003 Jev gates on `probabilities[verdict]`
  - 0004 Per-game verify batching and prompt v3
  - 0005 Fake engine and offline gate for agents
  - 0006 AGENTS.md as the single instruction source
- [x] Add skills in `.agents/skills/` (Agent Skills format: `name` plus a `description` under 1024 characters [7]):
  - `add-sport`, moved from `AGENTS.md:68-79`
  - `browse-ui-offline`: demo, saved runs, screenshots
  - `risk-parity-check`: run the goldens, compare risk 0/25/50/75/100
  - `changelog-entry`: CST heading, required facts
- [x] Verify where each harness Ben uses (Cursor, Claude Code, Codex) discovers project skills at implementation time, and symlink `.claude/skills` and `.cursor/skills` to `.agents/skills` only where needed. Record the result in ADR 0006.
- [x] CHANGELOG entry (CST).

**Acceptance:**
- Root AGENTS.md is at most 150 lines and 16 KiB, and the guard test is green.
- Each nested file is at most 80 lines.
- A fresh agent asked "how do I verify a change and look at the UI without spending money?" finds the answer in root AGENTS.md alone.

### Phase 3: Hygiene and single sources
- [x] `git rm --cached` the tracked junk: `.DS_Store`, `plan files/.DS_Store`, `test-results/.last-run.json`. Add `.DS_Store`, `test-results/`, `playwright-report/` and `local-scratch/` to `.gitignore`.
- [x] Move `ui-improvements-plan.md`, `ui-polish-plan.md` and `ui-upgrade-plan.md` to `docs/plans/`, and fix the references in AGENTS.md and web/AGENTS.md.
- [x] Remove `plan files/` from the tree (it stays in history). Move any still-active `wip` markdown to `docs/plans/`, and delete `plan files/wip/screenshots/**` (≈27 MB).
- [x] Prune `docs/screenshots/` to images that a doc actually references. Add a test that every tracked PNG under `docs/` is referenced.
- [x] Rename `changelog.md` to `CHANGELOG.md` (`git mv`). Move entries older than 60 days into `docs/changelog/YYYY-MM.md`.
- [x] Switch new headings to `## YYYY-MM-DDTHH:MM:SS-06:00` (America/Chicago with offset). Leave old UTC headings as they are, and add a format note at the top.
- [x] Update the changelog section of AGENTS.md to match.
- [x] Add `core/env.ts`: one typed registry of all env vars (name, default, secret?, which process reads it, description).
  - All `process.env.X` reads go through it, except in `core/env.ts` itself and `core/risk-env.ts`, which keeps its PR #35 ownership.
  - Add a test that greps for `process.env.` outside allowed files.
  - Generate or verify `.env.example` and `.env.settings.example` from the registry, so all 28+ names are listed (secrets with empty values).
- [x] Use one Node major everywhere. Set `.nvmrc` to `26` (prod is `node:26-bookworm`) and `engines.node` to `">=26"`. Run `check:full` on Node 26 locally and in CI; if anything fails, fix it, don't pin back.
- [x] CHANGELOG entry in the new `CHANGELOG.md`.

**Acceptance:**
- Tracked bytes are down by ≥ 25 MB versus the baseline.
- There is no `.DS_Store` or `test-results` in `git ls-files`.
- The env registry test is green.
- CI runs on Node 26.

### Phase 4: Deterministic guardrails
- [x] Add Biome v2 (`biome.json`) with recommended lint rules, scoped to `**/*.{ts,tsx}`.
  - Add `lint` = `biome lint .` and append `lint` to `check`.
  - Fix or explicitly suppress the existing findings, one suppression comment per line with a reason.
- [x] Turn on the Biome formatter in **one** separate commit (`biome format --write .`) and record its SHA in `.git-blame-ignore-revs`. No other edits in that commit.
- [x] Add `knip.json` with entries `scripts/*.ts`, `server/index.ts`, `server/worker.ts`, `scripts/demo.ts`, `web/src/main.tsx` and `test/**/*.test.ts`.
  - Delete the truly unused exports, list `@typesafe-ai/sdk` as a direct dependency at the exact version `jev-recipes` resolves, and drop unused devDependencies.
  - Add `knip` to `check:full`.
- [x] Merge the four implied-probability helpers into `shared/parlay-math.ts` `implied()` and delete the copies in `slate/board.ts:60`, `props/board.ts:162` and `odds/fanduel.ts:429`. Golden parity must stay green.
- [x] Turn on `noImplicitOverride` and `noFallthroughCasesInSwitch` (0 errors measured), then `noUncheckedIndexedAccess` in root and web (fix the 56 + 3 errors with real guards, not `!`, where the value can actually be missing).
- [x] Add `scripts/ci/size-budget.mjs`, run in `check`. It warns for source files over 600 lines, fails over 900 lines, fails for test files over 1,500 lines, and fails for code lines over 400 characters. There is an allow-list with a phase-5 removal date for today's offenders.
- [x] Add `lefthook.yml`:
  - `pre-commit`: `biome check --staged` and the AGENTS guard test
  - `pre-push`: `npm run check`
  - Add a `prepare` script running `lefthook install`.
  - Root AGENTS.md says "never use `--no-verify`."
- [x] CHANGELOG entry (CST).

**Acceptance:**
- `npm run check` (now with lint and size) is green in ≤ 45 s.
- knip reports 0 issues.
- Git hooks install on `npm ci`.
- Golden parity is green.

### Phase 5: Context-friendly modules (behavior-neutral)
- [x] Split `test/pure.test.ts` (5,116 lines) into `test/unit/<area>.test.ts` files of 1,500 lines or fewer, grouped by the module they test. Test count must equal the Phase 0 baseline plus any added since.
- [x] Split `slate/board.ts` into `slate/board/legs.ts`, `verify.ts`, `favorites.ts`, `tickets.ts`, `decisions.ts` and `index.ts` (public API unchanged). Golden parity at risk 0/50/100 must be byte-identical.
- [x] Split `server/review-routes.ts` (985) and `server/app.ts` (847) by route group (`server/routes/<group>.ts`), keeping registration order.
- [x] Split `odds/fanduel.ts` (1,024) into parse, outright and props modules. `props/board.ts` (1,025) and `ParlayIntelligenceView.tsx` (784) get the same treatment.
- [x] Remove the size-budget allow-list entries as each file drops under budget.
- [x] Update `docs/ARCHITECTURE.md`'s codemap.
- [x] CHANGELOG entry (CST).

**Acceptance:**
- No source file over 900 lines; no test file over 1,500.
- Test count is unchanged or higher.
- Goldens are identical.
- `check:full` is green.

### Phase 6: Reproducible environment and agent hooks
- [x] Add `.devcontainer/devcontainer.json`:
  - image `mcr.microsoft.com/devcontainers/typescript-node` on Node 26, or `node:26-bookworm`
  - `postCreateCommand: npm ci && npx playwright install --with-deps chromium`
  - `containerEnv: { "PARLAY_OFFLINE": "1" }`
  - forward port 5173
  - commit `devcontainer-lock.json` if features are used [15][16]
- [x] Add deterministic agent hooks that block paid entrypoints unless Ben approves in the session:
  - **Claude Code** (`.claude/settings.json`): a `PreToolUse` Bash hook that denies `npm run slate`, `npm start -- <date>`, `npm run review -- fetch` and `PARLAY_OFFLINE=0` [17].
  - **Cursor:** use the equivalent hooks or permissions if supported. Otherwise rely on the code gate from Phase 1.
  - Document the result in ADR 0006.
  - [x] Follow-up (2026-12-15, `agent-friendly-followups` branch): Cursor output-schema fix. `.cursor/hooks/block-paid.sh` translates the shared Claude script's deny into Cursor's `preToolUse` `{permission, user_message, agent_message}` schema with an explicit allow otherwise (the Claude script alone emitted the wrong schema for Cursor); pinned by `test/hook-paid.test.ts`. Live verification in a Cursor agent session is still outstanding — the installed `cursor agent` CLI reports itself outdated with no headless hook test mode — and is recorded in ADR 0006, not claimed here.
- [x] Optional; decide at implementation from Lefthook's current docs: wire Lefthook's beta `ai:` "Stop → check" hook [18]. Skip it if it is still beta-only.
- [x] CHANGELOG entry (CST).

**Acceptance:**
- In a fresh devcontainer, `npm run check:full` is green without network to TypeSafe, Autojev or Odds.
- The hook blocks `npm run slate -- 2026-12-20` in Claude Code.

---

## 6. Non-goals (decided)
- **No monorepo or workspaces.** It is one package with one `package.json`, and flat domain folders work. Nested AGENTS.md gives the scoping benefit without the churn.
- **No `llms.txt`.** It is a proposal for websites. Our consumers are coding agents that read AGENTS.md, and a 2026 study found almost no AI fetches of published files [9][10].
- **No repo MCP server.** Agents already use the shell, git and the GitHub connector. Revisit only if Analytics needs agent queries.
- **No `exactOptionalPropertyTypes`.** It would mean 51 errors of mostly `undefined` churn with low bug yield.
- **No new frameworks, no ORM, no change to Vite, React, Fastify or node:test.**
- **No gate, risk-table, prompt, evidence or decision-logic change.** No UI redesign; the UI refinement plan owns that.
- **No `CLAUDE.md`, `.cursor/rules` or Copilot instruction files that duplicate AGENTS.md.**

---

## 7. Risks
- **Rename churn against open PRs.** Phase 3 and Phase 5 touch many paths. Do them only when no other PR is open, or rebase those PRs right after.
- **The offline gate could break prod if mis-set.** `PARLAY_OFFLINE` defaults to off. Add a server startup log line: "Offline mode: on/off".
- **Node 26 regressions.** Phase 3 runs `check:full` on 26 before switching CI.

---

## 8. Definition of done (whole plan)
- [x] All phases ticked, with one CHANGELOG entry each (CST headings).
- [x] `npm run check` ≤ 45 s and `npm run check:full` green locally and in CI.
- [x] Golden risk-50 parity is identical to the Phase 0 baseline.
- [x] Root AGENTS.md ≤ 150 lines and ≤ 16 KiB, with the preserved sentence intact (guard test green).
- [x] No paid call is possible with `PARLAY_OFFLINE=1` (gate test green).
- [x] Final metrics are appended to `docs/plans/agent-friendly-baseline.md` (before vs after).

---

## 9. Measurements to repeat at the end
AGENTS.md bytes, lines and longest line; tracked bytes; count of files over 500, 600 and 900 lines; knip issues; env names vs documented; `check` and `check:full` time; test counts per suite.

---

## 10. Sources (checked Dec 15, 2026)
1. **AGENTS.md:** https://agents.md/. Open format; nested files, nearest one wins; "used by over 60k open-source projects". Undated page.
2. Ted Neward, "AGENTS.md" notes, **Dec 2, 2026**: https://research.tedneward.com/ai/llm/specs/agentsmd.html. Nested files in monorepos, nearest takes precedence.
3. OpenAI, "Custom instructions with AGENTS.md" (Codex): https://learn.chatgpt.com/docs/agent-configuration/agents-md. Root-to-cwd discovery, `AGENTS.override.md`, and the combined limit `project_doc_max_bytes` = **32 KiB**. Undated docs page.
4. OpenAI Cookbook, "Iterating Development Workflows with Codex", **Aug 3, 2026**: https://developers.openai.com/cookbook/examples/codex/iterating-development-workflows-with-codex
5. Anthropic, "Best practices for Claude Code": https://code.claude.com/docs/en/best-practices. Deterministic (hooks, deny rules) vs non-deterministic (CLAUDE.md, skills) instructions. Undated docs page.
6. Anthropic, "How Claude remembers your project": https://code.claude.com/docs/en/memory. Claude can read AGENTS.md; "target under 200 lines per CLAUDE.md file"; path-scoped rules. Undated docs page.
7. Agent Skills specification: https://agentskills.io/specification. `SKILL.md` with `name` (≤64 chars) and `description` (≤1024 chars); optional `scripts/`, `references/`, `assets/`.
8. Anthropic, "Donating Agent Skills to the Agentic AI Foundation", **Oct 22, 2026**: https://www.anthropic.com/news/donating-agent-skills-to-the-agentic-ai-foundation. More than 70 platforms, including Cursor, have integrated Agent Skills.
9. llms.txt proposal v2.1: https://llmstxt.org/index.md. It is for websites.
10. Ahrefs, "We Analyzed 137K Sites: 97% of llms.txt Files Never Get Read": https://ahrefs.com/blog/llmstxt-study/. I did not open this page; the claim comes from the search result summary (May 2026 sample).
11. Cursor (Lee Robinson), "Best practices for coding with agents", **Jan 9, 2026**: https://cursor.com/blog/agent-best-practices. Rules are static context; skills are dynamic capabilities.
12. swarmz.net, "Give an AI Coding Agent a Fast Feedback Loop": https://swarmz.net/blog/fast-feedback-loop-for-an-ai-coding-agent. A single fast `check` under 60 s, with a slow tier for CI. I did not open this page; taken from the search summary.
13. MADR 4.0 template: https://adr.github.io/madr/ and https://raw.githubusercontent.com/adr/madr/4.0.0/template/adr-template.md
14. matklad, "ARCHITECTURE.md", **Feb 6, 2021** (still the reference pattern): https://matklad.github.io/2021/02/06/ARCHITECTURE.md.html
15. Dev Container spec, devcontainer.json reference: https://github.com/devcontainers/spec/blob/main/docs/specs/devcontainerjson-reference.md
16. Anthropic, "Development containers" (Claude Code): https://code.claude.com/docs/en/devcontainer
17. Anthropic, Claude Code hooks reference: https://code.claude.com/docs/en/hooks. `PreToolUse` can deny a Bash command.
18. Lefthook `ai` configuration (beta): https://lefthook.dev/configuration/ai/
19. Microsoft, "Announcing TypeScript 7.0", **Jul 8, 2026**: https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/. Native port, "10x faster"; the repo already uses 7.0.2.
20. knip, unused exports and configuration: https://knip.dev/typescript/unused-exports and https://knip.dev/reference/configuration
21. Biome v2 announcement: https://biomejs.dev/blog/biome-v2/
22. MCP specification 2025-11-25 (current stable revision found): https://modelcontextprotocol.io/specification/2025-11-25/index. Used to justify the MCP non-goal.

---

## 11. Kickoff prompt (paste into the implementing agent)

```text
You are implementing docs/plans/agent-friendly-repo-plan.md (a copy of agent_friendly_repo_plan.md) in BenCully/parlay-slate.

Hard rules. Never break these:
- No paid Jev/TypeSafe/Autojev/Odds API calls, ever. Never run "npm run slate", "npm start -- <date>", "npm run review -- fetch", or a real-engine web run. To look at the UI, use the fake engine: "npm run demo" (or scripts/e2e-server.ts before Phase 1 lands).
- Risk-50 behavior must stay identical to main. Run the golden parity test after every commit that touches engine code.
- Gates change only through the shared/risk.ts bounds. Never copy, move, or round a gate number.
- Root AGENTS.md must keep this sentence exactly: "Do not start a paid run to check the look. Browse a saved run that has boards. The home slate can open on an empty NFL tab."
- Do not merge, approve, review, or comment on any PR. Work only in your assigned linked worktree, on your assigned non-main branch (default: agent-friendly-followups), push only that branch, and let Ben open the PR.
- Never use "git commit --no-verify".

How to work:
0. Worktree check, before anything else: run "pwd", "git rev-parse --show-toplevel", "git branch --show-current" and "git worktree list".
   You must be in the assigned worktree (not the main checkout) on the assigned non-main branch, not detached HEAD. If you are on main, in the main checkout, or unsure which worktree is yours, stop and report those four outputs instead of working.
   Stay in that worktree for every command: never "git switch main", never "git stash" (the stash is shared by all worktrees), never "git worktree remove/add", and never edit files under the main checkout's path.
   Your worktree has no ".env" and no "node_modules/" of its own until you run "npm ci" there; never copy ".env" or secrets from the main checkout.
   Before "npm run demo" or e2e, pick free PARLAY_E2E_PORT / PARLAY_E2E_API_PORT values, since another worktree may hold 5173/8787.
1. Read the whole plan, AGENTS.md, and changelog.md/CHANGELOG.md first. Check "git log origin/main" for PR #35. If it is not merged, do only Phase 0's baseline and report.
2. Do the phases in order (0 to 6). Within a phase, make one commit per checkbox group. Tick the "- [ ]" boxes in the plan file in the same commit as the work.
3. After every commit, run "npm run check" (before Phase 1 exists: "npm run typecheck && npm test && npm run test:api"). Before ending each phase, run the full suite ("npm run check:full", or all six scripts) and the golden parity test.
4. End every phase with one CHANGELOG entry at the top. Head it with America/Chicago time and offset, for example "## 2026-12-16T09:30:00-06:00". State what changed, that risk-50 output is unchanged, and the real test counts.
5. Measure, don't guess: record before and after numbers in docs/plans/agent-friendly-baseline.md.
6. If a step would change behavior, gates, prompts, or how the UI looks, stop and add a note under "Open questions" in the plan instead.

Report back after each phase:
- worktree path and branch worked in (and confirmation that main checkout was not touched)
- commits (SHA and subject)
- boxes ticked
- test counts and timings
- the parity result
- AGENTS.md bytes and lines
- anything skipped, with the reason
```
