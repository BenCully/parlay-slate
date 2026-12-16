# Architecture

Parlay Slate builds one day of betting boards (Games and Props per league),
asks a decision model about each favorite, and saves the slate as JSON for
the terminal screen, the web app, and Review. This is the codemap: where
things live, how a run flows, and the invariants that must not break.

## The run pipeline

1. **Windows.** `slate/window.ts` turns a date (or the no-date ESPN
   scoreboard rule per sport) into an Eastern window. A date argument is
   one Eastern day for every sport.
2. **Prices.** `odds/cache.ts` (`oddsGet`) serves cache hits, `odds=`
   replays, or a live read: merged direct books (default), one named book,
   or FanDuel for Formula 1. Live reads pass the offline gate
   (`core/network.ts`, `odds/http.ts`).
3. **Favorites.** `slate/board/index.ts` (modules in `slate/board/`) keeps moneyline favorites at or above
   the run's favorite floor (posted price, vig included), then builds
   spread/total rows beside them. `props/board.ts` (+ `props/lines|rows|decisions|types.ts`) builds prop rows from
   ESPN game logs.
4. **Briefs.** `espn/evidence.ts` (`createEvidence(base, style)`) builds the
   facts text. Soccer adds FotMob table/xG/unavailable players; F1 adds
   driver standings and recent points.
5. **Decisions.** `decisions/judge.ts` reranks briefs, then verifies claims
   (games one per request, props chunked at 50). Slip text is `Take` /
   `Lean` / `Pass` by verdict and the run's verify gate; a contradicted
   spread flip saves separately as `derivedFrom: 'spread-flip'`.
6. **Tickets.** Moneyline-only, one leg per game, ranked by the product of
   market implied probabilities; sizes and count come from the risk level.
7. **Save.** `core/run.ts` (`executeSlate`) runs headlessly for the CLI and
   the web worker. `scripts/parlays.ts` rewrites `runs/last-run.json` after
   each sport (temp file + rename), then writes
   `snapshots/<day>-<model>.json` (archiving the previous same day+model)
   and opens the screen.
8. **Review (separate).** `review/import.ts` indexes saved slates into
   SQLite; grading reads ESPN finals. Review never feeds back into a run.

## Codemap

| Dir | Owns | Entrypoints / key types |
|---|---|---|
| `scripts/` | npm entry files | `start.ts` (launcher or `runSlate`), `parlays.ts` (`runSlate`), `tui.ts`, `view.ts`, `compare.ts`, `odds-days.ts`, `clear-snapshots.ts`, `review.ts`, `demo.ts` (fake-engine seeded server) |
| `core/` | Headless run, paths, progress, risk env, offline gate | `run.ts` (`executeSlate`, `RunOutcome`), `network.ts` (`assertNetworkAllowed`), `risk-env.ts` (only reader of `PARLAY_RISK_*`) |
| `sports/` | Sport/league definitions in screen order | `index.ts` (the list), `types.ts` (`Sport`, `BoardSource`); one folder per parent sport |
| `slate/` | Games board construction | `board/index.ts` (`buildBoard`; `legs|favorites|verify|decisions|tickets.ts` modules), `window.ts` (Eastern windows, scoreboard fetch) |
| `props/` | Props boards | `board.ts` (`loadPropBoard`; `lines|rows|decisions|types.ts` modules) |
| `decisions/` | Jev / Tail-Jev rerank and verify | `judge.ts` (`rerank`, `verify`, `assertTailnetBase`, prompt versions) |
| `intelligence/` | Pasted-slip analysis (own fixed take bar) | `judge.ts` (`jevClient`, `tailClient`, `clientFor`), `url-guard.ts` (share-link SSRF guard) |
| `odds/` | Books, cache, quota | `cache.ts` (`oddsGet`), `books.ts` (order), `http.ts` (`fetchJson`, gated), `fanduel/` (parse/props/outright/index) |
| `espn/` | ESPN evidence, players, caches | `evidence.ts` (`createEvidence` + per-sport styles), `players.ts`, `cache.ts` (18h / injuries 3h) |
| `shared/` | Browser-safe contracts (no Node imports) | `saved-slate.ts` (`SavedSlate`), `contracts.ts` (API DTOs), `risk.ts` (only gate numbers), `parlay-math.ts` |
| `server/` | Local Fastify API + forked worker | `index.ts`, `app.ts`, `routes/` (runs/saved/review groups), `jobs.ts` (worker env allow-list), `fake-engine.ts`, `auth.ts` |
| `ui/` | Terminal screen | `screen.ts` (`SavedSlate` -> tabs), `table.ts` (alt screen) |
| `web/` | Vite/React app | `src/main.tsx`, `features/intelligence/` (page + leg-model/RecentSlips/LegEditor), `e2e/` (Playwright against `scripts/demo.ts`) |
| `review/` | SQLite index, grading, analytics | `db.ts`, `migrations.ts`, `import.ts`, routes under `server/routes/` (composed by `server/review-routes.ts`) |
| `test/` | `node:test` suites + fixtures | `board.test.ts`, `unit/*.test.ts` topic suites, `golden-board.test.ts`, `risk-parity.test.ts`, `setup/offline.mjs` preload |

## Sports

Parent tabs in screen order (`sports/index.ts`). Each league has Games and
Props tabs; a parent with one league still shows it. `BoardSource.profile`
is `null` when a Props tab is a note with no prop request.

| Parent | Leagues (odds key) | Moneyline | Props |
|---|---|---|---|
| Football | NFL `americanfootball_nfl`, NCAA `americanfootball_ncaaf` (FBS) | 2-way | Shared NFL list; NCAA reuses it. ESPN short names in slips. |
| Soccer | EPL, Champions League, La Liga, Serie A, Bundesliga, Ligue 1 (`fra.1`), MLS (`usa.1`) | 3-way; skip Draw/Tie | Anytime goal, shots, shots on target, assists, one card. Champions League is a note (US books post none). |
| Hockey | NHL `icehockey_nhl`, NCAA men's `icehockey_ncaah`, women's `icehockey_wncaah` | 2-way incl. OT | NHL list (goal/points/shots/assists + goalie saves or PP points). College tabs are notes. |
| Basketball | NBA `basketball_nba`, NCAA men's `basketball_ncaab`, women's `basketball_wncaab` | 2-way | NBA list for all three. |
| Baseball | MLB `baseball_mlb` | 2-way | Hits, HRs, RBIs, pitcher Ks + total bases or stolen bases. |
| Formula 1 | `motorsport_f1`, FanDuel only | One bet per driver: win, then top-2, then podium (hardest clearing the floor) | Note only; no spread/total either. |

No-date windows: college football and NHL/NBA/MLB use the ESPN scoreboard
from 1h before the first game still ahead to 6h after the last (empty ->
1 Eastern day); soccer uses +4 days past the last game ahead (rest of the
matchweek; empty -> 4 Eastern days); F1 uses the race scoreboard -1h/+6h.
A finished game never sets the window. Queries ask which team (or driver)
is very likely to win; see each sport file for its exact wording.

## Invariants

- **JSON slates are the source of truth.** `runs/last-run.json` is the
  latest slate; `snapshots/<day>-<model>.json` are dated saves. SQLite
  Review and the web UI are indexes/views over that JSON. The NFL league
  is copied to the top-level fields so old readers still open.
- **Gates only from `shared/risk.ts`.** `resolveRiskPolicy` + bounds;
  runs record level, policy version, and per-decision gates. Pre-risk
  slates keep their own Review tier.
- **Offline gate.** `PARLAY_OFFLINE=1` blocks TypeSafe, Autojev, and book
  reads before network (`core/network.ts`); tests preload it, demo sets
  it, production never does.
- **Worker env allow-list.** The forked worker always gets
  `PARLAY_REVIEW_DB=0` and never risk env or keys it does not need.
- **One lock.** `runs/slate.lock` (pid + token) serializes CLI and worker
  runs; stale (>12h or dead pid) locks are taken over; release only on
  token match.
- **Cache before network.** Repeat runs reuse `odds-cache/` and
  `espn-cache/`; failures are not cached; ESPN scoreboard fetches every run.
- **Board failures are tabs, not crashes.** A thrown board becomes an
  error tab and the run continues; a failed decision call leaves its row
  `No call` with the error in the board note.
- **No secret in output.** Keys live in gitignored `.env`; errors scrub
  URLs, keys, and tailnet addresses (`scripts/scrub.ts`).

## Boundaries

- Web <-> server: DTOs in `shared/contracts.ts`; saved shapes in
  `shared/saved-slate.ts` (Zod-validated at the API edge).
- Engine <-> browser: only `shared/` crosses. `web/tsconfig.json`
  typechecks the browser plus `shared/`; root tsconfig excludes `web/`
  and `build/`. Imports are NodeNext (`.js` suffixes).
- Server -> engine: `core/run.ts` is the shared headless walk; the worker
  is a fork, never an import of the CLI.
- Gitignored runtime dirs: `runs/`, `snapshots/`, `odds-cache/`,
  `espn-cache/`, `local-scratch/`, `.env`, `.env.settings`.
- Deploy: multi-stage `node:26-bookworm` Dockerfile (`npm run build:web`,
  then `build/server/index.js` on 8787, data under `/data`).
