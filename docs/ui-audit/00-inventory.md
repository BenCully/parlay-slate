# UI audit inventory — Parlay Slate (web app)

Master checklist. Enumerated from `web/src/app/App.tsx` (router), `web/src/app/AppShell.tsx` (nav groups), and feature components — not only from what is visible on first load. Live reference: https://parlay.bencully.com/ (read-only). Local evidence: fake engine (`scripts/e2e-server.ts`, `PARLAY_ENGINE=fake`) + saved structured run `run_e2e0e2e0e2e0e2e0e2e0e2e0e2e0e2e0`. No paid Jev/LLM run was started for this audit. Risk-50 behavior must stay identical; gate values are out of scope (`shared/risk.ts` only).

Nav groups (`AppShell.tsx:26-40`): **Slate** — Slate `/`, Parlay intelligence `/parlay-intelligence`, Runs `/runs`, Compare `/compare`, Saved odds `/saved-odds`; **Results** — Analytics `/analytics`, Review `/review` (hidden/filtered when review DB off); **Settings** footer `/settings`.

Each surface is audited at desktop 1440, tablet 834, phone 390 in populated state unless noted; empty/loading/error/long-content/extreme-risk (0 and 100) states are separate rows where reachable without a paid run.

## Shell (all routes)

- [x] SHELL-01 Desktop rail (≥800px): brand, RailWidget orb+clock, Slate/Results groups, Settings footer, account/sign-out (`AppShell.tsx`, `RailWidget.tsx`)
- [x] SHELL-02 Phone bar (<800px): Menu button + chevron, frosted sticky rail, menu sheet with focus trap + Escape-return (`AppShell.tsx:116-156,204-269`)
- [x] SHELL-03 Active-run banner + “Attach to run” (non-run pages while worker runs) (`AppShell.tsx:274-282`)
- [x] SHELL-04 Disconnected banner (non-boot-gated routes) and boot-gated StateView (Home, Run, Settings, New run) (`AppShell.tsx:58-61,273`, `App.tsx:24-43`)
- [x] SHELL-05 Skip link, route-change focus to `<main>`, page titles (`AppShell.tsx:64-81,102-114,198`)

## Slate group

- [x] SLATE-01 Home `/` — latest saved slate, smart landing (first league with Take/ticket): masthead, sticky context bar (Model · source · odds day · quote age · status), Records/Times in Data notes, source-health strip, board note (`features/slate/SlateRoute.tsx`, `features/SlateView.tsx`)
- [x] SLATE-02 Sport tabs (Football, Soccer, Hockey, Basketball, Baseball, Formula 1) + league tabs (NFL/NCAA; 7 soccer leagues; NHL/NCAA M/W; NBA/NCAA M/W; MLB; F1) (`SlateView.tsx`, `params.ts`)
- [x] SLATE-03 Games view: matchup-grouped rows (crest pair, kickoff), threshold meters (implied / relevance / verify vs recorded gates), columns incl. Gates, sort (kickoff/implied/relevance/confidence), Market facet, search, count chips + “Filtered:” state
- [x] SLATE-04 Props view: grouped by game/team, player first, Implied/Verify meters, Market facet, placeholder-collapse + Show placeholders toggle, legacy flat rows (`props-grouping.ts`)
- [x] SLATE-05 Tickets view: ticket cards/stub, ticket search, leg-through to inspector, F1 phrase + same-race assumption text (`TicketPanel.tsx`)
- [x] SLATE-06 Decision inspector dialog: badge once in head (price/book/Copy slip), Gates visualizer, Provenance (probability bar, provider/prompt, evidence times/hash, quote state, quoted-alternatives table), comment fade (`DecisionDetail.tsx`, `components/DetailDialog.tsx`)
- [x] SLATE-07 Empty states: empty league/board (e.g. NFL tab with nothing — expected, not a bug), empty Tickets (“See Take decisions on Games”), no-slips/no-results filter state (`SlateView.tsx`, `TicketPanel.tsx`)
- [x] SLATE-08 Loading: slate skeleton (`Skeleton variant="slate"`, `App.tsx:26,40`); RunLoading skeleton in SlateRoute
- [x] SLATE-09 Error/not-ready: corrupt slate, SLATE_NOT_READY / RUN_NOT_FOUND, API-disconnected StateView (`SlateRoute.tsx:24-30,93-108`)
- [x] SLATE-10 NoSlate (no saved run): “No slate saved yet”, configured/unset model copy (`SlateRoute.tsx:81-91`)
- [x] SLATE-11 Run page `/runs/:runId` (same SlateRoute + `showAllRuns`): All runs / New run affordances
- [x] SLATE-12 Live run state: RunProgressPanel (progress bar, per-league queued/building/saved/failed checklist, elapsed clock, message, Cancel + “already started can still be charged”, disconnected-stream note) (`runs/RunProgress.tsx`, `SlateRoute.tsx:41-79`) — captured via fake engine only; Cancel NOT pressed on a paid run

## Parlay intelligence (simulator)

- [x] INTEL-01 `/parlay-intelligence` + `/:slipId`: paste share link (anywhere-on-page paste fills+opens Paste form), Load slip (free, server fetch), leg editor with uncheck recalc, payout readout, Analyze (PAID — do NOT press; audit disabled/unconfigured state only), Recent slips (deleted-slip state), weak-leg/fair-win/evidence badges, leg edits survive in-app nav (`features/intelligence/ParlayIntelligenceView.tsx`)
- [x] INTEL-02 Empty: no slip loaded; Recent slips empty; unreadable/dead reads grouped (“Not read”) (`ParlayIntelligenceView.tsx`)

## Runs group

- [x] RUNS-01 `/runs` catalog: filters (model/status/source, URL-backed, clear-filters), masonry cards (status pill, takes/favorites/tickets, odds freshness, token usage / “Usage not recorded”), Open / Review / Compare ghost actions, Compare preselects left (`features/runs/RunHistory.tsx`)
- [x] RUNS-02 `/runs` empty/error/loading (skeleton list, StateView error)
- [x] RUNS-03 `/runs/new` New run form: mode cards (Current / One Eastern day / Saved odds replay) with one-line consequences, searchable sport-grouped scope picker, Model/Source selects, **Risk field 0–`riskMax` + Conservative 25 / Balanced 50 / Aggressive 75 presets** (audit at 0 and 100 visually; risk 50 must stay default/unchanged), Include props, Read books again, sticky summary (Mode/Model/Source/Scope/Props + token line), missing-key copy, active-run busy + “Attach to the active run” (`features/runs/NewRunForm.tsx`)
- [x] RUNS-04 Compare `/compare`: Left/Right searchable pickers grouped by model (Left≠Right enforced, `?left=&right=` preselect), agreement headline (one-decimal rate), segmented partition bar + counted legend, per-sport comparable/agreed table, state chips with counts (different-evidence / different-line / comparable-but-disagreed / one-missing / ambiguous / incomparable / agreed), disagreements-first sort, changed-token marking (weight+underline), compare skeleton, no-selection/empty (`features/compare/ComparePage.tsx`)
- [x] RUNS-05 Saved odds `/saved-odds`: grouped by source (All books, FanDuel, DraftKings, BetMGM, Caesars, The Odds API), day-only headings, dim zero-game league chips, F1 note once per section, Replay buttons (fills replay form, fetches nothing), masonry per section, empty/error (`features/odds/SavedOddsView.tsx`)

## Results group — Review

- [x] REVIEW-01 `/review` hub: ResultsSwitch (Analytics|Review), help + Shadow gloss, TabBar Runs/Playbook (`features/review/ReviewPage.tsx:127-143`)
- [x] REVIEW-02 Runs sub-view: Tag/grade filters (`ReviewRunFilters.tsx`), compact glass rows (grade, picks W-L, shadow, pending, units, parlays, Risk/Pre-risk), Rescan, Fetch all pending, Load more (cursor), empty (“No runs imported yet”), error (incl. 503 review-DB-off, 429), loading skeleton (`ReviewPage.tsx:144-172`)
- [x] REVIEW-03 Playbook sub-view: LessonCards (scope, evidence count, validation before/after + holdout, linked runs, status open→validated→applied→rejected, applied-ref), WhatIfExplorer (5 rule types, simulation-only labeling, form fields incl. implied/confidence/hold/max-age) (`LessonCard.tsx`, `WhatIfExplorer.tsx`), Export playbook (download), empty lessons, loading/error (`ReviewPage.tsx:173-189`)
- [x] REVIEW-04 `/review/runs/:runId` run review: one table at every width (player, line, market, price, fair vs implied, result, actual, tag chips), busting-leg highlights, parlay story (settled price + leg counts), recorded-gates line, notes with explicit Save (blur-save kept), postmortem rating select + template critique copy, “Uses tokens”/PROVIDER_NOT_CONFIGURED states, not-in-index empty (`features/review/RunReviewPage.tsx`, `PostmortemPanel.tsx`)
- [x] REVIEW-05 Outcome dialog: manual result entry, title `aria-labelledby`, save/cancel (`OutcomeDialog.tsx`)

## Results group — Analytics

- [x] ANLY-01 `/analytics` overview: ResultsSwitch, filter bar (From/To, Model, Prompt version, Scope picks=all?; Risk tier Conservative 0–34 / Balanced 35–64 / Aggressive 65–100 + separate Pre-risk, merge-pre-risk toggle off by default), Cards/Table segmented layout, sport cards/tiles with whisker bars + Wilson CI + hit ratio, league table, parlays panel, gate lens (“What if the verify bar were different?” + recorded-gate row), breakdowns explorer (9 dimensions) + CSV export, risk-tier breakdown, derived-flip slice, empty (no graded data) / 503 / generic error (`features/analytics/AnalyticsPage.tsx`, `charts.tsx`)
- [x] ANLY-02 `/analytics/:sportId` sport page: shared TabBar sport switcher, same filter plumbing, trend (rolling-hit LineChart with CI band / Table), market section, risk section, tier-by-price grid, prompt rows, league breakdown, calibration (slope plot square-vs-circle + tables hiding empty buckets, “low n”), tags section, CSV (`features/analytics/SportAnalyticsPage.tsx`)

## Settings

- [x] SET-01 `/settings` Display: time zone + live clock preview, motion (System/Reduced/Full) + self-running preview + Replay, transparency (System/Reduced/Full), density (Comfortable/Compact, 44px floor), Pause (this-visit), Reset all display preferences (`features/settings/DisplaySettings.tsx`, `display-prefs.tsx`, `motion/preferences.tsx`)
- [x] SET-02 `/settings` Diagnostics: storage status + data-root basename, review DB state, active/latest run, curl + Playwright presence, per-model configuration; disconnected StateView on boot failure (`DisplaySettings.tsx`)

## Cross-cutting states (every surface above)

- [x] STATE-01 Loading skeletons: slate / list / compare variants (`components/Skeleton.tsx`)
- [x] STATE-02 Empty anatomy: `StateView`/`EmptyState` (pane, emblem, headline, one-line why, primary/secondary) (`components/StateView.tsx`)
- [x] STATE-03 Error anatomy: `StateView kind="error"` with `role="alert"` + refetch (“Try again”) (`StateView.tsx`, `Retry.tsx`)
- [x] STATE-04 404 `*` NotFound: “Back to Slate” + “Search saved runs” (`app/NotFoundPage.tsx`, `App.tsx:64`)
- [x] STATE-05 Long content: 480-row board filter perf, long matchup names vs badges, long comments in dialog, long run ids on cards
- [x] STATE-06 Extreme risk visuals: New run Risk=0 and Risk=100 (form only, no submit), risk-tier labels in Review/Analytics — gates themselves unchanged

## Coverage notes — every box above is checked (audited); the following were code/test-evidence only because the fake fixture cannot reach them (see REFINEMENT_PLAN.md Appendix): saved-odds populated board, props placeholder-collapse, spread-flip row, corrupt-save and NoSlate shots, 480-row browser timing. Paid execution paths (Start analysis / Analyze / Jev postmortem) were audited in disabled/unconfigured states only, never pressed.

## Not audited (named up front)

- Terminal TUI/launcher (`ui/screen.ts`, `ui/table.ts`) — out of scope for this web UI pass.
- Paid paths: pressing Start analysis, Analyze parlay, or Jev/Tail-Jev postmortem critique. Their disabled/unconfigured copy is audited; execution is not.
- Live-site authenticated flows (Cognito sign-in/out beyond the shell’s account block) — read-only comparison only.
