# Parlays

Parlay finder for football, soccer, hockey, basketball, baseball, and
Formula 1. Private ESM package; Node per `engines` in `package.json`.
Prices come from the books, never from a paid odds feed.

## Hard rules

- **No paid runs, ever.** No `npm run slate`, dated `npm start`, real-engine
  web run, or `npm run review -- fetch`. `PARLAY_OFFLINE=1` blocks paid
  calls in code (`core/network.ts`); check, demo, and tests set it.
- Do not start a paid run to check the look. Browse a saved run that has boards. The home slate can open on an empty NFL tab.
- **Gates change only through risk.** `shared/risk.ts` is the only place
  gate numbers live. Never move, copy, or round a gate number, and never
  change the level, table, bounds, or default to force a ticket.
- **No secrets in output.** Never print `.env`, a key, or a URL containing
  a key. Odds failures report status and the API message only.
- **Changelog in the same change.** One entry per change, CST heading
  (see Changelog below and the `changelog-entry` skill).
- Never use `--no-verify` on a commit. Do not commit or push unless asked.
- Imports are NodeNext with `.js` suffixes; `verbatimModuleSyntax` is on.

## Commands

```bash
npm run check       # typecheck + unit + API tests, offline (~35s). After every change
npm run check:full  # check + web tests + build + gzip budgets + e2e. Before a PR
npm run demo        # seeded saved runs on the fake engine, offline (127.0.0.1:5173)
npm test -- --test-name-pattern=<name>  # one unit test by name pattern

npm start                     # terminal: launcher. Pipe: current slate, no launcher
npm start -- --no-splash      # launcher, skip the logo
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

## Risk level

Each run carries a level 0-100 (default 50) chosen by the user in the run
request: `risk=` on the CLI, the TUI Risk row, or the web New run form.
`resolveRiskPolicy(level)` in `shared/risk.ts` returns the gates;
`assertPolicyWithinBounds` rejects anything outside the fixed bounds
(floors 0.50-0.70, rerank top 6-12, verify 0.70-0.90, 2-4 leg tickets,
4-20 tickets, prop sample 3-5). Level 50 gives the documented defaults:
favorite and rerank floors 0.60 with rerank top 8, verify gate 0.80,
2- and 3-leg tickets (top 10), 3-game prop sample. Every pick stays a
market favorite. A level changes gates only, never questions, evidence,
or prompt-version meaning. Every run records its level and resolved gates
on the slate, in the manifest, and per decision; slates with no `risk`
block are pre-risk (Review shows `Pre-risk`, its own tier). Changing the
table, bounds, default, or `PARLAY_RISK_MAX` needs the user's approval,
and bumps `RISK_POLICY_VERSION` plus `test/fixtures/risk-table.json`.
Only `core/risk-env.ts` reads `PARLAY_RISK_DEFAULT` / `PARLAY_RISK_MAX`;
server and TUI validate them once at startup. Details: `review/AGENTS.md`.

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
| Full history of changes | `changelog.md` (renamed `CHANGELOG.md` in Phase 3) |

Nearest `AGENTS.md` wins for its directory; do not repeat these root rules
in nested files. There is no `CLAUDE.md` or `.cursor/rules` duplicate.

## Changelog

`CHANGELOG.md` (renamed in Phase 3 of the agent-friendly plan; until then
`changelog.md`) is the single change log, newest first, one entry per
phase or change. Headings are America/Chicago ISO with offset:
`## YYYY-MM-DDTHH:MM:SS-06:00` (`-05:00` in daylight time); older UTC
headings stay as written, and entries older than 60 days move to
`docs/changelog/YYYY-MM.md`. State what changed, any behavior change,
that risk-50 output is unchanged (or how it changed), and real test
counts. No secrets or key-containing URLs. Docs-only, typecheck-only, or
comment edits get no entry. The `changelog-entry` skill has the format.

## Done means

- `npm run check` green (and `check:full` before a PR or phase end).
- Golden parity green (`test/golden-board.test.ts`,
  `test/risk-parity.test.ts`) after any engine-touching change; risk-50
  output identical unless the change itself is the point.
- Changelog entry added; plan boxes ticked in the same commit as the work.
- No paid call was made to verify anything.
