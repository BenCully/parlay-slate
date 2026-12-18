# UI audit — flows + performance (Parlay Slate web app)

Cross-cutting audit of the 5 end-to-end journeys plus boot-failure and empty-board paths,
on the fake engine only. No paid Jev/LLM run was started; **Start analysis** was pressed
only against `scripts/e2e-server.ts` (`PARLAY_ENGINE=fake`, `PARLAY_FAKE_MS=4000`).
No code was changed. Audit scripts: `local-scratch/flows-walk.mjs`, `flows-walk2.mjs`,
`flows-prod-timing.mjs`, `flows-800probe.mjs` (gitignored scratch).

## Method and caveats

- Walked with Playwright (Chromium, viewport 1440x900; scroll probe at 1440x500) against
  `http://127.0.0.1:5173` (Vite dev + fake API). Structured fixture run:
  `run_e2e0e2e0e2e0e2e0e2e0e2e0e2e0e2e0` (`scripts/e2e-server.ts:19,46-192`).
- Click counts are actions actually performed by the script (locator click / select /
  fill / radio check). Keystrokes count characters filled/typed.
- **The fake server is shared.** Other audit agents started fake runs during this walk
  (`run_4bf3a795…` at 22:48, then this walk's own `run_6c93c736…` at 22:52), so the
  home/latest slate changed mid-walk. The structured run id above was stable throughout.
  Review grading on the shared fake DB was partly pre-settled by earlier agents.
- Production timings were measured separately against the existing `build/web` output
  served on port 8799 with the fake server's temp data root, **GET requests only**
  (verified: 0 non-GET requests), then the probe server was stopped. The prod server
  refuses the fake engine outside tests, and no run was started there.
- Bundle sizes re-measured on disk from `build/web/assets` (build timestamp Dec 15 21:44)
  with `gzip -c`, comparable to the CI budget script (`.github/workflows/check.yml:36`).

## Perf table — route load (heading visible)

Median of 3 full-page loads per route. Dev = Vite dev server on 5173; Prod = built
assets on 8799. "Heading visible" = first matching `<h1>` visible, from navigation start.

| Route | Dev median | Prod cold (1st) | Prod warm median | Lazy chunk (gz B) |
|---|---:|---:|---:|---:|
| `/` | 112 ms | 229 ms | 46 ms | — (eager) |
| `/runs` | 106 ms | 57 ms | 41 ms | — |
| `/runs/<structured>` | 104 ms | 67 ms | 40 ms | — (+crest chunks) |
| `/runs/new` | 80 ms | 56 ms | 39 ms | — |
| `/saved-odds` | 46 ms | 46 ms | 39 ms | — |
| `/settings` | 99 ms | 41 ms | 41 ms | — |
| `/nope-404` | 68 ms | 20 ms | 18 ms | — |
| `/parlay-intelligence` | 799 ms | 332 ms | 800 ms | 8,498 (+css 2,350, parlay-math 870) |
| `/review` | 800 ms | 322 ms | 798 ms | 4,945 |
| `/compare` | 802 ms | 811 ms | 800 ms | 4,030 (+css 1,278) |
| `/analytics` | 803 ms | 813 ms | 799 ms | 4,144 (+charts 2,675) |
| `/analytics/football` | 802 ms | 822 ms | 797 ms | 3,585 (+charts) |
| `/review/runs/<id>` | 801 ms | 806 ms | 800 ms | 4,803 |

Eager routes: 18–112 ms everywhere. Lazy routes (`App.tsx:10-15` `React.lazy`):
~800 ms heading-visible on **both** dev and prod, every warm repeat. In-app link
navigation (rail click, no page reload) to the Analytics `<h1>`: **352 ms** (n=1 probe).
All analytics/review/compare API endpoints answered in 1–3 ms by curl (warm), and the
chunks are ≤28 KB raw, so the ~800 ms is client-side; mechanism unverified (see PERF-01).

Structured slate render (dev, cold goto): "2 shown" at 102–226 ms across runs,
Take row visible at 106–230 ms. Filter response on the structured board (no fixed waits):
Action select → "1 of 2 shown" in **45 ms**; Search fill → count update in **18 ms**
(the list filters on the draft immediately; the URL commit is debounced 150 ms,
`SlateRoute.tsx:218-223`).

### Bundle sizes on disk (`build/web/assets`, `gzip -c`)

| Chunk | Raw B | gz B | Note |
|---|---:|---:|---|
| `index-*.js` | 431,582 | 132,589 | CI budget 175,000 (`check.yml:52`) — 76% used |
| `index-*.css` | 58,917 | 11,821 | paid by every route |
| `ncaa-*.js` (crest data) | 65,394 | 19,909 | largest lazy chunk; league-scoped |
| `ParlayIntelligenceView-*.js` | 28,070 | 8,498 | |
| `ReviewPage-*.js` | 16,938 | 4,945 | review token total 9,748 / 12,000 budget (81%) |
| `RunReviewPage-*.js` | 14,847 | 4,803 | |
| `AnalyticsPage-*.js` | 14,506 | 4,144 | analytics token total 7,729 / 35,000 |
| `SportAnalyticsPage-*.js` | 13,380 | 3,585 | |
| `ComparePage-*.js` | 12,021 | 4,030 | compare budget 12,000 |
| `charts-*.js` + css | 7,968 + 3,525 | 2,675 + 1,201 | analytics routes |
| crest chunks (nfl/nhl/nba/mlb/mls/…) | 851–3,329 each | 493–1,349 each | per-league dynamic imports |

First load on any route pays index JS+CSS = **144,410 gz B** before route chunks.
All CI gzip budgets pass on the current build.

### 480-row board

No 480-row board exists on the fake fixture (structured slate has 5 decisions), so no
browser measurement was possible. Existing evidence is jsdom only: the test
`filters a large board without asking for a new run` (`web/src/features/format.test.tsx:350`)
carries an explicit 20 s timeout after CI timing out at the 5 s default (changelog
2026-12-16 entry, `changelog.md:27`). Locally today the whole file (that 1 test run,
16 skipped) finished in 3.74 s. Browser render/filter time at 480 rows remains
**unmeasured** — see PERF-03.

## Journey 1 — pick risk → build slate (fake run)

Steps as walked (from `/runs/new`): click **Conservative 25** preset → Start analysis
(fake) → RunProgress → board. **2 clicks, 0 keystrokes** (3 clicks from the Slate page,
adding the *New run* link). Risk field read back `25` before submit; the finished fake
board shows the risk-25 gates (Implied gate 65%, Relevance gate 0.65), so the preset
flowed through `shared/risk.ts` unchanged. RunProgress visible ~1 s after preset click
(includes page settle); board visible **5,287 ms** after script start, of which
`PARLAY_FAKE_MS=4000` is fake-engine delay (`scripts/e2e-server.ts:233`) — not app perf.
Progress lists all 17 league boards as Queued before the first board saves.

Dead ends / costs:
- Arriving via `/runs` there is **no New run link** (count 0 observed live). Return path
  is rail *Slate* → *New run* = 2 extra clicks. See FLOW-03.
- Risk/other form state does not survive a detour (Journey 1b below, FLOW-02).

## Journey 2 — review tickets (leg → inspector → back)

From the structured run: **Tickets** tab → click **Leg 1** (Coastal Ravens) → inspector
dialog (GATES visualizer, odds/evidence) → **Escape**. As walked (tickets URL preloaded):
**1 click + 1 key**. From a Games landing add the Tickets tab click: **2 clicks + 1 key**.
After Escape the dialog closed and focus returned to the Leg 1 button (observed).
Empty path is clean: NCAA Tickets shows "0 tickets / No tickets in this slate" with a
next-step line. No dead end found in this journey.

## Journey 3 — check results (grade via Review run page)

Steps: `/review` → **Open review** → **Fetch outcomes** → **Set result** on first pending
leg (Harbor FC row this run; Coastal Ravens was already settled by an earlier agent on
the shared fake DB) → OutcomeDialog: check **Loss** radio → fill required note
(31 keystrokes) → **Save result**. **6 clicks, 31 keystrokes.** Dialog opened and closed
on save. Caveats: *Fetch outcomes* status text was empty this run (0 newly settled —
legs already fetched by prior agents), and no explicit "saved" status text was captured
after Save (see FLOW-07 note). Manual grading itself worked end-to-end on the fake DB.

## Journey 4 — read analytics (overview → sport → breakdowns/CSV)

Steps: change breakdown **Dimension** select → click **Football** sport card →
**Export CSV** (sport page, download `analytics.csv`, 369 B) → breadcrumb **Analytics**
→ **Export CSV** (overview, download `analytics.csv`, 459 B). **5 clicks, 0 keystrokes.**
Both CSVs download fine; both are named `analytics.csv`, so saving both overwrites —
suggest a sport-scoped filename on the sport page (`AnalyticsPage.tsx:187`,
`SportAnalyticsPage.tsx:142` build the hrefs server-side). 4 of 6 sport cards on the
fake data show "No graded picks in this range" but still link to (mostly empty) sport
pages. Breakdown dimension is lost on navigate-away (FLOW-05).

## Journey 5 — compare two runs + replay saved odds into New run

Compare: `/runs` → card **Compare** ghost → lands on `/compare?left=<id>` (preselect
works, `RunHistory.tsx:183`) → select **Right** = other run. **2 clicks.** Result on the
fake pair: "The odds days differ. The saved sports differ. No rows were comparable…"
with 6 "One missing" rows — correct behaviour for unlike saves, but note the URL after
selecting Right is still only `?left=…`: **Right is never written to the URL** and is
lost on refresh or bare return (right select read back empty). See FLOW-01.

Saved odds: on the fake fixture `/saved-odds` is always empty ("No saved odds yet",
0 Replay buttons) because `scripts/e2e-server.ts` seeds no odds-cache files
(`ODDS_CACHE_DIR` set at line 236, never written). The Replay target itself works:
direct `/runs/new?mode=odds-replay&oddsDay=2026-11-22&source=books` prefilled Mode,
Odds save day and Source (the URL shape built at `SavedOddsView.tsx:72`). Journey
half-unreachable in e2e — FLOW-08.

## Boot failure and empty paths

- Boot failure (bootstrap aborted via route interception): `/` and `/runs/new` show the
  full StateView "The API is disconnected. Start it with `npm run dev:web` or
  `npm run web`." + *Try again* (`App.tsx:27,41`); retry while still down correctly
  stays on the error (recovery after server return not tested). `/analytics` is **not**
  boot-gated: it renders heading/filters with only the small disconnected banner
  (AppShell) — inconsistent failure anatomy (FLOW-09).
- Empty-NFL home: not reproduced on the fake fixture — `smartSelection`
  (`params.ts:29-35`) lands on the first league with a Take/ticket, and structured NFL
  has rows. The empty-board paths that do exist behave: `?sport=Hockey` on a save
  without Hockey shows "Hockey is not in this save / Nothing here was invented…"
  (`SlateView.tsx:434`), NFL Props shows its empty note, NCAA Tickets shows the empty
  tickets state. One confusion: on the Hockey empty page the run-wide count chips
  (Take 3 · Lean 1 · Tickets 1, from Football) still render directly above the empty
  state with no "run-wide" label in that spot (FLOW-08 companion note).

## State lost between tabs — matrix (all observed live unless marked code-only)

| State | Kept how | Survives bare rail return? | Evidence |
|---|---|---|---|
| Slate sport/league/view | URL params + localStorage per run | sport/league/view: yes if same run lands (stored view `last-view.ts:4-9`, written `SlateRoute.tsx:321`); **no** when rail *Slate* lands on a newer latest run | rail round-trip landed on `/` (different run), stored view null |
| Slate search / Action / sort / market | URL params only (`SlateRoute.tsx:167,309-375`) | **No** — bare `/` reset search `Coastal→''`, Action `take→''` | probe B; Back/refresh with URL kept restores |
| Board scroll | — | **No** — 300 → 0 (`AppShell.tsx:108-111` scrolls top on route change) | scroll probe |
| Runs filters | URL (`RunHistory.tsx:94,102`) | **No** on bare `/runs` (`status=succeeded→''`) | probe |
| Analytics filters | URL (`AnalyticsPage.tsx:96,116`) | kept only via URL | code |
| Analytics Dimension + Cards/Table mode | `useState` only (`AnalyticsPage.tsx:98-99`) | **No** — Dimension `Action→League` | probe |
| Review filters | URL (`ReviewPage.tsx:60,141`) | code-backed; not bare-return probed | code |
| Compare Left | URL preselect (`RunHistory.tsx:183`) | yes via URL | probe |
| Compare Right (+ Filter runs text) | `useState` (`ComparePage.tsx:117-121`) | **No** — read back empty | probe |
| New run Mode/Day/OddsDay/Source | URL-seeded on mount (`NewRunForm.tsx:119-123`) | yes if URL retained | direct replay probe |
| New run Model / Scope / Include props | `useState` (model hardcoded `'jev'`, `:122,124,126`) | **No** — props off→on, scope reset | probe |
| New run Risk | `useState('')`→server default (`NewRunForm.tsx:127-143`) | **No, by design** (AGENTS.md:125) — 25→50, 75→50 on reload, silently | probe + AGENTS.md |
| Intelligence paste text | `useState` (`ParlayIntelligenceView.tsx:65`) | **No** — filled draft empty after rail round-trip | probe |
| Intelligence leg edits/checks | module-level `editDrafts` Map (`:24,:278`) | survives in-app nav (code); lost on full reload (code) | code only — loading a real slip fetches off-localhost, not done |

## Findings

Severity: P0 blockers none. P1 = journey-breaking. P2 = state/effort loss on a main
journey. P3 = friction, inconsistency, or evidence gaps.

### FLOW-01 (P2) Compare Right selection never reaches the URL
- Evidence: after card-ghost preselect `?left=run_4bf3…`, selecting Right left the URL
  unchanged (`?left=…` only); bare return to `/compare` read Right back as empty.
- Code: `ComparePage.tsx:116-118` reads `left`/`right` from params once into `useState`;
  the file has no `setSearchParams` call.
- Fix: on left/right change, `setParams(..., {replace:true})` writing both (pattern at
  `RunHistory.tsx:94`). Keep the existing left≠right enable guard (`ComparePage.tsx:127`).
- Files: `web/src/features/compare/ComparePage.tsx`.

### FLOW-02 (P2) New run form silently resets everything except URL-seeded fields
- Evidence: preset Conservative (Risk 25) + Include props off → rail away/back →
  Risk `50`, Include props on; Aggressive 75 → full reload → `50`. Summary line changes
  ("Risk 25 / Props Off" → defaults) with no notice.
- Code: all fields are `useState` (`NewRunForm.tsx:119-128`); only mode/day/oddsDay/source
  are seeded from params (`:119-123`), model is hardcoded `'jev'` (`:122`).
- Risk reset is **intended** (AGENTS.md:125; `docs/web-app.md:59`; comment at
  `NewRunForm.tsx:127`) — this finding does not propose persisting risk anywhere
  (no local/session storage; that would break the risk rule). UX cost is real though:
  a user who picks 75, checks the slate, and returns can submit at 50 unknowingly.
- Fix (UI only, gates untouched): (a) sync the non-risk fields (model, scope, include
  props, fresh) into URL params on change so a reload/detour restores them, as
  mode/day/source already do; (b) add a one-line hint by the Risk field when the form
  is opened from a draft URL: "Risk starts at Balanced 50 by design — set it again to
  move the gates." Files: `web/src/features/runs/NewRunForm.tsx`.

### FLOW-03 (P3) `/runs` catalog has no New run affordance
- Evidence: `getByRole('link',{name:'New run'})` count **0** on `/runs`; returning to
  the form costs rail Slate + New run (2 clicks). No `/runs/new` reference exists in
  `RunHistory.tsx`; links exist only on slate pages (`SlateRoute.tsx:85,103,265,355`).
- Fix: add a *New run* ButtonLink in the Runs header, same target/style as
  `SlateRoute.tsx:355`. Files: `web/src/features/runs/RunHistory.tsx`.

### FLOW-04 (P2) Rail "Slate" return loses the viewed run, filters, and scroll
- Evidence: with `?q=Coastal&action=take` on the structured run, rail Runs → rail Slate
  landed on bare `/` (latest run, not the viewed one), search/Action empty, scroll
  300→0. Browser Back/refresh with the URL kept does restore filters (URL-backed).
- Code: rail Slate links to `'/'` (`AppShell.tsx:28`); stored view keeps only
  sport/league/view per run (`last-view.ts:4-9`, `SlateRoute.tsx:321`); scroll reset at
  `AppShell.tsx:108-111` on every route change.
- Fix: (a) remember the last slate URL (path+params) in session storage and point the
  rail Slate link at it when the latest run is unchanged; and/or (b) extend the stored
  view with q/action/sort/market. Scroll restoration is the larger change — at minimum
  (a)+(b) remove the filter/run loss. Files: `web/src/app/AppShell.tsx`,
  `web/src/features/slate/last-view.ts`, `web/src/features/slate/SlateRoute.tsx`.

### FLOW-05 (P2) Analytics Dimension and Cards/Table mode are not in the URL
- Evidence: Dimension set to `Action` (URL still bare `/analytics`) → navigate away/back
  → Dimension back to `League`. Filters (From/To/Model/Scope/Risk) are URL-backed and
  kept; Dimension/mode are the odd ones out (`AnalyticsPage.tsx:98-99` `useState`,
  params synced only for filters at `:96,116`).
- Fix: sync `dimension` and `mode` via the existing `setParams(...,{replace:true})`
  path. Same pattern check for `SportAnalyticsPage.tsx:90` chart/table state (code-only,
  not probed). Files: `web/src/features/analytics/AnalyticsPage.tsx`,
  `SportAnalyticsPage.tsx`.

### FLOW-06 (P2) Intelligence: bad slip id fails silently; paste draft is lost on nav
- Evidence: `/parlay-intelligence/nonexistent-slip-id` rendered the identical empty
  paste form (same body length/text, "No saved slips yet", no not-found wording probed).
  A filled share-link draft was empty after a rail round-trip (in-app nav).
- Code: slip ids not matching `^slip_[a-f0-9]{16}$` reset state **and clear the error**
  (`ParlayIntelligenceView.tsx:118-127`); paste `text` is plain `useState` (`:65`), while
  leg edits survive in-app nav via the module `editDrafts` Map (`:24,:278`) — an
  asymmetry a user will feel as "it kept my leg edits but ate the link I was about to load".
  (Leg-edit survival itself is code-confirmed only; loading a real slip fetches an
  external share link, out of bounds for this fake-only walk.)
- Fix: set an explicit not-found/empty-link error in the `:118` branch (and when a
  well-formed id has no saved slip); move paste text into the same module-level draft
  map keyed by slipId/route. Files: `web/src/features/intelligence/ParlayIntelligenceView.tsx`.

### FLOW-07 (P3) Review grading save has no visible confirmation on the page
- Evidence: walk saved a Loss result (dialog closed), but no status/confirmation text
  was captured on the page afterward; *Fetch outcomes* likewise showed an empty status
  when nothing newly settled. (Shared-DB caveat applies: several legs were pre-settled
  by earlier agents, so the empty fetch status may be correct-but-silent.)
- Fix: render a `role="status"` line on save ("Result saved — Loss recorded") and on
  fetch even when 0 legs settled ("No new results"). Files:
  `web/src/features/review/RunReviewPage.tsx` (outcome save/fetch handlers).

### FLOW-08 (P3) Saved-odds replay is unreachable in the e2e fixture; empty-sport counts unlabelled
- Evidence: `/saved-odds` showed "No saved odds yet" with 0 Replay buttons on the fake
  server; `scripts/e2e-server.ts` never writes an odds-cache body (only sets
  `ODDS_CACHE_DIR`, line 236). The replay form prefill via direct URL works (Journey 5).
- Companion: on `?sport=Hockey` for a save without Hockey, run-wide count chips render
  above "Hockey is not in this save" without a run-wide label.
- Fix: seed one minimal saved-odds file in `scripts/e2e-server.ts` so Replay →
  prefilled form is covered by `test:e2e`; label the chips "run-wide" (or suppress them
  on missing-sport empty states). Files: `scripts/e2e-server.ts`,
  `web/src/features/SlateView.tsx` (missing-sport state at `:434`).

### FLOW-09 (P3) Boot-failure anatomy differs by route
- Evidence: with bootstrap aborted, `/` and `/runs/new` show the full-width
  disconnected StateView with Try again; `/analytics` renders heading + filter bar with
  only the shell banner (pages outside the boot-gated set in `App.tsx:52-63` render
  before/without data, `AppShell.tsx:58-61`).
- Fix: decide one anatomy — either boot-gate all routes, or give each non-gated page an
  in-body StateView error when its primary query fails. Files: `web/src/app/App.tsx`,
  `web/src/app/AppShell.tsx`.

### PERF-01 (P2) Lazy routes cost ~800 ms to first heading on cold full loads (dev and prod)
- Evidence: table above — lazy routes (Intelligence, Review, Review-run, Compare,
  Analytics ×2) at 797–822 ms heading-visible in both stacks, vs 18–112 ms eager;
  in-app rail click to Analytics heading 352 ms (n=1). Server side is not the cause:
  curl timings for bootstrap/analytics/review/compare endpoints were 1–3 ms; lazy
  chunks are 4–28 KB raw.
- Cause: **unverified.** Candidates in code: headings live inside the lazy components,
  so first heading waits on chunk load+eval plus each page's initial queries
  (Analytics fires filters/overview/gate-lens/breakdowns; in the in-app probe those
  resources ended 362–385 ms after navigation start). The uniform ~800 ms across five
  different lazy routes is not explained by chunk size.
- Fix: first take a Performance trace of a cold `/analytics` load and split
  chunk-eval vs query-wait before changing anything; cheap wins regardless —
  preload lazy chunks on rail hover/focus, and render the page `<h1>` immediately
  (outside Suspense data) so the heading paints with the skeleton. Files:
  `web/src/app/App.tsx:52-63`, `web/src/app/AppShell.tsx` (rail links).

### PERF-02 (P3) Initial bundle is the floor every route pays; review chunks nearest budget
- Evidence: index JS 132,589 gz (76% of the 175,000 CI budget, `check.yml:52`) + CSS
  11,821 gz on every route. Token budgets: review 9,748/12,000 (81%), analytics
  7,729/35,000, compare 4,030/12,000 — all passing, review closest. Largest single lazy
  chunk is the NCAA crest data at 19,909 gz (league-scoped, expected).
- Fix: no action needed now; if RunReviewPage/PostmortemPanel growth continues, split
  the postmortem panel out of `RunReviewPage`'s chunk before the review budget forces it.
  Files: `.github/workflows/check.yml:28-56` (budgets), `web/src/app/App.tsx:12-13`.

### PERF-03 (P3) 480-row board has no browser perf evidence
- Evidence: the only coverage is the jsdom test at `format.test.tsx:350` (20 s timeout;
  changelog `2026-12-16` entry), which passed locally as part of a 3.74 s file run.
  The fake fixture's largest board is 5 decisions; structured render+filter measured
  fast (≤226 ms cold, filter ≤45 ms) but that says nothing about 480 rows in a browser.
- Fix: seed a 480-row board fixture (or reuse the `format.test.tsx` slate builder behind
  a test-only route) and add a Playwright timing assertion for search-filter response.
  Files: `scripts/e2e-server.ts`, `web/e2e/slate.spec.ts`, `web/src/features/format.test.tsx`.

## Top 5

1. **FLOW-01 (P2)** — Compare Right never written to URL; selection lost on refresh/bare return, links unshareable. (`ComparePage.tsx:116-118`)
2. **FLOW-02 (P2)** — New run form resets Risk 25/75→50, props off→on, scope/model on any detour, silently (risk reset by design per AGENTS.md:125; fix preserves other fields + adds a hint, no risk persistence). (`NewRunForm.tsx:119-128`)
3. **PERF-01 (P2)** — Lazy routes ~800 ms to first heading on cold loads in dev **and** prod (352 ms in-app click to Analytics); APIs 1–3 ms, so client-side; cause unverified, trace first. (`App.tsx:52-63`)
4. **FLOW-04 (P2)** — Rail Slate return lands on latest run and drops slate `q`/Action/sort/market + scroll (300→0); Back/refresh with URL keeps filters, rail does not. (`AppShell.tsx:28,108-111`; `last-view.ts:4-9`)
5. **FLOW-05 (P2)** — Analytics Dimension + Cards/Table mode reset on navigate (Action→League) while sibling filters are URL-backed. (`AnalyticsPage.tsx:98-99`)

Honourable mentions: FLOW-06 bad-slip silent reset + lost paste draft;
FLOW-03 `/runs` has no New run link (2-click detour into Journey 1).
No P0/P1 findings: every journey completed end-to-end on the fake engine with
≤6 clicks (J3 heaviest at 6 clicks + 31 keystrokes).
