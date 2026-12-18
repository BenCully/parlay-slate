# UI audit — Review tab (REVIEW-01…05)

Scope: `/review` hub + ResultsSwitch, Runs sub-view, Playbook sub-view, `/review/runs/:runId`, `OutcomeDialog`.
Branch `ui-refinement-plan`. Source read in full: `web/src/features/review/{ReviewPage,RunReviewPage,LessonCard,WhatIfExplorer,OutcomeDialog,PostmortemPanel,ReviewRunFilters,ResultPill,tag-labels}.tsx/ts`, `review.module.css`, `web/src/features/results/{ResultsSwitch,search-params}.*`, plus `web/src/app/api.ts:176-280`, `server/review-routes.ts` (error copy only), `review/postmortem/providers.ts` (template strings only), `web/src/components/{DetailDialog,StateView,TabBar}.tsx`.

Ground rules honoured: no paid Jev/Tail-Jev run was started and neither postmortem button was pressed — `PROVIDER_NOT_CONFIGURED` copy below is quoted from `server/review-routes.ts:403-407`. Only the free local **template** critique was generated (same flow as `web/e2e/review.spec.ts:32`) against the fake server's throwaway DB. No gate, risk level, or threshold is proposed anywhere below; every gates fix is formatting/labelling of the values each run already recorded. No code was changed.

## Evidence

Pre-existing shots: `docs/ui-audit/shots/review/{1440,834,390}.png`, `shots/review-playbook/{1440,834,390}.png`, `shots/review-run/{1440,834,390}.png`.

New shots captured this pass (Playwright against `http://127.0.0.1:5173`, fake engine `scripts/e2e-server.ts`; seed = 2 runs, structured run `run_e2e0…` with 5 legs / 1 pending 2-leg parlay / 1 diagnostic tag):

| Shot | State |
|---|---|
| `shots/review-run/1440-outcome-dialog.png`, `390-outcome-dialog.png` | `OutcomeDialog` open on a pending leg |
| `shots/review-run/1440-parlays.png`, `390-parlays.png` | Parlays tab, pending parlay |
| `shots/review-run/1440-postmortem-generated.png` | after free template critique (rating/notes visible) |
| `shots/review-run/1440-match-click-result.png` | immediately after clicking “Match to ESPN event” |
| `shots/review-run/1440-notes.png`, `390-notes.png` | notes area at page bottom |
| `shots/review-playbook/1440-lesson.png`, `390-lesson.png` | populated `LessonCard` (created via “Track as lesson” on the fake DB during capture) |
| `shots/review-playbook/1440-whatif-result.png` | WhatIf run finished, simulation banner + table |
| `shots/review/1440-filtered-empty.png` | Tag filter (`Clean run`) matches nothing |
| `shots/review/1440-error503.png` | 503 simulated by browser route mock (server untouched) |

Axe (Playwright `@axe-core/playwright`, this pass): hub — no violations; Playbook (populated) — none; run page 1440 — `empty-table-header` (minor, 1 node); dialog open — none. Accessibility problems below are therefore mostly layout/focus/target issues axe does not catch, plus that one minor.

Not reachable in the fake seed (audited by code + unit fixtures, stated per finding): busting-leg highlight on a settled parlay (seed parlay is pending, `bustingLegId: null`), a non-empty ESPN-candidates list, `LessonCard` in `validated/applied` states, 429 from the real server, >50-run Load-more paging (seed has 2 runs, `nextCursor: null`).

---

## Surface: `/review` hub + ResultsSwitch — inventory REVIEW-01

**Purpose:** switch between Analytics/Review, explain grading, choose Runs vs Playbook.
**Primary action:** open a past run’s review (or switch sub-view).

**Current hierarchy:** ResultsSwitch bar → `Review` H1 → two muted help paragraphs (one is the Shadow gloss, shown on both sub-views) → Runs/Playbook segment → section H2. Three layers of navigation chrome precede any content, and the H2 repeats the selected tab’s name.

**Should-be hierarchy:** ResultsSwitch → H1 + one-line purpose → segment control → content. Shadow gloss belongs next to the first Shadow number (hub row / run KPI), not as permanent page furniture on Playbook.

| Dim | Score | Why |
|---|---|---|
| Clarity | 3 | The “ESPN only; never calls a book or a model” line is clear, but the Shadow gloss and later `Pre-risk`/`Picks` terms are not. |
| Hierarchy | 3 | Switch, H1, gloss, segment, and H2 stack four competing headers before the first run row. |
| Density | 4 | Compact at 1440/834/390 with no horizontal overflow in any shot. |
| Consistency | 4 | Reuses shared `ResultsSwitch`/`TabBar`/`StateView` patterns (good), with query-param sharing from/to/model/sport. |
| Responsiveness | 4 | Segment and switch stay usable at 390; only the filter stack below grows tall. |
| Accessibility | 4 | Native links/buttons with visible active state; axe clean on the hub. |
| Speed | 4 | Skeleton list variant while loading; lessons query is correctly deferred until Playbook is selected (`ReviewPage.tsx:70`). |

## Surface: Runs sub-view — inventory REVIEW-02

**Purpose:** find a past run by grade/date/model/sport/tag, refresh grading, page through results.
**Primary action:** “Open review” on a run row (secondary: Fetch all pending / Rescan).

**Current hierarchy:** filter bar (6 fields) → Rescan (left) / Fetch all pending (right, `space-between`) → status line → rows. Each row is an unlabelled flex-wrap span soup: date · model · grade word + pill · Risk · Picks W-L · Shadow W-L · pending · units · parlays · link, wrapping at arbitrary points (≈834 shot breaks mid-row).

**Should-be hierarchy:** filters → one grouped actions row with labelled buttons → rows led by date/model as the link, with grade, record, units, pending/unmatched, top tag, and risk as labelled stat blocks. “Showing N runs” beside Load more.

| Dim | Score | Why |
|---|---|---|
| Clarity | 2 | Rows mix grade words, result pills, `Pre-risk`, `u`, and lowercase `parlays` with no labels, so the record has to be decoded term by term. |
| Hierarchy | 3 | Filters correctly come first, but Rescan and Fetch are flung to opposite ends of the row by `space-between` (`review.module.css:42`). |
| Density | 3 | 1440 rows are one tidy line, yet 834 wraps records mid-list and 390 stacks five filter rows before content. |
| Consistency | 3 | Grade filter wording contradicts its behaviour (REVIEW-07) and the empty/filtered states share one wrong message (REVIEW-04). |
| Responsiveness | 3 | No overflow at any width, but row meaning depends on wrap luck below ~1100px (shots `review/834.png`, `review/390.png`). |
| Accessibility | 3 | Repeated identical “Open review” link text per row is ambiguous in a links list, and the 503/429 body copy is wrong for two of three error kinds (REVIEW-09/10). |
| Speed | 4 | Cursor paging at 50/page with a disabled-while-fetching Load more (`ReviewPage.tsx:171`) is the right shape. |

## Surface: Playbook sub-view — inventory REVIEW-03

**Purpose:** track lessons from tags/critiques through open → validated → applied, test rules by what-if, export the playbook.
**Primary action:** save/validate a lesson’s status (secondary: Run what-if, Export playbook).

**Current hierarchy:** lesson cards → WhatIfExplorer panel → Export playbook button stranded below the simulator. With the fake seed the sub-view is empty-state + what-if form (`review-playbook/*.png` pre-existing shots).

**Should-be hierarchy:** header row (Playbook title + Export action + status) → lesson cards grouped by status → WhatIfExplorer as a clearly separate simulator section.

| Dim | Score | Why |
|---|---|---|
| Clarity | 2 | Raw ids/enums (`other · open`, `overconfident_favorite`, `Origin: human`, “12 decided”) require insider vocabulary at every step. |
| Hierarchy | 2 | Export — the sub-view’s deliverable — sits below an unrelated simulator, and validation reasoning renders under a permanently disabled button. |
| Density | 2 | At ≥1024px cards are forced into 4 columns, so one lesson occupies a quarter-width tower (REVIEW-14). |
| Consistency | 3 | Status lifecycle exists and matches the server enum, but per-card busy state is global and disabled controls are inconsistent. |
| Responsiveness | 3 | 390 single-column cards are readable; the what-if field row truncates Implied inputs at 390 (`review-playbook/390.png`). |
| Accessibility | 3 | Every field has a label and axe is clean, but dead “Mark validated” buttons and a non-live export note mislead assistive-tech users. |
| Speed | 4 | Lessons load lazily only on the Playbook tab, and what-if is a single local query. |

## Surface: `/review/runs/:runId` — inventory REVIEW-04

**Purpose:** grade one run leg-by-leg and parlay-by-parlay, see recorded gates, diagnose via tags/postmortem, keep notes.
**Primary action:** Fetch outcomes, then Set result / Match on pending legs (secondary: notes, critique, track lesson).

**Current hierarchy:** back link → H1 (day · raw model) → gates line → Fetch outcomes (primary) vs Open slate (plain link, far right) → always-present empty status line → flat KPI paragraph lines → Shadow gloss → Legs/Parlays segment → leg table → postmortem column → ESPN-match picker (below the fold) → notes (bottom, full width).

**Should-be hierarchy:** back link → H1 + grade state → labelled stat blocks (taken W-L, shadow W-L, units, parlays, pending/unmatched) → gates line with gloss → Fetch outcomes / Open slate grouped → legs table with Action visible → postmortem → notes beside postmortem.

| Dim | Score | Why |
|---|---|---|
| Clarity | 2 | No Action column means a Lean prop is indistinguishable from a Take, and `Pre-risk`, `Fair vs Implied`, `W/L/P/V` are never explained on-page. |
| Hierarchy | 2 | KPI facts are four flat sentences, the grade state is missing, and notes are stranded after a long table plus a second column. |
| Density | 2 | Desktop squeezes 9 columns into letters (REVIEW-02) while mobile cards repeat eight label/value rows per leg. |
| Consistency | 3 | Recorded-gates line, busting badge text (not colour-only), and ResultPill text+mark are done well and match hub conventions. |
| Responsiveness | 2 | The 834/390 stacked rows work, but 1440 — the primary desktop width — is the broken one. |
| Accessibility | 3 | Table headers, scopes, and label associations are sound (axe: only the empty Actions header), but status lives in the wrong place and one checkbox target is 18px. |
| Speed | 3 | Fetch is rate-limited server-side with clear busy state, yet the legs table renders up to 500 rows unpaged (DTO cap) with no count. |

## Surface: OutcomeDialog — inventory REVIEW-05

**Purpose:** manually override one leg’s result, with a mandatory note.
**Primary action:** choose result → write note → Save result.

**Current hierarchy:** title (team only) → four radio rows with text far left and circles mid-dialog → automatic-result line (sometimes) → required note → Save result / Reset to automatic. Dialog is mostly empty vertical space at both 1440 and 390.

**Should-be hierarchy:** title naming the exact leg (player/line/market/team/opponent/price) → automatic result if any → radio row (input adjacent to its label, 44px tall) → note with counter → Save result primary, Reset secondary. No preselection when there is no automatic result; focus lands on the first radio.

| Dim | Score | Why |
|---|---|---|
| Clarity | 2 | The dialog can default to “Loss” for a still-pending leg and names only the team, so a prop leg is unidentifiable at decision time. |
| Hierarchy | 3 | Title → choice → note → action order is right, but the Reset button competes with Save at equal visual weight, right-aligned. |
| Density | 2 | Screenshot shows radios floating in a tall empty dialog because the shared `.field` grid splits label text and input into distant cells. |
| Consistency | 3 | Reuses `DetailDialog` (focus trap, Escape, backdrop, return-focus) consistently with the slate inspector. |
| Responsiveness | 2 | At 390 the dialog fills the screen with the same misaligned radios and long empty tail. |
| Accessibility | 3 | `aria-labelledby` points at the rendered title (unit-tested), arrow-key radios work, but initial focus is the Close button and the preselection biases keyboard flow. |
| Speed | 4 | Opens instantly and saves optimistically — though that optimism is exactly what hides failures (REVIEW-05). |

---

## Findings

Severity: **P1** = task-breaking or misleading at decision time · **P2** = major usability/clarity defect · **P3** = polish/consistency.

### REVIEW-01 — P1 · “Match to ESPN event” opens the wrong dialog and shows no picker

- **Evidence:** `shots/review-run/1440-match-click-result.png` (OutcomeDialog open immediately after the click; probe log: `dialog visible: true | ESPN select visible: false`); `RunReviewPage.tsx:246` (match handler calls `setActive(leg)`), `:301-310` (`open={active != null}`), `:285-293` (picker section below the fold, gated on `events.length`); candidates API returned `{"events":[]}` for the pending leg.
- **Wrong:** one state variable (`active`) drives both the outcome dialog and the match flow, so resolving candidates pops the Set-result dialog; with zero candidates the user gets no “no match found” feedback at all, and with candidates the picker appears far below the clicked row, sharing the leg state.
- **Exact fix:** separate state — `dialogLeg` for OutcomeDialog, `matchLegId`/`matchEvents` for matching; the match handler must never set `dialogLeg`. If `events` is empty, show inline status “No cached ESPN event matches this leg yet — fetch outcomes first, or set the result manually.” Render the picker anchored to the leg (inside the row’s expanded area or a small dialog), and reset `pickedEvent` whenever `matchLegId` changes.
- **Files:** `web/src/features/review/RunReviewPage.tsx`.

### REVIEW-02 — P1 · Leg table is unreadable at 1440px (single-letter columns)

- **Evidence:** `shots/review-run/1440.png` and `1440-notes.png` (“Li/n/e”, “Mar/ket”, “Pen/…/din/g”, names broken per syllable); `review.module.css:47-49` (`.tableWrap{overflow-x:auto}` defeated by `.table{width:100%}` + `td{overflow-wrap:anywhere}`), `:83-86` (two-column layout from 1024px puts the table in `1fr` beside a 320–360px postmortem column).
- **Wrong:** the stacked layout only engages below 1024px, so the primary desktop width gets the worst of both: a 9-column table squeezed into ~60% width with actions floating at the right edge.
- **Exact fix:** in `review.module.css`, raise the stacked breakpoint to `max-width:1279px`; give the desktop table `min-width:760px` inside the scrolling wrap and change `td` wrapping to `overflow-wrap:normal` (keep `anywhere` only on the Pick cell via a class, `min-width:170px`). Alternatively stack postmortem below the table until ≥1600px. Verify at 1440/1280/1024.
- **Files:** `web/src/features/review/review.module.css`, `web/src/features/review/RunReviewPage.tsx` (Pick cell class).

### REVIEW-03 — P1 · OutcomeDialog preselects “Loss”, identifies only the team, and misaligns its radios

- **Evidence:** `shots/review-run/1440-outcome-dialog.png` + `390-outcome-dialog.png` (Loss preselected for a pending leg; radio circles centred far from their labels); `OutcomeDialog.tsx:32-34` (`initial = graded?.value ?? 'loss'`), `:62-65` (title `Set result for {team}`, `label.field` radios), `RunReviewPage.tsx:304` (passes `active.team` only), `review.module.css:5` (`.field{display:grid}` splits input/text).
- **Wrong:** a pending leg silently defaults to Loss — the most consequential choice pre-made; the title omits player/line/market/opponent, so prop legs (“Set result for Arsenal” for Declan Rice Over 2.5) can’t be told apart; radios render as distant label/circle pairs in a tall empty dialog.
- **Exact fix:** when `autoResult` is not one of Win/Loss/Push/Void, preselect nothing and disable Save result until a radio is chosen (keep the note-required validation). Pass a leg summary into the dialog and render a subline: “Declan Rice — Over 2.5 · prop · Arsenal vs Brentford · -115”. Give radios their own class (`display:flex; align-items:center; gap:10px; min-height:44px`) instead of `.field`. Keep “Reset to automatic” only when an automatic result exists.
- **Files:** `web/src/features/review/OutcomeDialog.tsx`, `web/src/features/review/RunReviewPage.tsx`, `web/src/features/review/review.module.css`.

### REVIEW-04 — P1 · Filtered-to-zero runs claim “No runs imported yet”

- **Evidence:** `shots/review/1440-filtered-empty.png` (Tag = “Clean run”, zero rows, headline “No runs imported yet.”, body instructs `npm run review -- import`); `ReviewPage.tsx:155` (same EmptyState whenever `runs.data && !rows.length`, regardless of active filters).
- **Wrong:** the empty state lies whenever filters exclude everything, and offers Rescan — which cannot help — instead of clearing the filters.
- **Exact fix:** detect any active filter param (`grade|tag|from|to|model|sport` in the URL). If active and rows are empty render EmptyState “No runs match these filters.” with a primary “Clear filters” button that removes those params (preserving `view`). Keep the current import empty state only when no filters are active.
- **Files:** `web/src/features/review/ReviewPage.tsx`, `web/src/features/review/ReviewRunFilters.tsx` (export a `clearFilters` helper).

### REVIEW-05 — P1 · Failed result saves are silent: dialog closes and the leg rolls back with no message

- **Evidence:** `RunReviewPage.tsx:92-99` (`onError` only rolls back the optimistic cache; `onSettled` always `setActive(null)` — no `setLive` on error anywhere in the save mutation); `OutcomeDialog.tsx:83` (only error surface is the note-required text).
- **Wrong:** on a network/validation failure the dialog closes as if successful, the row reverts after refetch, and nothing tells the user the override was lost.
- **Exact fix:** close the dialog only in `onSuccess`; in `onError` keep it open, roll back, and show an in-dialog error (`role="alert"`) “Result not saved — <reason>. Try again.” plus `setLive('Result not saved.')` for the page. Add an `error` prop to OutcomeDialog.
- **Files:** `web/src/features/review/RunReviewPage.tsx`, `web/src/features/review/OutcomeDialog.tsx`.

### REVIEW-06 — P1 · Leg table has no Action column — Leans look identical to Takes

- **Evidence:** `shots/review-run/1440.png` (Declan Rice, a Lean prop, styled identically to Take rows); `RunReviewPage.tsx:171` (default filter is `take || lean`), `:211-219` (columns: Pick/Line/Market/Price/Fair vs Implied/Result/Actual/Tags), `:200` vs `:206` (gloss counts leans as Shadow, toggle says “passes and dropped”).
- **Wrong:** the one distinction Review exists to judge — was this bet actually taken? — is invisible in the main table; the Shadow gloss and the toggle label also disagree about leans.
- **Exact fix:** add an Action badge in the Pick cell subline (`Take` / `Lean` / `Pass` / `Dropped`, using existing `Badge` tones with text, not colour alone). Align copy: toggle “Show passes and dropped legs” stays (REVIEW-22/jargon #28); the gloss (jargon #1) defines Shadow as a scoring set, not visibility — leans are shown by default because they were considered, passes/dropped are the hidden set.
- **Files:** `web/src/features/review/RunReviewPage.tsx`.

### REVIEW-07 — P2 · Grade filter’s default “Needs attention” actually means “all grades”

- **Evidence:** `shots/review/1440.png` (Partial and Not-gradeable rows under “Needs attention”); `ReviewRunFilters.tsx:17` (`<option value="all">Needs attention</option>`), `ReviewPage.tsx:19-22` (grade=all deleted before the API call), `server/review-routes.ts:173-183` (no grade ⇒ unfiltered).
- **Wrong:** the default view claims to be filtered to runs needing attention while showing everything, including fully graded runs.
- **Exact fix:** relabel the option `All grades` (word-for-word in the jargon pass). If a true “needs attention” composite is wanted later it needs a server filter — do not fake it in the label.
- **Files:** `web/src/features/review/ReviewRunFilters.tsx`.

### REVIEW-08 — P2 · Hub-row pill mislabels aggregates (“= Push” for 1–1, “Pending” for not-gradeable)

- **Evidence:** `shots/review/1440.png` (“Partial = Push”, “Not gradeable (legacy) … Pending”); `ResultPill.tsx:6-11` (`recordTone`: equal W/L ⇒ `push`, 0–0 ⇒ `pending`), used at `ReviewPage.tsx:160` for run aggregates.
- **Wrong:** Push/Pending are leg results; rendering them for a whole run (especially “Pending” on a legacy not-gradeable run) invents states the grade column already contradicts.
- **Exact fix:** drop `ResultPill` from hub rows (the W–L numbers already carry the record), or map aggregates to neutral text badges: winning record → “Ahead”, losing → “Behind”, even → “Even”, none graded → “Not graded yet”. Keep `ResultPill` for individual legs/parlays only.
- **Files:** `web/src/features/review/ReviewPage.tsx`, `web/src/features/review/ResultPill.tsx`.

### REVIEW-09 — P2 · Hub rows ignore sports/tags/unmatched the API already returns; only a text link is clickable

- **Evidence:** `ReviewPage.tsx:158-168` (renders 8 spans + link); API list DTO carries `sports`, `topTags`, `tagCount`, `criticalTags`, `unmatched` (`shared/review-contracts.ts:122-129`, confirmed in the live payload) — none rendered; `shots/review/1440.png` (link isolated at the far right of each row).
- **Wrong:** filtering by Tag returns rows that never show which tag matched; runs needing manual matches look identical to clean ones; the row affordance is a small underlined link in a field of text.
- **Exact fix:** in each row add: sport names (joined), top tag as a `Badge` via `tagLabel()`, and “{n} need a match” when `unmatched > 0`. Make the date/model span the link (`/review/runs/:id`) with `aria-label="Open review: {day} {model}, {grade}"`, keeping a visible “Open review” affordance. Repeated identical link text must go.
- **Files:** `web/src/features/review/ReviewPage.tsx`, `web/src/features/review/tag-labels.ts` (already exported).

### REVIEW-10 — P2 · Error body copy is wrong for 429/network errors; lessons error has no body and a quiet heading

- **Evidence:** `shots/review/1440-error503.png`; `ReviewPage.tsx:52-57` (title mapped per status: 503/429/network) vs `:154` (body hard-coded “Start the server once to create the database, or try again.” for all three) and `:178` (lessons error: `heading="p"`, no body); server 429 copy at `server/review-routes.ts:290,310`.
- **Wrong:** a rate-limited user is told to start the server; a network failure likewise. The Playbook error is demoted to a `<p>` with no explanation.
- **Exact fix:** per-status bodies — 503: “Review storage is off or unavailable on this server.” · 429: “Wait a minute, then try again — outcome fetching is limited to one try per run a minute.” · network: “Couldn’t reach the local server. Check it’s running, then try again.” Give the lessons error the same treatment (h2 title + body + Try again).
- **Files:** `web/src/features/review/ReviewPage.tsx`.

### REVIEW-11 — P2 · Jev/Tail-Jev buttons look enabled and token-spending, but can never succeed in this build

- **Evidence:** `shots/review-run/1440-parlays.png` (“Jev · Uses tokens”, “Tail-Jev · Uses tokens” rendered as normal ghost buttons); `PostmortemPanel.tsx:52-53`; `server/review-routes.ts:403-407` (any non-template provider → 400 `PROVIDER_NOT_CONFIGURED`, messages: “Jev critique is not configured. TYPESAFE_API_KEY does not enable it; jev-recipes has no structured JSON API.” / Tail-Jev equivalent). Buttons were **not** pressed for this audit, per ground rules; the copy above is the verbatim server response the UI would surface via `RunReviewPage.tsx:107-109`.
- **Wrong:** “Uses tokens” promises a configured, paid-capable provider; the only possible outcome is an implementation-detail error naming env vars and a missing JSON API.
- **Exact fix:** render both buttons disabled with labels “Jev · Not configured” / “Tail-Jev · Not configured” and keep the footer line “Template critique is free.” If/when a provider is ever enabled, map `PROVIDER_NOT_CONFIGURED` in the UI to “Jev critique isn’t set up on this server, so nothing was sent.” — never render `error.message` raw for this code.
- **Files:** `web/src/features/review/PostmortemPanel.tsx`, `web/src/features/review/RunReviewPage.tsx`.

### REVIEW-12 — P2 · Generated critique renders raw enums and calls the template “AI opinion”

- **Evidence:** `shots/review-run/1440-postmortem-generated.png` (“Layer A flagged 1 pattern(s).”, badge “AI opinion — check against the numbers above.”, bare lowercase “mixed”, adjustment title “overconfident_favorite”, severity badge “info”); `PostmortemPanel.tsx:37,41,58-59`; strings originate in `review/postmortem/providers.ts:45,49,129-139`.
- **Wrong:** a deterministic template is labelled AI; tag ids, variance enums, and “Layer A” leak internal vocabulary; the `info` severity badge adds noise with no meaning.
- **Exact fix:** provider-aware badge — template: “Template-generated from the numbers above”; others: “AI-generated — check against the numbers above.” Map adjustment titles through `tagLabel()` when they match a diagnostic id; map variance values (`mixed` → “Mixed”, `mostly-variance` → “Mostly luck”, `mostly-process` → “Mostly process”) with a one-line gloss; hide the severity badge for `info` (or render “Info” only for warning/critical). Change the template summary string to “{n} pattern(s) flagged in this run.” (server string, listed in the jargon pass).
- **Files:** `web/src/features/review/PostmortemPanel.tsx`, `web/src/features/review/tag-labels.ts`, `review/postmortem/providers.ts`.

### REVIEW-13 — P2 · Postmortem feedback is announced at the top of the page; the panel’s own message prop is dead

- **Evidence:** `RunReviewPage.tsx:278` (`message=""` hard-coded), `:193` (the only status line, above the KPI block); `PostmortemPanel.tsx:55` (renders `message` only if non-empty — never happens); `shots/review-run/1440-postmortem-generated.png` (panel bottom-right, feedback land is off-screen top-left — the e2e spec waits on that distant status, `web/e2e/review.spec.ts:33`).
- **Wrong:** generating a critique, tracking a lesson, or saving a rating reports success/failure far from the control the user just pressed.
- **Exact fix:** pass the page’s live message into `PostmortemPanel` (or move the status element into the panel) so critique/track/rating feedback renders directly under the buttons; delete the dead prop path. One status region per panel.
- **Files:** `web/src/features/review/RunReviewPage.tsx`, `web/src/features/review/PostmortemPanel.tsx`.

### REVIEW-14 — P2 · Playbook cards forced into 4 columns — one lesson becomes a quarter-width tower

- **Evidence:** `shots/review-playbook/1440-lesson.png` (single populated card at ¼ width, ¾ of the row empty; run-id link wraps mid-token); `review.module.css:85` (`grid-template-columns: repeat(4, minmax(0,1fr))` at ≥1024px), `LessonCard.tsx:60-70` (raw `runId` as link text).
- **Wrong:** card width is fixed by breakpoint instead of content, so the common 1–3-lesson playbook wastes the row and squeezes text.
- **Exact fix:** `.columns{grid-template-columns:repeat(auto-fit,minmax(min(340px,100%),1fr))}` at ≥1024px. Shorten run links to a human label — the lesson DTO carries only ids, so use “Review run …{last6}” as link text with the full id as `title` (preferred: have the API include slate day/model per run id).
- **Files:** `web/src/features/review/review.module.css`, `web/src/features/review/LessonCard.tsx`.

### REVIEW-15 — P2 · LessonCard lifecycle controls: dead validate button, always-enabled save, global busy state

- **Evidence:** `shots/review-playbook/1440-lesson.png` + `1440-whatif-result.png` (“other · open”, “Evidence: 0”, “Origin: human”, disabled “Mark validated” with the server reason below it); `LessonCard.tsx:48,51,59,83-103` (Mark validated rendered unconditionally, holdout input only for `open`; Save status enabled when nothing changed and when `applied` has no reference), `ReviewPage.tsx:181` (single `patchLesson.isPending` disables every card’s Save), `server/review-routes.ts:793` (validateReason verbatim).
- **Wrong:** for any non-open lesson the validate button can never enable (its date input doesn’t exist) — a permanently dead control; unchanged saves fire pointless PATCHes; saving one lesson freezes all others; raw lowercase category/status/origin and “Evidence: 0” read as debug output.
- **Exact fix:** render the holdout+validate block only when `lesson.status==='open'`; disable Save status when `status===lesson.status && appliedRef===(lesson.appliedRef??'')`, and when status is `applied` with an empty reference (helper text “Add where it was applied first.”); pass per-lesson busy (`patchLesson.variables?.id===lesson.lessonId`); title-case category/status via small maps; render “Evidence: none recorded yet” instead of `0`.
- **Files:** `web/src/features/review/LessonCard.tsx`, `web/src/features/review/ReviewPage.tsx`.

### REVIEW-16 — P2 · WhatIfExplorer: simulation caveat only after running; unexplained units, free-text slices, no deltas

- **Evidence:** `shots/review-playbook/1440.png` (form: Sport/League/Market free text, “Implied min/max”, “Hold minimum”, defaults 0.8/0.05/24 with no units) and `1440-whatif-result.png` (banner appears only post-run); `WhatIfExplorer.tsx:44-47,96-145,155,156-169,27-35` (scoreRows include unexplained `Brier`; table has Before/After but no change column).
- **Wrong:** before pressing Run there is no signal that this is simulation-only and cannot touch recorded gates (the minimum-confidence field reads like gate editing); a typo’d sport/market silently simulates “nothing excluded”; users must subtract Before/After mentally.
- **Exact fix (copy/affordance only — no values change):** put the existing banner sentence under the heading *before* running: “Simulation only — past legs are re-scored; recorded gates never change.” Add placeholders “e.g. Football”, “e.g. NFL”, “e.g. moneyline” and helper suffixes “(0–1, e.g. 0.60)” for implied fields, “Minimum book hold (vig), e.g. 0.05”, “Max quote age (hours)”. Add a Δ column to the results table and label the row “Brier score (lower is better)”.
- **Files:** `web/src/features/review/WhatIfExplorer.tsx`.

### REVIEW-17 — P2 · Parlay story misleads while pending: combined price unlabelled, pending legs omitted from the count

- **Evidence:** `shots/review-run/1440-parlays.png` + `390-parlays.png` (“+500 · +0.0u”, “Legs 0W · 0L · 0P · 0V” for a 2-leg pending parlay; both legs “Pending”, count absent); `RunReviewPage.tsx:258-267` (`settledAmerican ?? combinedAmerican` rendered identically, `legsPending` never shown); DTO carries `legsPending`, `sport`, `league`, `legCount` (`shared/review-contracts.ts` ParlayDto).
- **Wrong:** a pending ticket presents its combined price as a result and a W/L/P/V line that sums to zero of two legs; every card is titled identically “Parlay”.
- **Exact fix:** title cards “{legCount}-leg parlay · {sport} · {league}”; when pending show “Combined price {price} · not settled yet” and append “· {legsPending} pending” to the legs line (spell out on the card: “0 won · 0 lost · 0 pushed · 0 void · 2 pending”, abbreviate only with a legend). Keep “Near miss” and busting-leg text as-is (they only appear post-settlement).
- **Files:** `web/src/features/review/RunReviewPage.tsx`.

### REVIEW-18 — P2 · Notes are stranded at the page bottom with a silent blur-save and a disabled unexplained button

- **Evidence:** `shots/review-run/1440-notes.png` (full-width one-line textarea below both columns, grey disabled “Save note”); `RunReviewPage.tsx:294-300` (notes outside `.layout`, single-row-ish `.note`), `:176-182` (blur fires the same save as the button; guard comment acknowledges the collision), `:300` vs `:193` (two different status spots).
- **Wrong:** the only free-text record on the page is discovered after the entire table + postmortem column; users who tab away save silently, users who look for a Save affordance find it disabled with no reason.
- **Exact fix:** move notes into the right column under `PostmortemPanel` (or directly under the KPI block), `rows={4}`, helper text under the label: “Saves when you leave the box, or press Save note.” Keep explicit Save as the primary button; show the single “Saved / Not saved” status adjacent to the field. Never rely on blur alone without that helper.
- **Files:** `web/src/features/review/RunReviewPage.tsx`, `web/src/features/review/review.module.css`.

### REVIEW-19 — P3 · ResultsSwitch drops the Playbook view (and grade/tag) on the Analytics round-trip

- **Evidence:** `ResultsSwitch.tsx:10-15` (target URLs carry only `sharedSearch` = from/to/model/sport, `search-params.ts:1`); `ReviewPage.tsx:62` (view read from `?view=playbook`, never written back by the switch).
- **Wrong:** Playbook → Analytics → Review lands back on Runs, losing context; grade/tag filters likewise vanish without notice.
- **Exact fix:** when the current path is `/review`, append the current `view` to the Review target (merge into the shared query string); document in the component comment that grade/tag are intentionally Review-only. No change to Analytics targets.
- **Files:** `web/src/features/results/ResultsSwitch.tsx`, `web/src/features/results/search-params.ts`.

### REVIEW-20 — P3 · Accessibility semantics bundle: empty table header, tabs without tabpanels, dialog initial focus, 18px checkbox

- **Evidence:** axe `empty-table-header` (minor) on the run page — `RunReviewPage.tsx:219` (`<th scope="col"></th>`); `TabBar.tsx:91,111-112` (`role="tablist/tab"` with no `aria-controls`/tabpanel, used at `ReviewPage.tsx:133`, `RunReviewPage.tsx:203`); probe: dialog initial `activeElement` = Close button (`DetailDialog.tsx:50`); `review.module.css:15-23` (checkbox forced to 18px) with the label at `RunReviewPage.tsx:206`.
- **Wrong:** screen-reader users meet an unnamed column, tab semantics that promise panels that don’t exist, a dialog whose first focus is Close instead of the choice/note, and a sub-44px touch target that `.tap` (only ≥44px under 800px, module.css:119) doesn’t cover.
- **Exact fix:** add `<span className="sr-only">Actions</span>` in the empty th; wire `aria-controls` + `id`/`role="tabpanel"`/`aria-labelledby` for both TabBar usages (or switch to toggle buttons if panels aren’t wanted); add an `initialFocus` option to DetailDialog and use the first radio in OutcomeDialog; give the shadow-toggle label `min-height:44px` and keep the input at ≥20px with the label as the target.
- **Files:** `web/src/features/review/RunReviewPage.tsx`, `web/src/features/review/ReviewPage.tsx`, `web/src/components/TabBar.tsx`, `web/src/components/DetailDialog.tsx`, `web/src/features/review/review.module.css`, `web/src/features/review/OutcomeDialog.tsx`.

### REVIEW-21 — P3 · Feedback gaps: Rescan discards its count, busy buttons keep idle labels, export note is not a live region

- **Evidence:** `ReviewPage.tsx:76-77` (`onSuccess` ignores the `{imported}` result from `api.ts:204`, sets “Rescan finished.”), `:149-150` (Rescan/Fetch pending keep their labels with no busy text; contrast `aria-busy` on Fetch outcomes `RunReviewPage.tsx:190`), `:187` (export note is a plain `<p>` — no `role="status"`).
- **Wrong:** users can’t tell whether a rescan found 0 or 40 runs, whether Fetch is running, or (via AT) whether the playbook downloaded.
- **Exact fix:** “Rescan finished — imported {n} run(s).”; busy labels “Rescanning…” / “Fetching pending…”; add `role="status"` to the export note. (Mutation failure text already exists via `reviewError`.)
- **Files:** `web/src/features/review/ReviewPage.tsx`.

### REVIEW-22 — P3 · Gates line mixes % and decimals, leaves “Pre-risk” unexplained, shows raw model id

- **Evidence:** `shots/review-run/1440.png` (“Favorite ≥ 60% · Rerank ≥ 0.60, top 8 · Verify ≥ 0.80 · Pre-risk”, H1 “2026-11-22 · jev”); `RunReviewPage.tsx:27-35,187-188`.
- **Wrong:** the same run’s thresholds appear in two number systems on one line; the caveat that matters most on a legacy run is a single unexplained word; model naming is inconsistent with the rest of the UI (“Jev”).
- **Exact fix (formatting of recorded values only — no gate value changes):** render “Recorded gates: Favorite ≥ 60% · Rerank ≥ 60% (top 8) · Verify ≥ 80% · Risk level not recorded — older run, old defaults apply” (convert stored decimals to % for display; when `risk` exists show “Risk {level}” as today). Display model names as “Jev”/“Tail-Jev” via a small map in the H1 and hub rows.
- **Files:** `web/src/features/review/RunReviewPage.tsx`, `web/src/features/review/ReviewPage.tsx`.

### REVIEW-23 — P3 · Run header/KPI hierarchy: grade state missing, unmatched legs invisible, Shadow gloss detached

- **Evidence:** `shots/review-run/390.png` (KPI wraps across four lines; no grade state anywhere on the page); `RunReviewPage.tsx:194-200` (four flat `<p>` stats, gloss as a separate paragraph below); run DTO has no `unmatched` (list DTO does, `shared/review-contracts.ts:122`), but it is derivable client-side: legs with `result==='pending' && !espnEventId` (3 in the seed, none surfaced beyond per-row Match buttons).
- **Wrong:** the page’s first screen doesn’t say whether the run is graded/partial, and hides the “needs a manual match” count that Fetch outcomes reports only after the fact.
- **Exact fix:** KPI as labelled stat blocks — Grade state, Taken W–L, Shadow W–L (gloss inline beneath this one stat), Units, Parlays W–L, Pending (+ “{n} need a match” derived as above when >0). Keep values byte-identical; presentation only.
- **Files:** `web/src/features/review/RunReviewPage.tsx`.

### REVIEW-24 — P3 · Playbook hierarchy: Export buried below the simulator; Load-more affordance has no progress count

- **Evidence:** `ReviewPage.tsx:185-187` (WhatIfExplorer, then Export), `shots/review-playbook/1440.png`; `ReviewPage.tsx:171` (Load more with no “Showing N”), `api.ts:178` (page size 50), seed `nextCursor: null` (button correctly absent with 2 runs).
- **Wrong:** the downloadable deliverable is the last element on the page, after an unrelated form; long run lists give no sense of position.
- **Exact fix:** move Export playbook into the Playbook header row (right-aligned beside the H2, with its `role="status"` note); add “Showing {rows.length} run(s)” beside Load more on the Runs view.
- **Files:** `web/src/features/review/ReviewPage.tsx`.

### Verified good (no finding)

- `ResultPill` prints mark + word, never colour alone (`ResultPill.tsx:13-20`); busting legs get text badge + row class, not colour alone (`RunReviewPage.tsx:226-231`).
- OutcomeDialog: note-required validation with `aria-invalid`/`aria-describedby`, 400 counter, arrow-key radios, focus return (`OutcomeDialog.tsx:50-92`), `aria-labelledby` unit-tested (`review-ui.test.tsx:96-108`).
- Gate suggestions in critiques are locked in UI copy (“never applied from here”, `PostmortemPanel.tsx:65-66`) — intent correct, wording fix only in jargon pass.
- WhatIf results carry the simulation-only banner and a holdout split (`WhatIfExplorer.tsx:155,172-180`); the defect is only that the caveat is missing *before* running.
- Filters are URL-backed and shareable across Analytics/Review (`ReviewRunFilters.tsx`, `search-params.ts`); lessons fetch is lazy per-tab.
- 503/429 titles are correctly distinguished (`ReviewPage.tsx:52-57`) — only the shared body is wrong (REVIEW-10).

---

## Jargon copy pass — word-for-word replacements

UI/UX copy only. “Gate lens” does **not** occur anywhere in the Review sources (searched `web/src/features/review/**` — it is Analytics copy, ANLY-01), so no replacement is needed here.

| # | Where | Current (exact) | Replacement (exact) |
|---|---|---|---|
| 1 | `ReviewPage.tsx:132`, `RunReviewPage.tsx:200` | `Shadow = gradeable legs that were not takes (leans, passes, dropped), graded as if bet.` | `Shadow: leans, passes and dropped legs, graded as if bet — kept separate from taken bets.` |
| 2 | `ReviewRunFilters.tsx:17` | `Needs attention` (option value `all`) | `All grades` |
| 3 | `ReviewPage.tsx:161` | `Risk {run.riskLevel ?? 'Pre-risk'}` → `Risk Pre-risk` | `Risk: not recorded` (when null) |
| 4 | `RunReviewPage.tsx:33` gates line | `Pre-risk` | `Risk level not recorded (older run — old defaults apply)` |
| 5 | `ReviewPage.tsx:162` | `Picks {wins}-{losses}` | `Taken {wins}W–{losses}L` |
| 6 | `RunReviewPage.tsx:195` | `Picks {wins}-{losses}` | `Taken {wins}W–{losses}L` |
| 7 | `ReviewPage.tsx:166` | `parlays {parlayWins}-{parlayLosses}` | `Parlays {parlayWins}W–{parlayLosses}L` |
| 8 | `ReviewPage.tsx:165`, `RunReviewPage.tsx:197,265`, `WhatIfExplorer.tsx:24` | `{+}{netUnits.toFixed(1)}u` e.g. `-0.3u`, `+0.0u` | `{+}{netUnits.toFixed(1)} units` e.g. `-0.3 units` |
| 9 | `ReviewPage.tsx:149` | `Rescan` | `Re-import saved runs` |
| 10 | `ReviewPage.tsx:150` | `Fetch all pending` | `Fetch pending results (last 7 days)` |
| 11 | `LessonCard.tsx:79-80` | `Applied reference` | `Where it was applied (PR, commit, or note)` |
| 12 | `LessonCard.tsx:58` | `Applied: {lesson.appliedRef}` | `Applied in: {lesson.appliedRef}` |
| 13 | `LessonCard.tsx:101` | `Mark validated` | `Validate with holdout` |
| 14 | `LessonCard.tsx:102` | `Enter a holdout date to validate.` | `Pick a holdout date, then press Validate with holdout.` |
| 15 | `LessonCard.tsx:55`, `WhatIfExplorer.tsx:177` | `holdout helped · {n} affected, {m} decided` | `held up on later games · {n} changed, {m} with a result` |
| 16 | `LessonCard.tsx:103` / server `review-routes.ts:793` | `Needs a what-if on at least 20 legs and a holdout that still helps.` | `Not ready to validate: run a what-if over at least 20 legs and pick a holdout date where it still helps.` |
| 17 | `PostmortemPanel.tsx:52-53` | `Jev · Uses tokens` / `Tail-Jev · Uses tokens` | `Jev · Not configured` / `Tail-Jev · Not configured` (buttons disabled) |
| 18 | `RunReviewPage.tsx:107-109` (surfaced server message, `review-routes.ts:405-406`) | `Jev critique is not configured. TYPESAFE_API_KEY does not enable it; jev-recipes has no structured JSON API.` | `Jev critique isn’t set up on this server, so nothing was sent.` (Tail-Jev: `Tail-Jev critique isn’t set up on this server, so nothing was sent.`) |
| 19 | `PostmortemPanel.tsx:59` | `AI opinion — check against the numbers above.` (shown for every provider) | template: `Template-generated from the numbers above.` · jev/tail-jev: `AI-generated — check against the numbers above.` |
| 20 | `review/postmortem/providers.ts:45` (rendered at `PostmortemPanel.tsx:58`) | `Layer A flagged {n} pattern(s).` | `{n} pattern(s) flagged in this run.` |
| 21 | `PostmortemPanel.tsx:59` (`variance_vs_process`) | `mixed` / `mostly-variance` / `mostly-process` rendered bare | `Mixed` / `Mostly luck` / `Mostly process` |
| 22 | `PostmortemPanel.tsx:41` | severity badge text `info` | render nothing for `info`; `Warning` / `Critical` otherwise |
| 23 | `PostmortemPanel.tsx:66` | `Lock Gate changes need Ben and are never applied from here.` | `Locked: gate changes are never applied from a critique.` |
| 24 | `WhatIfExplorer.tsx:32` | `Brier` | `Brier score (lower is better)` |
| 25 | `WhatIfExplorer.tsx:128` | `Hold minimum` | `Minimum book hold (vig), e.g. 0.05` |
| 26 | `WhatIfExplorer.tsx:107,116,121,133` | `Implied min` / `Implied max` / `Minimum confidence` / `Max quote age hours` | `Implied chance min (0–1)` / `Implied chance max (0–1)` / `Minimum confidence (0–1)` / `Max quote age (hours)` |
| 27 | `WhatIfExplorer.tsx:155` (also add pre-run, REVIEW-16) | `Simulation only — past legs re-scored; gates unchanged.` | `Simulation only — past legs are re-scored; recorded gates never change.` |
| 28 | `RunReviewPage.tsx:206` | `Show passes and dropped` | `Show passes and dropped legs` |
| 29 | `RunReviewPage.tsx:265-266` | `{price} · {units}u` and `Legs {w}W · {l}L · {p}P · {v}V` | pending: `Combined price {price} · not settled yet` and `Legs: {w} won · {l} lost · {p} pushed · {v} void · {pending} pending` |
| 30 | `LessonCard.tsx:48,51,59` | `{category} · {status}` e.g. `other · open`; `Evidence: 0`; `Origin: human` | title-cased maps e.g. `Other · Open`; `Evidence: none recorded yet`; omit Origin for `human` (or `Added by you`) |

---

## Top 5 fixes

1. **REVIEW-01 (P1)** — Split dialog/match state in `RunReviewPage.tsx`: “Match to ESPN event” must stop opening the Set-result dialog, and zero candidates must say so in place. This is a wrong-action bug on the core manual-grading path, reproduced in `shots/review-run/1440-match-click-result.png`.
2. **REVIEW-02 (P1)** — Fix the desktop leg table (`review.module.css`): stack below 1280px and/or give the table a min-width with real horizontal scroll. At 1440px the primary surface is currently per-letter text (`shots/review-run/1440.png`).
3. **REVIEW-03 (P1)** — OutcomeDialog: remove the default “Loss” preselection for pending legs, name the full leg in the title/subline, and lay radios out as adjacent input+label rows (`OutcomeDialog.tsx`, `review.module.css`). A biased default on a manual override is a data-integrity risk.
4. **REVIEW-04 + REVIEW-07 (P1/P2)** — Make the Runs list tell the truth: relabel the grade default `All grades`, and give filtered-to-zero results their own “No runs match these filters” + Clear filters state (`ReviewPage.tsx:155`, `ReviewRunFilters.tsx:17`; `shots/review/1440-filtered-empty.png`).
5. **REVIEW-11 + REVIEW-12 (P2)** — Stop promising paid critiques that cannot run and stop labelling the template “AI”: disable Jev/Tail-Jev with “Not configured”, map `PROVIDER_NOT_CONFIGURED` to a plain sentence, and humanize critique enums (`PostmortemPanel.tsx:52-59`; copy quoted from `server/review-routes.ts:403-407`, buttons never pressed).
