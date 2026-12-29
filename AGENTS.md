# Parlays

Parlay finder for football, soccer, hockey, basketball, baseball, and
Formula 1. Private ESM package; Node per `engines` in `package.json`.
Prices come from the books, never from a paid odds feed.

## Hard rules

- **No paid runs, ever.** No `npm run slate`, dated `npm start`, real-engine
  web run, or `npm run review -- fetch`. `PARLAY_OFFLINE=1` blocks paid
  calls in code (`core/network.ts`); check, demo, and tests set it.
- Do not start a paid run to check the look. Browse a saved run that has boards. The home slate can open on an empty NFL tab.
- **Gates change only through risk.** `shared/risk.ts` is the only place gate numbers live. Never move,
  copy, or round a gate number, and never change the level, table, bounds, or default to force a ticket.
  Only the user's chosen level may move a gate: an agent, a default, an env var, a remembered value, or a
  suggestion must not move one to force a ticket or make a check pass.
- **No secrets in output.** Never print `.env`, a key, or a URL containing
  a key. Odds failures report status and the API message only.
- **Changelog in the same change.** One entry per change, CST heading
  (see Changelog below and the `changelog-entry` skill).
- Never use `--no-verify` on a commit. Do not commit or push unless asked. Pre-push runs `npm run check`;
  `LEFTHOOK=0 git push` is the documented local opt-out (CI still gates).
- Linked worktrees go in `/Users/bencully/BensCodeStuff/_worktrees/<name>`. Do not add a checkout beside this repo or elsewhere in BensCodeStuff.
- Imports are NodeNext with `.js` suffixes; `verbatimModuleSyntax` is on.

## Commands

```bash
npm run check       # typecheck + unit + API tests, offline (~35s). After every change
npm run check:full  # check + web tests + build + gzip budgets + e2e. Before a PR
npm run demo        # seeded saved runs on the fake engine, offline (127.0.0.1:5173)
npm test -- --test-name-pattern=<name>  # one unit test by name pattern

npm start                     # terminal: launcher. Pipe: current slate, no launcher
npm start -- --no-splash      # launcher, skip the logo
npm start -- --fresh          # ignore the odds cache, read the books again
npm start -- --slate          # force a direct run, skip the launcher
npm start -- --tui [date]     # launcher with that date filled in
npm run tui                   # launcher only; exits 1 without a terminal
npm start -- YYYY-MM-DD       # one America/New_York day (model=/risk= may sit anywhere)
npm start -- odds=YYYY-MM-DD  # replay prices saved that Eastern day; no live fetch
npm run slate                 # current slate, skip games already kicked off
npm run view                  # replay runs/last-run.json (or snapshots/<name>.json)
npm run compare -- YYYY-MM-DD # jev beside tail-jev snapshots; no API calls
npm run odds                  # list saved odds days; no API calls
npm run clear-snapshots       # delete snapshots/, leave runs/ and odds-cache/
npm run review -- import|report|backup|playbook  # local Review DB (fetch grades finished games)
npm run dev:web               # local API + Vite (5173/8787)
npm run build:web             # compile API and build browser assets
npm run web                   # serve the built app (8787)
```

- `model=jev` (default, TypeSafe) or `model=tail-jev` (Autojev). `risk=` is
  a whole number 0-100; omitted uses `PARLAY_RISK_DEFAULT`, never a
  remembered value. Keys live in gitignored `.env` (`TYPESAFE_API_KEY`;
  `AUTOJEV_URL`, `AUTOJEV_API_KEY` for tail-jev); cache settings in
  `.env.settings` (see the `.example` files). `.env` loads after
  `.env.settings`; the shell wins over both.
- `PARLAY_E2E_PORT` / `PARLAY_E2E_API_PORT` move demo/e2e off 5173/8787
  when another checkout's dev server holds them.
- Do not combine `odds=` with a slate date or `--fresh`. A replay throws
  instead of fetching when that day has no save for the active source.
- `PARLAY_SLATE_NO_ANIM` set to anything but `0` holds the launcher logo still. The options screen does not
  hold `runs/slate.lock`; last-used options live in `runs/tui-settings.json`, and no risk choice is saved
  there. `runs/slate.lock` holds the run pid with token-checked release: a lock with no pid gets two seconds
  of grace before takeover, and a dead pid or a start over 12 hours old is taken over at once.

## Risk level

Each run carries a level 0-100 (default 50) chosen by the user in the run request: `risk=` on the CLI, the
TUI Risk row, or the web New run form. `resolveRiskPolicy(level)` in `shared/risk.ts` returns the gates;
`assertPolicyWithinBounds` rejects anything outside the fixed bounds (floors 0.50-0.70, rerank top 6-12,
verify 0.70-0.90, 2-4 leg tickets, 4-20 tickets, prop sample 3-5; ticket edges: 2 legs only below 20, 4 legs
only from 70). Level 50 gives the documented defaults: favorite and rerank floors 0.60 with rerank top 8,
verify gate 0.80, 2- and 3-leg tickets (top 10), 3-game prop sample. Every pick stays a market favorite.

| Level | Favorite | Rerank | Rerank top | Verify | Ticket legs | Tickets | Prop sample |
|---|---|---|---|---|---|---|---|
| 0 | 0.70 | 0.70 | 6 | 0.90 | 2 | 4 | 5 |
| 25 | 0.65 | 0.65 | 7 | 0.85 | 2-3 | 7 | 4 |
| 50 | 0.60 | 0.60 | 8 | 0.80 | 2-3 | 10 | 3 |
| 75 | 0.55 | 0.55 | 10 | 0.75 | 2-4 | 15 | 3 |
| 100 | 0.50 | 0.50 | 12 | 0.70 | 2-4 | 20 | 3 |

A level changes gates only, never questions, evidence, or prompt-version meaning. Intelligence keeps its own
fixed 0.80 take bar. Every run records its level and resolved gates on the slate, in the manifest, and per
decision; slates with no `risk` block are pre-risk (Review shows `Pre-risk`, its own tier). Changing the
table, bounds, default, or `PARLAY_RISK_MAX` needs the user's approval, and bumps `RISK_POLICY_VERSION` plus
`test/fixtures/risk-table.json`. Only `core/risk-env.ts` reads `PARLAY_RISK_DEFAULT` / `PARLAY_RISK_MAX`;
server and TUI validate them once at startup. `PARLAY_RISK_DEFAULT` defaults to 50 and `PARLAY_RISK_MAX` to
100; a malformed MAX throws at startup instead of silently lowering the ceiling. The TUI and web form start
at the default and persist no risk choice. Details: `review/AGENTS.md`.

## Board rules (do not drift)

- A day with no qualifying ticket prints `No parlay`. The Decision cell shows the relevance score; a favorite
  that clears the floor but misses the rerank top count says so.
- Props: if a book did not post a star, show the best line it did post; never invent a player. The extra prop
  stays on a featured player or the kicker, never a tiny under (such as a backup under 1.5 receptions), and
  prefers a price of 0.60 or better when one is posted.
- Anytime-touchdown evidence is rushing plus receiving touchdowns only; passing touchdowns are not scores for
  the passer. Healthy scratches (`Out` plus coach's decision, rest, or not injury related) are dropped.
- Soccer briefs add FotMob (league ids 47, 42, 87, 55, 54, 53, 130; MLS uses the overall table when FotMob
  also posts a conference table). A FotMob miss leaves the ESPN brief unchanged.
- NHL goalies and MLB probable pitchers are read unless `PARLAY_STARTERS=0`. A sentence is added to the
  evidence only when the run passes `starters=on`. With that off, evidence text is unchanged. A missed lookup
  is recorded unavailable and does not fail the run.

## Where to look

| Need | Go to |
|---|---|
| Architecture, codemap, pipeline, invariants | `docs/ARCHITECTURE.md` |
| Why a decision was made | `docs/adr/` (MADR 4) |
| Repeatable procedures | `.agents/skills/` (add-sport, browse-ui-offline, risk-parity-check, changelog-entry) |
| Odds, books, cache, credits | `odds/AGENTS.md` |
| Jev/Tail-Jev contract, prompts, tailnet guard | `decisions/AGENTS.md` |
| Review DB, migrations, analytics tiers | `review/AGENTS.md` |
| Local API, auth, worker, fake engine | `server/AGENTS.md` |
| Terminal screen contract | `ui/AGENTS.md` |
| Web UI polish, budgets, screenshots | `web/AGENTS.md` |
| Active plans and refactor baseline | `docs/plans/` |
| Full history of changes | `CHANGELOG.md` |

Nearest `AGENTS.md` wins for its directory; do not repeat these root rules
in nested files. There is no `CLAUDE.md` or `.cursor/rules` duplicate.

## Changelog

`CHANGELOG.md` is the single change log, newest first, one entry per
phase or change. Headings are America/Chicago ISO with offset:
`## YYYY-MM-DDTHH:MM:SS-06:00` (`-05:00` in daylight time); older UTC
headings stay as written, and entries older than 60 days move to
`docs/changelog/YYYY-MM.md`. State what changed, any behavior change,
that risk-50 output is unchanged (or how it changed), and real test
counts. No secrets or key-containing URLs. Docs-only, typecheck-only, or
comment edits get no entry. The `changelog-entry` skill has the format.
Once per clone, run `git config blame.ignoreRevsFile .git-blame-ignore-revs` so the formatter stays out of blame.

## Done means

- `npm run check` green (and `check:full` before a PR or phase end).
- Golden parity green (`test/golden-board.test.ts`,
  `test/risk-parity.test.ts`) after any engine-touching change; risk-50
  output identical unless the change itself is the point.
- Changelog entry added; plan boxes ticked in the same commit as the work.
- No paid call was made to verify anything.
