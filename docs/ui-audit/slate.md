# UI audit — Slate surfaces (SLATE-01 … SLATE-12)

Scope: home `/`, sport+league tabs, Games, Props, Tickets, DecisionDetail dialog,
empty/loading/error/NoSlate states, run page `/runs/:runId`, live `RunProgressPanel`.
Source read in full: `web/src/features/SlateView.tsx`,
`web/src/features/slate/{SlateRoute,DecisionList,DecisionDetail,TicketPanel,grouping,params,props-grouping,meters}`,
`web/src/features/slate/slate.module.css`, `web/src/components/{DetailDialog,Skeleton,StateView}.tsx`,
plus `features/format.ts`, `features/runs/RunProgress.tsx`, `components/{TabBar,SegmentedControl,DataNotice,CopyButton}.tsx`
where slate surfaces render them. No code was changed. No gate/ticket/risk behavior is
proposed to change; risk-50 output must stay identical.

## Method and evidence limits (read first)

- Shots: pre-existing `docs/ui-audit/shots/slate-home/` (1440/834/390, props, tickets)
  and `slate-run/` (1440/834/390), plus new captures in `shots/slate-run/`:
  `1440-dialog-open.png`, `390-dialog-open.png`, `1440-tickets-populated.png`,
  `390-tickets-populated.png`, `1440-props-populated.png`, `1440-filter-empty.png`,
  `1440-sport-not-in-save.png`, `1440-run-not-found.png`, `1440-live-run.png`,
  `390-live-run.png`, `1440-loading-skeleton.png` (Playwright against the fake engine
  at 127.0.0.1:5173; the live-run shots are from one fake run started on localhost,
  never cancelled, left to settle — no paid Jev/LLM run was started).
- The pre-existing `slate-home/1440-dialog.png` is **not** a dialog: it shows the
  structured Games board filtered to Take (1 of 2 shown). Cited below by its real content.
- Home `/` in the fake fixture is a *legacy* stored slate (1 legacy row, "Run-wide
  counts: Not recorded"); the structured evidence is `/runs/run_e2e0e2e0e2e0e2e0e2e0e2e0e2e0e2e0`.
  Findings call out which state each shot shows. The fake fixture (`scripts/e2e-server.ts:46-192`)
  has only moneyline Games rows, one priced EPL prop, one ticket, and **no gates on rows**,
  so meters render value-only (no `/gate` text, no tick) — gate-text findings are from code/CSS,
  and real saves carry recorded gates per `AGENTS.md`.
- Not reachable in the fake fixture, code-evidence only and labelled as such: placeholder
  collapse on Props (no placeholder board), spread/total rows, F1 ticket phrase/same-race
  lines, spread-flip labelling, corrupt-save error, NoSlate, disconnected event stream,
  critical-status banner. No metrics or user feedback are claimed anywhere below.

Scores are 1–5 (5 = best), one sentence each per dimension:
clarity, hierarchy, density, consistency, responsiveness, accessibility, speed of core task.

---

## SLATE-01 — Home `/` (latest saved slate)

- **Purpose:** land the user on the most useful board of the latest saved run.
- **Primary action:** scan for Take rows / open a row. Secondary: switch sport/league/view.
- **Current hierarchy:** wordmark title → run-wide count chips (or "Not recorded") →
  tools (All runs / Review outcomes / mint **New run**) → 5-field meta strip →
  sticky context bar repeating Model·source·day·"Not recorded"·status →
  collapsed "Data notes" bar → sport tabs → league tabs → Games/Props/Tickets → filters → rows.
- **Should be:** title + count chips on one line; one labelled context line
  (model, source, odds day, captured age, status); sport/league/view; filters; rows.
  New run demoted to a normal secondary button, never the largest element on a reading page.
- **Scores:** Clarity 2/5 — the same five facts appear in the meta strip, the sticky
  context bar, and (on phone) the unlabelled phone meta line, so "Not recorded" has no visible field name.
  Hierarchy 2/5 — mint New run and two stacked context strips outrank the first decision row,
  which starts ~60% down a 1440×900 viewport (`slate-run/1440.png`) and below the fold on phone
  (`slate-run/390.png`, `390-tickets-populated.png`).
  Density 2/5 — six control/notice bands precede content; "Server time at load" footer adds noise.
  Consistency 3/5 — legacy home (counts as plain text) and structured run (count chips) look like different products.
  Responsiveness 2/5 — ≤729px tools become three full-width stacked buttons
  (`slate.module.css:607-610`; `slate-home/390.png`).
  Accessibility 3/5 — labels exist (`aria-label="Run context"`), but duplicated data forces extra SR listening.
  Speed 2/5 — smart landing (`params.ts:29-44`, first league with Take/ticket) is invisible:
  no tab shows counts, so finding Takes on a legacy/empty landing is trial-and-click.

## SLATE-02 — Sport + league tabs (+ Games/Props/Tickets segmented)

- **Purpose:** choose which board is on screen.
- **Primary action:** switch sport, then league, then view.
- **Current:** three stacked bands in one bordered chooser (`SlateView.tsx:315-357`);
  all six desk sports always shown (`params.ts:10-15`).
- **Should be:** one chooser where absent sports are visibly absent/disabled with a reason,
  and each sport/league carries a tiny Take/ticket count so the smart landing is explainable.
- **Scores:** Clarity 3/5 — icons + names are clear, but a missing sport looks identical to a present one.
  Hierarchy 3/5 — sport > league > view order is logical, though three bands + filters = four control rows.
  Density 3/5 — acceptable on desktop, wraps to two sport rows on phone.
  Consistency 2/5 — single-league sports show a tiny uppercase league *label* instead of a tab
  (`SlateView.tsx:344`; `1440-props-populated.png` "PREMIER LEAGUE"), while multi-league sports show tabs.
  Responsiveness 3/5 — tabs wrap cleanly; league label vs tab inconsistency persists at 390.
  Accessibility 2/5 — `role="tab"` with roving tabindex and arrow keys (`TabBar.tsx:91-121`)
  but no `aria-controls`/`tabpanel` for any of the three tablists.
  Speed 3/5 — one click per level, but reaching a Take board can mean clicking several empty sports
  (`1440-sport-not-in-save.png`).

## SLATE-03 — Games view (matchup groups, meters, sort/facets/search/chips)

- **Purpose:** compare every priced market in a league and open a promising row.
- **Primary action:** open a Take row (or filter to Takes and copy its slip).
- **Current:** group head (crest pair, matchup, kickoff) → row (selection, Gates meters,
  market, price·book, action badge + chevron). Column head literally switches between
  "Gates" and "Kickoff" depending on grouped vs legacy rows (`DecisionList.tsx:57,62-68`).
- **Should be:** selection + action badge first (left accent for Take), meters as a
  labelled secondary reading with a one-line legend, price/book next, market last.
- **Scores:** Clarity 2/5 — "Implied / Relevance / Verify", "Take 0.91", "moneyline"
  lowercase are never explained on the board; no legend exists anywhere in Games.
  Hierarchy 3/5 — group heads scan well, but the badge (the decision) is the last, smallest element.
  Density 3/5 — three meter rows per decision make rows tall; at 834 the meters stretch
  full-width with long empty tracks (`slate-run/834.png`).
  Consistency 2/5 — "Confidence" sort (`SlateView.tsx:395`) vs "Verify" meter vs
  "Confidence in the verdict" (dialog) are three names for related-but-different numbers;
  legacy rows put kickoff under a "Gates" header (`DecisionList.tsx:192-196`).
  Responsiveness 3/5 — rows stack below 720px/container 640px (`slate.module.css:612-645`),
  but the masthead (SLATE-01) still eats the first phone viewport.
  Accessibility 2/5 — the sticky column head is `aria-hidden` (`DecisionList.tsx:62`) and each
  row's accessible name is only selection+market+action (`:166`), omitting price, book and meters.
  Speed 3/5 — search (`/` shortcut, j/k navigation, `SlateView.tsx:198-233`) is genuinely fast
  for keyboard users, but both shortcuts are undiscoverable in the UI.

## SLATE-04 — Props view (grouping, placeholder collapse)

- **Purpose:** browse player props by game/team/player.
- **Primary action:** open a priced prop row; toggle hidden unpriced rows when collapsed.
- **Current:** game group head → uppercase team subhead → player-led rows with
  "Player · Team" selection, Implied/Verify meters only (`DecisionList.tsx:253-293`),
  placeholder team blocks hidden when ≥50% missing (`SlateView.tsx:127-153`).
- **Should be:** team named once (group head), player + line as the selection, meters
  labelled like Games, and unpriced rows described in plain words.
- **Scores:** Clarity 2/5 — "placeholder rows hidden" is internal vocabulary shown to users
  (`SlateView.tsx:152-153,471`); placeholder row market text is parsed from the row id
  (`format.ts:68-77`), e.g. a raw market fragment with no line or price.
  Hierarchy 3/5 — player-first ordering works, but the team name repeats three times
  (group head, subhead, selection tail — `1440-props-populated.png`: "Arsenal" / "ARSENAL" / "Declan Rice • Arsenal").
  Density 3/5 — grouping is compact; empty gates cell on placeholder rows leaves a blank hole.
  Consistency 2/5 — Sort still offers Kickoff/Implied/**Relevance**/Confidence on Props
  (`SlateView.tsx:390-398`) although the Relevance meter never renders there (`DecisionList.tsx:270`).
  Responsiveness 3/5 — same stacked-row rules as Games; no props-specific phone evidence in fixture beyond 1440.
  Accessibility 3/5 — collapse toggle has `aria-expanded`/`aria-controls` (`SlateView.tsx:465-471`);
  placeholder rows are still full dialog buttons with blank gates.
  Speed 3/5 — Market facet is board-derived and useful; sorting by an invisible metric wastes a step.

## SLATE-05 — Tickets view

- **Purpose:** review the ranked moneyline parlay tickets for a league and copy/open a leg.
- **Primary action:** copy the ticket, or open a leg's decision.
- **Current:** ticket picker pills (only when >1) → card (summary heading, leg buttons,
  two "market product" disclaimer paragraphs, assumptions, comment, Copy button at the bottom).
- **Should be:** "N-leg ticket" heading with the combined price up top, legs, plain-English
  chance line, then Copy as a visible primary action near the heading.
- **Scores:** Clarity 2/5 — "Market product 45.0%. Not a calibrated hit probability." and
  "Quoted decimal product 6.00x. Not a sportsbook parlay price." (`TicketPanel.tsx:132-133`)
  negate two numbers without explaining either; the summary never says how many legs.
  Hierarchy 3/5 — legs are clear cards, but Copy sits below four paragraphs of fine print.
  Density 3/5 — one ticket per screen is fine; the decorative emblem (≥900px,
  `tickets.module.css:8-16,63-65`) spends space the card could use.
  Consistency 2/5 — a leg with no decision link renders as a static div styled exactly like
  the clickable leg above it (`TicketPanel.tsx:111-126`; `1440-tickets-populated.png` Leg 2).
  Responsiveness 2/5 — on phone the first viewport ends at the view tabs (`390-tickets-populated.png`).
  Accessibility 3/5 — legs are real buttons with `aria-haspopup="dialog"`; static legs give no cue.
  Speed 2/5 — "Copy ticket text" copies only summary + assumptions, **no legs**
  (`TicketPanel.tsx:136`), so the shareable artifact is missing the bet itself.

## SLATE-06 — Decision inspector dialog

- **Purpose:** justify one row: gates, verdict, comment, provenance, other books' prices.
- **Primary action:** read the Comment, then Copy slip.
- **Current:** head (title, badge+price+book+Copy slip — good) → Gates meters →
  Verdict, Confidence, Implied, Opponent, Kickoff, Eligibility, Market, Slip,
  Rerank relevance, **Comment last**, Provenance, warning; bottom fade melts the last line
  (`DecisionDetail.tsx:98-160`, `slate.module.css:497-507`).
- **Should be:** head → Comment (the reasoning) → Slip → gates explained in one line →
  facts grid without duplicates → Provenance collapsed under "Technical details".
- **Scores:** Clarity 2/5 — raw verdict "supported", "vig included", "provider confidence —
  not the verify gate" and a 12-char evidence hash are engineering text in the main flow.
  Hierarchy 2/5 — the one field a user opens a dialog for (Comment) is field 10 of 10 and is
  visibly faded/clipped at the fold (`390-dialog-open.png`: comment nearly unreadable;
  `1440-dialog-open.png`: comment clipped by the dialog's bottom edge).
  Density 3/5 — desktop dialog (max 560px) is roomy; phone fullscreen (`dialog.module.css:59-79`) works.
  Consistency 2/5 — Relevance appears as a meter *and* a bare fact (`DecisionDetail.tsx:148-150`);
  confidence is described three different ways on one screen.
  Responsiveness 4/5 — fullscreen sheet on phone with safe-area padding is the right pattern.
  Accessibility 3/5 — native `<dialog>`, Escape/backdrop close, focus restored to the row
  (`DetailDialog.tsx:50,85-92`; `SlateView.tsx:186-194`), but initial focus lands on Close,
  not the title, and the fade gradient has no text alternative for the obscured line.
  Speed 2/5 — Copy slip in the head is fast; reaching the Comment on phone requires scrolling past 9 fields.

## SLATE-07 — Empty states (empty league/board, empty Tickets, no filter results)

- **Purpose:** say "nothing here" without implying a bug, and offer the next step.
- **Primary action:** (missing) clear filters / switch view / start a run.
- **Current:** quiet `StateView` heading "Nothing is listed" + one sentence, no action
  (`SlateView.tsx:455-460`); Tickets empty state does offer "See Take decisions on Games"
  (`TicketPanel.tsx:59-62`).
- **Should be:** every empty panel carries its one obvious recovery action inside the panel.
- **Scores:** Clarity 2/5 — filter-empty copy appends an irrelevant sentence:
  "Nothing in this view matches the filter. A slate with no tickets can still be a normal result."
  Hierarchy 3/5 — quiet heading is proportionate; the recovery (Reset filters) lives far above in the filter row.
  Density 4/5 — correctly minimal.
  Consistency 2/5 — Tickets empty has an action; Games/Props empty and sport-not-in-save
  ("Nothing here was invented to fill the gap", `SlateView.tsx:435`) have none and use defensive wording.
  Responsiveness 4/5 — panels render identically at all widths.
  Accessibility 3/5 — `StateView` empty has no live-region role (error does, `StateView.tsx:30`);
  a filter that empties the board is silent to SR beyond the "0 of 2 shown" live text.
  Speed 2/5 — recovering from a typo'd search means hunting for Reset filters above the fold.

## SLATE-08 — Loading (slate skeleton; RunLoading skeleton)

- **Purpose:** show "loading" without layout surprise when the board arrives.
- **Primary action:** none (wait).
- **Current:** visible text label + small scene box + title/bar rows + 5 wide empty rows
  (`Skeleton.tsx:21-41`); see `1440-loading-skeleton.png`.
- **Should be:** a skeleton that mirrors masthead + tabs + grouped rows, with the label
  screen-reader-only (keep `aria-busy`).
- **Scores:** Clarity 3/5 — "Loading the saved slate." is honest and visible.
  Hierarchy 2/5 — the scene box floats top-left and rows don't resemble the real board.
  Density 3/5 — five rows is fine; the real board often has group heads between rows.
  Consistency 3/5 — same component on home and run page, but RunLoading adds a whole
  progress panel above it (dual loading signals, SLATE-12).
  Responsiveness 3/5 — bars stretch full width at every size, which reads as "empty boxes".
  Accessibility 3/5 — `aria-busy="true"`, but the visible label is also read as content.
  Speed 3/5 — appears instantly; no spinner delay. Contrast is the problem, not timing.

## SLATE-09 — Error / not-ready states

- **Purpose:** distinguish corrupt save, run-not-found, still-running, and unreadable slate.
- **Primary action:** Try again / All runs / New run, as appropriate.
- **Current:** corrupt save = title only, no action (`SlateRoute.tsx:287-288`);
  generic unreadable = Try again (`:291`); run-not-found = two mint primary buttons
  (`:102-103`; `1440-run-not-found.png`); finished-without-board = Try again + New run (`:260-268`).
- **Should be:** one primary action per error; corrupt-save error names the next step
  (open All runs, pick another run) instead of ending at a dead title.
- **Scores:** Clarity 3/5 — titles are plain ("This saved file is corrupt…", "Run not found").
  Hierarchy 2/5 — two equal mint buttons in RunNotFound compete; corrupt state has no hierarchy at all.
  Density 4/5 — appropriately sparse.
  Consistency 2/5 — error recovery exists for one error code and not another.
  Responsiveness 4/5 — single panel at all widths.
  Accessibility 4/5 — `role="alert"` on error kind (`StateView.tsx:30`) is correct.
  Speed 2/5 — a corrupt-save dead end costs a manual trip back to Runs.

## SLATE-10 — NoSlate (no saved run)

- **Purpose:** explain the empty app and offer the first run.
- **Primary action:** New run.
- **Current:** "No slate saved yet", "Reading this page does not call a book or a model.",
  then server-config sentences including a raw env-var name (`SlateRoute.tsx:81-91`).
- **Should be:** "No analysis has been saved yet. Start one to see today's slate here."
  plus, if a model is unconfigured, "X isn't set up on this server yet" with no variable names.
- **Scores:** Clarity 2/5 — "Missing server configuration: TYPESAFE_API_KEY." is ops text for end users.
  Hierarchy 3/5 — single primary action is right.
  Density 4/5 — short.
  Consistency 3/5 — matches other StateViews; copy register differs from the rest of the app.
  Responsiveness 4/5 — panel is width-agnostic. (Not captured: fake server always seeds a slate.)
  Accessibility 4/5 — h1 StateView with a real link-button.
  Speed 3/5 — one click to New run; configuration dead-end has no onward link (Settings exists in nav).

## SLATE-11 — Run page `/runs/:runId`

- **Purpose:** open one saved run; identical board to home, plus run navigation.
- **Primary action:** same as SLATE-01; All runs is the context affordance.
- **Current:** same `SlateView`; `showAllRuns` adds "All runs" ghost in the masthead tools
  (`SlateRoute.tsx:238,353`), while loading/error states put "All runs" in a back row above
  the panel (`:239-247`; visible in `1440-loading-skeleton.png`).
- **Should be:** All runs in the same place in every state (masthead tools), and the page
  title/run id visible in the body, not only `<title>` ("Run e0e2e0 · Parlay Slate").
- **Scores:** Clarity 3/5 — identical-to-home board is consistent, but nothing in the body
  says which run this is beyond source/day/status.
  Hierarchy 3/5 — All runs placement flips between states (back row vs tools).
  Density 3/5 — inherits SLATE-01 masthead cost.
  Consistency 2/5 — same screen, two All-runs positions; home lacks All runs entirely.
  Responsiveness 3/5 — inherits phone tools stacking.
  Accessibility 3/5 — route-change focus and titles are handled in the shell (out of scope here);
  in-page run identity is text-only via the context bar.
  Speed 3/5 — URL-param selection resolution (`params.ts:53-86`) is careful and fast over slow clicks.

## SLATE-12 — Live run (`RunProgressPanel`, fake engine only)

- **Purpose:** show a running analysis per league, with elapsed time and a safe Cancel.
- **Primary action:** wait; Cancel run if abandoning (cost warning must stay adjacent).
- **Current:** "Run progress" panel: place·percent, message, thin progress bar, elapsed
  clock, full grouped checklist (19 leagues in the fake run), disconnected note,
  Cancel + "already started can still be charged" at the panel's far edge
  (`RunProgress.tsx:95-145`; `1440-live-run.png`, `390-live-run.png`).
- **Should be:** percent + elapsed + Cancel in a sticky top row; checklist collapsed to
  "3 of 19 leagues saved" with expand; board skeleton below only after first save.
- **Scores:** Clarity 3/5 — state words (Queued/Building/Saved/Failed) are plain; the
  progress label "Football · NFL · 0%" plus a separate bar percent duplicates one number.
  Hierarchy 2/5 — the 19-item checklist dominates; on phone Cancel run is below the fold
  (`390-live-run.png`: Baseball/MLB peeking at the bottom, Cancel further down).
  Density 2/5 — a full roster list is shown when a summary would do.
  Consistency 3/5 — "Analysis is running" (page) vs "Run progress" (panel) vs
  "waitingCopy" first-board sentence (`SlateRoute.tsx:36-39`) say one thing three ways.
  Responsiveness 2/5 — panel is one tall column at 390; progress track renders ~230px wide under 1440 too.
  Accessibility 2/5 — whole panel is `role="status"` (`RunProgress.tsx:96`) while the elapsed
  clock re-renders every second inside it (`:66-71`), so SR users get churn; the bar itself
  has correct progressbar attrs (`:103-111`).
  Speed 2/5 — finding Cancel (the time-sensitive action) requires scrolling a checklist on phone.

---

## Jargon replacements (word-for-word)

Gate *values* are untouched everywhere below; only the explaining words change.
Values shown to users must come from the row's recorded gates (`row.gates`), never hardcoded.

| Where (current words) | Replacement copy (exact) |
|---|---|
| Games/dialog meter labels "Implied / Relevance / Verify" with no legend (`meters.tsx`, `DecisionList.tsx:259-293`) | Legend line under the column head: `Implied = win chance from the price · Relevance = model rank score · Verify = model confidence in its verdict (not a win chance). The number after / is the bar that pick had to clear.` + meter labels `Price chance`, `Rank score`, `Check score` in board/dialog (keep stored terms only in Provenance). |
| Action badge "Take 0.91" / "Pass 0.44" (`format.ts:36-45`) | Badge word only (`Take` / `Lean` / `Pass` / `No call`); move the number into the dialog's Check-score meter. If the number must stay on the board, tooltip/aria-label: `Take — check score 0.91 of 0.80 needed`. |
| "Take / Lean / Pass / No call" unexplained (`SlateView.tsx:382-385`) | Action select options: `Any call`, `Take — passed every check`, `Lean — model agrees, score under the bar`, `Pass — don't bet`, `No call — model didn't answer`. Count chips get the same words as `title`/aria-labels. |
| "Confidence" sort vs "Verify" meter (`SlateView.tsx:395`, `grouping.ts:114`) | Sort option: `Highest check score`. Label the meter `Check`. |
| "ticket gates" (`TicketPanel.tsx:60`) | `A ticket is a parlay of 2–3 moneyline favorites from this run, one per game. No ticket qualified this time — that's a normal result.` |
| "Market product 45.0%. Not a calibrated hit probability." + "Quoted decimal product 6.00x…" (`TicketPanel.tsx:132-133`) | `Combined chance from the prices: 45%. This is not the model's win chance.` / `At these prices you'd get about 6.00× your stake if every leg wins. Your book's parlay price may differ.` |
| "placeholder rows hidden/shown" (`SlateView.tsx:152-153,471`) | Head: `No book posted prices for 42 prop rows, so they're hidden.` Button: `Show 42 unpriced rows` / `Hide unpriced rows`. Row market cell: `No price posted`. |
| "Stored" badge + legacy text (`DecisionList.tsx:317`, `DecisionDetail.tsx:71`) | Badge: `Older save`. Dialog line: `This run was saved in the older format, so this row shows its original text. Prices and scores weren't recorded for it.` |
| Dialog "Verdict: supported", "Confidence in the verdict… not a win probability", "vig included", "Rerank relevance" (`DecisionDetail.tsx:104-150`) | `Model's check: Supported — the evidence backs this pick` · `Check score 0.91 (bar: 0.80). This scores the model's verdict, not the chance of winning.` · `Price chance 60.0% — from the posted price, including the book's margin.` · delete the duplicate Rerank-relevance fact (meter already shows it). |
| Provenance stack: provider·model·prompt, "Provider confidence — not the verify gate", "Evidence hash", "Quote …" (`DecisionDetail.tsx:261-281`) | One line each: `Checked by Jev, prompt v3, at Nov 22, 1:00 PM EST` · `Evidence gathered as of … (cutoff …)` · move hash/provider-confidence under a collapsed `Technical details` disclosure labelled `For debugging: evidence fingerprint …`. |
| Alternatives table headers Book/Price/Line, no side (`DecisionDetail.tsx:303-309`) | Caption: `Other books quoting this pick` + columns `Book · Price · Line · Side` (side from the row's recorded alternative). |
| Spread-flip rows: no label anywhere in slate UI (no `derivedFrom` rendering in `features/slate/`) | Badge in row + dialog Eligibility line: `Flipped pick — the model rejected the spread, so this is the other side at the opposite number.` (Fixture has no flip row; verify against a real save before shipping.) |
| "Risk" on slate surfaces: only indirectly via "ticket gates"/recorded gates | Never hardcode: `bar: {gate}` from `row.gates`. Where a run-level line is needed: `This run's bar: check score {verifyMin} (risk {level})`. |
| NoSlate config copy (`SlateRoute.tsx:87-88`) | `Jev isn't set up on this server yet.` / `Tail-Jev isn't set up on this server yet.` (no env-var names, no "host") |
| "hit ratio / Wilson CI" | Not present on slate surfaces (Analytics scope; grep-confirmed in `features/slate/` + `SlateView.tsx`). For that audit: `hit ratio → win rate`, `Wilson CI → likely range`. |

---

## Findings

Severity: P0 broken · P1 confusing · P2 polish · P3 nice-to-have.
Every finding: evidence (shot + file:line), what's wrong, exact fix, files to change.

### SLATE-01 — P1 — Masthead duplication buries the board (home + run page)

- **Evidence:** `shots/slate-run/1440.png` (first row ~60% down), `shots/slate-run/390.png`
  (no row in first viewport); meta strip `SlateView.tsx:277-298` duplicated by sticky
  context bar `:243-249,305-312`; phone meta `:250-271`; "Server time at load" `:490`;
  meta hidden ≤899px (`slate.module.css:592`) while context bar persists.
- **Wrong:** model/source/day/status/quote-age render 2–3 times with different labels;
  the context bar's bare "Not recorded" (`:247`) names no field. Reading rows — the core
  task — starts below two full strips of provenance.
- **Fix:** delete the 5-field meta `<dl>`; keep ONE labelled context line in the sticky bar:
  `Model Jev · All books · Nov 22 Eastern · Odds captured: not recorded · Saved`. Move
  "Run saved" clock into Data notes. Delete the "Server time at load" footer (or move into
  Data notes). Keep count chips in the masthead.
- **Files:** `web/src/features/SlateView.tsx`, `web/src/features/slate/slate.module.css`.

### SLATE-02 — P1 — Phone: three full-width tool buttons outrank content

- **Evidence:** `shots/slate-run/390.png`, `shots/slate-run/390-tickets-populated.png`
  (viewport ends at view tabs), `shots/slate-home/390.png`; tools stack
  `slate.module.css:607-610` (`width:100%` ≤729px); tools render `SlateView.tsx:273-276`,
  actions assembled `SlateRoute.tsx:351-357`.
- **Wrong:** All runs / Review outcomes / mint New run take ~200px of phone viewport before
  Search. The mint button's size reads as "primary action", but on a slate the primary
  action is reading/opening a row.
- **Fix:** ≤729px, tools become one row: All runs + Review as ghost small buttons and New run
  auto-width (drop the `width:100%` rule); or collapse Review/All runs into the phone menu.
  New run keeps its mint color at normal button size.
- **Files:** `web/src/features/slate/slate.module.css`, `web/src/features/SlateView.tsx`.

### SLATE-03 — P1 — Count chips duplicate the Action select; static chips look clickable

- **Evidence:** `shots/slate-run/1440.png` top-right chips vs Action select below;
  chips set the same filter `SlateView.tsx:586-603` (comment `:591` admits duplication),
  select at `:379-387`; Favorites/Tickets chips are static `<li>` (`:604-611`) styled like the buttons.
- **Wrong:** two controls for one state (chip `aria-pressed` + select) can disagree visually
  after TicketPanel's "See Take decisions" (`:447-450`); Tickets chip showing "1" does nothing
  when the Tickets view is one click away in the segmented control.
- **Fix:** keep chips as *the* Action filter and delete the Action `<select>` (chips already
  toggle/clear, `:596`); make Tickets chip a real button jumping to Tickets view; Favorites
  chip becomes plain text with `aria-label` only, visually de-emphasised. Keep "Filtered: X"
  text (`:613`) adjacent to chips.
- **Files:** `web/src/features/SlateView.tsx`.

### SLATE-04 — P1 — Board/dialog numbers are unexplained jargon (Take 0.91, meters, gates)

- **Evidence:** `shots/slate-run/1440.png` (meters "Implied/Relevance/Verify", badge
  "Take 0.91"); badge number from trailing decimal `format.ts:36-45`; meters
  `DecisionList.tsx:253-296`, `meters.tsx:16-45`; dialog disclaimers
  `DecisionDetail.tsx:104-121`. No legend/help text exists in Games or Props.
- **Wrong:** a first-time reader cannot tell what 0.91 measures, that it is not a win
  probability, or what the `/` gate number is — yet every row carries three such numbers.
- **Fix:** apply the Jargon table above verbatim: one legend line under the Games/Props
  column head, meter labels `Price chance / Rank score / Check`, badge word without the
  trailing number (number stays in dialog + aria-label), Action options in plain words.
- **Files:** `web/src/features/slate/DecisionList.tsx`, `web/src/features/slate/meters.tsx`,
  `web/src/features/format.ts`, `web/src/features/SlateView.tsx`, `slate.module.css`.

### SLATE-05 — P1 — Dialog buries the Comment last and fades it out at the fold

- **Evidence:** `shots/slate-run/390-dialog-open.png` (Comment rendered faded grey at the
  bottom edge, barely readable), `shots/slate-run/1440-dialog-open.png` (comment clipped by
  dialog border); fact order `DecisionDetail.tsx:103-155` (Comment is 10th), fade
  `slate.module.css:497-507` (36px sticky gradient over the last line).
- **Wrong:** the reasoning a user opens the dialog for is the least visible element;
  on phone it is literally tinted toward the background at rest.
- **Fix:** reorder facts to Slip → Comment → Eligibility ("Why") → remaining facts;
  remove the `.detailFade::after` gradient (or apply only while scrolled, with a
  "scroll for provenance" hint). Gate values unchanged.
- **Files:** `web/src/features/slate/DecisionDetail.tsx`, `web/src/features/slate/slate.module.css`.

### SLATE-06 — P1 — "Copy ticket text" copies no legs

- **Evidence:** `TicketPanel.tsx:136` — `<CopyButton text={[selected.summary, ...selected.assumptions].join('\n')} />`
  (legs, prices, books, kickoffs, comment omitted); default label "Copy ticket text"
  `CopyButton.tsx:5`; populated card `shots/slate-run/1440-tickets-populated.png`.
- **Wrong:** the ticket's primary action produces a share text missing the bet itself.
  (Fixture summary happens to embed teams+prices; assumptions-only copying is still wrong
  for comment/display order and any summary format change.)
- **Fix:** copy text = summary line, one line per leg (`Leg 1: Coastal Ravens -150 · FanDuel · Sun Nov 22, 1:00 PM`),
  combined-chance line, assumptions, comment; label it `Copy ticket`.
- **Files:** `web/src/features/slate/TicketPanel.tsx`, `web/src/components/CopyButton.tsx` (label only if needed).

### SLATE-07 — P1 — Live run: Cancel buried under the checklist (phone: below fold)

- **Evidence:** `shots/slate-run/390-live-run.png` (checklist fills viewport; Cancel further
  down), `shots/slate-run/1440-live-run.png` (Cancel floats mid-panel after 19 checklist rows);
  DOM order checklist → disconnected → cancel stack `RunProgress.tsx:119-143`.
- **Wrong:** the only time-sensitive, money-adjacent action (Cancel + charge warning) is
  placed after a full roster list. The charge-warning copy itself is good and must stay.
- **Fix:** sticky header row inside the panel: percent + elapsed + Cancel run (with the
  existing charge warning directly under it); checklist collapsed to
  `3 of 19 leagues saved` summary with a `<details>`/button expand. Keep progressbar attrs.
- **Files:** `web/src/features/runs/RunProgress.tsx`, `web/src/features/runs/runs.module.css`.

### SLATE-08 — P1 — Live region announces the elapsed clock every second

- **Evidence:** panel `role="status"` `RunProgress.tsx:96`; 1s interval state update
  `:66-71` rendering `Elapsed {…}` at `:117` inside that live region; shots SLATE-07.
- **Wrong:** SR users receive a polite announcement each second (clock + any message
  change), drowning the actual progress changes; sighted users get a ticking number that
  duplicates the progress percent line.
- **Fix:** `role="status"` only on the message `<p>` (`aria-live="polite" aria-atomic="true"`);
  elapsed clock `aria-hidden="true"` (visual only); keep `role="progressbar"` (`:103-111`) as is.
- **Files:** `web/src/features/runs/RunProgress.tsx`.

### SLATE-09 — P2 — Sport tabs always list absent sports, with no counts

- **Evidence:** `shots/slate-run/1440-sport-not-in-save.png` (Hockey tab → "Hockey is not in
  this save", chooser collapses, run-wide count chips still show beside the Hockey title);
  always-six-sports `params.ts:10-15`; empty panel `SlateView.tsx:433-436`.
- **Wrong:** 4 of 6 tabs are dead ends on the fixture run, indistinguishable from live tabs;
  the smart landing's reason (Take present) is never shown on any tab.
- **Fix:** render absent sports disabled-looking with subtext `not in this run`, and add a
  Take-count dot/badge to sports (and leagues) that have Takes/tickets, e.g. `Soccer · 1 take`.
  Keep URL-param behaviour (`params.ts:53-86`) unchanged.
- **Files:** `web/src/features/SlateView.tsx`, `web/src/features/slate/params.ts`, `slate.module.css`.

### SLATE-10 — P2 — Meters are tiny, faint, and gate text is cryptic

- **Evidence:** `shots/slate-run/1440.png` (10–11px labels, 5px bars); sizes
  `slate.module.css:424-451` (`meterLabel` 10px `--faint` in 54px, `meterGate` `--faint`);
  gate rendered as `/ 0.60` `meters.tsx:40`; tick 2px `:440-449`.
  (Fixture rows carry no gates, so shots show no tick/`/gate` — in real saves this is the rendering.)
- **Wrong:** the threshold comparison — the point of the meter — is the faintest text on the row.
- **Fix:** label/value ≥12px `--muted` minimum; gate text as `bar 0.60` not `/0.60`;
  tick 3px with the legend line (SLATE-04) explaining it. No values change.
- **Files:** `web/src/features/slate/meters.tsx`, `web/src/features/slate/slate.module.css`.

### SLATE-11 — P2 — Row accessible name omits price/book/meters; column head is aria-hidden

- **Evidence:** `DecisionList.tsx:62` (`aria-hidden="true"` on head), `:166`
  (`aria-labelledby` = selection+market+action only), `:198-199` (price not referenced);
  meters are plain spans inside the button (`meters.tsx:32-44`).
- **Wrong:** SR users hear "Coastal Ravens moneyline Take 0.91, button, collapsed" with no
  price, book, or gate readings, and no column context — the visual head exists only on screen.
- **Fix:** include the price span id in `aria-labelledby`; add visually-hidden meter
  summary per row (e.g. `Price chance 60 percent, bar 60 percent. Check 0.91, bar 0.80.`);
  keep visual head hidden but give the list `aria-label` including column meanings (SLATE-04 legend does this).
- **Files:** `web/src/features/slate/DecisionList.tsx`, `web/src/features/slate/meters.tsx`.

### SLATE-12 — P2 — Dialog facts duplicate and provenance jargon; alternatives table lacks Side

- **Evidence:** `shots/slate-run/1440-dialog-open.png` (Verdict "supported", three confidence
  phrasings, bare "Rerank relevance 0.90" duplicating the meter above it);
  `DecisionDetail.tsx:182-193` vs `:147-150`; provenance `:241-284`; alternatives
  headers Book/Price/Line with no side `:303-327` (side exists on the DTO, keyed `:297`).
- **Wrong:** duplicated relevance, raw verdict/provider/hash text in the main flow, and a
  best-price table where the two sides are indistinguishable.
- **Fix:** delete duplicate relevance fact; reorder per SLATE-05; collapse hash/provider-confidence
  under "Technical details"; add `Side` column + caption from Jargon table. Apply exact
  replacement sentences from the table for Verdict/Confidence/Implied.
- **Files:** `web/src/features/slate/DecisionDetail.tsx`.

### SLATE-13 — P2 — Props repeats the team 3×; Sort offers a metric Props never shows

- **Evidence:** `shots/slate-run/1440-props-populated.png` ("Arsenal" head → "ARSENAL"
  subhead → "Declan Rice • Arsenal"); subhead `DecisionList.tsx:75-80`, selection tail
  `:170-178`, header label `props-grouping.ts:75`; Sort options `SlateView.tsx:390-398`
  include Relevance while meters hide it on Props `DecisionList.tsx:270`.
- **Wrong:** redundancy wastes the selection's first line, and "Sort: Relevance" sorts by a
  number the user cannot see anywhere on the Props board.
- **Fix:** drop the selection's team tail when a team subhead is present (keep it in
  aria-label); on Props, Sort options = Kickoff / Price chance / Check score only
  (values from `grouping.ts:106-118` unchanged).
- **Files:** `web/src/features/slate/DecisionList.tsx`, `web/src/features/SlateView.tsx`.

### SLATE-14 — P2 — Placeholder collapse copy is internal vocabulary (code evidence; not in fixture)

- **Evidence:** head text + button `SlateView.tsx:149-153,462-473`; trigger math `:127-141`;
  blank gates cell `DecisionList.tsx:254-256`; market text parsed from id `format.ts:68-77`.
  Reproducible step: open a Props board where ≥50% of rows are unpriced team blocks
  (none exists in `scripts/e2e-server.ts` fixtures — flagged, not captured).
- **Wrong:** "placeholder rows" never says *why* rows exist or what they mean; the rows
  themselves show a fragmentary market name, no line, no price.
- **Fix:** use Jargon-table copy verbatim ("No book posted prices for 42 prop rows, so
  they're hidden." / "Show 42 unpriced rows" / row cell "No price posted").
- **Files:** `web/src/features/SlateView.tsx`, `web/src/features/format.ts`.

### SLATE-15 — P2 — Empty states are dead ends; filter-empty carries the wrong sentence

- **Evidence:** `shots/slate-run/1440-filter-empty.png` ("Nothing matches … A slate with no
  tickets can still be a normal result."), `shots/slate-home/1440-props.png`
  ("NFL has nothing on Props.", no action); copy `SlateView.tsx:455-460`; contrast Tickets
  empty which does offer recovery `TicketPanel.tsx:61`.
- **Wrong:** a search typo's recovery (Reset filters) is outside the panel; empty-board
  copy gives no next step (switch view/league, new run).
- **Fix:** filter-empty panel gets primary button `Clear search and filters` (same handler as
  `:419`) and copy `Nothing matches "{query}". Try a team or player name.`; empty-board
  copy: `{League} has no {Games/Props} in this run.` + secondary `See Tickets`/`New run` as fits.
- **Files:** `web/src/features/SlateView.tsx`, `web/src/components/StateView.tsx` (only if actions need layout).

### SLATE-16 — P2 — Tickets: static legs look clickable; chance lines unexplained; no leg count

- **Evidence:** `shots/slate-run/1440-tickets-populated.png` (Leg 1 button vs Leg 2 static
  div, same styling; heading is the raw summary "Coastal Ravens -150 + Harbor FC -120");
  `TicketPanel.tsx:89-136`, styles `tickets.module.css:46-58` (only `cursor` differs).
- **Wrong:** users will click Leg 2 expecting its dialog; nothing states this is a 2-leg
  ticket or what 45%/6.00x mean (see Jargon table).
- **Fix:** heading `2-leg ticket` + summary as subline; static legs get `aria-disabled` styling
  plus trailing muted text `No detailed pick recorded`; replace the two disclaimer paragraphs
  with the Jargon-table sentences.
- **Files:** `web/src/features/slate/TicketPanel.tsx`, `web/src/features/slate/tickets.module.css`.

### SLATE-17 — P2 — Error/NoSlate recovery inconsistent; env-var copy (NoSlate shot not capturable)

- **Evidence:** corrupt-save title-only `SlateRoute.tsx:287-288` vs generic Try again `:291`;
  RunNotFound two mint primaries `:102-103` + `shots/slate-run/1440-run-not-found.png`;
  NoSlate env-var copy `:87-88` (code only — fake server always seeds a slate, no shot claimed);
  back-row vs tools All-runs placement `:239-247` vs `:353`.
- **Wrong:** the most severe error (corrupt save) is the only one with no recovery;
  RunNotFound presents two equal primaries (All runs should win; New run secondary).
- **Fix:** corrupt state adds `All runs` primary + `Try again` ghost; RunNotFound New run
  becomes `variant="ghost"`; NoSlate copy per Jargon table. Keep `role="alert"` errors.
- **Files:** `web/src/features/slate/SlateRoute.tsx`.

### SLATE-18 — P2 — Loading skeleton doesn't mirror the board and is near-invisible

- **Evidence:** `shots/slate-run/1440-loading-skeleton.png` (faint outlined empty rows,
  orphan scene box, tiny outline bars); `Skeleton.tsx:21-41`.
- **Wrong:** at rest the rows are barely distinguishable from the background; the shape
  promises stacked boxes, then the board arrives as masthead+tabs+grouped rows (layout shift in reading position).
- **Fix:** skeleton mirrors real order (title bar, context bar, sport tabs bar, group head, 3 rows)
  with filled bars at `--glass-sunken` contrast; label `sr-only` while keeping `aria-busy`.
- **Files:** `web/src/components/Skeleton.tsx`, `web/src/components/skeleton.module.css`.

### SLATE-19 — P3 — Legacy rows change column meaning; "Stored" unexplained; footer noise

- **Evidence:** `shots/slate-home/1440.png` (legacy NFL: header "Kickoff", Market cell shows
  "60.0%", price "-150", badge "Stored"); mixed-board header switch
  `DecisionList.tsx:57,192-196`; stored badge `:317`; legacy dialog `DecisionDetail.tsx:71`;
  footer `SlateView.tsx:490`.
- **Wrong:** on a mixed board the "Gates" column contains kickoff times for legacy rows;
  "Stored" and a Dec-15 "Server time at load" under a Nov-22 run invite misreading.
- **Fix:** badge → `Older save` (Jargon table sentence in dialog); mixed boards keep one
  header word — use "Gates / kickoff" or render legacy kickoff muted with sr prefix
  "Kickoff (older save): …"; drop footer into Data notes.
- **Files:** `web/src/features/slate/DecisionList.tsx`, `web/src/features/slate/DecisionDetail.tsx`, `web/src/features/SlateView.tsx`.

### SLATE-20 — P3 — Tab/dialog/search accessibility polish

- **Evidence:** tabs without panels `TabBar.tsx:91-121`; dialog focuses Close first
  `DetailDialog.tsx:50`; search matches slip/comment (`format.ts:213-214`) but highlight
  renders only in selection text (`DecisionList.tsx:298-311`) and placeholder says
  "Team or player" (`SlateView.tsx:375`); `/` + j/k shortcuts exist with no visible hint
  (`SlateView.tsx:196-233`).
- **Wrong:** ARIA tab semantics promise panels that don't exist; a comment-only search match
  shows no highlight anywhere; keyboard shortcuts are undiscoverable.
- **Fix:** either wire `aria-controls`→board region ids or switch sport/league/view controls
  to `radiogroup`/pressed buttons; focus the dialog title (`tabIndex={-1}`) on open; placeholder
  `Search teams, players, slips…` plus a visible `/` hint; highlight market cell matches too.
- **Files:** `web/src/components/TabBar.tsx`, `web/src/components/SegmentedControl.tsx`,
  `web/src/components/DetailDialog.tsx`, `web/src/features/SlateView.tsx`, `web/src/features/slate/DecisionList.tsx`.

---

## Top 5 findings

1. **SLATE-01 (P1)** — Duplicate masthead/context strips push the first decision row ~60%
   down desktop and off the first phone viewport; three different labels for the same facts.
2. **SLATE-04 (P1)** — Every row/dialog is dense with unexplained jargon (Implied/Relevance/
   Verify, "Take 0.91", ticket gates); no legend exists. Exact replacement copy in the table above.
3. **SLATE-05 (P1)** — The decision dialog buries its Comment as field 10 of 10 and the
   bottom fade renders it nearly unreadable at rest on phone.
4. **SLATE-06 (P1)** — Tickets' "Copy ticket text" copies the summary and assumptions but
   **no legs** — the copied artifact isn't the bet.
5. **SLATE-07 (P1)** — On a live run, Cancel (with its charge warning) sits below a 19-league
   checklist and off the first phone viewport; the panel is also a 1-second-announcing live region (SLATE-08).
