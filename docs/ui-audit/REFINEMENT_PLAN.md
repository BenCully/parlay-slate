# UI refinement plan — Parlay Slate (web app)

Written 2026-12-15 (America/Chicago) from the seven-auditor swarm in this folder
(`slate.md`, `runs-intel.md`, `review.md`, `analytics-settings.md`,
`design-system.md`, `accessibility.md`, `flows-perf.md`), evidence in
`shots/`, checklist in `00-inventory.md`. Branch `ui-refinement-plan`.

Hard constraints (from `AGENTS.md`, not negotiable in any phase below):

- No gate value, risk bound, ticket rule, or slip word changes. Risk-50 output
  is byte-identical: favorite 0.60, rerank 0.60/top 8, verify 0.80, 2–3-leg
  tickets, top 10, 3-game prop sample (`shared/risk.ts` is the only home of
  gate numbers; UI may display a run's *recorded* gates, never literals).
- Decision colors stay: Take `#72e6ba`, Lean `#f3c66c`, Pass neutral,
  No call `#f28f91`; dark-only night desk stays (`ui-polish-plan.md:45`).
- No paid Jev/LLM run to verify looks. Verify on saved runs / fake engine
  (`scripts/e2e-server.ts`) only.
- Every implementation phase: add a `changelog.md` entry in the same turn
  (heading `YYYY-MM-DDTHH:MM:SSZ` UTC per `AGENTS.md` Changelog, plus an
  America/Chicago timestamp line in the body — see Open question 3) and check
  off its boxes in this file.

Finding counts: **148 total — P0 ×3, P1 ×36, P2 ×61, P3 ×48.** By area:
Slate 20, Runs/Intelligence/Compare/Saved-odds 37, Review 24,
Analytics+Settings 26, design system 18, accessibility/responsive 11,
flows/performance 12. Every item below cites its source finding ID(s); the
report in this folder is the evidence record (shot + `file:line` per finding).

---

## 1. Verdict

Parlay Slate's web UI is cosmetically finished and informationally unfinished.
The glass material, decision colors, skeletons, `StateView` anatomy, URL-backed
filters, and keyboard support are genuinely good — axe is clean on all 14
routes at all widths, and every core journey completes in ≤6 clicks on the
fake engine. What is broken is trust at the moment of reading: the Slate page
spends its first viewport on duplicated provenance chrome and unexplained
numbers ("Take 0.91", Implied/Relevance/Verify with no legend), Analytics
presents n=1 samples as 100.0% facts and a filtered zero as "never imported",
and Review's desktop table is per-letter text at 1440px. **The single biggest
problem: the app describes its own machinery more prominently than it presents
the picks.** Provenance, filters, and token vocabulary outrank the decisions
the product exists to show — so the refinement is not a redesign, it is a
demotion of chrome and a promotion of the bet, with every number carrying its
name, its bar, and its sample size.

## 2. Design principles (binding for all phases)

1. **One primary action per surface; provenance never outranks the decision.**
   On Slate the primary action is opening/copying a Take row — New run is a
   normal secondary button, never the largest element on a reading page
   (SLATE-01/02). On `/runs`, Open is the one filled action (RUNS-06).
2. **Every number ships with its name, its bar, and its n — adjacent, never
   color- or opacity-alone.** Meters get a legend and plain labels
   (Price chance / Rank score / Check); hit ratios carry "Low sample — n = …
   (under 15)" next to the figure; gate comparisons are text, not just ticks
   (SLATE-04/10/11, ANLY-03/09, A11Y-08).
3. **Empty, filtered-empty, and error are different states and each offers
   recovery in-panel.** A filtered zero never claims "never imported"
   (ANLY-01, REVIEW-04); every empty panel carries its one obvious next action
   (SLATE-15/17); errors name the next step, corrupt saves included.
4. **One token, one component.** `data-pane` is the card surface; `Field`,
   `Badge`/`Chip`, one table base, `StateView` (with error preset), and
   `DetailDialog` are the only implementations. Features stop redefining
   primitives — that duplication is what produced the two fill systems, five
   field recipes, seven pill systems, and four table styles (DS-03–05/07).
5. **The URL is memory — except Risk.** Filters, selections, compare sides,
   analytics dimension/mode, and the slate view survive refresh, share, and
   rail round-trips (FLOW-01/04/05). Risk deliberately does **not** persist
   (AGENTS.md:125); instead the form says so where it matters (FLOW-02).
6. **Disabled means explained.** A blocked primary button (unconfigured model,
   incomplete leg, invalid risk) keeps its primary styling and carries its
   reason via `aria-describedby` (INTEL-01, RUNS-09, REVIEW-11). No dead
   controls that can never enable in their current state (REVIEW-15).

## 3. Target information architecture

**The nav structure is right. Keep it.** Slate group (Slate, Parlay
intelligence, Runs, Compare, Saved odds), Results group (Analytics, Review),
Settings footer. Analytics (record-keeping) and Review (grading workflow) are
different jobs and stay separate pages behind `ResultsSwitch`. No route is
merged, split, or deleted.

Decisions (each defended in one line):

- **Keep all 13 routes.** `/review/runs/:runId` and `/analytics/:sportId` earn
  their depth; `/runs/new` is the only paid entry point and stays boot-gated.
- **Rename the nav label "Parlay intelligence" → "Check a slip"** (route
  unchanged). "Parlays" (its short label) collides with Tickets, and the page's
  job is previewing an external slip, not building parlays. Recommendation
  only — owner call (Open question 1).
- **Keep Games / Props / Tickets as the slate's three views**, but make absent
  sports visibly absent and put Take/ticket counts on sport/league tabs so the
  smart landing explains itself (SLATE-09). No fourth view; tickets stay
  derived moneylines, never a separate page.
- **Settings: promote Diagnostics out of the buried `<details>`** into its own
  open panel (SET-06). Display/Motion prefs render even when the API is down
  (SET-01) — they are browser-only and must not depend on bootstrap.
- **Review hub: one hierarchy, not three.** ResultsSwitch → H1 + one-line
  purpose → Runs/Playbook segment → content. The Shadow gloss moves next to
  the first Shadow number (REVIEW surface note); `ResultsSwitch` preserves
  `?view=playbook` on the round-trip (REVIEW-19).
- **Remove, don't add:** the duplicate Action `<select>` on Slate (count chips
  become the one Action filter, promoted to `Chip` — SLATE-03 + DS C-6), the
  duplicate Spread-flips section in Analytics (ANLY-14: keep the single
  gate-table Flip row), the `SegmentedControl` wrapper (C-1), the `EmptyState`
  wrapper (C-2), `Retry` as a standalone (C-3), and `ResultPill` (C-7).
- **Not in IA scope:** terminal TUI, Cognito flows, any gate/ticket semantics.

## 4. Design tokens and components (the consolidated system)

Adopt `design-system.md` §3/§4 wholesale — values are lifted from code that
already renders; no rendered color changes. In short:

- **Tokens:** keep the §3 "Keep" list verbatim; alias duplicates to one literal
  (`--take/--focus → --accent`, `--danger → --call`, `--pass → --muted`,
  `--win/--loss`, `--book-*` semantic aliases, DS-02/17); add only values
  already in use as literals (type scale `--fs-*`/`--fw`, `--space-06/10/14`,
  `--touch-min:44px`, `--radius-pill/md/lg`, `--sport-*` mirroring
  `sport-accent.ts`, `--dialog-fill`/`--scrim`, `--lean-ink`/`--call-ink`,
  DS-01/08/10/12/16); delete the 16 dead tokens (`--shadow`, `--line`,
  `--sunken`, `--raise`, `--accent-2`, `--display`, `--ease-in` (CSS),
  `--dur-exit`, `--dur-scene`, `--space-7`, `--px`, `--py`, `--sheen`,
  `--scroll`). CSS durations win over TS (`MOTION.enter:220→240`, delete dead
  TS keys, DS-09). Standardize breakpoints on 720 (features) / 799 (shell),
  keeping the documented 1024 review-table, 640 slate-container, and height
  exceptions (DS-14).
- **Contrast fix (A11Y-02):** do **not** raise `--faint` (it would collide
  with `--muted`). Stop lightening the fill on reduced-motion/Pause hover
  (keep border/shadow), and re-pin `sport-accent.test.ts` against the rendered
  mint-over-room-base composite (`#3b4c50`), where faint/muted/call currently
  measure 3.57/4.31/3.90:1.
- **Components (C-1…C-14):** promote `Field` (C-5/DS-04), `Chip` (C-6/DS-05),
  `DataTable` base styles (C-11/DS-07), `PageTitle` (C-13); merge `ResultPill`
  into `Badge` with a `size="sm"` absorbing static pills (C-7/C-8), `Retry`
  into `StateView` as its error preset (C-3), critical banners into
  `DataNotice` (C-12/DS-18); delete `SegmentedControl`/`EmptyState` wrappers
  (C-1/C-2); restyle `ResultsSwitch` as a TabBar-segment link variant (C-9);
  `DetailDialog` stays the only dialog pattern (C-10). Documented exceptions
  (row buttons, ticket legs, rail menu/orb) stay raw and are named in
  `Button.tsx` (C-14). Two tab semantics, decided once: sport/league/view
  switchers get wired `aria-controls`/`tabpanel`; preference toggles
  (System/Reduced/Full, Cards/Table) get a `radiogroup` mode (SLATE-20,
  SET-05, A11Y-06).

## 5. Per-tab plan

Copy below is word-for-word from the audit reports; where a report gives a
full table (`slate.md` Jargon table, `review.md` 30-row pass,
`analytics-settings.md` 16-row pass, `runs-intel.md` Copy flags), that table
is part of this plan and must be applied verbatim.

### 5.1 Shell (`app/AppShell.tsx`, `RailWidget.tsx`) — SHELL-01…05

State today: desktop rail and phone menu are sound (focus trap, Escape-return,
44px tiles, forced-colors active nav all verified); defects are the orb tab
stop and bare-link heights on sub-pages.

- [x] Rail orb: `tabIndex={-1}` + `aria-hidden` (pointer-only decoration) — A11Y-05. Files: `web/src/app/RailWidget.tsx`.
- [x] Standalone text links ("Open review", "Open slate", "All reviews", "Review these runs") get `min-height:44px` inline-flex — A11Y-04. Files: `ReviewPage.tsx`, `RunReviewPage.tsx`, `SportAnalyticsPage.tsx`, `review.module.css`.
- [x] Rail "Slate" return remembers the last slate URL (path+params) in session storage when the latest run is unchanged — FLOW-04(a). Files: `AppShell.tsx`, `features/slate/last-view.ts`, `SlateRoute.tsx`.

### 5.2 Slate home + run page (`features/SlateView.tsx`, `features/slate/*`) — SLATE-01…12

Target: title + count chips on one line; one labelled context line; chooser;
filters; rows. First decision row inside the first viewport at 1440 and 390.

- [x] Delete the 5-field meta `<dl>`; keep ONE labelled sticky context line: `Model Jev · All books · Nov 22 Eastern · Odds captured: not recorded · Saved`. Move "Run saved" into Data notes; delete "Server time at load" footer — SLATE-01. Files: `SlateView.tsx`, `slate.module.css`.
- [x] Phone (≤729px): tools become one row (All runs + Review ghost small, New run auto-width mint) — drop the `width:100%` stack — SLATE-02. Files: `slate.module.css`, `SlateView.tsx`.
- [x] Count chips (`Chip`) become the Action filter; delete the Action `<select>`; Tickets chip becomes a real button jumping to Tickets; Favorites chip plain text — SLATE-03. Files: `SlateView.tsx`.
- [x] Jargon pass verbatim (slate.md table): legend line `Implied = win chance from the price · Relevance = model rank score · Verify = model confidence in its verdict (not a win chance). The number after / is the bar that pick had to clear.`; meter labels `Price chance`/`Rank score`/`Check`; badge word only (number moves to dialog + aria-label `Take — check score 0.91 of 0.80 needed`, bar from `row.gates`); Action options `Any call` / `Take — passed every check` / `Lean — model agrees, score under the bar` / `Pass — don't bet` / `No call — model didn't answer`; sort `Highest check score`; ticket lines `Combined chance from the prices: 45%. This is not the model's win chance.` / `At these prices you'd get about 6.00× your stake if every leg wins. Your book's parlay price may differ.`; placeholders "No book posted prices for N prop rows, so they're hidden." / `Show N unpriced rows` / cell `No price posted`; `Stored` → `Older save`; flip badge `Flipped pick — the model rejected the spread, so this is the other side at the opposite number.` (verify flip copy against a real save first) — SLATE-04/14/16/19. (Phases 2–3: flip badge copy coded but unreachable — the web DTO carries no `derivedFrom` (flips live in `derivedDecisions` server-side), so it fires only if a future DTO adds the field; Action option wording landed as Chip aria-labels after SLATE-03 deleted the select.) Files: `DecisionList.tsx`, `meters.tsx`, `format.ts`, `SlateView.tsx`, `TicketPanel.tsx`.
- [x] Dialog reorder: Slip → Comment → Eligibility ("Why") → remaining facts; remove the `.detailFade` gradient at rest; delete duplicate Rerank-relevance fact; collapse hash/provider-confidence under "Technical details"; add `Side` column + caption `Other books quoting this pick` to alternatives — SLATE-05/12. Files: `DecisionDetail.tsx`, `slate.module.css`.
- [x] "Copy ticket" copies summary + one line per leg (`Leg 1: Coastal Ravens -150 · FanDuel · Sun Nov 22, 1:00 PM`) + combined chance + assumptions + comment; heading `N-leg ticket`; static legs styled non-clickable with `No detailed pick recorded` — SLATE-06/16. Files: `TicketPanel.tsx`, `tickets.module.css`.
- [x] Live run: sticky header (percent + elapsed + Cancel + existing charge-warning copy verbatim); checklist collapses to `N of M leagues saved` with expand; live region only on the message `<p>`, clock `aria-hidden` — SLATE-07/08, RUNS-14. Files: `RunProgress.tsx`, `runs.module.css`. (Header block sticks within the panel at the rail offset while the panel body passes beneath — travel is bounded by the panel by design; verified scrolled at 390.)
- [x] Absent sports disabled-looking with `not in this run`; Take/ticket counts on sport/league tabs (`Soccer · 1 take`) — SLATE-09. (Phase 3: labels/counts landed; tabs remain clickable — inert disabled tabs need TabBar support, deferred.) Files: `SlateView.tsx`, `params.ts`, `slate.module.css`.
- [x] Meters: labels/values ≥12px `--muted`; gate text `bar 0.60` not `/0.60`; tick 3px; row accessible name includes price + sr-only meter summary (`Price chance 60 percent, bar 60 percent. Check 0.91, bar 0.80.`) — SLATE-10/11, A11Y-08. Files: `meters.tsx`, `DecisionList.tsx`, `slate.module.css`.
- [x] Props: drop the selection's team tail when a team subhead is present (keep in aria-label); Props Sort = Kickoff / Price chance / Check score only — SLATE-13. Files: `DecisionList.tsx`, `SlateView.tsx`.
- [x] Every empty panel carries its recovery: filter-empty gets `Clear search and filters` + `Nothing matches "{query}". Try a team or player name.`; empty board `{League} has no {Games/Props} in this run.` + fitting secondary (`See Tickets`/`New run`); drop the irrelevant tickets sentence from filter-empty — SLATE-15. Files: `SlateView.tsx`.
- [x] Errors: corrupt save gains `All runs` primary + `Try again` ghost; RunNotFound New run → ghost (one mint primary per error); NoSlate copy `Jev isn't set up on this server yet.` (no env-var names); "All runs" in masthead tools in every state — SLATE-17. Files: `SlateRoute.tsx`.
- [x] Skeleton mirrors real board order (title, context, tabs, group head, rows) at `--glass-sunken` contrast; label sr-only, keep `aria-busy` — SLATE-18. Files: `Skeleton.tsx`, `skeleton.module.css`.
- [ ] Tabs/dialog/search polish: wire `aria-controls`→board regions; dialog initial focus on title (`tabIndex={-1}`); search placeholder `Search teams, players, slips…` + visible `/` hint; highlight market-cell matches — SLATE-20. (Phase 6 partial: aria-controls + title focus + highlight landed; search placeholder still reads “Team or player” and no visible `/` hint — residue for a follow-up.) Files: `TabBar.tsx`, `DetailDialog.tsx`, `SlateView.tsx`, `DecisionList.tsx`.
- [x] DetailDialog explicit Tab trap (dead stop on `<body>` every third Tab) — A11Y-01. File: `components/DetailDialog.tsx`.
- [x] Extend stored slate view with q/action/sort/market (survives rail return) — FLOW-04(b). Files: `last-view.ts`, `SlateRoute.tsx`.

### 5.3 Parlay intelligence (`features/intelligence/*`) — INTEL-01/02

Target: same skeleton; free preview first, paid Analyze self-explaining.

- [x] Analyze keeps `variant="primary"` always; both disabled reasons get ids + `aria-describedby`; labels `Analyze parlay, Tail-Jev is not configured` / `Analyze parlay, complete each checked leg first` — INTEL-01. File: `ParlayIntelligenceView.tsx`.
- [x] Help copy → `Paste a share link from DraftKings, Hard Rock Bet, BetMGM, or FanDuel. Previewing the slip is free. Analyzing uses the model you pick below and may use its tokens.` — INTEL-02. File: `ParlayIntelligenceView.tsx`.
- [x] Incomplete copy → `Complete each checked leg first: selection, market, league, and American price.`; per-leg `Needs edit: price, league` badge text — INTEL-03. File: `ParlayIntelligenceView.tsx`.
- [x] Editor labels verbatim (`Away team`, `Home team`, `American price (e.g. -150 or +130)`, `Line (spread/total points, blank for moneyline)`, `Kickoff (Eastern)`, `Shown as (selection text)`), required `*`, intro line, `summary` styled as ghost button — INTEL-04. Files: `ParlayIntelligenceView.tsx`, `intelligence.module.css`.
- [x] Summary: book once; source line `{date} · saved from {book}`; URL truncated mono `<a>` with `title` — INTEL-05. Heading `{checkedCount} checked leg` / `No priced legs yet` — INTEL-06. Metrics: `Break-even chance (incl. vig)`, `Book edge (hold)` + title gloss, headline `(~1 in 1.4 to hit)` — INTEL-07.
- [x] Paste-anywhere tip under book chips verbatim — INTEL-08. Recent-slips toolbar wraps below 1100px, hidden when empty — INTEL-09.
- [x] Leg checkbox `aria-label="Include leg {n}: {selection}"`; `.dim` → strike pick line only, keep text ≥0.8 opacity — INTEL-10, A11Y-03. Files: `ParlayIntelligenceView.tsx`, `intelligence.module.css`, `compare.module.css`.
- [x] Delete confirm: `Delete this slip for good?`, Delete is the card's only filled button — INTEL-11.
- [x] Bad slip id shows explicit not-found error (never silently clears); paste draft survives in-app nav via the draft map — FLOW-06. File: `ParlayIntelligenceView.tsx`.

### 5.4 Runs catalog, New run, Run progress (`features/runs/*`) — RUNS-01…05

- [x] `/runs` header gains primary `New run` ButtonLink (top-right) — RUNS-01/FLOW-03. Card titles append `· {id.slice(-4)}` — RUNS-02. Copy verbatim: help `Every run keeps its own permanent link, even after a newer run replaces today's slate. Replaced runs stay in this list.`; card lines `Kept copy — this run's link never changes` / `Today's current run`; usage `Token usage not recorded for this run`, `{in} in · {out} out ({model} tokens)` — RUNS-03/04. Status pill renders the filter label, not the raw enum — RUNS-05. Open becomes the filled action — RUNS-06. File: `RunHistory.tsx`.
- [x] New run at ≤1023px single-column (Summary static below fields); mode cards 1-up at ≤560px — RUNS-07. Files: `runs.module.css`.
- [x] Start button moves inside Summary (desktop) / sticky bottom bar with token line (≤720px) — RUNS-08. File: `NewRunForm.tsx`, `runs.module.css`.
- [x] Unconfigured model disables Start + `aria-describedby`; copy `{label} isn't set up on this server yet (missing {missing}). Start is disabled until it is.` — RUNS-09. File: `NewRunForm.tsx`.
- [x] Risk consequence line from `resolveRiskPolicy()` at runtime (never hardcoded): `Risk {n} ({tier}): stricter favorites, {tickets} tickets of {minLegs}–{maxLegs} legs. Risk 50 (Balanced) is the usual setting; changing it never carries over to your next run.` Summary shows `{n} · {tier}` when a preset matches — RUNS-10. Presets get visible pressed ring; Risk input `aria-invalid`+`aria-describedby` — RUNS-12. Mode hints verbatim (`Today's games, each sport's usual window.` / `One calendar day in Eastern time, midnight to midnight — pick the day below.`) — RUNS-13.
- [x] Scope in closed-by-default `<details>`: `Scope: All sports` / `Scope: {n} leagues picked`; empty-selection semantics unchanged — RUNS-11. Non-risk fields (model/scope/props/fresh) sync to URL; hint `Risk starts at Balanced 50 by design — set it again to move the gates.` — FLOW-02. No risk persistence anywhere.

### 5.5 Compare (`features/compare/*`) — RUNS-04

- [x] Hide zero-count partition/legend/chips/rollup rows; when comparable===0 show only the reason note in one labelled block (`These runs aren't directly comparable — • The odds days differ. • The saved sports differ. No rows were comparable, so no agreement rate is shown.`) — COMP-01/02. File: `ComparePage.tsx`.
- [x] Stale preselect validated against loaded runs: clear + `That run isn't in the list — it may be corrupt or deleted. Choose a left and right run.`; same-run hint `Pick two different runs — Left and Right are the same.` — COMP-03. Left **and** Right write to URL (`replace`) on change — FLOW-01.
- [x] Card sides stacked (selection / Badge+price+line / `Confidence 0.91` muted), capitalized action words, `<mark class=diff>` preserved — COMP-04. Filter placeholder `Filter by model, day, or id — e.g. e2e0` + sr live count — COMP-05. Confidence caption wording kept verbatim, moved adjacent to cards — COMP-06.
- [x] `.dim` fetching opacity ≥0.8 — A11Y-03. (Phase 2: both .dim rules at 0.8.)

### 5.6 Saved odds (`features/odds/*`) — RUNS-05

Populated state was unreachable on the fake fixture (empty odds dir) — findings
are code/test-grounded; Phase 1 seeds one saved-odds file (FLOW-08) and
re-shoots before closing these.

- [x] Day headings human-formatted (`dayLabel()`, ISO in `title`/sr-only) — ODDS-01. Chips non-focusable, text carries meaning: `{League} · {n} games` / `{League} · no games` — ODDS-02. F1 note once per page (sentence verbatim), test updated — ODDS-03. `{n} prop slates saved`, hidden at 0 — ODDS-04. Help → `Replay fills the New run form with this day's saved prices. Nothing is fetched or called until you start a run.` — ODDS-05. Sticky source jump-chips when >1 group — ODDS-06. Files: `SavedOddsView.tsx`, `odds.module.css`, test.

### 5.7 Review hub + Playbook (`features/review/*`) — REVIEW-01…03

- [x] Truthful filters: grade default relabelled `All grades`; filtered-to-zero gets `No runs match these filters.` + `Clear filters` (import empty-state only with no active filters) — REVIEW-04/07. Files: `ReviewPage.tsx`, `ReviewRunFilters.tsx`.
- [x] Hub rows: drop `ResultPill` aggregates (Ahead/Behind/Even/Not graded yet badges via `Badge`); render sports, top tag (`tagLabel()`), `{n} need a match`; date/model span is the link with `aria-label="Open review: {day} {model}, {grade}"` — REVIEW-08/09. Copy verbatim: `Taken {W}W–{L}L`, `Parlays {W}W–{L}L`, `{±}{n} units`, `Risk: not recorded`, `Re-import saved runs`, `Fetch pending results (last 7 days)` — review.md jargon #3/#5–10.
- [x] Per-status error bodies (503/429/network distinct); lessons error gets h2+body+Try again — REVIEW-10. Rescan reports `Rescan finished — imported {n} run(s).`; busy labels `Rescanning…`/`Fetching pending…`; export note `role="status"`; `Showing {n} run(s)` beside Load more — REVIEW-21/24.
- [x] Playbook: `Export playbook` in header row (not below the simulator) — REVIEW-24. Cards `repeat(auto-fit,minmax(min(340px,100%),1fr))`; run links short (`Review run …{last6}`, full id in `title`) — REVIEW-14. Lifecycle: validate block only when `open`; Save disabled when unchanged or `applied` without ref (`Add where it was applied first.`); per-lesson busy; title-cased category/status; `Evidence: none recorded yet` — REVIEW-15. Copy verbatim (`Validate with holdout`, `Pick a holdout date, then press Validate with holdout.`, `held up on later games · {n} changed, {m} with a result`, `Where it was applied (PR, commit, or note)`) — jargon #11–16/#30.
- [x] WhatIf: simulation banner **before** running: `Simulation only — past legs are re-scored; recorded gates never change.`; placeholders/helpers (`e.g. Football`, `Minimum book hold (vig), e.g. 0.05`, `(0–1)` suffixes); Δ column; `Brier score (lower is better)` — REVIEW-16, jargon #24–27. File: `WhatIfExplorer.tsx`.
- [x] `ResultsSwitch` preserves `?view=` for Review — REVIEW-19. (Phase 6, shared file.)

### 5.8 Run review + OutcomeDialog (`features/review/*`) — REVIEW-04/05

- [x] Split match/dialog state (`dialogLeg` vs `matchLegId`); zero candidates inline: `No cached ESPN event matches this leg yet — fetch outcomes first, or set the result manually.`; picker anchored to the leg — REVIEW-01. File: `RunReviewPage.tsx`.
- [x] Leg table readable at 1440: stack below 1280px; desktop table `min-width:760px` in scroll wrap; `overflow-wrap:anywhere` only on Pick cell (`min-width:170px`) — REVIEW-02. File: `review.module.css`.
- [x] OutcomeDialog: no preselection when no automatic result (Save disabled until chosen); title subline `{player} — {line} · {market} · {team} vs {opponent} · {price}`; radios own flex class (44px, adjacent); Reset only when an automatic result exists; failed save keeps dialog open with `role="alert"` `Result not saved — <reason>. Try again.` — REVIEW-03/05, A11Y-07. Files: `OutcomeDialog.tsx`, `RunReviewPage.tsx`, `review.module.css`. (Return-focus on close is the pre-existing DetailDialog behavior; the alert announces without moving focus.)
- [x] Action badge in Pick subline (Take/Lean/Pass/Dropped, text not color alone); KPI stat blocks (Grade state, Taken, Shadow with inline gloss `Shadow: leans, passes and dropped legs, graded as if bet — kept separate from taken bets.`, Units, Parlays, Pending + `{n} need a match`); gates line one number system: `Recorded gates: Favorite ≥ 60% · Rerank ≥ 60% (top 8) · Verify ≥ 80% · Risk level not recorded — older run, old defaults apply`; model names `Jev`/`Tail-Jev` — REVIEW-06/22/23. Files: `RunReviewPage.tsx`, `ReviewPage.tsx`. (Phase 1: Action badge landed; KPI blocks and gates-line rewrite are Phase 4.)
- [x] Parlay cards: `{legCount}-leg parlay · {sport} · {league}`; pending → `Combined price {price} · not settled yet`, legs spelled out incl. pending — REVIEW-17.
- [x] Postmortem: Jev/Tail-Jev disabled `Jev · Not configured`; `PROVIDER_NOT_CONFIGURED` mapped to `Jev critique isn't set up on this server, so nothing was sent.` (never raw server text); template badge `Template-generated from the numbers above.`; variance map (`Mixed`/`Mostly luck`/`Mostly process`); hide `info` badge; summary `{n} pattern(s) flagged in this run.`; `Locked: gate changes are never applied from a critique.`; feedback renders inside the panel (kill the dead `message=""` path) — REVIEW-11/12/13, jargon #17–23. Files: `PostmortemPanel.tsx`, `RunReviewPage.tsx`, `tag-labels.ts`, `review/postmortem/providers.ts` (template string only).
- [x] Notes move under Postmortem (right column), `rows={4}`, helper `Saves when you leave the box, or press Save note.`, status adjacent to the field — REVIEW-18.
- [x] Semantics bundle: sr-only `Actions` th; TabBar panels wired; dialog `initialFocus` = first radio; shadow-toggle label ≥44px — REVIEW-20.

### 5.9 Analytics overview + sport page (`features/analytics/*`) — ANLY-01/02

Apply `analytics-settings.md` copy pass verbatim (16 rows) plus:

- [x] **Filtered-empty ≠ never-imported:** import empty only when unfiltered totals are empty; otherwise full chrome + `No graded picks match these filters.` / `Try a wider date range or clear a filter.` + `Clear filters` (+ `Merge pre-risk runs` when risk=balanced); Rescan errors inline — ANLY-01 (P0). File: `AnalyticsPage.tsx`.
- [x] **Gate lens:** API returns `recordedGates`; shade + suffix `0.80 (recorded gate)` per matching row; delete `<tr aria-label>`; caption `Cutoffs re-score the same graded picks at different verify bars. Rows are not independent samples.`; banner templates from copy pass #5 — ANLY-02 (P0), ANLY-14 (render only returned actions, delete duplicate Spread-flips section). Files: `AnalyticsPage.tsx`, `review/repo/analytics.ts`, `api.ts`, test. (Phase 1: recordedGates shading/suffix/caption/banner landed; Phase 5 closed ANLY-14 — duplicate Spread-flips section deleted, gate Actions render only returned rows.)
- [x] **Low-sample honesty:** one chip adjacent to the number everywhere, `Low sample — n = {n} decided picks (under 15). Treat the hit ratio as a first data point, not a rate.`; `n` column on league/breakdown/gate/calibration tables; calibration gap only when bucket ≥15 (`Not enough picks to call a calibration gap yet.`); hit % demoted when low-sample — ANLY-03 (P0). Files: `analytics-format.ts`, both pages, `charts.tsx`.
- [x] Records: `record()` appends `(+{n} pending)`/`(+{n} void)`; header `Record (W–L–P)`; help sentence corrected (copy #1) — ANLY-04. Totals line split from live region (sr-only announcer `Filters updated. Showing {totals}.`) — ANLY-05.
- [x] Sport empty state (`StateView`: `No graded {Sport} picks in this range.` + `See all sports`; Export stays) — ANLY-06. One shared `AnalyticsFilterBar` on both pages (sport page gains Risk+merge, active-filter chips + Clear all, identical Export placement) — ANLY-07. `scroll-margin-top` under sticky bar — ANLY-08.
- [x] One table pattern: caption, `scope=col`, Record | Hit (with `95% Wilson CI {range}` + footnote) | n | Units; Table mode gains n/CI/Verdict/ROI or an explicit caption; card links stretched-link with name `{Sport} analytics — hit {pct}, record {record}` — ANLY-09/11. Breakdowns default `market`; `dimension`+mode URL-backed (FLOW-05); export relabelled `Export graded picks (CSV)`; sport CSV filename sport-scoped (web `download` attribute; server still sends `analytics.csv`) — ANLY-12 + Journey 4. (FLOW-05 dimension/mode URL-backing landed Phase 6.)
- [x] Charts: aria-label `Rolling 20-pick hit ratio. {n} graded picks. Last window {pct} on {day}.`; warming legend `Dashed = fewer than 20 picks so far (window warming up).`; trend caption `Each point is the hit ratio of the most recent 20 graded picks.`; calibration svg `role=img` summary; KPI labels `<p>` not `<h2>`, tile `Vs the market`; trend pending = skeleton — ANLY-10/15/18.
- [x] Parlays panel mini-table (Scope | Record | Pending | Hit | Units) with low-sample chip; help `Parlay tickets (moneyline Takes only). Date, model, prompt, and risk filters apply; market, action, and scope filters do not.` — ANLY-13. Tier grid: n=0 → `—` uniformly; footnote `Cell = hit ratio (picks) · points vs market. "Low n" = fewer than 15 picks.` — ANLY-17. Error copy per copy #9/#12 + `Open Settings` link — ANLY-16.
- [x] Sport page phone overflow: grid-item sections `min-width:0`; e2e overflow assertion at 390/320 — RESP-01. Model select `min-width:44px` — RESP-02. (Phase 1: RESP-01 landed; Phase 7: RESP-02 via Field control `--touch-min` on the shared filter bar.)

### 5.10 Settings (`features/settings/*`) — SET-01/02

- [x] Prefs render unconditionally; disconnected `StateView` only inside Diagnostics — SET-01 (P1). File: `DisplaySettings.tsx`.
- [x] Reset renamed `Reset display, motion, and time preferences`, moved below Motion, sr-live announcement of restored values; no confirm dialog — SET-02 (P1).
- [x] Motion preview shows sample content + caption `Previewing: Full motion (System resolves to Full on this device).` / `Previewing: Reduced motion — highlights do not move.` — SET-03 (P1).
- [x] Resolved-value helper lines under each System control (copy #15); Pause constant name `Pause motion highlights` / pressed `Resume motion highlights` — SET-04/05.
- [x] Diagnostics: retitled, open by default, plain chips (`Ready`/`Found`/`Not found`), per-model line `Tail-Jev — not configured. Missing AUTOJEV_URL, AUTOJEV_API_KEY in .env; restart the server after editing.`, `Checked {time}` + Refresh, run ids linked — SET-06. Single positive intro line; timezone options `Eastern Time (slate day)` / `Local time (this device)` — SET-07/08, copy #13–15.

### 5.11 Cross-cutting leftovers

- [x] `.dim` opacity raised to ≥0.8 (intel + compare) — A11Y-03; input edges: raise `--glass-edge` α (≈0.34) or input-specific stronger edge — A11Y-09. File: `tokens.css`. (Phase 2: `--input-edge` 0.34 on glass inputs.)
- [x] Boot-failure anatomy unified (every page gets in-body error or all boot-gated) — FLOW-09 (decide in Phase 6; recommendation: in-body `StateView` per page, prefs exempt per SET-01).
- [ ] Lazy-route ~800ms-to-heading: trace first (cause unverified); cheap wins — preload on rail hover/focus, `<h1>` outside Suspense — PERF-01. 480-row board: seed fixture + Playwright timing assertion — PERF-03. Bundle: no action (all budgets pass; review at 81% — split PostmortemPanel if it grows) — PERF-02. (Phase 6 measurement on the demo server: lazy routes (analytics/review/intel/compare) reach h1 in ~890ms cold vs ~135ms for eager routes (settings) — the chunk is fetched/evaluated on demand by the dev server; rail hover/focus preload landed (AppShell), so in-app navigation no longer pays it cold. `<h1>`-outside-Suspense and a Playwright 480-row timing assertion (PERF-03) were not landed — follow-ups.)
- [x] Seed one saved-odds file in `scripts/e2e-server.ts` so Replay is e2e-covered — FLOW-08.

## 6. Phased execution (ordered by impact; foundations before dependents)

Each phase ends with: `npm run typecheck`, `npm test`, `npm run test:api`,
`npm run test:web`, `npm run test:e2e` green; fresh shots at 1440/834/390 for
every touched surface diffed against `docs/ui-audit/shots/`; a `changelog.md`
entry (UTC heading per `AGENTS.md` + America/Chicago timestamp line) and this
file's boxes checked. No phase changes a gate number — `npm test`'s
risk-table/golden fixtures are the tripwire.

**Phase 1 — Truth fixes (P0s + wrong-action/broken layouts).** ANLY-01/02/03,
REVIEW-01/02/03/04/05/06, RUNS-07, RESP-01, SLATE-06 (copy legs), SLATE-07/08
(Cancel + live region), FLOW-08 seed.
Acceptance: filtered Analytics keeps its filter bar; gate lens shades only
recorded gates; n=1 never renders as a bare rate; Match button never opens
OutcomeDialog; 1440 leg table readable (no per-letter wraps); OutcomeDialog
defaults to nothing; New-run form single-column at 834; sport page no
horizontal scroll at 390/320; Copy ticket includes legs. Proof: shots +
`test:web`/`test:e2e` incl. new overflow/e2e assertions.

**Phase 2 — Token + primitive foundation.** DS-01–05, DS-07–12, DS-14,
C-1…C-13, A11Y-02 (hover-whitening + re-pin), A11Y-03, A11Y-09. Landed Phase 2: tokens consolidated (aliases/dead-token deletion, --space-06/10/14 + --touch-min adopted by codemod, type/radius scales, --sport-* mirror + parity test, breakpoints 720, MOTION.enter 240 + dead keys gone, sheen dead writes gone); primitives Field/Chip/Badge sm+ResultBadge/table base/StateView onRetry landed; SegmentedControl/EmptyState/Retry/ResultPill deleted with call sites migrated; DS-03 data-pane on review cards + runs summary (analytics cards Phase 5); hover-whitening removed + contrast re-pinned. Partial: DS-04 Field adopted in Settings only — remaining filter migrations land with their phases (3 slate, 4 review, 5 analytics); DS-05 Chip primitive landed but knip-ignored until SLATE-03 (Phase 3), static pills → Badge sm in Phase 7; DS-07 table base landed, migrations Phases 4–5; DS-10 maps 650 only (700/600/550 untouched).
Acceptance: zero duplicate literals (one hex per family in `tokens.css`);
single `Field`/`Chip`/`Badge sm`/table base/`StateView` error preset;
`SegmentedControl`/`EmptyState`/`Retry`/`ResultPill` deleted with call sites
migrated; contrast test pins the rendered mint stack; design-token census
re-run shows `--space-*` adopted (no 0-use tokens except JS-written
`--ex/--ey/--rim/--rail-h`). Proof: `test:web` + visual diff (renders
pixel-identical except DS-01 spacing-token adoption at already-rendered sizes).

**Phase 3 — Slate reading experience + copy.** SLATE-01–05, SLATE-09–20,
INTEL copy items. Acceptance: first row in first viewport at 1440/390; no
duplicated context facts; legend present; badge has no trailing number;
dialog Comment second; every empty panel has its recovery. Proof: shots
1440/834/390 + dialog-open shots; `grep` shows no bare `Implied/Relevance/Verify`
labels outside Provenance.

**Phase 4 — Review rebuild.** REVIEW-07–24 (hub rows/filters/errors, KPI
blocks, parlay cards, postmortem honesty, notes placement, Playbook layout +
WhatIf pre-run banner), SET-06 diagnostics honesty items that live here.
Acceptance: Action visible on every leg row; failed saves announce in-dialog;
critique never says "AI" for the template or raw enums; Playbook export in
header. Proof: shots incl. outcome-dialog/postmortem/whatif states.

**Phase 5 — Analytics + Settings honesty.** ANLY-04–18 (records, totals/live
region split, shared filter bar, one table pattern, chart labels, sport empty
state), SET-01–08. Acceptance: records show pending/voids; filter changes
never eat the totals line; sport page shows Risk/merge it inherits; Settings
prefs work with API down; diagnostics plain-language with Refresh. Proof:
shots + `test:web` analytics suite; live repro of `?risk=balanced`.

**Phase 6 — Memory + speed + semantics.** FLOW-01/02/04/05/06/09, PERF-01
(trace → preload → heading-outside-Suspense), SLATE-20/A11Y-01/04/05/06/07/08,
REVIEW-19/20. Acceptance: refresh/share restores compare sides, analytics
dimension/mode, slate filters, non-risk form fields; dialog Tab trap has no
dead stop; lazy-route heading time measured and improved (or trace documented
with the real cause and a follow-up item in this file). Proof: Playwright
journeys re-walked with the flows-perf script shape; axe still clean.

**Phase 7 — Polish tail (P3s).** Remaining DS-13/15/16/17/18 items, INTEL-05–11
residue, ODDS-01–06 (post-seed shots), RUNS catalog residue, PERF-02/03.
Acceptance: dark-only documented in `docs/web-app.md`; forced-colors block
consolidated in `tokens.css`; saved-odds populated shots reviewed. Proof:
final full shot sweep at 1440/834/390 for all 14 routes.

## 7. Explicit non-goals

- **No gate, risk, ticket, book-order, market, or slip-word changes** — by
  rule, not preference. Display of recorded gates is formatting only.
- **No light theme.** Dark-only is the product (`ui-polish-plan.md`); Phase 7
  documents it. Transparency/density/motion prefs already cover adaptation.
- **No nav restructure, no new routes, no merged Analytics/Review.** The
  IA fix is labeling, counts, and state preservation, not boxes.
- **No risk persistence or URL prefill** — forbidden by `AGENTS.md:118,125`;
  FLOW-02 is solved with URL-synced *non-risk* fields plus an honest hint.
- **No wiring Jev/Tail-Jev postmortem or Analyze providers** — copy becomes
  honest ("Not configured"); enabling providers is a product decision with
  paid-call implications, out of scope here.
- **No TUI changes, no Cognito changes, no new paid sources/markets.**
- **No glass increase.** Depth comes from hierarchy and components (Phase 2),
  not more transparency — `ui-polish-plan.md` already caps this.

## 8. Risks and open questions (owner-only decisions)

1. **Rename "Parlay intelligence" → "Check a slip"?** Recommendation: yes
   (nav label only; route and page title can follow or stay). Cost: muscle
   memory + any external links/bookmarks to the label (route unchanged).
2. **Tab semantics split (A11Y-06/SET-05):** radiogroup mode for preference
   toggles + wired tabpanels for sport/league/view. Recommendation: adopt the
   split in Phase 6; alternative (all toggle buttons) is simpler but loses
   arrow-key tab navigation on the slate chooser, which keyboard users use.
3. **Changelog timestamp format:** `AGENTS.md` requires UTC headings;
   this plan's brief asked for America/Chicago. Recommendation: keep the UTC
   heading (repo convention, sortable) and add an America/Chicago line in
   each phase entry body. Owner confirms or overrides.
4. **Compare zero-scaffolding (COMP-01):** hide zero rows (recommended) vs
   keep full legend for auditability. Hiding risks "where did Agreed go?"
   confusion; the reason-note copy mitigates it.
5. **Gate-lens API change (ANLY-02):** `recordedGates` in the gate-lens
   response is a wire addition (additive, old UI ignores it). Recommendation:
   ship server+UI in the same phase (Phase 1) to avoid a window where the UI
   still shades 0.80.
6. **PERF-01 cause is unverified.** ~800ms on every lazy route in dev *and*
   prod with 1–3ms APIs suggests chunk-eval/query waterfall, but no trace was
   taken in this audit. Phase 6 must trace before optimizing; do not let
   anyone "fix" it speculatively.
7. **Unreachable populated states** (saved-odds populated board, spread-flip
   row copy, corrupt-save/NoSlate shots, 480-row browser timing): Phase 1's
   fixture seeding (FLOW-08, PERF-03) must land before the affected phases
   close, or those boxes stay honestly unchecked with code-evidence noted.

## Appendix — unauditable surfaces (named, with reason)

- **Live site authenticated app** behind Cognito sign-in
  (https://parlay.bencully.com/ read-only comparison only; no login attempted).
- **Paid paths by design:** Start analysis on the real engine, Analyze parlay,
  Jev/Tail-Jev postmortem — audited in disabled/unconfigured/copy states only.
- **Saved-odds populated board, placeholder-collapse Props board, spread/flip
  and corrupt/NoSlate shots** — unreachable in the fake fixture; code- and
  test-fixture-grounded (see §8.7). Everything else in `00-inventory.md` was
  screenshot-audited at 1440/834/390.
