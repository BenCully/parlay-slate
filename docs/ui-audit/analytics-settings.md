# UI audit — Analytics & Settings (per-tab)

Scope: ANLY-01 overview, ANLY-02 sport page, SET-01/02 Settings, incl. `charts.tsx`.
Method: source read (`web/src/features/analytics/*`, `web/src/features/settings/*`,
`web/src/components/{TabBar,SegmentedControl}.tsx`, plus the server copy/thresholds the UI
renders), shots in `docs/ui-audit/shots/{analytics,analytics-football,settings}/{1440,834,390}.png`,
and live repros against the fake engine at `http://127.0.0.1:5173` (`GET /analytics`,
`/analytics/football`, `/analytics/hockey`, `/settings`, `/analytics?risk=balanced`,
`/analytics?from=2099-01-01&to=2099-12-31`, filter-fill, scroll-to-section captures).
No paid run was started. No gate value is proposed anywhere below: the gate lens must keep
reading each run's recorded verify gate, and the server banner already does
(`review/repo/analytics.ts:199-202`, live text “Simulation only. Verify gate 0.80 across
these runs.”). UI highlighting/copy around it is in scope; the gates are not.

Data caveat (evidence, not a defect): the fake review DB is sparse — `Graded 2 · Pending 3`
(all-time line, `shots/analytics/1440.png`), so most sports/leagues/buckets are `n=0` or
`n=1`. Empty/low-n states below are therefore *representative*, and no populated-state
numbers are invented. Where a finding is about “n=1 shown as 0.0%/100.0%”, that is the fake
data faithfully exposing the missing caveat.

Scores are 1 (poor) – 5 (strong), one-sentence justification each.

---

## 1. ANLY-01 — `/analytics` overview

**Purpose.** “How every graded pick did, by sport” (`AnalyticsPage.tsx:147`): compare sports
on hit ratio, record, units, ROI, Brier; then drill into a sport.
**Primary action.** Pick a sport card → sport page; secondarily narrow by
From/To/Model/Prompt/Scope/Risk and export CSV.

**Current hierarchy.** ResultsSwitch → H1 → one-line definition → sticky filter bar
(6 fields + Export) → all-time counts → totals/live line → Cards|Table → sport cards
(hit % huge, then record, delta/verdict, units/ROI, avg price, Brier, disclaimer,
sparkline, low-n note last) → Leagues table → Parlays list → gate lens → Breakdowns
explorer → Risk tiers → Spread flips.
**Should-be hierarchy.** Filters (with active state + clear) → totals for the *filtered*
range → sport cards with sample-size caveat *attached to the hit number* → leagues →
gate lens → breakdowns (default ≠ Leagues) → parlays, risk, flips each once. Every
hit ratio shows its n and Wilson CI at the same visual weight as the number itself.

| Dimension | Score | Justification |
|---|---|---|
| Clarity | 2 | Hit ratio is defined once, but W-L-P order, voids/pending, ROI, Brier basis, Wilson CI, and “Within noise” are never defined where they appear. |
| Hierarchy | 2 | A 32px “100.0%” from one pick dominates the card while its “Small sample (n = 1)” is the last line, below the fold in all three shots. |
| Density | 2 | Cards have large inter-line gaps and empty-sport cards stretch to full grid height as mostly blank panels (`shots/analytics/1440.png`). |
| Consistency | 3 | Segmented controls, risk-tier labels, and accent tops are consistent, but record headers, sample vocabularies, and totals formatting drift across sections. |
| Responsiveness | 3 | Cards collapse to one column and filters wrap at 390px, but the sticky bar becomes a tall block and empty cards waste most of the phone viewport. |
| Accessibility | 2 | A filter change permanently replaces the totals line with “Filters updated.”, and low-sample is conveyed by 0.72 opacity alone in tables. |
| Speed | 3 | Gate/Breakdowns queries are gated on overview success (`AnalyticsPage.tsx:102-107`), a waterfall whose sections pop in late with plain-text loading. |

## 2. ANLY-02 — `/analytics/:sportId` sport page

**Purpose.** Per-sport deep dive: record/KPIs, rolling-20 trend, and breakdowns by
market, risk, verify-confidence tier × price bucket, model/prompt, league, calibration, tags.
**Primary action.** Switch sport (TabBar) or read trend/calibration; filters are secondary.

**Current hierarchy.** ResultsSwitch → H1 + Export (top-right) → sport TabBar → sticky
filter bar (no Risk field) → 4 KPI tiles (`<h2>`s) → trend chart/table → Markets →
Risk tiers → tier×bucket grid → Model/prompt → Leagues → Calibration plot + 2 tables →
Failure tags.
**Should-be hierarchy.** Same skeleton, but: identical filter bar to overview (incl. Risk
+ merge, with carried values visible), KPI labels as labels not headings, a real empty
state when the sport has no graded picks, and calibration tables that flag low-n buckets
the plot already marks hollow.

| Dimension | Score | Justification |
|---|---|---|
| Clarity | 2 | “Beat the market / Within noise”, tier-cell shorthand (`70.0% (18) +2.1`), and `jev · v` labels require insider knowledge the page never supplies. |
| Hierarchy | 3 | KPIs → trend → breakdowns is a sensible order, but four KPI `<h2>`s compete with section headings and empty sports render a full scaffold of zeros. |
| Density | 3 | Tables are compact, but six mostly one-row sections (Markets, Risk, Prompt, Leagues…) make a long, repetitive scroll at every width. |
| Consistency | 2 | The filter bar drops Risk/merge yet still inherits them from the URL, Export moves from inside the bar to the title row, and sample caveats use four different forms. |
| Responsiveness | 3 | Defaulting to Table under 720px (`SportAnalyticsPage.tsx:90-92`) and the wrapping TabBar work, but the sticky bar overlays section headings when scrolled to. |
| Accessibility | 3 | Calibration points are focusable with spoken labels and a Table alternative exists for trend, yet the line chart exposes only its last point to keyboard users. |
| Speed | 3 | Four queries fire in parallel, but trend has no pending branch, so an empty axis with “No graded picks yet.” flashes before data arrives. |

## 3. SET-01/02 — `/settings` (Display, Motion, Setup/Diagnostics)

**Purpose.** Browser-only display preferences (time zone, transparency, density, motion,
pause) plus read-only server diagnostics. Nothing here calls a book or model.
**Primary action.** Change a preference (applies instantly, saved in this browser);
diagnostics is a look-only secondary.

**Current hierarchy.** H1 → scope disclaimer → Display panel (time zone select + live
clock, Transparency, Density, scope note, Reset) → Motion panel (segmented, Pause,
blank preview box + Replay) → Setup panel containing only a closed Diagnostics `<details>`.
**Should-be hierarchy.** Display and Motion prefs usable even when the API is down →
one scope line per panel → resolved-value hints under each “System” control → a preview
with visible sample content → Reset (all prefs, annotated) at the foot of the prefs →
Diagnostics as its own open, plain-language status panel with Refresh.

| Dimension | Score | Justification |
|---|---|---|
| Clarity | 3 | Preference labels are plain, but “System” never says what it resolves to and diagnostics values are raw enums (`ready`, `present`). |
| Hierarchy | 3 | Display → Motion → Setup is logical, yet Reset lives in Display while also resetting Motion, and Diagnostics is buried two levels deep. |
| Density | 4 | Panels are roomy and scannable at all widths; only the empty motion-preview rectangle wastes space. |
| Consistency | 3 | Three segmented controls behave identically, but time zone is a lone `<select>`, preview strategy differs per preference, and scope disclaimers repeat. |
| Responsiveness | 4 | Single-column stacking and the 479px diagnostics reflow (`settings.module.css:38-41`) hold up in the 390px shot. |
| Accessibility | 3 | Labels, 44px targets, and `aria-pressed` on Pause are good, but preference “tabs” have no tabpanels and saves/resets announce nothing. |
| Speed | 4 | Preferences are synchronous localStorage writes with no extra fetches beyond bootstrap; the only cost is a 1s clock timer. |

---

## Findings — Analytics

### Finding ANLY-01 · P0 · Filtered-to-zero replaces the page and traps the user
- **Evidence:** live repro `GET /analytics?risk=balanced` on the fake DB (only a pre-risk
  pick exists) → page body is exactly “Analytics / Import saved runs from Review. / Use
  Review, then Rescan. / Rescan” with no filter bar. Same state at
  `?from=2099-01-01&to=2099-12-31`. Code: empty check uses *filtered* totals
  (`AnalyticsPage.tsx:130-132`), `AnalyticsEmpty` at `:74-93`, while the merge toggle
  that would fix Balanced lives only in that removed bar (`:182-186`).
- **Wrong:** a legitimate filter (Balanced, or any future date range) is misdiagnosed as
  “never imported”; the user cannot clear the filter, widen dates, or merge pre-risk
  without hand-editing the URL. Rescan (re-import from disk) cannot help either state.
- **Fix:** show the import empty state only when the *unfiltered* totals are empty
  (`filters.data.graded === 0 && filters.data.pending === 0`, the all-time line at
  `:189`). Otherwise keep full chrome and render a filtered-empty `StateView`:
  title “No graded picks match these filters.”, body “Try a wider date range or clear a
  filter.”, actions “Clear filters” (primary) and, when `risk=balanced`, “Merge pre-risk
  runs” (sets `mergePreRisk=1`). Also surface Rescan mutation errors inline (`:76-83`
  currently has no `isError` UI).
- **Files:** `web/src/features/analytics/AnalyticsPage.tsx:74-93,124-132,182-189`.

### Finding ANLY-02 · P0 · Gate lens hardcodes 0.80 as “the unchanged gate”
- **Evidence:** live gate-lens capture (cutoff rows 0.75/0.80/0.85/0.90, 0.80 row shaded)
  and accessibility snapshot showing a stray row text “unchanged gate” between 0.75 and
  0.85. Code: `AnalyticsPage.tsx:305-306` (`row.cutoff === 0.8`, `aria-label` on `<tr>`),
  `.gateCurrent` inset shadow only (`analytics.module.css:71`). Banner itself is correct
  and names recorded gates (`review/repo/analytics.ts:199-202`).
- **Wrong:** with mixed recorded gates (e.g. 0.75 and 0.85 — the banner’s own multi-gate
  branch), shading only 0.80 asserts a gate no run recorded; `aria-label` on a table row
  is unreliably announced, and nothing visible explains the shading. The unit test bakes
  the bug in (`analytics-ui.test.tsx:199`).
- **Fix:** return `recordedGates: number[]` from `GET /analytics/gate-lens`; shade *and*
  suffix each cutoff cell that is in that set, e.g. cell text `0.80 (recorded gate)`;
  delete the `<tr aria-label>`; add caption “Each cutoff re-scores the same picks against
  that run’s own recorded verify gate. Shaded rows match a recorded gate in this range.”
  Never hardcode 0.80 in the page. No gate values change — this only labels recorded ones.
- **Files:** `web/src/features/analytics/AnalyticsPage.tsx:270-317`,
  `web/src/features/analytics/analytics.module.css:71`, `review/repo/analytics.ts:188-203`,
  `web/src/app/api.ts:312-314`, `analytics-ui.test.tsx:199`.

### Finding ANLY-03 · P0 · Low-sample caveats are buried, muted, or absent — n=1 reads as fact
- **Evidence:** `shots/analytics/1440.png` — Football “0.0% 0–79%” and Soccer “100.0%
  21–100%” dominate; “Small sample (n = 1)” is the card’s last line (`AnalyticsPage.tsx:221`),
  off-viewport in all shots. Tables show “Premier League 1-0-0 · 100.0%” and gate/breakdown
  rows with `n=1` and no flag at all (`:246-255, :331-338` — low-sample is only
  `opacity:0.72`, `analytics.module.css:45`). Sport calibration tables list n=1 buckets
  unflagged (`SportAnalyticsPage.tsx:306-318`) and the headline reads “Biggest gap: model
  0.90-1.00, -91.0 pts.” from one pick (`:69-81`). Threshold is n<15
  (`server/analytics-routes.ts:335`, `review/metrics.ts:250`) and is stated nowhere.
  Three vocabularies coexist: “Small sample (n = …)”, “low n (…)”
  (`analytics-format.ts:52`), “Hollow = low sample” (`charts.tsx:275`).
- **Wrong:** the exact sparse state this audit runs in is presented as rates; a reader
  reasonably concludes Soccer is perfect and Football is winless.
- **Fix:** one component, everywhere `lowSample` is true, placed *adjacent to the number*:
  chip text `Low sample — n = {n} decided picks (under 15)`. Add an `n` column to league,
  breakdown, gate, and calibration tables; in `gapLine`, only name a gap when the bucket
  has ≥15 picks, else “Not enough picks to call a calibration gap yet (largest bucket: n = {max}).”
  Demote the hit % itself (muted, smaller) when low-sample.
- **Files:** `analytics-format.ts:50-54`, `AnalyticsPage.tsx:212-221,334`,
  `SportAnalyticsPage.tsx:60-81,184,306-323`, `charts.tsx:271-276`,
  `analytics.module.css:40-46`.

### Finding ANLY-04 · P1 · Records hide voids and pending; the help sentence is false
- **Evidence:** help text `AnalyticsPage.tsx:147` (“pushes and voids are listed but never
  counted”) vs `record()` rendering only `w-l-p` (`analytics-format.ts:33-35`). API rows
  carry `v` (voids) and `pending` (`review/repo/analytics.ts:56-61`); live league row
  “NFL | 0-0-0 | — | 0.0u” hides 2 pending picks (sport API) and reads as a played 0-0-0.
- **Fix:** extend `record()` to append non-zero counts: `1-1-0` → `1-1-0 (+2 pending)`,
  `1-1-0 (+1 void)`; rename headers to “Record (W–L–P)” (see copy pass) and correct the
  help sentence (copy pass #1). Apply in cards, totals line, and every table.
- **Files:** `analytics-format.ts:33-35`, `AnalyticsPage.tsx:147,190,232,246,277,300,331,353`,
  `SportAnalyticsPage.tsx:183,220,230,270,286`.

### Finding ANLY-05 · P1 · Any filter change permanently replaces the totals line
- **Evidence:** live repro — fill From=`2026-11-22` → live-region text changes from
  “All sports · 1-1-0 · 50.0% · Within noise · -0.3u” to “Filters updated.” and never
  reverts (screenshot during repro). Code: single `<p aria-live>` is both the visible
  totals line and the announcer; `live` state set at `:117`, rendered `:190`
  (`live || totals…`), never cleared.
- **Fix:** split them — visible totals paragraph (always current totals), plus a
  visually-hidden `aria-live="polite"` region announcing
  “Filters updated. Showing {totals sentence}.” once per change. Sport page has no
  equivalent totals line at all; add the hidden announcer there too.
- **Files:** `AnalyticsPage.tsx:108,117,190`, `SportAnalyticsPage.tsx:100-105` (add).

### Finding ANLY-06 · P1 · Sport page has no empty state (Hockey renders a zero scaffold)
- **Evidence:** live `/analytics/hockey` innerText: “Record 0-0-0 · — / Small sample
  (n = 0) / Beat the market — · Within noise / Units 0.0u / Brier — vs market — …
  Verify confidence is not a win probability.” followed by empty-axis trend, header-only
  Markets table, and header-only calibration tables. Code paths:
  `SportAnalyticsPage.tsx:180-199,216-224,296-325` have no `n===0` branch (only unknown
  sport at `:107` and load error at `:108-112`).
- **Wrong:** “0.0u”, “Within noise”, and empty chart axes assert results for a sport with
  no picks; seven sections of chrome imply seven findings.
- **Fix:** when `summary.n === 0 && summary.pending === 0` (or, with filters active, the
  same filtered-empty pattern as ANLY-01), render `StateView kind="empty"` under the
  TabBar+filters: “No graded {Sport} picks in this range.” + secondary link “See all sports”.
  Keep Export CSV (it exports legs, correctly empty) but keep it in that empty view.
- **Files:** `SportAnalyticsPage.tsx:107-199,216-325`.

### Finding ANLY-07 · P1 · Filter bars differ between overview and sport page; carried Risk is invisible on sport page
- **Evidence:** overview bar has Risk + conditional Merge + Export inside
  (`AnalyticsPage.tsx:170-187`); sport bar has only From/To/Model/Prompt/Scope with Export
  in the title row (`SportAnalyticsPage.tsx:142,157-179`), yet its `allowedSearch`
  preserves `risk`/`mergePreRisk` (`:52-53`) — arriving from overview with Balanced
  silently filters the sport page with no visible control or value. The two bars are
  ~35 duplicated lines each and have already drifted.
- **Fix:** extract one `AnalyticsFilterBar` (props: `showRisk`, `exportHref`) used by both
  pages; sport page gets Risk + merge; render active-filter chips (incl. inherited risk)
  with a “Clear all” action. Export placement identical on both.
- **Files:** `AnalyticsPage.tsx:148-188`, `SportAnalyticsPage.tsx:52-58,140-179`.

### Finding ANLY-08 · P1 · Sticky filter bar covers section headings on scroll/jump
- **Evidence:** live sport-page scroll capture — “Risk tiers” heading is clipped under the
  sticky bar. CSS: `.bar { position: sticky; top: var(--rail-h) }`
  (`analytics.module.css:3-17`), no `scroll-margin-top` anywhere in the file; at 390px the
  bar wraps to ~180px tall (`shots/analytics-football/390.png` top).
- **Fix:** add `scroll-margin-top` to analytics `section h2`s equal to rail + bar height
  (use a CSS custom property set by the bar, or a conservative fixed offset per breakpoint);
  consider `position: sticky` only ≥720px where the bar is one row.
- **Files:** `analytics.module.css:1-25,43-54`.

### Finding ANLY-09 · P1 · Tables drop n/CI, lack captions and header scope
- **Evidence:** league (`AnalyticsPage.tsx:246`), breakdown (`:331`), gate (`:277,300`),
  markets/risk/prompt/leagues (`SportAnalyticsPage.tsx:220,230,270,286`) uniformly show
  Record/Hit/Units only, although every row DTO carries `n` and `ci` (Wilson is rendered
  only on cards and the overview Table mode, `:212,235`). Captions exist only on gate/risk
  tables (`:276,299,352`); no `<th scope="col">` except the tier row header
  (`SportAnalyticsPage.tsx:254`). Header for the same concept varies: “Wins–losses–pushes”,
  “Record”, “Picks (w+l+p)”.
- **Fix:** one table pattern for all analytics tables: `<caption>` (visible or sr-only),
  `scope="col"` headers, columns Record (W–L–P + pending/voids per ANLY-04) | Hit ratio
  (+ Wilson CI inline) | n | Units. Table mode on overview gains the same columns
  (see ANLY-11) instead of silently dropping metrics.
- **Files:** both pages (table sites above), `analytics-format.ts:33-41`.

### Finding ANLY-10 · P1 · Charts: keyboard/legend/single-point gaps
- **Evidence:** `LineChart` is a focusable `role="img"` whose label carries only the last
  point (`charts.tsx:68-70,106-113`); per-point `<title>`s (`:141`) are unreachable by
  keyboard (circles have no tabindex). Warming (dashed) segments (`:91-129`) are never
  explained in UI. With one point (`shots/analytics-football/1440.png`) no line is drawn
  (`:126` needs ≥2) and the end label collides with the axis (`:144-153`). `CalibrationPlot`
  SVG has no role/label (`:203`); points are focusable with good labels (`:225-245`) —
  keep that, add the missing summary. Trend table alternative exists (good) but is hidden
  behind a toggle whose state is not URL-backed.
- **Fix:** chart `aria-label` → “Rolling 20-pick hit ratio. {n} graded picks. Last window
  {pct} on {day}.”; visible legend under trend when any point is warming: “Dashed = fewer
  than 20 picks so far (window warming up).”; single-point caption (copy pass);
  calibration `<svg role="img" aria-label="Calibration: model and market predicted
  probability vs hit rate. Points on the dashed diagonal are calibrated.">`.
- **Files:** `charts.tsx:64-161,194-280`, `SportAnalyticsPage.tsx:190-215`.

### Finding ANLY-11 · P2 · Overview Table mode silently drops most metrics; cards are giant links
- **Evidence:** Table mode columns Sport/W-L-P/Hit/Units only (`AnalyticsPage.tsx:232-238`)
  vs nine metrics on cards (`:212-221`) with no note that data was dropped. Accessibility
  snapshot: each card link’s accessible name is its entire text content (truncated
  mid-Brier), with the helpful “Open {Sport} analytics.” (`:222`) buried at the end.
- **Fix:** Table mode: add n, Wilson CI (already appended), Verdict, ROI columns — or a
  caption “Record, hit ratio, and units only — open a sport for market-relative results.”
  Cards: make only the sport-name row the link (stretched-link pattern), accessible name
  “{Sport} analytics — hit {pct}, record {record}”.
- **Files:** `AnalyticsPage.tsx:192-240`.

### Finding ANLY-12 · P2 · Breakdowns explorer duplicates Leagues by default; state is ephemeral
- **Evidence:** default dimension is `league` (`AnalyticsPage.tsx:99`), so on load the
  Breakdowns table repeats the Leagues table directly above it (live text: same 3 leagues,
  different order). Dimension and Cards/Table mode are `useState` (`:98-99`) — refresh,
  share, and sport-page round-trips lose them. Loading is bare text (`:326`); CSV export
  ignores the dimension entirely (leg-level export; server 400s `dimension` on export).
- **Fix:** default dimension `market`; URL-back `dimension` and layout mode; skeleton row
  while pending; empty-state line when rows are empty; relabel export “Export graded picks
  (CSV)” (copy pass) so its grain is explicit. Keep the 9 dimensions as-is.
- **Files:** `AnalyticsPage.tsx:98-99,187,319-345`, `web/src/app/api.ts:298-306`.

### Finding ANLY-13 · P2 · Parlays panel shows “Football 0-0” and hides a pending ticket
- **Evidence:** panel renders bare bullets `{label} {w}-{l}` (`AnalyticsPage.tsx:262-269`);
  live API row has `pending:1, hit:null, netUnits:0, n:0` (`review/repo/analytics.ts:253-279`)
  yet the UI shows “Football 0-0”, indistinguishable from a settled 0-0. Help text says
  market/action filters don’t apply but never says date/model/prompt/risk do.
- **Fix:** mini-table Scope | Record (W–L) | Pending | Hit | Units with the low-sample
  chip (ANLY-03); help copy per copy pass. Cross-sport row already handles empty correctly.
- **Files:** `AnalyticsPage.tsx:262-269`.

### Finding ANLY-14 · P2 · Gate-lens tables invent zero rows and repeat identical rows unexplained
- **Evidence:** Actions synthesizes `0-0-0` for any of Take/Lean/Pass/Dropped the API did
  not return (`AnalyticsPage.tsx:279-288`; live API returns only take/pass/lean).
  All four cutoff rows are identical in the fake data with no `n` column and no note they
  re-score the *same* picks (`:302-313`). Flip totals appear twice: gate table
  “Flip (derived)” (`:289-293`) and the bottom Spread-flips section (`:368-372`).
- **Fix:** render only returned actions (or “— not in this scope”); add `n` to Cutoffs and
  the caption from ANLY-02; delete the bottom Spread-flips section and keep the single
  gate-table Flip row, whose separation from Take counts is already correct and valued.
- **Files:** `AnalyticsPage.tsx:270-317,368-372`.

### Finding ANLY-15 · P3 · Trend pending state asserts “No graded picks yet.”
- **Evidence:** `SportAnalyticsPage.tsx:195-199` — while `trend.isPending`, points are
  `[]`, so the chart branch renders empty axes and the figcaption “No graded picks yet.”
  Calibration handles pending (`:325`); trend does not. The Table branch’s default
  “latest 20” (`:206`) and its Show all/latest toggle (`:212`) never state the count.
- **Fix:** pending → skeleton box matching chart height; caption “Latest 20 of {N} windows”
  above the table; rename column “Pick” → “Pick #” (`:204-207`).
- **Files:** `SportAnalyticsPage.tsx:193-214`.

### Finding ANLY-16 · P3 · Error/503/empty copy misdirects; Rescan failure is silent
- **Evidence:** 503 title/body “Analytics needs the review database.” / “Start the server
  once to create it.” (`AnalyticsPage.tsx:125-126`) — the server *is* running to serve the
  503 — with no pointer to Settings diagnostics. Generic error (`:128`) shows no body.
  `AnalyticsEmpty` Rescan mutation (`:76-83`) renders no error on failure.
- **Fix:** copy-pass replacements #9/#10; link “Open Settings” to `/settings`; render
  rescan error inline with the existing Try-again pattern.
- **Files:** `AnalyticsPage.tsx:74-93,124-128`.

### Finding ANLY-17 · P3 · Tier-by-price grid: `low n (0)` vs `—`, unexplained cell shorthand
- **Evidence:** live football grid “low n (1) | low n (0) | — | —” — a zero row that exists
  says `low n (0)`, an absent row says `—` (`analytics-format.ts:50-54`,
  `SportAnalyticsPage.tsx:255-257`). Populated cells read `70.0% (18) +2.1`
  (`analytics-ui.test.tsx:271`) with no legend for hit/n/delta-points.
- **Fix:** n=0 → `—` uniformly; footnote under grid: “Cell = hit ratio (picks) · points vs
  market. “Low n” = fewer than 15 picks.” (copy pass).
- **Files:** `analytics-format.ts:50-54`, `SportAnalyticsPage.tsx:240-264`.

### Finding ANLY-18 · P3 · Raw/awkward labels: `jev · v`, `moneyline`, “1 weeks”, KPI `<h2>`s
- **Evidence:** live sport page “jev · v” — server builds `model || ' · v' || prompt_version`
  with empty prompt (`review/repo/analytics.ts:298`), rendered raw at
  `SportAnalyticsPage.tsx:272-273`; markets render raw key “moneyline” (`:221`);
  sparkline summary “Units trend: down 1.0 over 1 weeks” (`review/repo/analytics.ts:429`,
  rendered `AnalyticsPage.tsx:208,220`); empty cards add noise line “No weekly units in
  this range”. KPI tiles use `<h2>` for labels (`SportAnalyticsPage.tsx:182-188`), and
  “Beat the market” asserts the conclusion the body then qualifies as “Within noise”.
- **Fix:** prompt label fallback “prompt not recorded” (server) + UI guard; `marketLabel`
  title-caser in `analytics-format.ts` (“Moneyline”); pluralize weeks server-side
  (“over 1 week”); suppress the no-weekly-units line on empty cards; KPI labels as
  `<p class="tileLabel">`, heading “Vs the market”.
- **Files:** `review/repo/analytics.ts:298,429`, `analytics-format.ts` (add helper),
  `AnalyticsPage.tsx:205-209`, `SportAnalyticsPage.tsx:180-188,221,272-273`.

---

## Findings — Settings

### Finding SET-01 · P1 · All preferences are blocked when the API is down, though they are browser-only
- **Evidence:** `DisplaySettings.tsx:52-53` returns a full-page error before rendering any
  preference when bootstrap fails; the preferences themselves need only localStorage
  (`display-prefs.tsx:19-37,65-68`) and motion context. Inventory SHELL-04 already notes
  Settings is boot-gated.
- **Fix:** render Display + Motion unconditionally; only the Diagnostics panel consumes
  bootstrap — inside Setup show the disconnected `StateView` + Try again there.
- **Files:** `DisplaySettings.tsx:35-61,138-171`.

### Finding SET-02 · P1 · “Reset display preferences” also resets Motion — undiscoverable, unconfirmed, silent
- **Evidence:** button sits in Display panel (`DisplaySettings.tsx:116-118`) but handler
  resets motion setting, pause, transparency, density, and time zone (`:63-70`); no
  confirmation, no undo, no announcement (test at `DisplaySettings.test.tsx:261-290`
  verifies silent application). A user in the Motion panel never learns this button exists.
- **Fix:** move reset below Motion (or rename in place with explicit scope, copy pass);
  add visually-hidden `aria-live` “Preferences reset: Eastern time, System transparency,
  Comfortable density, System motion, motion on.” Keep one-click (values are reversible),
  keep no confirm dialog.
- **Files:** `DisplaySettings.tsx:63-70,115-118`.

### Finding SET-03 · P1 · Motion preview is a blank box to sighted users
- **Evidence:** all three settings shots show an empty dark rectangle; the only label is
  `<span className="sr">Motion preview</span>` inside an empty glass div
  (`DisplaySettings.tsx:27-31`, `settings.module.css:22-27`). `fadeRise` replay (`:24`)
  animates an empty surface; under Reduced there is visibly nothing to replay and no text
  says so.
- **Fix:** put sample content in the preview (a mini heading + two text lines that rise);
  add a visible caption naming the resolved mode, e.g. “Previewing: Full motion (System
  resolves to Full on this device).” / “Previewing: Reduced motion — highlights do not move.”
  Keep the sample `aria-hidden` and the caption as the text alternative.
- **Files:** `DisplaySettings.tsx:19-33,136`, `settings.module.css:21-27`.

### Finding SET-04 · P2 · “System” controls hide their resolved value
- **Evidence:** Transparency System resolves via media query internally (`display-prefs.tsx:57-63`)
  but the resolved value is not exposed in context state (`:10-15`) nor shown; Motion passes
  `resolved` only to the preview (`DisplaySettings.tsx:136`). Three identical
  System/Reduced/Full groups (`:92-131`) are indistinguishable by control name alone.
- **Fix:** expose resolved transparency/motion; one helper line under each control
  (copy pass #15). No behavior change.
- **Files:** `display-prefs.tsx:10-15,57-63`, `DisplaySettings.tsx:90-136`.

### Finding SET-05 · P2 · Pause button name flips to a state word; tablist semantics for toggles
- **Evidence:** `DisplaySettings.tsx:133` — pressed state reads button name “Paused”.
  All preference/segmented controls are `role=tablist/tab` with no tabpanels
  (`TabBar.tsx:89-122` via `SegmentedControl.tsx:14`), so screen readers announce
  “Transparency, tab, System” for a preference toggle.
- **Fix:** constant name “Pause motion highlights”, pressed → “Resume motion highlights”
  (keep `aria-pressed`). Longer term, give `SegmentedControl` a radiogroup mode
  (`role=radiogroup/radio, aria-checked`) for preference use — coordinate with the shell
  audit since TabBar is shared; do not change sport-switcher tab semantics here.
- **Files:** `DisplaySettings.tsx:132-135`, `components/SegmentedControl.tsx:3-15`,
  `components/TabBar.tsx:88-124`.

### Finding SET-06 · P2 · Diagnostics: buried, raw enums, no remediation or refresh
- **Evidence:** live expanded diagnostics: “Storage ready · parlay-e2e-50869 / Odds cache
  newest No cached prices yet / Review database Ready / Curl for BetMGM present /
  Playwright present / Models: Jev: configured · Tail-Jev: missing AUTOJEV_URL,
  AUTOJEV_API_KEY”. Code: single closed `<details>` inside an otherwise-empty “Setup”
  section (`DisplaySettings.tsx:138-171`); values are raw DTO strings (`:58-61,154-166`);
  no checked-at time, no refresh, latest run id is unlinked plain text (`:158`).
- **Fix:** retitle section “Diagnostics” (drop Setup indirection), open by default;
  status chips with plain words — Ready / Not found / Missing — keeping env-var names;
  per-model line “Tail-Jev — not configured. Missing AUTOJEV_URL, AUTOJEV_API_KEY in .env;
  restart the server after editing.”; add “Checked {time}” + Refresh (boot refetch);
  link latest/active run ids to `/runs/{id}`.
- **Files:** `DisplaySettings.tsx:138-171`, `settings.module.css:28-37`.

### Finding SET-07 · P3 · Intro and scope notes repeat themselves before the user reaches a control
- **Evidence:** intro (`DisplaySettings.tsx:75`) and Display help (`:115`) say the same
  browser-only disclaimer twice, both in negative form (“does not call… does not edit…”),
  occupying the first read on every width (`shots/settings/1440.png`).
- **Fix:** single positive scope line (copy pass #13); delete the duplicate.
- **Files:** `DisplaySettings.tsx:75,115`.

### Finding SET-08 · P3 · Time-zone options cryptic; preview clock duplicated
- **Evidence:** options “Eastern time, the slate day” / “Local time, display only”
  (`DisplaySettings.tsx:85-86`); the 1s-ticking preview (`:42-50,89`) duplicates the rail
  clock visible in every shot. “display only” explains nothing; analytics date filters do
  not follow this preference either (native date inputs), which the label could imply they do.
- **Fix:** copy-pass option labels; keep the preview (it is the feedback for the select)
  but add `aria-hidden` ticking is unnecessary — `<time>` is not a live region; leave.
- **Files:** `DisplaySettings.tsx:79-89`.

---

## Copy pass — word-for-word replacements

Apply exactly; templates in `{braces}`. No numbers/gates change.

| # | Where | Current | Replacement |
|---|---|---|---|
| 1 | Overview help, `AnalyticsPage.tsx:147` | `How every graded pick did, by sport. Hit ratio is wins ÷ (wins + losses); pushes and voids are listed but never counted.` | `How graded picks did, by sport. Hit ratio = wins ÷ (wins + losses). Pushes, voids, and pending picks are shown separately and never count toward the hit ratio.` |
| 2 | Card hit + CI, `:212` / table `:235`; `wilson()` `analytics-format.ts:38-41` | `100.0% 21–100%` (bare range) | `100.0% (95% Wilson CI 21–100%)` — i.e. replace `{interval}` span text with `95% Wilson CI {interval}`. Add footnote under cards: `Wilson CI is the range the true hit ratio plausibly falls in given this sample size. A wide range means few picks — check n before comparing sports.` |
| 3 | Brier line, `AnalyticsPage.tsx:218` | `Brier 0.828 vs market 0.360 (lower is better).` | `Brier score (model vs market): 0.828 vs 0.360 — lower is better. The model half uses verify confidence as a probability proxy; it is not a calibrated win probability.` |
| 4 | Brier tile, `SportAnalyticsPage.tsx:188`; verify note `:219` (no period) vs `:188` (period) | `0.828 vs market 0.360 (lower is better)` + `Verify confidence is not a win probability` | Same sentence as #3 (without trailing duplicate); everywhere: `Verify confidence is not a win probability.` (with period). Tile heading `Brier` → `Brier score`. Basis: `model_prob` defaults to `verify-confidence-proxy` (`review/migrations.ts:82-83`). |
| 5 | Gate banner (server templates), `review/repo/analytics.ts:199-202` | `Simulation only. Verify gate 0.80 across these runs.` / `…gates 0.80, 0.85 across these runs; cutoffs follow each run's own gate.` / `…No verify gates recorded in these runs.` | `Simulation only. These runs recorded a verify gate of 0.80. Each cutoff below re-scores the same picks against that run's own recorded gate — no gate is changed.` / `Simulation only. These runs recorded verify gates of 0.80, 0.85. Each cutoff below re-scores the same picks against that run's own recorded gate — no gate is changed.` / `Simulation only. No verify gates were recorded in these runs, so cutoffs below are illustrative only.` |
| 6 | Gate cutoff row (new), `AnalyticsPage.tsx:308` | `0.80` | `0.80 (recorded gate)` when in recorded set (ANLY-02); caption: `Cutoffs re-score the same graded picks at different verify bars. Rows are not independent samples.` |
| 7 | Record headers/cells, both pages; `record()` `analytics-format.ts:33-35` | `Wins–losses–pushes` / `1-1-0` | Header: `Record (W–L–P)`. Cell: `1-1-0` normally; `1-1-0 (+2 pending)` / `1-1-0 (+1 void)` when non-zero. Breakdown header `Picks (w+l+p)` (`AnalyticsPage.tsx:331`) → `Picks (W+L+P)`. |
| 8 | ROI, `AnalyticsPage.tsx:216` | `-1.0u · ROI -100.0%` | `-1.0u · ROI -100.0% (net units per decided pick)` |
| 9 | Verdict, `analytics-format.ts:27-31` (used `:190,215`, sport `:186`) | `Beating the market` / `Trailing the market` / `Within noise` | `Ahead of the market` / `Behind the market` / `No clear edge yet`. Footnote under cards & KPI: `“No clear edge yet” means the Wilson CI includes the market's expected hit rate — a points gap alone is not an edge.` Sport tile heading `Beat the market` → `Vs the market`. |
| 10 | Low-n labels, `AnalyticsPage.tsx:221`, sport `:184`, `analytics-format.ts:52`, `charts.tsx:275` | `Small sample (n = 1)` / `low n (2)` / `Hollow = low sample` | `Low sample — n = 1 decided pick (under 15). Treat the hit ratio as a first data point, not a rate.` / `Low n (2 picks)` / `Hollow marker = low sample (fewer than 15 picks)`. Calibration gap fallback (`SportAnalyticsPage.tsx:78`): `No calibration gap in this range.` → `Not enough picks to call a calibration gap yet.`; positive: append ` (based on n = {n} picks)`. |
| 11 | Totals line, `AnalyticsPage.tsx:190` | `All sports · 1-1-0 · 50.0% · Within noise · -0.3u` | `All sports: record 1W–1L–0P · hit ratio 50.0% · no clear edge yet · −0.3 units` |
| 12 | Empty / 503, `AnalyticsPage.tsx:88-89,125-128` | `Import saved runs from Review.` / `Use Review, then Rescan.`; `Analytics needs the review database.` / `Start the server once to create it.` | True-empty: `No runs have been imported for analysis yet.` / `Import saved runs in Review, then return here. Rescan re-imports saved slates from disk; it does not grade games.` Filtered-empty: ANLY-01 strings. 503: `Analytics is unavailable until the review database exists.` / `The review database has not been created on this server. Check Settings → Diagnostics, create it by starting the server once (npm run dev:web), then try again.` |
| 13 | Settings intro/reset/pause, `DisplaySettings.tsx:75,117,133-134` | `This page does not call a book or a model…`; `Reset display preferences`; `Paused` | Intro: `Display and motion preferences for this browser only. They apply immediately, are saved in this browser, and do not change the server, a run, or the terminal settings file.` Reset: `Reset display, motion, and time preferences`. Pause pressed: `Resume motion highlights` (unpressed: `Pause motion highlights`); help: `Pause stops motion highlights for this visit only. It does not stop a run.` |
| 14 | Settings diagnostics values, `DisplaySettings.tsx:154-166` | `ready` / `present` / `missing` / `Jev: configured` | `Ready` / `Found` / `Not found`; model: `Jev — configured.` / `Tail-Jev — not configured. Missing AUTOJEV_URL, AUTOJEV_API_KEY in .env; restart the server after editing.` Storage: `Ready · {dataRootName}`. |
| 15 | Settings helpers (new), under `DisplaySettings.tsx:92-131` | *(none)* | Transparency: `System follows your operating system. On this device it currently resolves to {Reduced transparency‖Full transparency}.` Density: `Compact tightens spacing. Controls stay at least 44px tall.` Motion: `Reduced turns off animation. System currently resolves to {Reduced‖Full} motion on this device.` Time zone options: `Eastern Time (slate day)` / `Local time (this device)` replacing `:85-86`. |
| 16 | Misc analytics, various | `Export CSV`; `Rolling 20-pick hit ratio` unlabeled; parlays help `:264`; `jev · v`; `down 1.0 over 1 weeks` | Export: `Export graded picks (CSV)`. Trend caption (new): `Each point is the hit ratio of the most recent 20 graded picks.` + warming legend (ANLY-10). Parlays help: `Parlay tickets (moneyline Takes only). Date, model, prompt, and risk filters apply; market, action, and scope filters do not.` Prompt label: `Jev · prompt not recorded`. Sparkline (server `review/repo/analytics.ts:429`): `Units trend: down 1.0 over 1 week` (pluralize). |

---

## Top 5 (in order)

1. **ANLY-01 (P0)** — Filtering to zero (e.g. Balanced) replaces the whole page with
   “Import saved runs from Review” and deletes the filters/merge toggle needed to recover.
   Fix the empty condition to unfiltered totals; add a filtered-empty state with Clear filters.
2. **ANLY-02 (P0)** — Gate lens hardcodes 0.80 as “unchanged gate” (`AnalyticsPage.tsx:305-306`)
   while the banner correctly names recorded gates. Highlight/suffix actual recorded gates
   from the API; remove the `<tr>` aria-label. Gate values themselves untouched.
3. **ANLY-03 (P0)** — n=1 hit ratios (0.0%/100.0%, −91.0 pts calibration gap) are presented
   as rates; the low-sample caveat is the card’s last line or opacity-only in tables, and
   the n<15 threshold is stated nowhere. One adjacent “Low sample — n = … (under 15)” chip
   everywhere, plus n columns.
4. **ANLY-04 + ANLY-05 (P1)** — Records silently drop voids/pending (help sentence false),
   and the first filter change permanently overwrites the totals line with “Filters updated.”
   Fix `record()` suffixes/headers and split visible totals from the live region.
5. **SET-01 + SET-02 (P1)** — Settings is fully blocked when the API is down despite prefs
   being browser-only, and “Reset display preferences” secretly resets Motion too, silently.
   Render prefs unconditionally (error only in Diagnostics); rename/annotate/reset-announce.

*Runner-up:* ANLY-06 — sport page needs a real empty state (Hockey renders zeros, “Within
noise”, and empty charts for n=0); ANLY-07 — sport page silently inherits Risk filtering it
cannot show or clear.
