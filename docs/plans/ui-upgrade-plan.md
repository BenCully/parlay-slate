# UI upgrade plan — the next level for the browser app

Status: **Implemented on `ui-upgrade-plan`** (PR #36; slices 0–19 landed, with the deferrals in Appendix C still open for a post-merge session).
Slices 0, 0b, 0c, 4–19 landed and pushed 2026-12-15/16; slices 1 (tokens
migration), 2 (formal primitives), 18 (command palette), and 20 (hardening)
deferred to a post-merge session — see Appendix C notes. Written 2026-12-15 from a code audit of
`main` (421777d, "Add Review and Analytics for past slates") and a live walk of
parlay.bencully.com (signed in with the agent login from the repo `.env`, read-only
— nothing submitted, no run started, no slip analyzed).

Worktree: `parlay-slate-ui-upgrade` on branch `ui-upgrade-plan`, based on `main`.
The original checkout sits on `dynamic-gates` with another agent working there;
this plan is written against main's fixed gates (0.60 / 0.80) and flags every
place the other branch will move the ground (see "Coordination" below).

Screenshots from the live walk are in `ui-upgrade-audit-screenshots/` (16 shots,
1440 desktop + 390 phone). They are evidence, not fixtures — don't commit them
unless you want them in git.

## How this relates to the two finished plans

- `ui-improvements-plan.md` (glass pass) — **all 26 rows Done 2026-12-01.**
- `ui-polish-plan.md` (room light, specular rim, shorter hover) — **all 7 rows
  Done 2026-12-01.** Its Standard is still the house standard and is adopted
  here verbatim in spirit (see Verification).
- `plan files/wip/WEB-UI-IMPROVEMENTS-PLAN.md` — also fully Done 2026-12-03.

There is no open UI list today. `AGENTS.md` still calls the polish plan "the
active list"; when this plan is approved, point that pointer here and treat the
two older files as history. This plan is the successor, not a continuation row.

The glass is done. What is *not* done — and what the live walk shows — is
information architecture, data legibility, and a real design system. The app
looks finished at arm's length and falls apart at reading distance: props are
480 identical dead rows, the home board opens on three Pass rows, the decision
dialog can't show the numbers that explain the call, and Results (Analytics /
Review) looks like a different, plainer product bolted onto the glass slate.

**The one-sentence goal:** keep the night desk exactly as it is, and make every
page earn its pixels — a slate you can scan in five seconds, a decision you can
audit in ten, props grouped by game and player, and Results pages that use the
same materials and answer "what did we learn" at a glance.

## Principles (non-negotiable, inherited)

1. **Gates, slip words, decision colors never move for looks.** Favorite
   ≥ 0.60 on the posted price, rerank 0.60/top-8, verify ≥ 0.80, Take/Lean/Pass/
   No call, `#72e6ba / #f3c66c / neutral / #f28f91`. UI copy must read gate
   values from run data, never hardcode them as literals (the review page
   already prints them from the run's recorded gates — keep it that way; it
   also makes this plan survive `dynamic-gates` landing).
2. **Browsing stays free.** Opening, filtering, searching, comparing, grading
   read local files only. No per-row fetches, ever. Crest images are the one
   tolerated external load and must degrade to initials offline.
3. **The terminal screen is out of scope.** `shared/saved-slate.ts` is shared
   with `ui/screen.ts`; new browser fields go in the browser DTO layer
   (`shared/contracts.ts` + `shared/legacy.ts`), all optional, legacy saves
   untouched.
4. **Bundle budget is law.** CI fails main chunk > 175 KB gz. Today: 162.1 KB
   (measured) — about 13 KB of headroom. No chart/icon/font dependency lands
   without a budget line and a diet elsewhere (see Performance).
5. **Text stays in the pane** (the finished text-layout rules in
   `ui-improvements-plan.md:157-174` apply to every new surface, at 1440, <900,
   and 390).
6. **Reduced motion and Pause park everything.** Any new motion ships with its
   reduced/Pause behavior in the same change.
7. **Glass on controls, content readable.** No refraction, no full-page shader,
   no brighter-than-now transparency (polish plan constraints still bind).

## What the live walk showed (evidence)

Walked 2026-12-15 with the agent login, on the then-latest run (Dec 14).
Zero HTTP errors. The defects below are quoted from `ui-upgrade-audit-screenshots/`
and verified against code at 421777d unless marked live-only.

### Headline problems

| # | Problem | Evidence |
|---|---|---|
| 1 | **Props tab is unreadable.** All 480 NCAA prop rows on the latest run are missing placeholders: team name repeated ("Texas"), market label, "Not recorded", No call. No player, no line. A priced prop hides its player in the title string ("Player · Team") with the same row anatomy as games. | `desktop-ncaa-props2.png`; probe counted 480/480 rows "Not recorded". `DecisionList.tsx` + `format.ts:53-72` |
| 2 | **Home opens on the emptiest board.** `/` lands on Football · NFL: 3 rows, all Pass, "No parlay." The run's 1 Take / 56 Leans are three league-tabs away. First impression of every visit is the worst board in the run. | `desktop-home-top.png` (also `App.tsx:21-27`, known since Dec 1 walk) |
| 3 | **Masthead title collides with the model line.** "Football · NCAA" and "Model Jev" overlap; the gradient title-line trails *below* the model text. Broken at 1440 and 390. | All slate shots; `SlateView.tsx:151`, `.mark::after` in `ui.module.css:469-481`, `.mark` defined twice (`ui.module.css:47,464`) |
| 4 | **Decision dialog repeats its badge and buries the why.** Badge renders in the dialog head *and* again as the first body line. The comment scrolls with no fade/shadow affordance — it reads as clipped text. None of the stored provenance (probabilities, gate distances, drop reason, alternatives) reaches the browser. | `desktop-decision-dialog2.png`; `DecisionDetail.tsx` (`DecisionHeadMeta` + `StructuredDetail` both render `Badge`) |
| 5 | **Results pages are a different product.** Analytics and Review cards are flat solid slabs (no `data-pane`), tables are loose text columns meters apart, and several controls are visibly broken (below). | `desktop-analytics-hockey.png`, `desktop-run-review2.png` |
| 6 | **Short pages are half void.** Compare (two selects, then nothing), Settings (Diagnostics is a bare label), New run, and empty Tickets all end in a large flat black field. The room light helps; the page still feels unfinished. | `desktop-compare.png`, `desktop-settings.png`, `desktop-new-run.png` |
| 7 | **Runs catalog repeats noise.** Every card says "Usage not recorded" (hardcoded false in `catalog.ts`/`app.ts` even though per-decision usage is stored). "Review" link is default browser purple, unlike every other control. Cards can't be filtered by model/status though the server supports both. | `desktop-runs.png`; `server/catalog.ts:43-45` |

### Smaller live defects (quick wins, §Quick wins)

- Sport-analytics switcher renders as one run-together purple string:
  "FootballSoccerHockeyBasketballBaseballFormula 1" (`desktop-analytics-hockey.png`).
- Sport page KPI cards repeat the **all-sports** totals (16-29-0 · 35.6%) on the
  Hockey page whose own record is 3-2-0 — reads as wrong data.
- Analytics "Table" mode is offered on phones and then vanishes (`.phoneTable`
  CSS exists, no element renders it) — `mobile-analytics.png`.
- `.sr` helper used for "Open {sport} analytics." is defined nowhere, so that
  text paints visibly (`AnalyticsPage.tsx:154`).
- Review leg "Pick" column shows team only ("Senators", "Sabres") — no player,
  no line (`desktop-run-review2.png`). The "Show passes and dropped" checkbox is
  a detached native box (same unstyled-native-checkbox class as New run's blue
  "Include props" checkbox).
- Run-review segmented control is fine; the stray square under it in one shot is
  that native checkbox (`elementFromPoint` probe) — still a defect, different one.
- Intelligence "Recent slips" on the live account are all "0 legs · Not read"
  dead ends presented at full card size; Delete outweighs every other action.
- Tickets empty state: the emblem is a tiny abstract mint ring lost in a black
  card; search box still filters nothing ("0 tickets").
- Compare allows Left = Right (no guard), and took several seconds of skeleton
  for two ordinary runs.
- Saved-odds cards repeat the full F1-provenance sentence on every card.
- Default link purple leaks through on Runs ("Review"), Review ("Open review",
  "Open slate"), sport switcher — there is no `Link` primitive.
- Slate subtitle/meta collision also on mobile; mobile home stacks two
  full-width buttons (Review outcomes / New run) over the board fold.
- Count chips: run-wide counts (Take 1 · Lean 56 · Pass 244 · No call 687) sit in
  the header, but `counts.favorites` is computed and never shown — the one
  number that explains the board's shape is missing.

### Code-level inventory (what exists / what's missing)

Exists: `Button` (2 variants), `Badge`, sophisticated `TabBar` (roving tabindex,
measured sliding marker — but no `tabpanel`/`aria-controls` pairing),
native-`dialog` `DetailDialog`, `Skeleton`, `EmptyState`, `Retry`, `DataNotice`,
`CopyButton`, `SportIcon`, `Crest`, `SportArt` (production uses only the ticket
emblem; the six sport illustrations are test-only), glass tokens + pointer sheen
(`tokens.css`, `motion/sheen.ts`), motion prefs (System/Reduced/Full + Pause),
local-time display pref, keyboard model on the board (`/`, `j/k`, arrows, Esc).

Missing primitives (each absence is paid for repeatedly): form fields
(Input/Select/DateRange/Checkbox/Switch — every feature hand-rolls
`<label class=field>` + native select with per-module CSS), Table, charts
(two hand-rolled SVGs, no axes/tooltips), FilterBar (five separate filter-bar
implementations, four URL-param allowlists that silently drop each other's keys),
pagination (four different "show more" patterns), ProgressBar (text-only
progress despite a computed %), Spinner, Toast, Tooltip (touch-safe), Menu,
Breadcrumbs, Kbd hints, `Link`. Three pill systems (Badge / ResultPill /
Intelligence chips). Three SVG icon worlds (AppShell NavIcons, SportIcon,
SportArt). Three divergent sport-accent palettes (`art/palette.ts`,
`analytics/sport-accent.ts`, book colors in Intelligence).

Breakpoints in use: 480, 560, 640 (container), 699, 720, 729/730, 799/800, 801,
899/900, 1024, 1199/1200, plus JS `matchMedia` at 730/799/900. No scale exists.

Tests today: 131 web unit/component tests, 16 Playwright e2e (Chromium only,
fake engine), Axe serious/critical on Review + Analytics only, **zero visual
regression**. CI additionally gates gz budgets (main 175 KB, analytics 35 KB,
review 12 KB). Baseline verified green on this worktree: `typecheck` clean,
`test:web` 131 passed, `build:web` main JS 162.1 KB gz.

## The vision in one page

Think **night desk → front office**. The desk stays (mint key light, ice fill,
glass controls, crests, decision colors). What changes is that the desk gets
staffed: the slate opens like a morning brief, decisions explain themselves,
props are filed by game, and Results pages become the same room with the lights
on — same glass, real charts, honest empty states.

A visit should flow: **land on the brief** (what's takeable today, how fresh,
what's missing) → **scan the board** (grouped by game, thresholds visible as
marks on bars, not numbers to decode) → **open one decision** (why Take/Lean/
Pass, how far from each gate, what the other books offered) → **check tickets**
(legs you can tap through to their decisions) → **after games, grade** (Review
rows a human can finish fast) → **learn** (Analytics that shows calibration as
a picture, lessons you can validate without guessing a date).

## Information architecture changes

1. **Smart landing on `/`.** Keep `/` = latest run, but choose the opening
   board: first league (in existing order) that has a Take or a ticket, else
   first with a Lean, else NFL as today. Remember last sport/league/view per
   browser (`localStorage`, same pattern as `parlay-time`) and restore it —
   but a *new* run always opens on its smart board. URL params remain the
   source of truth when present.
2. **A slim run-context bar.** Model · source · odds day/age · status · records
   already exist as the meta strip; promote freshness + source health into the
   masthead area (moved out of the collision) and demote "Records: Structured"
   and "Times: Eastern" into Data notes. Sticky on scroll (frosted) so context
   survives a 480-row board.
3. **Command palette (later phase).** Cmd/Ctrl-K over local data only: runs,
   sports/leagues, teams/players in the current run, saved slips. Keyboard-first,
   reuses existing search semantics (`matchesQuery`). No server change.
4. **Routes stay stable.** No URL breaks. Any *new* route must also be added to
   the server registry (`server/app.ts` CLIENT_EXACT/CLIENT_ONE) or refresh
   404s — already documented in code; the plan's route additions are:
   none required for Phases 0–4. (A future `/today` dashboard is an open
   question, not assumed.)

## Page-by-page upgrades

Each item: problem → change → data needed → acceptance. File refs are to main.

### A. Shell (rail, phone bar, banners)

- The orb widget eats ~140px of sidebar to show a clock. Shrink it to a slim
  clock row (orb miniaturized or dropped on shorter viewports); keep the tint
  toy, make it quieter. (`RailWidget.tsx`, `rail-orb.ts`)
- Phone: replace the Menu-button + 8-tile menu with a **bottom tab bar** for
  the five daily destinations (Slate, Parlays, Runs, Results, Menu) — decide
  via the open question below; if kept as-is, at minimum fix 30px closed-bar
  targets and add icons+labels consistency. Either way: safe-area correct,
  frosted, never covering the title.
- Account email + Sign out: keep in rail footer on desktop; on phone keep in
  menu footer (already). Never print more than the signed-in address.
- Active-run banner: add a real progress bar + sport checklist (data already
  in SSE `ProgressDto`) instead of text only. (`RunProgress.tsx` computes %
  and renders none.)

### B. Slate masthead (fix first, it's the first thing seen)

- Fix the title/model collision: model becomes a chip in the meta strip
  ("Model Jev · Tail-Jev ready" style), title block is title + gradient line
  only. Resolve the duplicate `.mark` definitions while there.
- Count chips become the primary filter (they already set the action filter —
  make that obvious with `aria-pressed` styling + a visible "filtered" state),
  and add the missing **Favorites** count chip (`counts.favorites` exists in
  the DTO, unused). Tickets chip stays a count, not a filter (inherited rule).
- Add a **source-health strip** under the meta: per-board answered/empty/
  unsupported/failed books (the F1 "FanDuel only" case reads instantly).
  Data exists on disk (`SourceCoverage`) but `BoardDto` hardcodes
  `sourceHealth:'not-recorded'` — lift it (see Contracts).
- Board note ("No parlay. A ticket needs two legs… BetMGM 403…") becomes a
  structured notice row: headline + book-failure chips, not a paragraph.

### C. Games board → decision board

- **Group by game.** Moneyline/spread/total for one matchup render as one
  matchup block (crest pair + kickoff header, three market rows). Today the
  same matchup repeats three times as three peer rows; grouping halves scan
  cost and makes "one leg per game" visible.
- **Threshold marks, not just numbers.** Each row carries tiny inline meters:
  implied % against the 0.60 favorite gate, relevance against its gate,
  confidence against the verify bar — rendered as labeled ticks/bars with the
  numeric value kept (never color-only). Badge text unchanged (Take 0.91 etc.).
- Sort control (kickoff / implied / relevance / confidence) + market facet
  (All / Moneyline / Spread / Total) in the filter bar. Display-only filters;
  labeled as such. URL-backed like the existing action filter.
- Row anatomy: crest(s) · selection (strong) · line/market · price · book ·
  implied% · badge · chevron affordance. Kickoff moves to the group header.
  Keep `j/k` walking, `/` search, focus return; add visible shortcut hints
  (`/` to search, `?` opens help — Phase 5).
- Density toggle (Comfortable / Compact) as a browser-only display pref,
  same pattern as time zone. Compact = today's rows at tighter padding for
  the 100+ row boards.

### D. Props (the worst page today)

- **Priced props grouped by game → team → player.** Primary text is the
  player; line is "Over 29.5 rec yds" style (from `side`+`point`, already in
  DTO); market name is a facet chip, not the row's identity. Crest + team are
  secondary. This is a rendering change only — `row.player` exists; priced
  rows already title as "Player · Team" (`format.ts:64`) but the board buries
  it.
- **Missing-prop placeholders collapse by default.** When a board's prop rows
  are (mostly) no-player/no-price placeholders, show an honest header:
  "Books posted no priced props for {league} in this run — N placeholder rows
  hidden" with a "Show placeholders" toggle. Never invent a player.
- Prop facets: market (from priced market keys / `propMarketName`), action,
  team. Sort: price (implied) / kickoff.
- 480 rows: grouping + collapse solves the realistic case; add
  `content-visibility: auto` on row containers so long priced boards stay
  smooth without virtualization complexity.

### E. Decision dialog → Decision inspector

- Remove the duplicate badge (head meta *or* body, not both). Keep + strengthen
  the head: crest pair, matchup, badge + price + book, Copy slip.
- **Gate visualizer:** three labeled bars — Market implied vs favorite gate,
  Rerank relevance vs rerank gate (with "dropped at rerank"/cap reason),
  Verify confidence vs verify gate — values from the row; gate values from the
  row's recorded `gates` (never literals). Verdict + eligibility sentence stay.
- **Provenance section** (from the DTO lift): probabilities trio
  (supported/contradicted/unsupported) as a stacked bar, chosen-probability vs
  gate distance, provider + prompt version, evidence observed/cutoff times
  with staleness ("brief as of …"), evidence fingerprint (short hash, copyable),
  quote state (live/cached + age), `quotedAlternatives` as a mini book-price
  table in book order with best-price delta highlighted. "Provider confidence
  is not the verify gate" chip where relevant.
- Comment gets a bottom scroll-fade + shadow when scrollable (CSS-only,
  respects Pause: fade is static).
- Phone: keep full-sheet; ensure title/Close sticky (already) + head meta wraps.

### F. Tickets

- Legs become buttons that open the leg's decision inspector. Needs
  `decisionId` on `TicketDto` legs (exists on disk, stripped in `legacy.ts`).
- Ticket card hierarchy: combined price big, decimal product, leg list with
  crests (have), assumptions as quiet footnote list (have), Copy slip primary.
  Optional stake readout ($10 → payout from `decimalProduct`, client math via
  existing `parlay-math` patterns) — open question, math must label itself
  "not a calibrated probability" per stored assumptions.
- Empty state: replace the lost-ring emblem with the ticket illustration at
  readable size + one-line why (already good copy) + link to the Games board
  filtered to Take. Hide the search field on Tickets (it filters nothing).

### G. Runs catalog

- Wire the server's existing `?model&status` filters (`server/app.ts:491-509`)
  into `api.runs()` + a FilterBar (Status, Model, Source contains).
- Card anatomy: date · model · source (have) + status pill, counts
  (games/takes/tickets per run from `RunSummaryDto` — extend if absent),
  freshness (quote age at save), alias/immutable quiet line, Copy id, Open,
  Review as a proper ghost/link button (kill default purple everywhere via
  the `Link` primitive).
- "Usage not recorded": either aggregate stored per-decision `usage` into the
  summary (preferred; fields exist on disk) or drop the line. Never show a
  permanent non-answer on every card.
- From a card: "Compare…" entry that lands on Compare with that run preselected.

### H. Compare

- Run pickers become searchable (the `<select>` shows "Jev · Dec 14 · 72e6" —
  good labels, unusable control at 26+ runs). Recent-first ordering, model
  grouping. Guard Left ≠ Right (disable the chosen run in the other select).
- **State filter chips**: Agree / Different line / Different evidence /
  One missing / Ambiguous / Incomparable with counts; default = disagreements
  first (that's why you open Compare).
- Render what the DTO already carries: per-side **line text + confidence**
  (dropped in `CompareView.tsx:125` today) with diff highlighting on the
  changed token (price/line/action). Agreement gets a visual (segmented bar
  by state, per-sport breakdown table) next to the one-decimal number.
- Loading: skeleton matches final card anatomy (today's thin bars read as a
  glitch) + the compare call itself is the slow part — show per-side ready
  state. (Investigate server cost separately; UI must not look stuck.)

### I. Saved odds

- One provenance sentence per *source section*, not per card. Group cards by
  source (All books / FanDuel / …) with day rows; league chips stay (they're
  good) with zero-game leagues dimmed. Replay button gains the odds-day →
  "fills the replay form, fetches nothing" sublabel once, in the header.
- Masonry stays; ensure `Replay` buttons align at card foot (cards vary).

### J. New run + progress

- Mode becomes three selectable cards (Current slate / One Eastern day /
  Saved-odds replay) with one-line consequences ("uses Jev tokens", "reads
  saved prices; evidence is current — not a backtest"). Keep every existing
  guard: no POST while editing, idempotency, `RUN_BUSY` attach, missing-key
  naming. This is a restyle of the same form state, not a rewrite.
- Scope picker: searchable league list (today one giant select) with
  sport-grouped checkboxes; summary pane becomes a sticky cost/scope panel
  ("Mode · Model · Source · Scope · Props on · may use Jev tokens").
- Checkboxes get the themed Checkbox primitive (kill the blue native).
- Progress (during a run): checklist of sports/leagues with states
  (queued · building · saved · failed) fed by SSE checkpoints, overall bar,
  elapsed clock, cancel with the existing two-step honesty ("a model request
  already started can still be charged"). Disconnect ≠ stopped copy stays.

### K. Parlay intelligence

- Recent slips: group dead reads ("Not read") into a collapsed section with
  count + reason summary; readable slips lead. Delete becomes quiet icon-ish
  ghost with confirm (today it outweighs Open).
- Loaded slip: leg cards with book accent (have), grade badges unified with
  slate Badge tones but *not* conflated vocabulary (fade ≠ Pass), fair-% bar
  per leg, weakest-leg highlight (`summary.weakestLegId` in DTO, unused),
  `evidenceStrength` badge, hold estimate. Uncheck-to-recalculate stays
  (client math) and gets a live payout readout.
- Paste-to-load on paste event (when the pasted text detects as a book link),
  Paste button stays as fallback. Editor fields adopt the Field primitive;
  dirty-state edits survive navigation (today they vanish).

### L. Review

- Catalog cards: compact rows (date · grade summary · units · pending count)
  instead of slabs with 60% empty card. Filters adopt FilterBar; URL params
  shared with Analytics via one allowlist module (today keys silently drop
  between the two pages).
- Run page: legs table gains player + line + fair vs implied (all in
  `review-contracts.ts` leg fields, unused today), tags as chips,
  actual-vs-line display; Parlay story uses `bustingLegId`/`nearMiss`/
  settled price (have in DTO). "Shadow 90-95" jargon gets a one-line explainer
  or a tooltip (touch-safe version required).
- Fix `OutcomeDialog`'s dangling `aria-labelledby` (pass a title element id
  like Slate does). Note-save gets an explicit Save affordance (today:
  silent save-on-blur). Postmortem Jev/Tail-Jev buttons disable while pending
  (Template already does). Wire the existing PATCH endpoints for human
  rating/notes + lesson status.
- Lessons/Playbook: validate button needs its holdout-date input inline (today
  it looks enabled and does nothing). Surface `scope`, `evidenceCount`,
  validation before/after, linked runs. Add the What-If explorer over the
  existing `whatif` endpoint (5 rule types) with simulation-only labeling —
  gates unchanged, same honesty rules as Gate lens.

### M. Analytics

- Same glass material as Slate (cards adopt `data-pane`); sport switcher
  becomes the shared TabBar. KPI cards must be sport-scoped on sport pages
  (fix the all-sports repeat) with sample-size honesty (`lowSample`, n shown,
  "few" cells replaced by muted "low n" treatment).
- **Charts v2** (hand-rolled SVG, zero deps — budget): proper axes, gridlines,
  end labels, hover/focus tooltip with values, CI as whisker/band on hit
  ratios, calibration as a slope plot (mean-p vs hit rate, diagonal) replacing
  the zero-row tables (hide empty buckets). Rolling-20 keeps Chart/Table but
  Table is the phone default instead of a vanishing toggle.
- Wire what exists: `GET /analytics/filters` (real option lists + graded/
  pending counts), `breakdowns?dimension=` explorer, CSV export buttons
  (overview + sport). Overview's unused `leagues[]` becomes the league table.
  URL params: one shared allowlist across Analytics/Review/ResultsSwitch.
- Gate lens stays simulation-only with its banner; visual = cutoff table with
  the unchanged 0.80 highlighted.

### N. Settings

- Fill the void: Diagnostics becomes real content (storage root name, cache
  ages, model configured/missing names only, active run, API curl flag) in a
  definition grid, not a bare label. Motion gets live mini-previews (a sample
  row that sheens/lifts under Full, sits still under Reduced). Time zone gets
  a live clock preview in the chosen zone.
- New browser-only display prefs join the existing pattern (all localStorage,
  all labeled browser-only): board density (see C), reduce transparency
  (solid-fill fallback for glass — also an a11y win), crest size? Keep the
  list short; every pref needs its Settings control + reset.

### O. Empty / error / loading system

- One anatomy: pane + icon/emblem + headline + one-line why + one action.
  Replace the current five variants (Retry pane / EmptyState-as-error / bare
  `<p role=alert>` / silent omission / "Waiting for the local API." with no
  retry). Bootstrap failure gets Retry (today Home/Run/Settings strand).
- Skeletons: shape-matched to final anatomy per route (board rows, cards,
  legs), not generic bars; respect reduced motion (no pulse travel).
- NotFound: keep, add "go to latest slate" + search-runs pointer.

## Design system formalization (Phase 0 foundation)

Do this first; every later phase consumes it and stops hand-rolling.

**Tokens v2** (`web/src/styles/tokens.css`):
- Type scale tokens (caption 12 / label 13 / body 14 / title 20 / page 32,
  weights 400/600/700 replacing literal-650 fakes), spacing tokens enforced
  (current `--space-*` are widely bypassed — migrate modules, don't add more),
  radius scale (control 8 / panel 14 / pill 999 already partly there),
  z-index scale (bar 30 / sticky-head 40 / dialog 100 / toast 120 / palette 130),
  one breakpoint scale — **phone <720, tablet 720–1099, desk ≥1100** — with the
  14 existing values migrated (container queries where component-driven).
- **One sport accent palette.** Pick the analytics accents (contrast-tested
  ≥3:1) or the art `INK` set, apply everywhere (tabs, cards, charts, art);
  delete the other. Book colors stay as-is (they're semantic per book).
  **Done 2026-12-16:** analytics accents canonical at `features/sport-accent.ts`
  (≥4.5:1 on panel and worst-case glass, test-pinned); tabs take marker+icon
  tint, labels stay text colors; art accent keys deleted (scene palette stays).
- Decision colors, glass recipe, room lights: unchanged.

**Primitives to build** (in `web/src/components/`, each with tests + stories-in-code via e2e fixtures where visual):
`Field` (label+control+hint+error), `Input`, `Select` (styled native, keep
a11y), `DateRange`, `Checkbox`, `Switch`, `RadioGroup`, `FilterBar`,
`SearchInput` (with `/` hint + clear), `Link`/`ButtonLink` variants,
`Table` (sortable headers, sticky head, card-collapse on phone),
`ProgressBar`, `Spinner` (respecting reduced motion), `Toast` (aria-live,
mutation feedback), `Tooltip` (touch-safe: tap toggles, Esc closes),
`Menu`, `Kbd`, `Chart` kit (`LineChart` w/ axes+tooltip, `WhiskerBar`,
`CalibrationPlot`, `SegmentedBar`), `Pagination` base for the four
show-more patterns, `StateView` (empty/error/loading anatomy above).
Merge `ResultPill` into `Badge` tones. Unify icons into one `Icon` component
(24px stroke set: nav + ui + keep SportIcon pictograms separate by design).

**Typography decision:** either (a) keep the system stack and fix weights/
metrics honestly, or (b) self-host a subset variable font (e.g. Inter) with a
hard gz budget line (~30–40 KB — requires the crest-catalog diet below to pay
for it). Recommendation: (a) now, revisit after Phase 0 diet. Flagged as an
open question.

**Motion:** view transitions for board switches (sport/league/view crossfade —
explicitly deferred in the polish plan "after the light"; now is after),
stagger discipline (cap exists), no new spatial motion under Reduced/Pause.

**Accessibility program:** extend Axe to *every* route (Slate first — it has
none today), serious/critical at 390 + 1440, in CI. Fix known gaps: TabBar
`tabpanel` pairing (or drop tab semantics where panels don't exist — decide
per use), OutcomeDialog title id, 44px targets (count chips, paste button,
editor inputs, closed phone nav), redundant `aria-label`-over-label,
`aria-keyshortcuts` + visible hints for `/` and `j/k`, heading order on
Analytics/Intelligence cards, forced-colors pass for badges/glass,
contrast-token test (extend the sport-accent test to text/muted/faint on
glass fill). Full keyboard tab-order walk per page in e2e.

## Contracts / data lifts required (all backward-compatible, browser DTO only)

Server sealing means **any new browser field needs schema + mapping**. All
lifts below are optional fields; legacy rows and the TUI are untouched.

| Lift | Source on disk | Change |
|---|---|---|
| Row provenance → `StructuredRowDto` | `SavedDecision` (`shared/saved-slate.ts:69-108`) | `probabilities{}`, `chosenProbability`, `gates{rerankMin,topK,verifyMin}`, `dropReason`, `quoteAt`, `quoteState`, `quotedAlternatives[]`, `evidenceObservedAt/Cutoff`, `evidenceHash` (exists), `provider`, `providerModel`, `promptVersion`, `marketKey`. Map in `legacy.ts:structuredRow`. |
| Board source health | `SourceCoverage` per board | Wire `BoardDto.sourceHealth`/`booksAnswered` (schema exists, hardcoded `'not-recorded'` at `legacy.ts:305`). |
| Board availability + props oddsAt | engine writes `availability`; prop decisions carry `quoteAt` | Add `availability` to `BoardSchema` (E8); add `oddsAt`/`cached` to `SavedProps` via `finishBoard` (E7) — header uses current board's age. Swarm amendments E6–E8. |
| Ticket leg → decision | `SavedTicketLeg.decisionId` | Add to `TicketDto` legs (`legacy.ts:258`). |
| Run summary enrichment | decision `usage`, counts | Aggregate `usageKnown`/tokens (today hardcoded false), per-run counts (takes/tickets/games) for catalog cards. |
| Analytics client wrappers | endpoints exist | `filters`, `breakdowns`, `export.csv` in `api.ts`. |
| Review client wrappers | endpoints exist | `PATCH lessons`, `PATCH postmortems`, `POST whatif`, `export.csv` in `api.ts`. |
| Compare render-only | DTO already has `lineText`, `confidence` | `CompareView` stops dropping them. |
| Runs filter params | server supports `model/status` | `api.runs()` sends them. |
| Quota (optional, later) | `runs/quota.jsonl` | New read-only sealed endpoint aggregating credits cached/live. New-scope; only if wanted (open question). |

Explicitly **not** changing: `SavedSlate` on-disk schema (no new stored
fields needed — everything above already persists), gates, book order,
markets, ticket rules, SSE shapes, auth, share-link detection.

## Performance / bundle plan

Measured today: main JS 162.1 KB gz (cap 175), CSS 11.1 KB gz, analytics +
review chunks small. The 204 KB `crest-catalog.json` is imported whole into
the slate/main chunk — the single biggest diet win:

1. **Split the crest catalog**: per-league JSON chunks loaded on demand (or
   inline only-on-first-use with caching), keyed by the existing resolver.
   Target: reclaim ≥25 KB gz. This alone funds Phase 0 slack.
2. **Lazy-load Intelligence** (680-line page + editor) like Review/Analytics.
3. Long-list rendering: `content-visibility:auto` + `contain-intrinsic-size`
   on board rows; grouping collapses Props; virtualize only if a board still
   hurts after grouping (measure first).
4. Crest `<img loading="lazy" decoding="async">` (missing today); keep
   initials fallback instantaneous.
5. `backdrop-filter` cost: keep glass on controls/cards, not per-row-blocks
   on 480-row lists (rows already share the pane treatment — audit after
   grouping; sticky heads keep frost).
6. New CI guardrails (proposed): fail if main chunk grows >5 KB in a PR
   without a budget note; report CSS gz too. No dependency additions without
   a line-item justification in the PR.

## Responsive / mobile plan

- Adopt the Phase 0 breakpoint scale; container queries for rows/cards so
  boards work in split view, not just viewport widths.
- Phone (390 + 360): bottom-bar or fixed menu (open question), board rows as
  stacked cards w/ badge clear of the matchup (rules exist — audit against
  them), dialog sheet (exists), tables → card lists via the Table primitive's
  phone collapse (Review already hand-does this at 1024 — generalize).
- Short-height landscape (750×340 class): compact masthead (title line hides
  — already behavior), sticky contextual bar shrinks.
- Verify matrix per phase: 1440×960, 820×1100, 390×844, 360×740, 750×340.

## Phased roadmap

Sizes are t-shirt (S/M/L) for one focused session each, tests included.
Every phase ends with the inherited verification (still-shot standard at
1440 + 390 on a boarded run, Reduced/Pause check, `npm test`, `typecheck`,
`test:web`, `test:e2e` for harness-affecting work, changelog entry for any
visual change, plan-tracker update in the same turn).

### Phase 0 — Foundations (M)
Tokens v2 + breakpoint migration; `Field/Input/Select/Checkbox/Switch/Link/
FilterBar/SearchInput/Table/ProgressBar/Toast/Tooltip/Kbd` primitives;
crest-catalog split + Intelligence/Compare lazy (**measured: main chunk
162.95 → ~123–128 KB gz**); Axe on Slate route; visual-regression decision
(see below); **Pause/motion-respect fix** (thread `paused` through WAAPI +
skeleton/marker/chevron rules, armada amendment S1); **`--faint` contrast
bump**; route-change focus-to-main + skip-target outline; slate Escape
`stopPropagation`; forced-colors active-nav indicator; **server catalog
cache + per-query stale times** (kills the per-alt-tab full-history scan);
sheen rAF-throttle; security guardrails (`createApp` public-host refusal,
CSP before any HTML rendering — see swarm appendix). *No visible change
except fixes it forces.* Exit: budget headroom ≥35 KB gz; zero new literals
of old breakpoints; Pause demonstrably parks every animation; catalog
summaries cached (slate open ~11 ms regardless of history size). **Landed so far
(2026-12-15):** slices 0, 0b (motion, a11y, catalog cache, stale times), and 0c
(security) complete; Intelligence/Compare lazy (main 162.95 → 153.18 KB gz;
note check.yml's `/review/i` budget regex now also counts the CompareView
chunk — 8,744/12,000 bytes, watch it as Compare grows). Crest diet complete:
URL column dropped (1a) and catalog split per league loaded on demand (1b) —
main 162.95 → 128.66 KB gz, Phase 0 budget exit met (≥35 KB headroom).

### Quick wins (S, can land inside Phase 0 PRs)
Masthead collision fix; dialog duplicate badge; `.sr` definition; sport
switcher TabBar; phone analytics defaults to Cards (hide Table toggle <720);
themed checkbox; `Link` primitive kills default purple; favorites chip;
hide Tickets search; empty-Tickets art/copy link; LessonCard validate needs
holdout input or disabled state; Postmortem pending-disable; Intelligence
silent-error surfaces; Compare Left≠Right guard (disable option);
dishonest status copy ("Template critique is ready" / "not configured"
prints — name the provider / read bootstrap); wrong-view empty-filter copy
split; ESPN-match `<select>` behind OutcomeDialog; target-size fixes
(Intelligence summaries ~19px, leg checkboxes ~23px, bare links ~23px).

### Phase 1 — Slate core (L)
Smart landing + last-view memory; masthead/meta/source-health strip;
games grouped by matchup + threshold meters; props grouping + placeholder
collapse; filter/sort/facets + density pref; Contracts lift #1–2; Decision
inspector v2 (gate visualizer + provenance). Highest user value; touches
`SlateView`, `DecisionList`, `DecisionDetail`, `format.ts`, `legacy.ts`,
`contracts.ts`. Expect `slate.spec.ts`/`layout.spec.ts` updates — they encode
real guarantees, update deliberately.

### Phase 2 — Catalogs (M)
Runs filters + card anatomy + usage aggregation (Contracts #4); Saved-odds
grouping/dedupe; Compare v2 (searchable pickers, state facets, diff render,
agreement visual). Touches `RunHistory`, `SavedOddsView`, `CompareView`,
`api.ts`, `catalog.ts` summary.

### Phase 3 — Run lifecycle (M)
New-run mode cards + searchable scope + sticky summary; progress checklist
from SSE; Intelligence legibility pass (weakest leg, evidence strength,
recent-slips grouping, paste-to-load, persist edits). No submit-path behavior
changes.

### Phase 4 — Results (L)
Review density + leg detail + dialog a11y + PATCH/whatif wiring (Contracts
#5); Analytics glass unification, sport-switcher/KPI-scoping fixes, charts v2,
`filters`/`breakdowns`/CSV wiring (Contracts #5), shared Results URL allowlist.

### Phase 5 — Shell & settings polish (M)
Phone navigation decision implemented; Settings filled (diagnostics grid,
motion previews, tz preview, reduce-transparency + density prefs);
command palette; shortcuts help (`?`); StateView unify (empty/error/loading)
across all routes incl. bootstrap Retry; 404 enrichment.

### Phase 6 — Hardening (M)
Visual regression baselines for key routes × widths (Playwright screenshots
on the fake-engine fixture — intro cost accepted consciously; the polish
plan's manual standard remains the bar, screenshots become the regression
net); full Axe matrix in CI; forced-colors pass; bundle guards in CI;
docs (`docs/web-app.md`) + AGENTS pointer updates; final live walk.

Suggested PR slicing inside phases is in Appendix C.

## Coordination with `dynamic-gates`

The other checkout's branch introduces risk levels (per its AGENTS.md deltas:
`shared/risk.ts`, per-run recorded gates, TUI/web Risk controls). This plan
assumes only: **gates are data on the run/row, not literals in the UI.**
Concretely: every gate visualizer reads `gates` from the DTO; no string in
`web/src` hardcodes "0.60"/"0.80" except legacy-save fallbacks (level-50
defaults for pre-level saves, mirroring Review's existing handling). Rebase
checkpoint after that branch lands: re-check masthead gate chips (there are
none today — the meta strip may gain a Risk readout on that branch), New-run
form (Risk control), and Settings (any risk default/max surface). If it
lands first, Phase 1's inspector simply renders the recorded values.

## Amendments from the four-agent swarm (2026-12-15, second pass)

Four read-only agents audited engine correctness, performance (measured),
security (static only), and accessibility/copy/keyboard (contrast computed).
Everything below is new beyond the first pass. Items marked **[Phase 0]** move
into Phase 0; **[pre-Phase-1]** items should land before the slate work that
displays their data.

### Engine defects — fix before building UI on top of this data

| # | Sev | Finding | Smallest fix / plan impact |
|---|---|---|---|
| E1 | High | **Merged-source prop event ids truncate at BetMGM's colon.** Composite ids (`mgm=6:44037,…`) are split with `row.id.split(':')[0]` in `props/board.ts:902`, saving bogus event ids (`…mgm=6`) for every prop decision/reviewer row on the default `books` source; the compare key (`shared/legacy.ts:440`) reads the wrong segment, so jev/tail-jev props fail to pair when BetMGM answered in only one run. Missing-prop rows key on the display label, never joining priced counterparts. | Store `eventId` on prop rows at construction; `decisionKeyOf` takes stat as third-from-last segment (repairs existing saves). **[pre-Phase-1]** — Compare v2 (Phase 2) is built on this key. |
| E2 | High | **`chosenProbability` comes from the wrong check.** Spread rows reuse the moneyline judgment (`slate/board.ts:896-918,920`); prop rows always store `probabilities.supported` regardless of verdict (`props/board.ts:835`). A contradicted spread/prop saves the *other* option's probability. | Use the check's own verdict: `probabilities?.[verdict] ?? confidence`. **[pre-Phase-1]** — the Phase 1 gate visualizer would otherwise display wrong numbers in exactly the interesting cases. |
| E3 | High | Moneyline `quotedAlternatives` include spread quotes mislabeled as moneyline prices (`slate/board.ts:152-174` iterates all markets, matches on team name only); order follows payload, not book order, for Odds-API bodies. | Filter `altsOf` by market key→requested market, first row per book. **[pre-Phase-1]** — Phase 1 inspector alternatives table. |
| E4 | High | `odds=` replay ignores the saved window: multi-day bodies (e.g. soccer 4-day tail) appear under a 1-day replay title; record choice differs from live path (`odds/cache.ts:419-433,732-739` vs `:532,708`). | Apply `familyBody` filtering in replay; prefer newest record with non-null filtered body. Affects Phase 2/3 replay copy honesty. |
| E5 | Med | Zero-row structured saves classify as `legacy` (`shared/legacy.ts:326-341`): fresh all-empty runs show "Stored text" + legacy warning + null counts. | `schemaVersion===1` + no rows → `structured`. |
| E6 | Med | F1 web tickets lose the bet phrase (win/top-2/podium): `SavedTicketLeg` + DTO have no `phrase` field; terminal shows it, web doesn't. Same-race non-independence assumption never fires live (per-bet event ids are distinct). | Add `phrase` to leg schema/DTO/summary; compute shared-race from race-id prefix. Touches Contracts lift table. |
| E7 | Med | Props boards never record `oddsAt`/`cached` (`SavedProps` lacks fields; `props/board.ts:756`): Props header shows the *games* quote age. | Add `oddsAt` to `SavedProps`, pass computed latest quote time; header uses current board's age. |
| E8 | Med | Board `availability` (ready/empty/failed) written by engine, dropped by DTO (`contracts.ts:167` has no field): failed leagues render as empty boards in web. | Add to `BoardSchema` + map in `boardDto` (joins Contracts lift). |
| E9 | Low | Historical injury string mismatch → games rows get no `warning` on replays (`slate/board.ts:921` vs `espn/evidence.ts:464`). | `startsWith` → `includes`. |
| E10 | Low | Tail-jev rerank usage keeps only the last item's tokens (`decisions/judge.ts:322`). | Accumulate like `executionMs`. |
| E11 | Low | Engine board notes can exceed DTO caps → whole slate 500s in web while terminal renders (props notes append unbounded per-event lines). | Truncate to caps in `slateDto`/`boardDto` + dedupe per-event notes. |
| E12 | Low | FotMob shape change kills a soccer league (no try/catch in `enrich`, arrays assumed); ESPN injuries shape change reads as "clean" (`espn/evidence.ts:301`). | `Array.isArray` guards + try/catch to ESPN brief; non-array injuries = `unavailable`. |

Verified correct (don't re-audit): Eastern/DST windows and half-open ranges,
book order + completeness checks, F1 hardest-bet selection, live cache family
semantics, evidence kickoff cutoffs, verify-gate integrity (chosen-option
probability, never provider confidence), Caesars spread sign, crest stamping.

### Performance — measured budget deltas for Phase 0

| Item | Measured saving | Lands in |
|---|---|---|
| Crest catalog out of main (lazy fallback import and/or dedup 2,423 aliases → 956 tuples; NCAA alone is 73% of the file) | **−23 to −26.5 KB gz** | Phase 0 (already planned; now the headline diet) |
| Lazy-load Intelligence + Compare routes | **−~14.6 KB gz initial** (10.1 JS + CSS + 4.5) | Phase 0 |
| Combined | main **162.95 → ~123–128 KB gz** (cap 175) | Phase 0 exit: ≥35 KB headroom |

Server/render items the phases must now carry:

- **Catalog caching [Phase 0]:** `listCatalog` is ~1.6 ms/file paid per
  bootstrap, per runs page, per slate open (scan + re-read ≈54 ms at 26 files),
  ×2 for Compare — with Compare's dropdown population making it O(N²/50)
  reads. ~800 ms/scan extrapolated at 500 files; history is never pruned and
  excluded from the 1 GB admit budget. Cache summaries + id→path map
  (stat-keyed) in `server/catalog.ts`; cache `realpath(root)`; parallelize reads.
- **Per-query stale times [Phase 0]:** global `staleTime: 5s` +
  `refetchOnWindowFocus` (`main.tsx:10`) re-triggers a full catalog scan on
  every alt-tab. Slate/bootstrap/runs/ids/saved-odds get long stale times;
  live-run polling unchanged.
- **Odds-cache index:** family misses + Saved-odds page parse every cached
  body (`odds/cache.ts:397-535`). Metadata index instead of body parses.
  (Phase 2 saved-odds work; index can land earlier.)
- **Long-list paint:** 480-row props board = 960–1,440 backdrop-blur surfaces
  (row + crest disc), zero `content-visibility`/`loading="lazy"` in `web/src`.
  Phase 1 grouping + `content-visibility:auto` + lazy crest imgs + drop blur
  from per-row discs. Run-review dual DOM (table + cards, ≤1,000 rows at cap)
  → single responsive list in Phase 4.
- **Review N+1s:** lessons 1+200 queries, runs 1+50×topTags, statement
  re-prepare per query (`review/db.ts:80`) — batch + prepare-cache in Phase 4.
- Smaller: sheen rAF-throttle + `closest()` (Phase 0); masonry observing
  every child (audit in Phase 2); events JSONL append vs O(E²) rewrite
  (server hygiene, any phase); compact slate writes −45% file size (reader
  compat care); analytics sport page ~14 aggregate scans/load (304-cached
  repeats make this acceptable; fold GROUP BYs in Phase 4 if touched).

### Accessibility & copy — Phase 0 additions

- **S1 — Pause does not stop JS motion [Phase 0]:** all WAAPI animations
  (`fadeRise`/`fadeOut`/`staggerIn`, 6 call sites) never read `paused`;
  skeleton pulse has no paused rule; tab-marker slide and DataNotice chevron
  ignore Pause; nav transition and compare inline transition ignore *all*
  layers. Fix: thread `paused` through `motion/animate.ts` + paused rules
  for skeleton/marker/chevron; remove inline-style transition in Compare.
  Three existing "reduced" CSS rules are dead (properties they reset are
  never set) — false assurance, delete or wire.
- **`--faint` contrast [Phase 0]:** 4.34:1 on mint-wash glass, **3.74:1** on
  reduced-hover glass, at 12–13px (league tabs, meta terms). Bump the token
  (target ≥4.5 worst-case). Everything else passes: badges, text, muted,
  sport accents (even as text — palette unification is safe; tighten the
  accent test from 3:1 to 4.5:1 before text use). Borders/glass edges are
  <3:1 but decorative-only today — keep them non-sole-indicator.
- **Focus [Phase 0]:** route change must move focus to `<main>`/heading (and
  restore a visible outline on the skip target — `outline:none` today);
  slate search Escape must `stopPropagation` (currently also closes the
  mobile menu and teleports focus); forced-colors needs a non-shadow active
  indicator for nav (mint bg + shadow both vanish under forcing).
- **Dead/dishonest controls [quick wins]:** LessonCard validate needs the
  holdout input or a disabled state; ESPN-match `<select>` renders behind
  the open OutcomeDialog; Postmortem Jev/Tail-Jev buttons must disable while
  pending; "Template critique is ready" fires for any provider and "not
  configured" prints even when configured — both fixed by naming provider /
  reading bootstrap config; "Waiting for the local API." gets Retry (Phase 5
  StateView absorbs it, but the hosted-message wording matters now).
- **Targets:** Intelligence summaries ~19px, leg checkboxes ~23px, bare
  inline links ~23px, editor inputs 40px — all into the Field/primitive
  sizes in Phase 0; odds pills stop being focusable non-actions.
- **Copy rewrites (keep Take/Lean/Pass and gate values; explanations only):**
  gloss "Shadow" (Lean/Pass graded as if bet — easily misread as money risked);
  Brier gets "(lower is better)"; "Gate lens" heading → "What if the verify
  bar were different?"; "Eligibility" label → "Gate check" (sentence kept);
  "Tier by price" → "By verify confidence" (it names the wrong axis);
  map enum codes (`devig-2way`, `raw-onesided`, `heavy_fav`) to plain words;
  "Include counterfactual passes" → plain what-if wording; split the
  wrong-view empty-filter copy by Games/Props vs Tickets; raw bucket keys
  (`Fav`/`Dog`, `W-L-P`, `Mean p`) get spelled-out labels. Note:
  `RunReviewPage.tsx:119` hardcodes gate numbers as literals — read from run
  gates instead (same rule as Coordination above).

### Security hardening appendix (outside UI scope; two are Phase 0 guardrails)

Confirmed strengths to inherit unchanged: fail-closed `assertExposure`,
PKCE OAuth, exact Host/Origin + timing-safe CSRF + 30/min mutations, no CORS,
worker env allowlist (excludes Cognito secret), DNS-pinned SSRF defenses in
share-link resolvers, O_EXCL lock with reused-PID checks, sealed contracts.

Fixes, in priority order:

1. **Require `email_verified === true`** on the ID token (`server/id-token.ts:85-86`
   currently only checks the email contains `@` before allowlist matching).
   Conditional today (pool must permit unverified sign-up), one line to close.
2. **[Phase 0 guardrail] `createApp` must throw** when `publicHost` is set
   but Cognito is null (`server/app.ts:100-127,350-357`) — production is only
   saved by `assertExposure` in `index.ts`; any new entrypoint in this upgrade
   must not be able to skip it silently. Test-only bypass via explicit option.
3. **[Phase 0 guardrail] Add a real CSP** (`default-src`/`script-src`) before
   any HTML/markdown rendering of slip/note/book text — today only
   `frame-ancestors 'none'` (`server/app.ts:338`). No HTML sinks exist today
   (grep-verified); keep it that way or ship CSP first.
4. Rate-limit share-link **resolve** like analyze (it launches Chromium +
   walks DraftKings feeds; `server/intelligence-routes.ts:36`).
5. Startup reconcile: verify PID identity before SIGTERM (reuse `scripts/lock.ts`
   `ps lstart` check) or don't signal at all (`server/jobs.ts:96`).
6. Make one fake-engine source of truth (`review-routes.ts:606` honors
   `PARLAY_ENGINE` independently of the public-host guard in `app.ts:130`).
7. Hygiene: prune `sessionFetches`/`runFetchedAt` maps (`review-routes.ts:138`);
   timeout on Cognito token exchange (`auth.ts:118`); guard
   `loadDraftKingsComments` fetch (timeout/redirect/size caps,
   `odds/draftkings.ts:513`); response-size caps on book JSON (Hard Rock curl
   allows 64 MB); extend scrub patterns to `Basic …`/`access_token=`
   (`scripts/scrub.ts`); pin Cognito issuer pool string; `__Host-` on OAuth
   cookies. Dependency skew noted: `playwright ^1.65.1` vs `@playwright/test ^1.66.0`.

Recommended immediate batch (separate from UI phases, land first):
E1+E2+E3 (data integrity under the default source), E5, E9, E10 — all small,
all testable offline. E4/E6/E7/E8/E11/E12 can ride with their UI phases.

## Risks

- **E2E brittleness:** role/text queries (`Take 0.91`, `2 shown`, dialog
  names), `[data-scene-mode]`, sticky-rail computed styles, `--rail-h`
  arithmetic, dialog scroll-lock, page titles. Budget test updates per phase;
  Treat failures as signal, not noise — several encode documented guarantees.
- **Glass/sticky trap:** `[data-pane]{position:relative}` already broke the
  sticky rail once. New shared primitives get a specificity audit; `--rail-h`
  stays unset ≥800px.
- **Bundle cap:** 13 KB headroom today. Phase 0 diet precedes any growth.
- **Legacy saves:** every Contracts lift optional; legacy rows render stored
  text only, counts stay null-not-zero.
- **Text-in-pane regressions:** every phase re-runs the 1440/<900/390 type
  checks with a long college name, a no-price prop, an empty board, a compare
  card (inherited list).
- **Live vs main drift:** the walk was the deployed build; code claims were
  re-verified at 421777d. Re-walk after Phase 1 merges.

## Verification standard (adopted + extended)

From `ui-polish-plan.md` (unchanged): a row is done when a still shot with
the pointer on the control shows light a person would notice; check the live
page on a saved run that has boards; 1440 and 390; sit with the hover; check
Reduced/Pause; no word leaves its pane; never press Start analysis or submit
a replay to judge looks.

Extensions: use the e2e fake-engine structured save as the portable fixture
(personal run ids don't survive checkouts); add the width matrix above;
Axe-clean on touched routes; screenshot evidence filed per phase (local
folder beside this plan, not committed by default).

## Open questions for Ben

1. Phone navigation: bottom tab bar (new) vs current Menu sheet (polished)?
2. Landing: smart-board heuristic (recommended) vs a dedicated Today
   dashboard above the slate?
3. Typography: stay system stack (recommended now) or self-host a subset
   font after the Phase 0 diet?
4. Command palette in Phase 5, or earlier/later? Scope: runs+teams+slips.
5. Tickets stake readout ($10 → payout): wanted, or does it invite
   misreading of `decimalProduct`?
6. Quota page (credits cached/live per day from `quota.jsonl`): worth a new
   read-only endpoint?
7. Reduce-transparency + density prefs in Settings: both, or density only?
8. Visual regression in Phase 6: adopt Playwright screenshots as CI gates,
   or keep manual stills as the only bar?

## Appendix A — Live-walk evidence index

Folder `ui-upgrade-audit-screenshots/` (2026-12-15, latest run = Dec 14 slate):

| Shot | Shows |
|---|---|
| `desktop-home-top.png` | NFL landing: 3 Pass rows, title/model collision, counts |
| `desktop-ncaa-games2.png` | NCAA games: matchup repeated ×3 rows, 105 shown |
| `desktop-ncaa-props2.png` | NCAA props: "Texas" ×5 placeholders, 480 shown |
| `desktop-decision-dialog2.png` | Inspector: duplicate badge, comment at scroll edge |
| `desktop-tickets2.png` | Empty tickets: token emblem, dead search |
| `desktop-hockey2.png` / `desktop-soccer.png` | Other sports same anatomy |
| `desktop-runs.png` | Catalog: "Usage not recorded" ×9, purple Review links |
| `desktop-compare.png` / `-filled2.png` | Empty state; filled: state cards, thin skeleton |
| `desktop-saved-odds.png` | F1 sentence repeated per card |
| `desktop-new-run.png` | Form + blue native checkbox + void below |
| `desktop-intelligence.png` | Recent slips: 4× "0 legs · Not read" |
| `desktop-analytics.png` | Overview cards, native date empties |
| `desktop-analytics-hockey.png` | Run-together switcher, all-sports KPIs, axis-less chart, zero-row tables |
| `desktop-review.png` / `desktop-run-review2.png` | Slab cards; legs without player/line; native checkbox |
| `desktop-settings.png` | Bare "Diagnostics" label, void |
| `mobile-home.png` / `mobile-analytics.png` | Stacked buttons over fold; Table toggle offered on phone |

Probes (scripted, read-only): login flow; props census (480/480 placeholders);
dialog text dump; compare completion timing; checkbox identification via
`elementFromPoint`; HTTP error watch (none).

## Appendix B — Key files

Shell/tokens: `web/src/styles/tokens.css`, `web/src/styles/ui.module.css`,
`web/src/app/AppShell.tsx`, `web/src/motion/*`.
Slate: `web/src/features/SlateView.tsx`, `features/slate/{DecisionList,
DecisionDetail,TicketPanel,SlateRoute,crests*}`, `features/format.ts`.
Catalogs: `features/runs/{RunHistory,NewRunForm,RunProgress,use-run-events}`,
`features/compare/CompareView.tsx`, `features/odds/SavedOddsView.tsx`,
`features/use-catalog-masonry.ts`.
Results: `features/analytics/*`, `features/review/*`, `features/results/*`.
Intelligence: `features/intelligence/ParlayIntelligenceView.tsx`,
`shared/parlay-math.ts`.
Contracts: `shared/{contracts,legacy,saved-slate,review-contracts,
analytics-contracts,compare-rows}.ts`; server: `app.ts`, `catalog.ts`,
`jobs.ts`, `analytics-routes.ts`, `review-routes.ts`, `intelligence-routes.ts`.
Tests: `web/e2e/{slate,layout,scroll,browse,run,intelligence,review,analytics}.spec.ts`,
`.github/workflows/check.yml` (gz gates).

## Appendix C — Suggested PR slicing (after approval)

0. `engine: prop event-id + compare key repair (E1), chosenProbability per-check (E2), altsOf market filter (E3), zero-row provenance (E5), historical-injury warning (E9), tail-jev usage accumulate (E10)` — data-integrity batch, lands before Phase 1; E4/E6/E7/E8/E11/E12 ride with their UI phases. (E7/E8 landed slice 4, E11 slice 6, E12 landed 2026-12-15 ahead of slice 7.) **Done 2026-12-15.** Two amendments from code reality: (a) the compare-key repair guards missing rows with the label segment (`at(-2)`) instead of a blind third-from-last, and derives the event segment from the intact `id` (`slice(0,-3)`) so truncated-eventId old saves actually re-pair; composite book-presence mismatches and missing↔priced joining stay unrepaired — they need an explicit key-canonicalization decision, not a silent extension. (b) The same-pattern `marketKeyOf` fallback in `review/import.ts` landed with E1; E5's review-import provenance mirror did not (zero-row grade state is 0 either way) and stays deferred. Zero on-disk schema change.
0b. `server: catalog summary cache + id map, per-query stale times` and `ui: Pause/motion respect + --faint contrast + route-focus/Escape fixes` — Phase 0 amendments from the swarm. **Pause/motion respect landed 2026-12-15 (0b-a)** — WAAPI helpers thread `paused`, skeleton/marker/chevron parked under Pause, Compare inline transition moved to CSS, three dead reduced rules deleted; live-verified zero animations under Pause on a boarded slate. Residuals: an in-flight ≤220ms animation finishes when Pause toggles (no new motion starts). **0b-b landed 2026-12-15**: `--faint` → `#93a5ba` (4.8:1 worst-case, contrast test pins it; note the test hardcodes token values and scopes "worst case" to an opaque backdrop), route-change focus to `<main>` with visible outline, slate-search Escape `stopPropagation`, forced-colors active-nav outline, and the `.navLink` transition paused/reduced kill. **0b-c landed 2026-12-15**: stat-keyed catalog summary cache (quoteAge recomputed per call; cold reads chunked at 32) and per-query stale times for local-data queries, with the run event stream invalidating run-history/compare-runs/odds on terminal. Slice 0b complete; sheen rAF-throttle remains a deferred perf cleanup.
0c. `server: createApp public-host refusal + email_verified check` — security guardrails (small, any time before new entrypoints). **Done 2026-12-15**, with the real CSP (security item 3) landed in the same slice: `createApp` throws on public-host-without-Cognito before job reconciliation (test-only `allowPublicHostWithoutAuth` bypass, never set by production), `email_verified === true` is required, and the enforcing CSP ships (built app browser-verified with zero violations; `img-src` inventoried to `a.espncdn.com` only).

1. `ui: tokens v2 + breakpoint scale (no visual change)` + crest diet. **Crest diet done 2026-12-16** (slices 1a/1b above; main 162.95 → 128.66 KB gz at that point). Tokens v2/type/spacing/z-index and the breakpoint migration are **deferred to a post-merge session**: they touch every CSS module, and the per-feature work since has built equivalents locally where needed (density/transparency vars, StateView, charts kit).
2. `ui: field/link/filter primitives` (tests, no page switches yet). **Deferred to a post-merge session.** Features shipped local equivalents meanwhile (accented checkboxes, scoped charts kit, shared search-params module, StateView); formalizing the remaining primitives (Field/Table/Toast/Tooltip/Menu/Icon) is best done once, after merge, against those proven shapes.
3. `ui: quick-win fixes` (masthead, dialog badge, sr class, switcher, checkbox). **Absorbed 2026-12-16:** masthead (slice 5), dialog badge (slice 8), `.sr` (slice 6), switcher TabBar (slice 15), themed checkboxes (slices 12–14), Favorites chip (5), Tickets search/empty art (8), lesson validate + postmortem pending (14), intelligence silent errors (13), Left≠Right guard (10), dishonest critique copy (14). Nothing remains solely in this row.
4. `/contracts: lift row provenance + source coverage (optional fields)` (server+shared, tests). **Done 2026-12-15**, with E7 (props `oddsAt`/`cached` engine write) and E8 (board `availability` DTO + failed-props marker). Code reality amended the plan's "everything already persists": games `sourceCoverage` was built but dropped by `gamesOf()` in `core/run.ts` — persistence fix landed here. All fields optional; gates copied verbatim from recorded `SavedGates` (mergeable with `dynamic-gates`, whose `SavedGates` shape is identical).
5. `ui: slate masthead + smart landing`. **Done 2026-12-15.** Model chip lives in the sticky context bar (single `Model Jev` match for e2e strict queries); Favorites is an informational chip (no favorite-gate value exists in the DTO, so none is printed); stored-view precedence is per-field (URL field > stored same-run > frozen smart > first board).
6. `ui: games grouped by matchup + threshold meters`. **Done 2026-12-15**, with the `favoriteMin` gates lift (engine stamps the existing constant; old saves render no tick) and E11 (note truncation at the DTO cap + props note dedupe). Default sort is now kickoff; density toggle rides with slice 16 (Settings).
7. `ui: props grouping + placeholder collapse`. **Done 2026-12-15.** Collapse unit is the zero-priced (game,team) block, triggered at ≥50% missing; team facet deferred (search covers teams).
8. `ui: decision inspector v2`. **Done 2026-12-15**, with §F ticket leg-through and E6 display-only (leg phrase + race-prefix shared-race assumption; combo legality unchanged). Ticket search stays visible — the plan's premise was wrong, it does filter tickets.
9. `ui: runs filters + card anatomy` (+usage aggregate contract PR before it). **Done 2026-12-16** as two commits (contract, then UI). Counts reuse `CountsSchema` (no invented "games" count); source filter is exact-match server-side; `autojev`-era saves don't match the `tail-jev` filter (accepted).
10. `ui: compare v2`. **Done 2026-12-16.** Disagreements-first is sort-within-groups (nothing hidden by default); per-row `agreed` lifted server-side so client derivations can't drift from `agreementOf`. Compare chunk renamed `CompareView` → `ComparePage` (its name contained "review", inflating the CI review budget — now 6,526/12,000 honest).
11. `ui: saved-odds grouping`. **Done 2026-12-16** in two commits (E4 replay filtering, then grouping). Chip game counts stay raw saved-body lengths (a soccer chip can exceed what a 1-day replay shows after E4).
12. `ui: new-run mode cards + progress checklist`. **Done 2026-12-16.** Checklist fidelity needed engine tagging (per-league `league-saved` notes, sport-tagged checkpoints, `level` on progress events, summary `scope` roster) — all landed here. Cancel stays one-click with the charged-anyway honesty line (a two-step confirm would break the run e2e).
13. `ui: intelligence legibility`. **Done 2026-12-16.** Paste fills without auto-submitting; edit drafts survive SPA navigation (module map, cleared on analyze/delete/resolve), not reload.
14. `ui: review density + leg detail + dialog fix`. **Done 2026-12-16**, with PATCH wiring (postmortem rating/notes, lesson status), the What-If explorer, shared Results param allowlists, and the global ice link color. CSV export link deferred (endpoint exists; not in §L text).
15. `ui: analytics material + charts v2 + filters/breakdowns wiring`. **Done 2026-12-16.** Chart kit scoped to `features/analytics/charts.tsx` (lazy chunk); trend CI is a sealed server lift (null while warming); filter counts labeled all-time rather than re-scoped server-side.
16. `ui: settings fill + display prefs`. **Done 2026-12-16** (both prefs, per the open question; crest size deferred). Diagnostics root name/cache ages ride one optional bootstrap field.
17. `ui: phone navigation` (per decision #1). **Done 2026-12-16** as polish-in-place (no bottom bar): the proposed "Results" tab has no route and the menu behavior is e2e-pinned, so targets/icons/frost/safe-area/landscape were fixed on the existing sheet instead.
18. `ui: command palette + shortcuts help`. **Deferred to a post-merge session** (2026-12-16 stop point): a new surface with its own keyboard/focus design; the existing `/` search and j/k board shortcuts already cover the daily paths it would accelerate.
19. `ui: state-view unification`. **Done 2026-12-16.** `StateView` (empty/error only; loading stays shape-matched skeletons) with `EmptyState`/`Retry` shims kept; bootstrap failure unified with refetch and banner suppression on gated routes; trend/calibration/breakdowns/lessons/recent-slips errors no longer silent or misread as empty. Settings prefs still gate on bootstrap (local prefs behind the disconnected view — deferred stretch).
20. `ui: visual regression + axe matrix + bundle guards`. **Deferred to a post-merge session** (2026-12-16 stop point): bundle gates already pass with headroom (main ~140 KB of 175 KB; review sum honest at ~6.5–9.8 KB of 12 KB after the ComparePage rename) and axe/manual still checks ran per slice; baselines are best captured once the UI stops moving.

Each PR: changelog entry (visual ones), tracker row in this file marked in
the same turn, gates/colors/slip words untouched, no paid run started.
