# Accessibility + responsiveness audit — Parlay Slate (web)

Cross-cutting pass over every route in `docs/ui-audit/00-inventory.md`, on the fake
engine (`scripts/e2e-server.ts`, `http://127.0.0.1:5173`, run
`run_e2e0e2e0e2e0e2e0e2e0e2e0e2e0e2e0`). No paid run was started; no code was changed.
Evidence is measured with Playwright + `@axe-core/playwright` at 1440 / 834 / 390
(plus 320 for reflow), computed contrast from the actual token hexes in
`web/src/styles/tokens.css`, and the existing shots in `docs/ui-audit/shots/`
(`slate-home`, `review-run`, `analytics`, `shell/390-menu-open` inspected directly).

Severity: P1 = blocks use at a phone width / AA failure on a primary path;
P2 = AA failure in a real state or a11y trap defect; P3 = AA-adjacent, AAA-floor, or polish.

## Top 5

1. **RESP-01 (P1)** — `/analytics/:sportId` overflows the page horizontally at phone
   widths: `document.scrollWidth` 398px at 390 viewport, still 398px at 320.
2. **A11Y-02 (P2)** — the `--faint` contrast pin (changelog 2026-12-15T22:33:04Z) is
   verified against the wrong backdrop. Under reduced-motion/Pause hover whitening
   over the rendered mint room-glow, `--faint` falls to 3.57:1 and `--muted` to
   4.31:1 — below WCAG AA 4.5:1 for the 10–13px text that uses them.
3. **A11Y-01 (P2)** — `DetailDialog` focus trap has a dead stop: every third Tab
   lands on `<body>` outside the modal (no visible focus), measured twice.
4. **A11Y-03 (P2)** — permanent `opacity: 0.55` dimming (`.dim`) drops muted/faint
   text to 3.41:1 / 2.98:1 on unchecked intelligence legs and the Compare fetching
   region.
5. **A11Y-04 / RESP-02 (P3)** — the stated 44px target floor fails for bare text
   links (22–23.2px tall) and the Analytics Model `<select>` is 43px wide at every
   width. Everything else measured is ≥44px (see target table; label hit areas count).

## Findings

### RESP-01 (P1) Analytics sport page overflows at 390 and 320 — WCAG 1.4.10 Reflow

- Evidence (Playwright, `/analytics/football`): at 390×844, `html.scrollWidth = 398`,
  `main` and `.workspace` measure 398px wide; section/table content measures 366px
  inside 32px workspace padding (358px available). At 320 viewport the document is
  still 398px (78px of page-level horizontal scroll). Every other route is clean at
  390 and at 320 (home, review-run, settings, runs-new probed at 320: no overflow).
- `web/src/features/analytics/analytics.module.css:1` `.page` is a grid with
  `min-width: 0`, but its section children are grid items with the default
  `min-width: auto`, so a wide table's min-content (the 5-column trend table,
  `Day / Pick / Rolling hit / Window / Units`) sizes the page instead of the
  `.scroll` wrapper (`analytics.module.css:43`, `overflow-x: auto`) absorbing it.
  The overview page (`/analytics`) does not overflow (tables 358px at 390).
- Fix: add `min-width: 0` to the sport page's grid-item sections (e.g.
  `.page > * { min-width: 0 }` scoped to `SportAnalyticsPage`), and re-pin with an
  e2e overflow assertion at 390/320. Files: `web/src/features/analytics/analytics.module.css`,
  `SportAnalyticsPage.tsx` (structure only).

### A11Y-02 (P2) Contrast pin understates the rendered worst case — WCAG 1.4.3

- The pin is real and passes on its own terms: `web/src/features/sport-accent.test.ts:20-37`
  composites the reduced-hover glass (`color-mix(glass-fill 86%, white)`,
  `tokens.css:294,316`) over `--bg #0b0f14` → `#31363d`, where `--faint #93a5ba`
  measures **4.83:1** (recomputed). Normal glass over the mint glow measures
  **5.54:1** for `--faint` — the changelog claim holds for the common case.
- But no glass pane renders over `--bg`. The page backdrop is `body::before`
  (`tokens.css:115-122`): `--room-base` (`#141c26` top) plus `--room-mint`
  `rgba(114,230,186,0.26)` (`tokens.css:65`). Recompositing the same hover mix over
  that stack gives `#3b4c50`: **faint 3.57:1, muted 4.31:1, call 3.90:1** — all
  below 4.5:1 for normal text. Even over room-base alone (no mint) faint is 4.49:1.
  `--faint` carries 10–13px text (`slate.module.css:425` meter labels at 10px,
  `:65,482,538` facts/provenance at 12px), so the normal-text threshold applies.
  Sport accents in the same stack (football 3.34, baseball 3.33) stay above the
  3:1 non-text floor and are used as icons/borders (`SportArt.tsx`, `SlateView.tsx:327`),
  so they are not part of this failure.
- Trigger state is narrow but real: reduced-motion or Pause hover whitening
  (`tokens.css:289-322`) on a glass card in the upper part of the page. The users
  who opted into reduced motion are exactly the ones who get it.
- Fix: stop lightening the fill on reduced/paused hover (keep border/shadow change
  only), or darken the mix and re-pin the test against the mint-over-room-base
  composite (`#3b4c50`), not `--bg`. Raising `--faint` to clear the stack needs
  ≈`#a7bace` (4.52:1), which collides with `--muted #a7b5c5` — not recommended.
  Files: `web/src/styles/tokens.css`, `web/src/features/sport-accent.test.ts`.

### A11Y-01 (P2) DetailDialog: Tab cycle includes a dead stop on `<body>` — WCAG 2.4.3 / 2.4.7

- Evidence (Playwright keyboard walk, slate row → inspector): focus starts on
  Close (`DetailDialog.tsx:50`), Tab cycles Copy evidence hash → **`<body>`
  (outline `3px none`, outside the dialog)** → Copy slip → Close → … The void stop
  repeats every cycle (measured in two independent runs, 8- and 10-Tab walks).
  The trap is the native `<dialog showModal()>` (`DetailDialog.tsx:35`) with no
  explicit Tab handling — apparently focus falls to the dialog/body between the
  last and first focusables instead of wrapping.
- Everything else about the dialog verified good: `aria-labelledby` → h2 id
  (`DetailDialog.tsx:116`), Escape closes and returns focus to the invoker row
  (measured: Harbor FC row button), backdrop click closes, Shift+Tab wraps
  backwards. `OutcomeDialog` (same shell) returns focus to its "Set result"
  button via `returnFocus` (`OutcomeDialog.tsx:39-41`, measured ✓).
- Fix: add an explicit Tab trap in `DetailDialog` keydown handling, mirroring the
  phone-menu trap in `AppShell.tsx:128-142` (first/last focusable wrap), instead of
  relying on native modal cycling. File: `web/src/components/DetailDialog.tsx`.

### A11Y-03 (P2) `.dim` at opacity 0.55 fails AA for muted text — WCAG 1.4.3

- `web/src/features/intelligence/intelligence.module.css:190` and
  `web/src/features/compare/compare.module.css:19` set `opacity: 0.55`.
  Applied permanently to unchecked intelligence legs
  (`ParlayIntelligenceView.tsx:616`) and transiently to the whole Compare results
  region while refetching (`ComparePage.tsx:314`).
- Computed over `--panel #151d26`: muted at 0.55 → effective `#65717d` = **3.41:1**;
  faint at 0.55 → **2.98:1**; text at 0.55 → 5.62:1 (passes). Unchecked-leg
  subtext (prices, status) is muted/faint, so it fails 4.5:1 in a resting state.
  (Analytics `.muted` at 0.72, `analytics.module.css:45`, computes to 4.84:1 for
  muted — passes, noted for contrast.)
- Fix: raise `.dim` to ≥0.8 opacity (faint then ≈5.2:1) or drop opacity and use a
  border/checkbox state. Files: `intelligence.module.css`, `compare.module.css`.

### A11Y-04 (P3) Bare text links are 22–23.2px tall — below the 24px AA floor and the stated 44px floor — WCAG 2.5.8

- Measured (all widths): "Open review" 93.7×23.2 (`ReviewPage.tsx:167`),
  "Open slate" 80×23.2 (`RunReviewPage.tsx:191`), "All reviews" 77.9×22
  (`RunReviewPage.tsx:186`), "Review these runs" 134.7×22 (`SportAnalyticsPage.tsx:333`).
  These are standalone actions, not inline prose links, so the 2.5.8 inline
  exception does not cover them; at 22–23.2px they miss even the 24×24 AA minimum.
- A `.tap` 44px class already exists for this (`review.module.css:118-120`,
  `@media (max-width: 799px)`); the links above don't use it (PostmortemPanel
  buttons do).
- Fix: give these links `min-height: 44px; display: inline-flex; align-items: center`
  (or reuse `.tap` at all widths). Files: `ReviewPage.tsx`, `RunReviewPage.tsx`,
  `SportAnalyticsPage.tsx`, `review.module.css`.

### RESP-02 (P3) Analytics Model select is 43px wide at every width

- Measured: Model `<select>` 43×44px at 1440, 834 and 390 (height passes, width
  misses the 44px floor by 1px and truncates the "All" label). Cause: the 3-column
  filter grid at `ui.module.css:758` (`repeat(3, minmax(0, 1fr))`) squeezes it at
  390; at desktop it is content-sized and still 43px.
- Fix: `min-width: 44px` on filter selects, or 2-column filters below ~480px.
  Files: `web/src/styles/ui.module.css`, `web/src/features/analytics/analytics.module.css`.

### A11Y-05 (P3) Decorative orb button costs a Tab stop on every desktop page

- `RailWidget.tsx:35-38`: a 204×138px `<button aria-label="Glass orb. Touch to
  change its color.">` sits in the natural tab order (measured at position 17 of
  the home-page walk, after the skip link). Keyboard users tab to it to change a
  hue, and the label says "Touch". Focus outline itself is visible (3px mint ✓).
- Fix: `tabIndex={-1}` and `aria-hidden="true"` (pointer-only decoration), or make
  the orb a non-interactive element. File: `web/src/app/RailWidget.tsx`.

### A11Y-06 (P3) TabBar tabs have no tabpanel association — APG tabs pattern / 1.3.1

- `TabBar.tsx:111-117` correctly implements roving tabindex, Arrow/Home/End keys
  and `aria-selected`, but tabs carry no `id`/`aria-controls` and the panels they
  swap have no `role="tabpanel"` — a screen reader announces "tab, selected" with
  nothing to find. Affects sport/league switchers and every `SegmentedControl`
  (Cards/Table, Legs/Parlays).
- Fix: wire `aria-controls` + panel `role="tabpanel"` (with `tabIndex={0}` per
  APG), or downgrade to toggle buttons with `aria-pressed` if panels stay
  unlabelled. File: `web/src/components/TabBar.tsx` + panel hosts.

### A11Y-07 (P3) OutcomeDialog save error is not announced and focus does not move

- Measured: saving with an empty note sets `aria-invalid` + `aria-describedby`
  correctly (`OutcomeDialog.tsx:80`, error `<p id>` at `:83`), but the error
  paragraph has no live region and focus stays on the Save button (measured
  `BUTTON`), so a screen-reader user hears nothing. Arrow-key radio walk verified
  working (loss→push→void→push→void, focus follows checked radio,
  `OutcomeDialog.tsx:43-59`).
- Fix: add `role="alert"` to the error paragraph, or move focus to the textarea on
  failed save. File: `web/src/features/review/OutcomeDialog.tsx`.

### A11Y-08 (P3) Threshold meters: values are text, but the gate comparison is visual-only

- `meters.tsx:32-43`: the bar/tick are `aria-hidden` by design (comment :12-14);
  the row `<button>`'s accessible name does include "Implied 60% / 60% Relevance
  0.90 / 0.60 Verify 0.91 / 0.80" (measured), so a screen-reader user gets both
  numbers but must infer pass/fail and never hears the word "gate". Meter labels
  are also 10px (`slate.module.css:425`) — contrast passes (see table), size is a
  legibility nit, and it scales with browser zoom since it is px/rem-based.
- Fix (optional): sr-only "gate 0.60" text after each value, or `role="meter"`
  with an `aria-label` on the meter wrapper. Files: `web/src/features/slate/meters.tsx`,
  `DecisionList.tsx:253`.

### A11Y-09 (P3) Non-text contrast: input edges and borders are under 3:1 — WCAG 1.4.11

- Computed from tokens: `--glass-edge` `rgba(243,247,250,0.16)` over panel =
  **1.62:1**; `--border #2a3745` vs panel = **1.40:1**; `--border-strong #3e5164`
  vs panel = **2.08:1**. Text inputs are identified almost solely by that edge
  (`tokens.css:228-239`: 2px transparent border over glass-edge gradient) plus
  their labels/placeholders, so this is mitigated, not clean. Focus indication is
  strong (3px `--focus` mint, 9.9–11.9:1 vs panels ✓).
- Fix: raise `--glass-edge` alpha until the composite clears 3:1 against `--panel`
  (α ≈ 0.34), or use `#3e5164`-based edges for inputs. Files: `tokens.css:51`.

## Per-route overflow + target table

Page-level horizontal overflow = `documentElement.scrollWidth > clientWidth`.
Targets = visible interactive elements under 44px in a dimension, **excluding**
the skip link (1×1 resting, 146×43 when focused — verified) and counting an
`input` by its `<label>` hit area where one exists (glyph sizes noted). Axe
(wcag2a + wcag2aa) returned **zero violations on all 14 routes at all three
widths** (42 runs).

| Route | Overflow 1440 / 834 / 390 | Under-44 targets (excl. skip link) |
|---|---|---|
| `/` home | none / none / none | none |
| `/runs/:id` | none / none / none | none |
| `/parlay-intelligence` | none / none / none | none |
| `/runs` | none / none / none | none (compact density also clean: 17/18 ≥44px) |
| `/runs/new` | none / none / none | checkbox/radio **glyphs** 16–22px, but labels measure 358×44 (checks) and 358×90–109 (mode cards) ✓ |
| `/compare` | none / none / none | none (`.dim` state → A11Y-03) |
| `/saved-odds` | none / none / none | none |
| `/analytics` | none / none / none | Model select 43px wide (RESP-02); `.muted` 0.72 passes contrast |
| `/analytics/football` | none / none / **398px at 390; 398px at 320 (RESP-01)** | Model select 43px wide; "Review these runs" link 22px tall at ≥834 (A11Y-04) |
| `/review` | none / none / none | "Open review" links 23.2px tall ×2–3 rows (A11Y-04) |
| `/review/runs/:id` | none / none / none (leg table becomes stacked cards ≤1023px ✓) | "All reviews" 22px, "Open slate" 23.2px (A11Y-04); filter checkbox glyph 18px but label 358×47 ✓ |
| `/review` playbook | none / none / none | same Open-review links as `/review` |
| `/settings` | none / none / none | none |
| 404 | none / none / none | none |

Table behavior on phones (verified): the Review leg table switches to labelled
stacked cards at ≤1023px (`review.module.css:87-117`, screenshot
`shots/review-run/390.png`) — no page scroll, all 9 columns reachable, thead
visually hidden but still in the accessibility tree. Analytics tables sit in
`.scroll { overflow-x: auto }` wrappers (`analytics.module.css:43`) and fit at 390
on the overview; only the sport page's grid-item sizing breaks out (RESP-01).

## Contrast table (computed from token hexes)

Backgrounds: Panel `#151d26`; Glass-over-mint = `--glass-fill rgba(18,26,36,0.62)`
over mint-over-room-base `#2c514c` → `#1c2f33` (normal worst case);
Pinned hover = test composite `#31363d`; Stacked hover = same hover mix over the
mint stack → `#3b4c50` (rendered worst case, reduced/Pause hover only).

| Foreground | Panel | Glass over mint (normal worst) | Pinned hover `#31363d` | Stacked hover `#3b4c50` |
|---|---|---|---|---|
| `--text #f3f7fa` | 15.78 | 12.96 | 11.30 | 8.35 |
| `--muted #a7b5c5` | 8.14 | 6.69 | 5.83 | **4.31** |
| `--faint #93a5ba` | 6.74 | 5.54 | 4.83 | **3.57** |
| `--accent/--take/--focus #72e6ba` | 11.12 | 9.14 | 7.96 | 5.88 |
| `--ice #78bfff` (links) | 8.66 | 7.11 | 6.20 | 4.58 |
| `--lean #f3c66c` | 10.61 | 8.71 | 7.59 | 5.61 |
| `--call/--danger #f28f91` | 7.38 | 6.06 | 5.28 | **3.90** |
| `--accent-ink #082218` on `--accent` | 10.97 (pair) | — | — | — |
| Badge `.lean` ink `#2a2108` on `--lean` | 9.93 (pair) | — | — | — |
| Badge `.call` ink `#2a0d0e` on `--call` | 7.84 (pair) | — | — | — |
| `--border #2a3745` (non-text) | 1.40 | — | — | — |
| `--border-strong #3e5164` (non-text) | 2.08 | — | — | — |
| `--glass-edge` α0.16 over panel (non-text) | 1.62 | — | — | — |

Bold = below 4.5:1 for normal text. Verdict on the changelog claim
(2026-12-15T22:33:04Z): **holds** for every resting state (worst resting ratio is
faint-on-glass-over-mint at 5.54:1, old `#8191a5` would have been 4.38:1 on the
hover mix — the brightening was necessary) and **fails** only in the
reduced-motion/Pause hover-whitening state over the mint glow (A11Y-02). The pin
test itself should be repointed at the rendered stack.

## Verified good (measured, no finding)

- **Axe**: 0 violations, wcag2a + wcag2aa, 14 routes × 1440/834/390.
- **Keyboard**: full Tab walk on home — every stop shows `3px solid rgb(114,230,186)`
  focus (9.9–11.9:1 vs panels); skip link is reachable first in the cycle and
  renders 146×43px when focused; route change moves focus to `<main id="content">`
  with visible 3px outline (`AppShell.tsx:106-114`, `ui.module.css:272`, measured).
- **Phone menu (390)**: opens with focus on first link, Tab trap wraps including
  the Menu button, Escape closes and returns focus to Menu, `aria-expanded`/
  `aria-controls` correct (`AppShell.tsx:116-156,204-214`, measured sequence).
- **Dialogs**: `DetailDialog` labelledby→h2, initial focus on Close, Escape and
  backdrop-click close, focus returns to invoker; `OutcomeDialog` radiogroup
  arrow walk + return-focus verified (see A11Y-01/A11Y-07 for the two defects).
- **Live regions / semantics**: `StateView` error `role="alert"`
  (`StateView.tsx:30`); disconnected banner `role="alert"` and active-run banner
  `role="status"` (`AppShell.tsx:273,275`); run progress `role="progressbar"`
  with label/valuenow + percent text (`RunProgress.tsx:105-114`); slate
  "Filtered:" count `aria-live="polite"` (`SlateView.tsx:420`); CopyButton live
  region (`CopyButton.tsx:35`); intelligence fair meter `role="meter"` with
  aria-label/valuenow (`ParlayIntelligenceView.tsx:634`); analytics LineChart
  `role="img"` + label + tabindex, calibration points labelled (2 tabbable in
  fake data); TabBar roving tabindex + arrows/Home/End (association gap is A11Y-06).
- **Motion**: `prefers-reduced-motion` emulation → `data-motion="reduced"`, zero
  running animations; Settings Pause sets `data-paused="on"` + `aria-pressed`
  (`DisplaySettings.tsx:133`, measured).
- **Transparency/density**: CDP `prefers-reduced-transparency: reduce` →
  `data-transparency="reduced"`, glass fill `#151d26`, blur none
  (`display-prefs.tsx:39-63`, verified live); compact density sets
  `--row-min-h: 44px` (`tokens.css:80-84`) and `/runs` targets stay ≥44px under it.
- **Forced colors**: emulated `forcedColors: active` → active nav draws a 2px
  solid Highlight outline at 1440 and 390 (`ui.module.css:107`, measured;
  changelog claim verified); Review cards get `CanvasText` borders
  (`review.module.css:124`).
- **Touch targets**: all buttons, nav links, tabs, selects, inputs and
  summary controls measure ≥44px tall; 44px floor exceptions are exactly
  A11Y-04/RESP-02 plus native glyphs whose labels are ≥44px (table above).
