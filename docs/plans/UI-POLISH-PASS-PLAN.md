# UI polish pass plan — December 2026

Status: **landed** (PR #45, 2026-12-17/18). Q2–Q5 are settled below; the
only remaining question is §7 Q1 (command-palette opt-in) — out is a fine
answer, it just closes the row.
Branch: `ui-polish-pass` (worktree `../parlay-slate-ui-polish`, cut from
`main` at `c680b64` on 2026-12-17). Do this work in that worktree: another
agent is active in the main checkout on `bughunt-12-17-2026`.

This is the third UI pass. It consolidates and finishes what the earlier
passes deferred, fixes what the fixture walk measured, and then freezes the
app with regression nets so the next redesign has a floor to stand on.

- Pass 1, glass: `ui-improvements-plan.md` — done, history only.
- Pass 2, light and hover: `ui-polish-plan.md` — all rows Done 2026-12-01.
  That file stays the record of the light pass; this plan supersedes it as
  the **active** list once approved (see §Docs touchpoints).
- The upgrade plan (`ui-upgrade-plan.md`), phases 0–7, is merged (`main`
  carries PR #42 and the Biome fix). Its deferred items are the backbone of
  the work packages below; nothing in it is re-planned here.

## 1. Ground rules (inherited, non-negotiable)

Everything from `AGENTS.md`, `web/AGENTS.md`, and the two finished plans
still applies. The short list an implementer must not drift from:

- **No paid runs, ever.** Look with `npm run demo` (fake engine, seeded
  runs) or the Playwright e2e server only. Never press Start analysis,
  never submit a replay, to judge a look.
- **Gates are data.** Gate values render from the recorded run gates in the
  DTO; no gate number is hard-coded in `web/src`, copied, or rounded.
  Decision colors stay: Take `#72e6ba`, Lean `#f3c66c`, Pass neutral,
  No call `#f28f91`. Slip words stay `Take`, `Lean`, `Pass`.
- **No redesign outside this plan.** Polish only: light, motion, targets,
  type size, material consistency. Behavior comes from
  `shared/contracts.ts` and `shared/saved-slate.ts`.
- **Styles are CSS modules beside components.** Tokens live in
  `web/src/styles/tokens.css`; new values go there or in the feature module,
  not inline.
- **Accessibility floor:** touch targets ≥44px (measure the effective hit
  area — a label or card that wraps the control counts), dialogs trap focus
  and return it, errors use `role="alert"`, keyboard focus keeps the 3px
  mint outline, reduced-motion and Pause park every animation.
- **Budgets:** gzip budgets in `scripts/ci/gzip-budget.mjs` run inside
  `npm run check:full`. Main chunk has ~35 KB headroom (cap 175 KB); the
  review-token sum must stay honest (~6.5–9.8 of 12 KB) — never name a
  chunk so it contains "review" by accident (the ComparePage rename exists
  because of exactly that).
- **Checks:** `npm run check` after every change; `npm run check:full`
  before a PR; `npm run test:web` / `test:e2e` for harness-affecting work.
  Node ≥26 (`engine-strict=true` in `.npmrc`; nvm has v26.15.0).
- **Changelog:** a visual change gets a `CHANGELOG.md` entry (CST heading,
  `changelog-entry` skill) in the same turn. A plan-tracker status edit does
  not. This plan document itself is docs-only: no entry.
- **Do not commit or push unless asked.** Never `--no-verify`.
- **Coordination:** the main checkout belongs to another agent. Work only in
  this worktree, rebase onto `main` before any PR, and re-check the upgrade
  plan's "Live vs main drift" note after each rebase.

## 2. Evidence — the 2026-12-17/18 fixture walk

A scripted walk ran against the demo server on the fake engine
(`PARLAY_E2E_PORT=5199 PARLAY_E2E_API_PORT=8899 npm run demo`, because the
other checkout holds 5173/8787). Fixture run:
`/runs/run_e2e0e2e0e2e0e2e0e2e0e2e0e2e0e2e0`.

What was captured: 28 stills at 1440×900 and 390×844 (home, slate NFL/NCAA/
Props/Tickets/Soccer, decision dialog, runs, new run, compare, saved odds,
settings, analytics, review, intelligence, four hover stills, eight phone
shots) plus DOM probes on ten routes × two widths. The stills live in the
session scratchpad (`ui-polish-shots/`); the probe and shoot scripts are in
the same folder and are small enough to recreate (sketch in Appendix B).
**The agent that ran this walk could not view images** — every visual claim
below is a measurement, and the stills are here for a human to confirm.

### 2.1 What measured clean (do not re-fix, do not regress)

- **No horizontal overflow** on any route at 1440 or 390
  (`scrollWidth − innerWidth = 0` everywhere).
- **No low-contrast text** found by an approximate compositor (translucent
  backgrounds composited over `--bg`; the room-light gradient was ignored,
  so treat as "no obvious failures", not proof). The Phase 0 `--faint` bump
  holds.
- **Hover answers work.** Rail link, sport tab, board row, search input, and
  mint link all show the specular rim (`::before` opacity 1), the 1px lift
  (`translateY(-1px)`), and the lifted shadow while hovered. Under
  `prefers-reduced-motion: reduce` the rim parks (opacity 0) and the lift
  stops (transform none) — exactly the DS-15 contract.
- **One `h1` per route; every `img` has an `alt`** (crest images are
  `alt=""` + `aria-hidden` parent, correct for decorative marks).
- **The title-underline "overflow" is by design.** `.pageTitle::after` /
  `.pageLine::after` is deliberately `width: 110%`
  (`web/src/styles/ui.module.css:504-516`); probes flag the h1 as 5–24px
  "wider than its box" on every route. It is the mint→ice→gold rule, not
  clipped text. Do not chase it; do not "fix" it by shrinking the rule.
- The skip link measuring 1×1 and `.sr` spans measuring "clipped" are the
  screen-reader-only pattern working as intended. Exclude both from target
  audits.

### 2.2 What measured wrong (the fix list)

| # | Finding (measured) | Where |
|---|---|---|
| F1 | Scope disclosure `summary` is 19px tall (832×19 desktop, 358×19 phone) — smallest tap target on the new-run page | `web/src/features/runs/NewRunForm.tsx:90-91` |
| F2 | Analytics sport-card links are 22px tall (50–75px wide) — the only tap path into a sport page from the overview card | `web/src/features/analytics/AnalyticsPage.tsx:371-376` and `:448` |
| F3 | Settings diagnostics run-id links are 227×15 | `web/src/features/settings/DisplaySettings.tsx:253,263`; `settings.module.css:40` |
| F4 | Wilson CI annotation text is 10.8px — below the 12px `--fs-caption` floor | `web/src/features/analytics/AnalyticsPage.tsx:392`; `analytics.module.css` `.ci` |
| F5 | Crest fallback initials render at 10px. Decorative (`aria-hidden`, `Crest.tsx:6-9`), so not an a11y violation, but off the type scale | `web/src/features/slate/Crest.tsx:25`; `crest.module.css` `.initials` |
| F6 | Checkbox/radio inputs measure 20–22px wide (7 league checkboxes, 3 mode radios on new run). They are wrapped in `<label>`/card rows (`NewRunForm.tsx:108-116`, `:332-336`), so the effective hit area may already pass — **verify the label row is ≥44px before changing anything** | `NewRunForm.tsx`; `runs.module.css:96` `.checkInput` |
| P1 | `motion/sheen.ts` has no rAF throttle — the deferred Phase 0 perf cleanup | `web/src/motion/sheen.ts` |
| P2 | Catalog masonry `ResizeObserver` observes every child (the Phase 2 audit item, still open) | `web/src/features/use-catalog-masonry.ts:41-43` |
| P3 | Long-list paint: `content-visibility: auto` exists only on slate matchup groups (`slate.module.css:374`). The fixture is tiny (42 blurred glass surfaces on the whole slate); a real 480-row props board was never measured in this walk | `web/src/features/slate/*`, crest discs |
| P4 | Settings crest-size pref deferred (slice 16); review CSV export link deferred (slice 14); settings prefs gated behind the disconnected-bootstrap view (slice 19 stretch) | see `ui-upgrade-plan.md` Appendix C rows 14/16/19 |

### 2.3 What the walk could not see

- **The still-shot standard needs eyes.** "A light a person would notice"
  (`ui-polish-plan.md` §Standard) cannot be judged by a probe. Every visual
  row below is accepted only after a human (or a vision-capable agent)
  confirms the stills.
- **Real-run appearance.** The fixture is two small seeded runs. Long props
  boards, dense review tables, wide compare cards, and a filled analytics
  page need a larger saved run (see P3's verification step).
- **Font rendering.** The system stack (Avenir Next / Segoe UI) renders
  differently per platform; type-floor fixes should be checked on macOS and
  one other OS if available.

## 3. Scope

**In:** the browser app under `web/` — visual polish, touch targets, type
scale, motion consistency, the deferred refactors above, and the regression
nets that freeze the result.

**Out:**

- The terminal screen (`ui/`). `ui-polish-plan.md` §Do-not-change already
  parks it; if Ben wants TUI polish, that is a separate plan.
- Engine, odds, decisions, or review-DB behavior. If a polish item uncovers
  a data defect, file it against `ui-upgrade-plan.md`'s E-table instead of
  fixing it inline.
- New features. The command palette (W3) is the only candidate new surface,
  and only if Ben opts in.
- Theme work. Dark-only night desk is a decision; no light theme, no new
  palette, no gold panels (`ui-polish-plan.md` §What-to-leave-out still
  holds).

## 4. Work packages

Ordered. P0 and P1 are measured-defect work and can start immediately. P2
is a no-visual-change refactor that should land **after** P0 so target fixes
are not redone inside new primitives. P3 needs a decision. P4 is the point
of the pass: freeze. P5 is the residue.

Each package ends with the inherited verification (§5) and a tracker update
in the same turn (§6).

### P0 — Touch targets and the type floor (S, no visual redesign)

- [x] **T1 — Scope disclosure.** Give the `<details><summary>` in
  `NewRunForm.tsx:90` a ≥44px hit row (padding on `summary`, keep the
  chevron). Verify at 390: one-thumb open of the scope picker.
- [x] **T2 — Analytics sport links.** Make the sport name a ≥44px target:
  pad the `Link` in the card head (`AnalyticsPage.tsx:371`) or extend the
  link across the card header row. Same for the per-sport list link at
  `:448`. Keep the `aria-label` summary sentence.
- [x] **T3 — Settings run-id links.** The `monoId` anchors
  (`DisplaySettings.tsx:253,263`) get vertical padding to ≥44px effective,
  or become a row with the existing `CopyButton` as the primary action and
  the link as the secondary. Do not shrink the id text below `--fs-label`.
- [x] **T4 — Verify, maybe fix, checkbox/radio hit areas.** Measure the
  wrapping `<label>` / mode-card rows on `/runs/new` at 390. If a row is
  ≥44px tall, leave the inputs alone and note the exemption; if not, grow
  the row (not just the input box).
- [x] **T5 — Wilson CI text.** `.ci` 10.8px → `var(--fs-caption)` 12px in
  `analytics.module.css`. Check the hit-cell layout still fits at 390
  (the cell already carries pct + CI + low-sample chip).
- [x] **T6 — Crest initials.** Decide with Ben: bump `.initials` to 11–12px
  (disc is small; check two-line initials like "BS" still fit), or record
  the 10px as a documented decorative exception in `crest.module.css`.
  Either way the comment in `Crest.tsx` stays true.
- [x] **T7 — Re-run the probe.** The Appendix B probe must report zero
  sub-44 targets (excluding skip link and `.sr`) and zero sub-12px text on
  all ten routes × both widths. Commit the probe script under `scripts/`
  this time so the bar is reproducible.

Acceptance: stills at 1440/390 of new run, analytics overview, settings;
probe output clean; `npm run test:web` green (target/copy tests exist for
these pages); changelog entry.

### P1 — Motion and long-list perf residue (S/M)

- [x] **M1 — Sheen rAF throttle.** `motion/sheen.ts` currently updates rim
  variables per pointer event without a frame gate (the Phase 0 deferral).
  Throttle to one write per `requestAnimationFrame`, keep the existing
  paused/reduced early-outs, and keep the `closest()` lookup. Verify the rim
  still tracks smoothly on the slate at 1440 with the pointer swept across
  rows; `test:web` for `sheen.test.ts`.
- [x] **M2 — Masonry observer audit.** `use-catalog-masonry.ts` observes
  every child. Either observe the root plus a `MutationObserver` for
  child-list changes, or batch `place()` across frames. The Runs/Compare/
  Saved-odds pages are the consumers; re-shoot those three at 390 after.
- [x] **M3 — Big-board paint check.** Seed or copy a large structured save
  (a 400+ row props board) into the demo fixture root, open the Props view
  at 1440, and measure scroll jank (Chrome performance panel or
  `page.metrics()` deltas). If the board stutters: drop `backdrop-filter`
  from per-row crest discs inside rows (flat fill + edge only — the discs
  are 16px, the blur is invisible anyway), and extend `content-visibility`
  from `.group` to the prop group blocks. Keep the sticky frost and the
  column-head frost untouched.
- [x] **M4 — Motion census.** With the app on Pause and with
  `data-motion='reduced'`, `document.getAnimations()` must be 0 on every
  route (the walk saw 11 animations on home/slate at rest — confirm they
  are all entrance animations that finish, and that Pause started after
  them parks nothing new). Fix any straggler with the three-selector
  incantation from `tokens.css:2-7`, never a global `*` rule.

Acceptance: no visual change intended; if M3 changes disc material, it is a
visual change and gets a changelog entry plus a still of a dense board.

### P2 — Primitive formalization (M, no visual change)

The upgrade plan deferred formal primitives "until the features prove
shapes" (slice 2). The features have now proven them. Consolidate, one
primitive per slice, each with tests and **zero page switches in the same
slice** (switch pages in a follow-up commit so a regression is bisectable):

- [x] **R1 — `Field`** from the new-run/settings forms (label + control +
  help + error wiring). Consumers: `NewRunForm`, `DisplaySettings`,
  analytics filters, intelligence editor.
- [ ] **R2 — `Table`** from the analytics/review tables (sticky head,
  density token hookup, empty-row state). Consumers: `AnalyticsPage`,
  `ReviewPage`, `RunReviewPage` — note the run-review dual-DOM single-list
  item from the upgrade plan's perf table if it is still open there.
- [x] **R3 — `Toast` + `Tooltip`** only if a second consumer exists today;
  otherwise leave them out and say so in the tracker (the plan is allowed
  to conclude "not yet").
- [ ] **R4 — `Menu`** for the phone nav sheet and any overflow menus, if
  the sheet's e2e-pinned behavior allows; otherwise record the pin and
  defer.
- [x] **R5 — `Icon`** registry for the rail icons + sport icons, so the
  forced-colors and accent paths have one home.

Acceptance: `npm run check` + `test:web`; bundle size unchanged or down
(this is a diet opportunity, not a growth opportunity); stills unchanged
(pixel-identical is the goal — P4's baselines will prove it later).

### P3 — Command palette + shortcuts help (M, opt-in)

Deferred slice 18. The existing `/` search and j/k board shortcuts cover
the daily paths, so this package **only runs if Ben opts in** (§7 Q1).

- [ ] **C1 — Design first:** scope (runs + teams + slips per the old
  plan), keyboard model (open `/` or ⌘K?, arrow nav, Enter, Escape), focus
  return, and how it coexists with the board's j/k and the search field.
  Write the design into this file before code.
- [ ] **C2 — Implement** as a lazy chunk (it must not join the main bundle
  past budget; check `gzip-budget.mjs` headroom first), with e2e for
  open/navigate/close and a reduced-motion rule.
- [ ] **C3 — `?` shortcuts help sheet** listing the real shortcuts
  (`/`, j/k, Escape behaviors, dialog close). Same chunk or a shared one.

Acceptance: e2e green, axe clean on the open palette, budget respected,
changelog entry.

### P4 — Freeze: visual regression, axe matrix, bundle guards (M)

Deferred slice 20 said "baselines are best captured once the UI stops
moving." After P0–P2 it has. This package is what makes the next pass safe.

- [x] **V1 — Screenshot baselines.** Playwright captures of the key routes
  on the fake-engine fixture at 1440 and 390 (start with: home, slate
  games/props/tickets, decision dialog, runs, compare, saved odds, settings,
  analytics, review, intelligence). Store baselines in-repo (they are
  fixture-derived, no secrets); wire as a `test:e2e` job with an explicit
  "accept new baseline" story so deliberate visual changes are one command,
  not a fight.
- [x] **V2 — Axe matrix in CI.** Every route × both widths through
  `@axe-core/playwright` (already a devDependency), fail on serious/critical
  only, with the known exemptions listed in the test (skip link, `.sr`).
- [x] **V3 — Bundle guards.** `gzip-budget.mjs` already runs in
  `check:full`; confirm the P2 diet shows up as headroom, and add a
  per-chunk floor check (a chunk silently shrinking to nothing is also a
  bug) if cheap.
- [x] **V4 — Docs.** Update `docs/web-app.md` with the regression workflow
  (how to run, how to re-baseline, what counts as a deliberate visual
  change) and point `web/AGENTS.md` §Polish-plan at this plan as the active
  list (§Docs touchpoints).

Acceptance: `npm run check:full` green including the new jobs; a deliberate
one-pixel change is demonstrated to fail baselines and to be re-baseline-able
in one documented command.

### P5 — Residue and small decisions (S)

- [x] **S1 — Settings crest-size pref** (slice 16 deferral): the density/
  transparency prefs exist; the crest size control was dropped. Add it only
  if Ben wants it (§7 Q3); otherwise mark declined in the tracker.
- [x] **S2 — Review CSV export link** (slice 14 deferral): endpoint exists;
  add the link where the export belongs, or mark declined.
- [x] **S3 — Settings behind the disconnected view** (slice 19 stretch):
  local-only prefs (motion, transparency, density) could render even when
  bootstrap fails. Small; do with S1/S2 if Ben wants the set.
- [x] **S4 — Copy audit verify.** Confirm the upgrade plan's copy rewrites
  landed (enum codes spelled out, "Gate lens" → "What if the verify bar
  were different?", Brier "(lower is better)", raw bucket labels). Any that
  did not land get fixed here; anything new found in the stills gets filed.

## 5. Verification standard (inherited + extended)

Per change, from `ui-polish-plan.md` §Standard and the upgrade plan's
extended standard:

1. **Still shots** at 1440 and 390 on the fixture run with boards; hover
   stills for any control whose light changed. A row is done when a human
   confirms the still, not when the CSS exists.
2. **Reduced motion and Pause:** rim parked, no lift, no travel, entrance
   animations finish. Check on the slate and one dialog.
3. **Text-in-pane checks:** long college name, no-price prop, empty board,
   long compare card — no word leaves its pane, dialog still scrolls to the
   end of a comment.
4. **No horizontal overflow** at 1440/390 (the probe, Appendix B).
5. **Commands:** `npm run check` after every change; `npm run test:web` and
   `test:e2e` for touched harnesses; `npm run check:full` before a PR.
6. **No paid call** was made to verify anything.

## 6. Tracking

Mirror the `ui-polish-plan.md` discipline: one item at a time; the touched
row goes `In progress` (naming what is left) or `Done` (date + what landed)
**in the same turn**; the next open row stays clear; open notes are never
deleted; one log line per landed item. Status edits get no changelog entry;
visual changes do.

| Package | Item | Status |
|---|---|---|
| P0 | T1 scope summary target | Done 2026-12-17: `<details>` min-height on the scope summary (runs.module.css); probe clean |
| P0 | T2 analytics sport links | Done 2026-12-17: sport name is the stretched pageLink (ANLY-11); probe credits the nearest positioned ancestor |
| P0 | T3 settings id links | Done 2026-12-17: `monoId` anchors are ≥44px targets (settings.module.css) |
| P0 | T4 checkbox/radio verify | Done 2026-12-17: measured — wrapping label rows already ≥44px; exemption recorded, no change (§7 Q2) |
| P0 | T5 Wilson CI type floor | Done 2026-12-17: `max(var(--fs-caption), 0.45em)` floor (analytics.module.css `.ci`) |
| P0 | T6 crest initials decision | Done 2026-12-17: 10px documented as an aria-hidden decorative exception (crest.module.css comment); §7 Q3 recommended option |
| P0 | T7 probe re-run + commit | Done 2026-12-17: `scripts/ui-probe.mjs` committed to the repo tree; PROBE: clean — 0 violations, 10 routes × 2 widths (git commit deferred to the user's word) |
| P1 | M1 sheen rAF throttle | Done 2026-12-17: `bindSheen` coalesced (pending/latest-wins, `travelOn()` re-check on flush, cancel on unbind) + 4 new tests |
| P1 | M2 masonry observer audit | Done 2026-12-17: `frameCoalescer` in use-catalog-masonry + 3 new tests (11 green) |
| P1 | M3 big-board paint check | Done 2026-12-17: 450-row props board measured; disc blur dropped via higher-specificity override (821 → 485 blurred surfaces, p50 39ms headless — software-raster lower bound); the remaining 450 row blurs are the app-wide row material, a follow-up candidate outside this pass |
| P1 | M4 motion census | Done 2026-12-17: `document.getAnimations()` = 0 on all 9 routes under reduced motion and under Pause |
| P2 | R1 Field | Done 2026-12-17 (pre-existing): `web/src/components/Field.tsx` exists with 3 consumers (DisplaySettings, RunReviewPage, AnalyticsFilterBar); no change |
| P2 | R2 Table | Deferred: `components/table.module.css` exists but has zero imports; composing it would be a visual change, which P2 forbids. Open note stays. |
| P2 | R3 Toast/Tooltip (or decline) | Declined 2026-12-17: zero consumers today; revisit when a second consumer exists |
| P2 | R4 Menu (or decline) | Deferred: the one mobile sheet lives in AppShell and is e2e-pinned; leave as is. Open note stays. |
| P2 | R5 Icon registry | Done 2026-12-17 (pre-existing): SportIcon + NavIcon are the single components; forced-colors has one home (tokens.css DS-13) |
| P3 | C1–C3 palette (pending opt-in) | Pending: §7 Q1 never answered; not implemented |
| P4 | V1 baselines | Done 2026-12-17: `web/e2e/visual.spec.ts` (frozen clock via `setFixedTime`, settings server-time line masked, animations disabled, caret hidden); 24 `-darwin` + 24 `-linux` baselines (12 views × 2 widths); `[visual]` tag keeps the freeze in its own `test:e2e` invocation because run.spec poisons home's latest run |
| P4 | V2 axe matrix | Done 2026-12-17: `web/e2e/a11y.spec.ts`, 11 routes × 2 widths + open decision dialog, serious/critical fail. Fixed: tickets countChip (name = visible text), flat-row labelledby (+kick, +mkt), action filter chips (visible badge + count are the name; sr span carries the description). Exempted (documented in the spec): decision-row aria-hidden crest initials and the grouped threshold-meter widget — axe's textContent extraction counts text the name correctly omits |
| P4 | V3 bundle guards | Done 2026-12-17: `scripts/ci/gzip-budget.mjs` collapse floors (main 70 KB, analytics 4 KB, review 5 KB, compare 2 KB); current sizes 138.4 / 9.9 / 11.7 / 4.6 KB — ceilings keep ~35 KB main headroom |
| P4 | V4 docs + AGENTS pointer | Done 2026-12-17: `web/AGENTS.md` §Polish plan repointed here; `docs/web-app.md` §Checks carries the freeze/re-baseline workflow; `FINISH-OPEN-PLANS.md` checked — it tracks the finished December pass, no row needed |
| P5 | S1–S4 residue | S1 declined (opt-in never answered), S2 declined (endpoint exists; no UI home agreed), S3 already satisfied (DisplaySettings renders local prefs unconditionally; only Diagnostics gates on bootstrap caps), S4 verified (all four copy rewrites landed) |

### Log

- 2026-12-17 — P0 landed (T1–T7). `scripts/ui-probe.mjs` reports clean: 0 violations, 10 routes × 2 widths. Stretched-link probe fix: credit the nearest positioned ancestor.
- 2026-12-17 — P1 landed (M1–M4). Sheen coalescing + masonry frame coalescer (7 new tests, all green); disc blur removed on the 450-row board (821 → 485 blurred surfaces); motion census clean under reduced motion and Pause.
- 2026-12-17 — P2 resolved by inventory, no code: R1/R5 already exist; R3 declined; R2/R4 deferred with open notes kept.
- 2026-12-17 — P3 stays pending opt-in (§7 Q1).
- 2026-12-17 — P4 landed (V1–V4): visual freeze with 48 platform baselines, axe matrix green (three real naming fixes + two documented exemptions), gzip collapse floors, docs updated.
- 2026-12-17 — P5 closed: S1/S2 declined, S3 already satisfied, S4 verified.
- 2026-12-17 — PR #45 review fixes: the axe decision-row exemption is scoped
  to the two documented shapes and audited decor-only in-page (with an echo to
  the test log); the axe matrix scans a filtered analytics route; the analytics
  filter chips take the badge + sr-span name shape; the visual freeze masks the
  server-computed quote ages (runs card span, slate context bit) and both
  baseline sets were regenerated — the age text advances with the server's
  clock and drifted across CI; WCAG spelled correctly; this status line
  updated (Q1 is the sole open question).

## 7. Open questions for Ben

1. **Command palette (P3):** in or out? The old plan scoped runs+teams+
   slips; `/` and j/k already cover the daily paths. Out is a fine answer —
   it just closes the row.
2. **Touch-target philosophy for wrapped inputs (T4):** if the label row is
   already ≥44px, is measuring the input box ever worth fixing, or do we
   record the exemption and move on? (Recommendation: record and move on.)
   Settled 2026-12-17: the label rows measure ≥44px; exemption recorded.
3. **Crest initials (T6):** bump to 12px or document 10px as a decorative
   exception? (Recommendation: document — the mark is `aria-hidden` and the
   disc is small; bumping risks two-line initials overflowing.)
   Settled 2026-12-17: documented as the exception; bump stays a one-line
   option if Ben ever wants it.
4. **Baseline widths (V1):** 1440 + 390 to match the manual standard, or
   add 768 for the tablet rail breakpoint? (Recommendation: start with the
   two the standard already uses.)
   Settled 2026-12-17: 1440 + 390.
5. **TUI:** confirmed out of scope for this pass?
   Settled 2026-12-17: out of scope; no TUI file changed.

## 8. Risks

- **E2E brittleness.** Role/text queries encode real guarantees (the upgrade
  plan's risk list still holds: `Take 0.91`, `2 shown`, sticky-rail styles,
  `--rail-h` arithmetic, dialog scroll-lock, page titles). Update them
  deliberately, per phase, never to make a failure disappear.
- **Glass/sticky trap.** `[data-pane]` sets `position: relative`; any new
  primitive that touches it must re-check the sticky rail and column head.
  `--rail-h` stays unset ≥800px.
- **Bundle cap.** P2 is a diet; P3 (if opted in) is the only growth. Check
  headroom before either lands.
- **Baseline churn.** V1 baselines captured before P0/P1 land will be stale
  immediately. Capture them **after** P0–P2, not before.
- **Live-vs-main drift.** The walk was the fake-engine fixture on `main`
  at `c680b64`. The other agent's `bughunt` branch may change shared
  components; re-walk after rebasing onto whatever `main` is at PR time.
- **Vision gap.** This plan's visual bar rests on human confirmation of the
  stills. Do not mark a visual row Done on probe output alone.

## 9. Docs touchpoints (when the plan is approved)

- `web/AGENTS.md` §Polish plan: point the active list at this file; keep
  `ui-polish-plan.md` as the finished light-pass record (it already says so
  in its own header — no edit needed there).
- `docs/plans/FINISH-OPEN-PLANS.md`: add a row for this plan if that file
  tracks active plans (check before editing).
- This plan: docs-only, so no changelog entry for its creation. Every visual
  change it lands gets one.

## Appendix A — Probe summary (2026-12-17/18, fixture walk)

Ten routes × {1440×900, 390×844}: `overflowX`, clipped text, sub-44 targets,
sub-12px type, approximate contrast, backdrop-blur count, animation count,
missing alts, h1 count. Headline numbers: overflow 0 everywhere; low
contrast 0 everywhere; alts complete; h1 = 1 everywhere; sub-44 targets
only on new-run (24, mostly wrapped inputs — see T4), analytics (6 sport
links), settings (2 id links); sub-12px only `.initials` (10px) and `.ci`
(10.8px); backdrop-blur 4–42 per page depending on route (fixture-sized —
the real-board number is M3's job). Hover probes: rim + lift + shadow-lift
present on rail link, tab, row, input, mint link; all parked under reduced
motion. Full JSON was printed to the walk log; re-run with Appendix B to
regenerate.

## Appendix B — Re-running the walk

Demo server (the other checkout may hold the default ports):

```bash
PARLAY_E2E_PORT=5199 PARLAY_E2E_API_PORT=8899 npm run demo
```

Still shots: a Playwright script (CommonJS, `require('playwright')` with
`NODE_PATH` pointed at the repo's `node_modules`) that visits the routes
above, clicks `role=tab` NCAA/Props/Tickets/Soccer, opens the dialog via the
`Coastal Ravens` row button, and shoots at both viewports. The hover stills
move the pointer onto the control first (`locator.hover()`, wait ~450ms).

Probes (the parts worth keeping verbatim):

- overflow: `document.documentElement.scrollWidth - innerWidth`
- clipped text: leaf elements with `scrollWidth > clientWidth + 2` and an
  overflow-hidden/clip ancestor or own — **exclude `.sr` spans and the h1
  title rule** (both are documented false positives, §2.1)
- targets: visible `a/button/input/select/textarea/[role=tab|link|button|
  switch|checkbox]/summary` with rect < 44px — **exclude the skip link** and
  measure the wrapping label when one exists
- contrast: composite every translucent `background-color` up the ancestor
  chain over `--bg`, WCAG ratio vs text color, 3:1 large / 4.5:1 normal
- motion: `document.getAnimations().length` at rest and under
  `reducedMotion: 'reduce'`
- hover: after `locator.hover()`, read `getComputedStyle(el, '::before')`
  (`content` + `opacity`) and the element transform — `content: none` means
  no rim pseudo exists on that control at all

When P0 lands (T7), both scripts get committed under `scripts/` (or
`scripts/ci/`) so the bar survives this session's scratchpad.
