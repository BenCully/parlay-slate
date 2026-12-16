# UI audit — Runs, New run, Compare, Saved odds, Parlay intelligence

Scope: INTEL-01/02, RUNS-01…05 (inventory `docs/ui-audit/00-inventory.md:32-43`), plus `RunProgress.tsx` which only renders inside the Slate route.
Branch: `ui-refinement-plan`. Evidence: `docs/ui-audit/shots/{intel,runs,runs-new,compare,saved-odds}/` at 1440/834/390.

**Method / ground rules honored.** Fake server `http://127.0.0.1:5173` (`scripts/e2e-server.ts`, `PARLAY_ENGINE=fake`, up, HTTP 200) was read-only except: (1) Intel **Load slip** was pressed on the fake engine — free server fetch of a captured fixture (`intelligence/fake.ts:55-60`), no book/model call; (2) New-run Risk was filled with 0 / 25 (preset click) / 50 / 100 / 101 and screenshotted — **Start analysis was never pressed**; (3) Compare pickers were set to the two valid fake runs. **Analyze parlay was never pressed** — only its enabled/disabled/unconfigured states were photographed. No gate value, default, ticket rule, or risk behavior is proposed for change anywhere below; risk-50 output must stay identical. New shots added this pass: `intel/{1440,834,390}-loaded.png`, `intel/{1440,834,390}-editor.png`, `intel/1440-unconfigured.png`, `runs-new/{1440-risk-presets,1440-risk-invalid,1440-risk0-bottom,1440-risk100-bottom,834-risk,390-risk}.png`, `compare/{1440-populated,1440-populated-cards,390-populated,1440-distinct-attempt}.png`.

Severity: P0 = blocks core task · P1 = core task materially broken at a supported width/state · P2 = friction/misunderstanding on core task · P3 = polish/consistency.

---

## 1. Parlay intelligence (`/parlay-intelligence`, `/:slipId`) — INTEL-01/02

**Purpose.** Preview an external book slip for free, optionally fix its legs, then optionally pay for a Jev/Tail-Jev analysis (`ParlayIntelligenceView.tsx:286`).
**Primary action.** Paste → Load slip (free). Secondary paid action: Analyze parlay.
**Current hierarchy.** One column: help line → paste form (or collapsed "Loaded from…" strip) → summary card (metrics strip, headline, Model select + Analyze + Clear + Copy summary) → leg cards → Add leg → Recent slips. This is mostly right: the free preview is first, the paid button appears only after a slip loads.
**Should-be hierarchy.** Same skeleton, but: (a) help copy must not name a model the user didn't pick; (b) the paid button must carry its disabled reason where a screen reader and a sighted user both find it; (c) leg editing is where users spend time, so the editor needs plain labels and per-leg completeness cues instead of 11 raw fields; (d) Recent slips toolbar should disappear when there are no slips.

### Scores (1–5)

| Dimension | Score | Justification |
|---|---|---|
| Clarity | 3 | Free-preview vs paid-analyze is stated up front, but "Analyzing picks uses Jev" stays wrong after switching to Tail-Jev and "Vig break-even"/"Hold" are never glossed. |
| Hierarchy | 3 | Summary metrics read well at 1440, but the book name repeats three times and the raw share URL gets its own full line. |
| Density | 3 | Loaded view is airy and scannable; the open leg editor is 11 full-width fields that push everything else far down. |
| Consistency | 3 | Book chips and left-border book colors match Recent slips, but Take/Leg grades use slate vocabulary while metrics invent new terms ("Hold", "Vig break-even"). |
| Responsiveness | 4 | 390 stacks cleanly with a full-width Analyze; only flaw is the 834 Recent-slips toolbar truncating "All states" to "All state". |
| Accessibility | 2 | Disabled Analyze reasons are unlabelled siblings with no `aria-describedby`, leg checkboxes are named only "Leg 1 · NBA", and unchecked legs fade to 55% opacity. |
| Speed of core task | 3 | Paste-anywhere is fast once discovered, but nothing on the page teaches it, and fixing a leg means hunting through the raw-field editor. |

### Findings

**INTEL-01 · P2 · Disabled Analyze gives no machine-readable reason.**
Evidence: `shots/intel/1440-unconfigured.png` (Tail-Jev selected; button visibly normal, reason is a small sibling paragraph); `ParlayIntelligenceView.tsx:245,353-360`.
Wrong: `aria-label` only covers the incomplete-legs case; the unconfigured-model reason (`:358`) and the incomplete reason (`:360`) have no `id` and the button has no `aria-describedby`. The button also swaps `variant` primary→ghost when incomplete (`:353`), so disabled reads as "secondary action" instead of "blocked primary".
Fix (copy + ARIA, no behavior change): keep `variant="primary"` always; give both reason paragraphs ids (`intel-model-note`, `intel-ready-note`); set `aria-describedby` to the applicable one; extend the label. Word-for-word replacements:
- `analyzeName` when unconfigured → `Analyze parlay, Tail-Jev is not configured`
- `analyzeName` when incomplete → `Analyze parlay, complete each checked leg first` (unchanged)
Files: `ParlayIntelligenceView.tsx`, `intelligence.module.css` (remove any ghost-variant dependency).

**INTEL-02 · P2 · Header help names Jev even when Tail-Jev is selected.**
Evidence: `shots/intel/1440-unconfigured.png` (Model = Tail-Jev while help still says Jev); `ParlayIntelligenceView.tsx:286`.
COPY — replace:
> `Paste a share link from DraftKings, Hard Rock Bet, BetMGM, or FanDuel. Previewing the slip is free. Analyzing picks uses Jev.`
with:
> `Paste a share link from DraftKings, Hard Rock Bet, BetMGM, or FanDuel. Previewing the slip is free. Analyzing uses the model you pick below and may use its tokens.`
Files: `ParlayIntelligenceView.tsx:286`.

**INTEL-03 · P2 · "Add a price…" help understates what `ready()` requires, so the button stays dead with no clue.**
Evidence: `ParlayIntelligenceView.tsx:41-47,360`; blank leg defaults (`:753-783`) start with `market:'other'`, `league:null` — adding only a price still leaves Analyze disabled.
COPY — replace:
> `Add a price to each checked leg before analyzing.`
with:
> `Complete each checked leg first: selection, market, league, and American price.`
Plus: mark each failing leg in its card header (the `Needs edit` badge at `:627` exists; add the missing field names to the badge tooltip/text, e.g. `Needs edit: price, league`). Files: `ParlayIntelligenceView.tsx`.

**INTEL-04 · P2 · Leg editor exposes 11 internal fields with no guidance.**
Evidence: `shots/intel/1440-editor.png`, `shots/intel/390-editor.png`; `ParlayIntelligenceView.tsx:696-716`.
Wrong: Sport / League / Away / Home / Player / Market / Side / Line / American price / Kickoff / Selection are shown raw, two-per-row even at 1440, with no required markers, examples, or per-field errors; `Edit leg` is a bare `<summary>` that looks like body text (`intelligence.module.css:233` gives it height but no affordance). Editing `Selection` also opts out of relabelling (`:714`) while every other field relabels (`:697,727-740`), so the heading can silently desync from the fields.
Fix (labels/hints only — do not touch `composed()`/`applyLeg()` logic): rename labels word-for-word:
- `Away` → `Away team`, `Home` → `Home team`, `American price` → `American price (e.g. -150 or +130)`, `Line` → `Line (spread/total points, blank for moneyline)`, `Kickoff` → `Kickoff (Eastern)`, `Selection` → `Shown as (selection text)`.
- Add ` *` to required fields (Selection, Market, League, American price) and a one-line editor intro: `Required fields are marked *. Changes update the payout preview immediately; nothing is saved until you analyze or reload the slip.` — wait: edits persist as drafts (`:275-279`), so use: `Changes update the payout preview immediately and are kept on this device until you analyze, delete, or load the slip again.`
- Style `summary` as a ghost button (`Edit leg` / `Hide leg editor`).
Files: `ParlayIntelligenceView.tsx:652-659,696-716`, `intelligence.module.css:218-233`.

**INTEL-05 · P3 · Summary repeats the book three times and prints the raw share URL as a text line.**
Evidence: `shots/intel/1440-loaded.png`, `shots/intel/390-loaded.png` (URL wraps mid-token at 390); `ParlayIntelligenceView.tsx:285,324,327-328`.
Fix: title keeps book (`Parlay intelligence · FanDuel`); H2 drops the book; source line becomes `<date>` only; URL becomes a truncated mono link (CSS `max-width` + ellipsis, full URL in `title`, real `<a href>`). COPY — source line template replace:
- `` `${slip.bookLabel} · ${kickoffLabel(…)}` `` (`:327`) → `` `${kickoffLabel(…)} · saved from ${slip.bookLabel}` ``
Files: `ParlayIntelligenceView.tsx:321-328`, `intelligence.module.css:202-208`.

**INTEL-06 · P3 · "1-leg parlay" heading counts priced legs, not the slip.**
Evidence: `shots/intel/1440-loaded.png`; `ParlayIntelligenceView.tsx:238,324` (`resolvedCount` = priced legs; a 3-leg slip with 1 priced leg announces "1-leg parlay").
COPY — replace heading template:
- `` `${resolvedCount}-leg parlay` `` → `` `${checkedLegs.length}` checked leg`` (and fall back to `No priced legs yet` when `resolvedCount===0`, replacing the current notice-only branch at `:343`).
Files: `ParlayIntelligenceView.tsx:239,322-343`.

**INTEL-07 · P3 · Metric jargon + duplicated headline number.**
Evidence: `shots/intel/1440-loaded.png` ("73.3% fair chance (~1 in 1.4)" directly under a "Fair hit chance 73.3%" metric); `ParlayIntelligenceView.tsx:54-58,336-340`.
COPY replacements:
- `Vig break-even` → `Break-even chance (incl. vig)`
- `Hold` → `Book edge (hold)` with `title="What the book keeps on average, before your picks are graded"`
- Headline when no analysis: keep only the odds form — `73.3% fair chance (~1 in 1.4).` → `(~1 in 1.4 to hit)` when the fair-chance metric is already shown.
Files: `ParlayIntelligenceView.tsx:54-58,336-338`.

**INTEL-08 · P3 · Paste-anywhere is invisible.**
Evidence: behavior at `ParlayIntelligenceView.tsx:102-115`; no hint anywhere in `shots/intel/1440.png`.
Fix: add under the book chips (`:301-306`) COPY:
> `Tip: you can paste a book link anywhere on this page — it will fill this box and open it.`
Files: `ParlayIntelligenceView.tsx:289-307`.

**INTEL-09 · P3 · Recent slips toolbar truncates at tablet width and stays live when empty.**
Evidence: `shots/intel/834.png` ("All state"); empty toolbar over "No saved slips yet." in `shots/intel/1440.png`; CSS `intelligence.module.css:372-375` forces `flex-wrap:nowrap` ≥730px.
Fix: drop the nowrap rule below 1100px (let pickers wrap); hide the toolbar when `slips.length===0` (`:544` empty state already covers it).
Files: `ParlayIntelligenceView.tsx:502-545`, `intelligence.module.css:263-275,372-375`.

**INTEL-10 · P3 · Leg checkbox accessible name and unchecked-leg dimming.**
Evidence: `ParlayIntelligenceView.tsx:618-621`; `intelligence.module.css:190` (`.dim{opacity:.55}`).
Wrong: checkbox is announced as "Leg 1 · NBA, checkbox" with no include/exclude meaning, and the legs most likely to be re-enabled are rendered at 55% opacity.
Fix: `aria-label={\`Include leg ${index+1}: ${leg.selectionLabel}\`}`; change `.dim` to strike the pick line only (keep card text ≥ .75 opacity).
Files: `ParlayIntelligenceView.tsx:618-621`, `intelligence.module.css:190,192`.

**INTEL-11 · P3 · Delete confirmation understates a destructive action.**
Evidence: `ParlayIntelligenceView.tsx:481-489` — inline "Delete this slip?" with Delete/Cancel both ghost; the current-slip case navigates away (`:413-417`) with a `role="status"` deleted message (`:315-319`, that part is good).
COPY — replace `Delete this slip?` with `Delete this slip for good?` and render the confirm `Delete` as the card's only filled button.
Files: `ParlayIntelligenceView.tsx:481-489`, `intelligence.module.css:239-245,311-318`.

Verified good (no change): free/paid split in help (modulo INTEL-02), uncheck-recalc via `quoteSlip` (`:222-230`, metrics have `aria-live="polite"` `:331`), weakest/longshot badges (`:623-624`), dead reads grouped under one `<details>` (`:534-539`), deleted-slip state announces via `role="status"` (`:316`).

---

## 2. Runs catalog (`/runs`) — RUNS-01/02

**Purpose.** Find a past run and open / review / compare it.
**Primary action.** Open a run card (secondary: start a new run — currently unreachable from this page, RUNS-01).
**Current hierarchy.** Title + jargon help → three URL-backed selects → masonry cards (title, status+scope, id-nature line, counts, mono id, usage, four ghost actions).
**Should-be hierarchy.** Title row with a **New run** primary button at right → plain-language help → filters → cards whose title is unambiguous and whose **Open** is the one filled action.

### Scores

| Dimension | Score | Justification |
|---|---|---|
| Clarity | 3 | Take/favorite/ticket counts are plain, but "Immutable id · kept" / "Alias last · current alias" explain nothing to a reader. |
| Hierarchy | 2 | All four card actions are identical ghosts and there is no New run button, so the page's main job (open the right run) has no visual anchor. |
| Density | 3 | Cards are compact, but at 1440 two cards occupy the left half and the masonry leaves the right half empty (`shots/runs/1440.png`). |
| Consistency | 3 | Status badges print raw lowercase enums ("succeeded") while the filter beside them says "Succeeded". |
| Responsiveness | 4 | 390 stacks one card per row with all actions reachable; 834 is fine apart from wasted width. |
| Accessibility | 3 | Selects are labelled and URL-backed, but the mono run id is a `<code>` wall of hex with no sr-friendly splitting on narrow screens. |
| Speed of core task | 3 | Filters are instant and shareable, but two same-minute runs have identical titles, forcing a read of the hex id to tell them apart. |

### Findings

**RUNS-01 · P1 · No way to start a new run from `/runs`.**
Evidence: `RunHistory.tsx:127-152` (header ends at Clear filters); `shots/runs/1440.png`; the only `/runs/new` links in `web/src` are SlateRoute states (`SlateRoute.tsx:85,103,265,355`) and Saved-odds Replay (`SavedOddsView.tsx:72`).
Fix: header row — title/help left, primary `ButtonLink` to `/runs/new` labelled `New run` right (same pattern as the slate page's top-right New run, `shots/slate-run/1440.png`).
Files: `RunHistory.tsx:127-152`.

**RUNS-02 · P2 · Card titles collide for same-minute runs.**
Evidence: `shots/runs/1440.png` — both cards titled `Nov 22, 1:00 PM EST · Jev · All books`; `RunHistory.tsx:65-75` has no disambiguator, while Compare already appends the id's last 4 chars (`ComparePage.tsx:437-442`).
Fix: append `· ${run.id.slice(-4)}` to `cardTitle()` output, matching Compare's `runOption`.
Files: `RunHistory.tsx:65-75`.

**RUNS-03 · P2 · Card help copy is operator jargon.**
Evidence: `shots/runs/1440.png` ("Immutable id · kept · Odds 23 days old", "Alias last · current alias"); `RunHistory.tsx:130,164-166`.
COPY replacements:
- Page help (`:130`): `Immutable run ids stay after a same-day snapshot is replaced. Archived files stay in this list.` → `Every run keeps its own permanent link, even after a newer run replaces today's slate. Replaced runs stay in this list.`
- Card line (`:165`): `Immutable id · kept` → `Kept copy — this run's link never changes`; `Alias last · current alias` → `Today's current run`.
Files: `RunHistory.tsx:130,164-166`.

**RUNS-04 · P2 · Usage line uses three different vocabularies.**
Evidence: `RunHistory.tsx:56-62`; `shots/runs/1440.png` shows `Usage not recorded` on both fake cards.
COPY replacements in `usageLine()`:
- `Usage not recorded` → `Token usage not recorded for this run`
- `` `${input} in · ${output} out tokens` `` → `` `${input} in · ${output} out (${modelLabel} tokens)` `` (pass `run.modelLabel`)
- `Usage recorded` → `Token usage recorded`
Files: `RunHistory.tsx:56-62,172`.

**RUNS-05 · P3 · Status badge prints the raw enum.**
Evidence: `shots/runs/1440.png` (`succeeded`, `stored` lowercase pills); `RunHistory.tsx:17-25,161` — the filter labels already exist in the same file.
Fix: render `STATUS_OPTIONS` label instead of `run.status`.
Files: `RunHistory.tsx:17-25,161`.

**RUNS-06 · P3 · Open is not visually primary; Compare wraps alone at 1440.**
Evidence: `shots/runs/1440.png` (Compare drops to a second row by itself); `RunHistory.tsx:174-185` — four identical ghost buttons.
Fix: `Open` uses default (filled) `ButtonLink` variant; Copy id / Review / Compare stay ghost. Do not change routes or the corrupt-file hiding (`:176-184`).
Files: `RunHistory.tsx:174-185`.

Verified good: URL-backed filters + Clear filters (`:78-103`), corrupt files stay readable with a plain error line and no dead actions (`:173,176-184`, test `RunHistory.test.tsx:183`), filtered-empty vs never-any empty copy (`:189`), skeleton + error refetch (`:124-125`).

---

## 3. New run (`/runs/new`) + Run progress — RUNS-03

**Purpose.** Configure and start a (paid) slate run; visually confirm exactly what will be spent/run before submitting.
**Primary action.** Start analysis (paid). Everything else is setup.
**Current hierarchy.** Help line → Mode cards → day field (conditional) → Model/Source → Scope (16 league checkboxes + search) → Risk number + presets → props/fresh checks → sticky Summary aside (right, desktop) → Start analysis bottom-left of the main column.
**Should-be hierarchy.** Same fields, but: single-column below ~1024px (no 300px aside squeezing the form); Scope collapsed by default; Risk explains its consequence next to the number; token line + Start button live together in the Summary (desktop sticky / mobile sticky bottom bar).

### Scores

| Dimension | Score | Justification |
|---|---|---|
| Clarity | 2 | Mode hints are good, but Risk is a bare number with no consequence text at 0, 50, or 100, and Scope's empty state ("All sports") reads like "none picked". |
| Hierarchy | 2 | The paid CTA sits bottom-left while its context (Summary + token line) sticks top-right; on phones the Summary physically separates the checkboxes from the button. |
| Density | 2 | Sixteen scope checkboxes stand between Mode and Risk, pushing the two decisions that matter most below the fold at every width. |
| Consistency | 3 | Preset names match the TUI (test `NewRunForm.test.tsx:199`), but tier words (Conservative/Balanced/Aggressive) never appear in Summary, only digits. |
| Responsiveness | 1 | At 834px the form is crushed into a ~330px column beside the 300px Summary and mode-card text shreds word-per-line (`shots/runs-new/834.png`). |
| Accessibility | 3 | Radios are real radios in labelled cards and Risk errors use `role="alert"`, but the invalid field lacks `aria-invalid`/`aria-describedby` and preset pressed state is invisible. |
| Speed of core task | 2 | Defaults are one-click startable, but reaching Risk/Start means scrolling past the entire scope list, and an unconfigured model still allows submit (RUNS-09). |

### Findings

**RUNS-07 · P1 · Tablet (834px) layout is broken.**
Evidence: `shots/runs-new/834.png` — "Uses / each / sport's / normal / window" one word per line inside ~95px mode cards, Summary aside overlapping the right edge; `runs.module.css:1-7` (grid `1fr 300px` until 720px), `:34-38` (mode cards stay 3-up until 720px, `:210`).
Fix (CSS only):
```css
@media (max-width: 1023px) {
  .form { grid-template-columns: minmax(0,1fr); }
  .form .summary[data-sticky] { position: static; }
}
@media (max-width: 560px) { .modeCards { grid-template-columns: minmax(0,1fr); } } /* move up from 720px block */
```
Summary then renders full-width below fields (as it already does at 390, `shots/runs-new/390-risk.png`) instead of beside a crushed form.
Files: `web/src/features/runs/runs.module.css:1-14,34-38,101-124,207-213`.

**RUNS-08 · P1 · Start button is separated from its Summary/token context.**
Evidence: `shots/runs-new/1440-risk-presets.png` (Summary top-right, token line inside it; Start bottom-left after a long scroll); `shots/runs-new/390-risk.png` (Summary panel sits between checkboxes and the off-screen button); `NewRunForm.tsx:291-312`.
Fix: move the submit button (and its pending/error text `294-312` block) inside the Summary aside on desktop; on ≤720px render a sticky bottom bar containing token line + Start. Disabled conditions unchanged.
Files: `NewRunForm.tsx:291-312`, `runs.module.css:101-144`.

**RUNS-09 · P2 · Unconfigured model does not disable Start (unlike Intel).**
Evidence: `NewRunForm.tsx:309` — disabled = pending ∨ activeRun ∨ !riskValid; model configuration is never consulted, though the copy exists at `:253,302-304`. Verified live: selecting Tail-Jev on the fake server shows "Missing server configuration: AUTOJEV_URL, AUTOJEV_API_KEY. Values stay in .env." in Summary while Start stays enabled (capture log; `shots/runs-new/1440-risk-presets.png` shows the enabled button pattern).
Fix: add `|| Boolean(selectedModel && !selectedModel.configured)` to the disabled expression and `aria-describedby` pointing at the missing-config line (give it an `id`). COPY — replace summary line (`:303`):
> `Missing server configuration: {missing}. Values stay in .env.`
with:
> `{label} isn't set up on this server yet (missing {missing}). Start is disabled until it is.`
Files: `NewRunForm.tsx:188,302-311`. (No gate/risk change; submit gating only.)

**RUNS-10 · P2 · Risk has no consequence copy at any value.**
Evidence: `shots/runs-new/1440-risk0.png`, `1440.png`, `1440-risk100.png` — Summary Risk digit is the only change; `NewRunForm.tsx:200-207,263-277` renders no descriptive text under the field or presets.
Fix (display only — read the already-resolved policy from `shared/risk.ts`; propose no values): under the presets add a live line templated from the resolved policy, e.g. COPY (template, numbers come from `resolveRiskPolicy(riskNumber)` at runtime — do not hardcode):
> `Risk {n} ({tierWord}): stricter favorites, {tickets} tickets of {minLegs}–{maxLegs} legs. Risk 50 (Balanced) is the usual setting; changing it never carries over to your next run.`
And in Summary, replace the bare digit (`:205`) with `{n} · {tierWord}` once a preset matches, else `{n}`.
Files: `NewRunForm.tsx:205,263-277`. Must stay display-only; risk-50 resolved output identical.

**RUNS-11 · P2 · Scope list buries Risk + Start; empty selection reads as "none".**
Evidence: `shots/runs-new/1440.png` (scroll ends mid-Soccer, Risk off-screen); `NewRunForm.tsx:54-112,262`; the "All sports" caption is a 13px help line under the list (`:109`).
Fix: wrap `ScopePicker` groups in a closed-by-default `<details>` whose summary reads `Scope: All sports` / `Scope: {n} leagues picked` (COPY), keeping search + checkboxes identical when open. Empty-selection semantics (`leagueScope`, `:42-48`) unchanged.
Files: `NewRunForm.tsx:54-112,262`, `runs.module.css:78-94`.

**RUNS-12 · P3 · Preset pressed state is invisible; invalid Risk lacks ARIA wiring.**
Evidence: `shots/runs-new/1440-risk-presets.png` (Balanced 50 at default 50 is indistinguishable from its neighbors despite `aria-pressed` at `NewRunForm.tsx:272`); invalid state shot `shots/runs-new/1440-risk-invalid.png` (Summary shows "Invalid", alert is good) but input has no `aria-invalid`/`aria-describedby` (`:264,277`).
Fix: accent ring on `[aria-pressed="true"]` preset buttons; add `aria-invalid={!riskValid}` + `aria-describedby` → alert id on the Risk input. COPY unchanged: `Risk must be a whole number from 0 to {riskMax}.`
Files: `NewRunForm.tsx:263-277`, `runs.module.css:17`.

**RUNS-13 · P3 · Mode card hints: one vague, one tautological.**
Evidence: `NewRunForm.tsx:17-21`; `shots/runs-new/1440.png`.
COPY replacements:
- Current slate hint `Uses each sport's normal window.` → `Today's games, each sport's usual window.`
- One Eastern day hint `One Eastern day, midnight to midnight.` → `One calendar day in Eastern time, midnight to midnight — pick the day below.`
- Keep Saved odds replay hint as-is (it correctly says evidence is current, not a backtest).
Files: `NewRunForm.tsx:18-20`.

**RUNS-14 · P2 · Run progress panel: ticking clock inside a live region; two different percents.**
Evidence (code-only — starting even a fake run via Start is prohibited by this audit's ground rules; panel owned jointly with SLATE-12): `RunProgress.tsx:96` (`role="status"` on the whole banner), `:66-71` (1s interval re-render), `:116-118` (Elapsed text inside the live region), `:12-16` vs `:84,101-114` (snapshot percent in `progressLabel` and roster percent on the bar can disagree on one panel), `:136` (disconnect message has no `role="alert"`) vs `:138` (cancel error does).
Fix: put `aria-live="off"` on the elapsed `<p>` (keep it visible); keep exactly one percent — the roster/bar percent — and drop the percent from `progressLabel`; add `role="alert"` to the disconnect line. No copy change to the charge warning (`:142`, which is correctly explicit: "A model request that already started can still be charged. Completed boards stay.").
Files: `RunProgress.tsx:12-16,95-118,135-138`.

Verified good: opening/editing costs nothing and says so (`:212`), token line names the chosen model (`:188,301`), replay caveat repeats in-form (`:283`), Risk URL-prefill deliberately ignored (`:127-128,141-143` — matches AGENTS "never a remembered value"), invalid Risk disables Start (verified live at 101: alert + `disabled=true` + Summary "Invalid"), busy state offers Attach (`:213`) instead of a second start.

---

## 4. Compare (`/compare`) — RUNS-04

**Purpose.** See whether two saved runs agree, and where they don't, without paying for anything.
**Primary action.** Pick Left + Right.
**Current hierarchy.** Help → Filter runs → Left/Right selects → (mismatch lines) → agreement sentence → partition bar → counted legend → per-sport rollup table → state chips → confidence caption → grouped cards (disagreements first under All).
**Should-be hierarchy.** Same data, less scaffolding: mismatch/agreement as one labelled note; hide zero-count legend/chips/rollup rows entirely; cards present each side as stacked tokens (selection / action badge / price+line / confidence) instead of one run-on line.

### Scores

| Dimension | Score | Justification |
|---|---|---|
| Clarity | 3 | The agreement-rate sentence is precise, but three stacked plain sentences (two mismatch lines + agreement reason) blur which is the verdict. |
| Hierarchy | 2 | In the captured comparison, 6 of 7 legend entries, 5 of 7 chips, and the whole rollup table are zeros competing with the one real signal ("One missing 6"). |
| Density | 3 | Grouped cards are readable, but each "Missing" side wastes half a card and side text wraps mid-phrase on the last card. |
| Consistency | 3 | State words match the legend/chips, yet card actions print lowercase `take/pass/lean` against the slate's Take/Pass badges. |
| Responsiveness | 3 | 390 stacks Left over Right correctly, but the chip row clips off-screen and the partition legend wraps to three ragged lines. |
| Accessibility | 3 | Changed tokens use weight+underline, never color alone (`compare.module.css:124-130`), but partition segments rely on hover `title` and zero-value chips remain focusable buttons. |
| Speed of core task | 3 | URL preselect from a Runs card is one click, but a stale/invalid preselect silently errors (COMP-03) and same-run preselect displays two identical picks. |

### Findings

**COMP-01 · P1 · Zero-count scaffolding dominates a degenerate comparison.**
Evidence: `shots/compare/1440-populated.png` — "No rows were comparable" above a grey slab bar, legend `Agreed 0 · Comparable, disagreed 0 · … · One missing 6 · …`, rollup table 0/0 × 2 sports, chips with five `0`s; `ComparePage.tsx:191-209,319-359`.
Fix: filter `partition`, `chips`, and `sportRollup` to count>0 before render; when `comparable===0`, skip the bar + rollup and show only the agreement-reason line plus non-zero chips.
Files: `ComparePage.tsx:191-209,319-384`.

**COMP-02 · P2 · Mismatch lines and agreement reason are three unlabelled paragraphs.**
Evidence: `shots/compare/1440-populated.png` ("The odds days differ." / "The saved sports differ." / "No rows were comparable, so agreement is not shown."); `ComparePage.tsx:317-318`.
Fix: wrap in one labelled note. COPY structure:
> `These runs aren't directly comparable —`
> `• The odds days differ.`
> `• The saved sports differ.`
> `No rows were comparable, so no agreement rate is shown.`
(agreement reason text itself comes from the server/`agreementText` `:488-492`; only the framing changes.)
Files: `ComparePage.tsx:317-318`.

**COMP-03 · P1 · Stale/invalid preselect shows blank Right and a generic error; same-run preselect looks chosen.**
Evidence: `shots/compare/1440-distinct-attempt.png` (`?left=run_e2e0…&right=file_4ec9…` → Right select displays "Choose", body shows "The comparison could not be read. / Try again"); pre-existing `shots/compare/1440.png` (both selects display the same run while the hint says "Choose a left run and a right run."). Cause: `ComparePage.tsx:116-130` enables the query on raw URL strings; `:139` filters invalid runs out of `validRuns`, so the preselected id has no `<option>` and the select renders empty while state still queries.
Fix: once `allRuns` loads, if a preselected id is absent from `validRuns`, clear it and show COPY: `That run isn't in the list — it may be corrupt or deleted. Choose a left and right run.`; when `left===right`, replace the hint (`:280`) with COPY: `Pick two different runs — Left and Right are the same.` and render Left's current value as-is (disable Right's duplicate option already happens at `:169`).
Files: `ComparePage.tsx:116-147,165-174,280,309-310`.

**COMP-04 · P2 · Card sides are run-on token soup.**
Evidence: `shots/compare/1440-populated-cards.png` last card ("… lean -115 Over · prop" wraps, "Confidence 0.72" orphaned at right edge); `shots/compare/390-populated.png`; markup at `ComparePage.tsx:445-486` concatenates label/action/price/line/confidence spans. Action words print lowercase raw (`take`, `pass`, `lean`) vs slate badges `Take/Pass`.
Fix: stack per side — line 1 selection (with crest), line 2: action `Badge` (capitalized via existing slate labels) + price + line tokens, line 3: `Confidence 0.91` muted. Preserve `<mark class="diff">` behaviour exactly (`:455-480`, `compare.module.css:124-130`).
Files: `ComparePage.tsx:445-486`, `compare.module.css:150-166`.

**COMP-05 · P3 · "Filter runs" filters silently with no example or count.**
Evidence: `ComparePage.tsx:285-295`; both empty and populated shots show a bare box.
COPY: placeholder → `Filter by model, day, or id — e.g. e2e0`; add visually-hidden live count `{n} runs shown`.
Files: `ComparePage.tsx:285-308`.

**COMP-06 · P3 · Confidence caption floats far from the cards it explains.**
Evidence: `shots/compare/1440-populated.png` (caption above the list, cards below chips); `ComparePage.tsx:385` — caption text itself is correct and should keep its exact wording: `Confidence is confidence in the verdict, not a win probability.`
Fix: move it directly under the legend (still above cards) or into the first card group header; keep wording.
Files: `ComparePage.tsx:385`.

Verified good: Left≠Right enforced in both selects (`:169,305`), disagreements-first ordering within groups under All (`:30-37,236-242`), changed-token marking is weight+underline only, legend always carries text counts beside the bar (never color-alone), Show-more appends whole league groups (`:246-257`).

---

## 5. Saved odds (`/saved-odds`) — RUNS-05

**Purpose.** Browse locally saved odds days by source and replay one into the New-run form (fetches nothing).
**Primary action.** Replay a day.
**Current hierarchy.** Help → per-source sections (fixed order: All books, FanDuel, DraftKings, BetMGM, Caesars, The Odds API, then unknowns) → day cards (ISO day heading, league·games chips, prop-file count, ghost Replay).
**Should-be hierarchy.** Same grouping, but day headings in the same human format as Runs cards, chips that read as text ("NFL · 3 games", "F1 · no games") and are not focusable, F1 note printed once per page.

### Scores

| Dimension | Score | Justification |
|---|---|---|
| Clarity | 3 | "Fills the replay form and fetches nothing" is admirably explicit, but "prop files" and raw sport keys in chip tooltips are storage-speak, not user language. |
| Hierarchy | 3 | Source sections read top-down in a sensible fixed order, though each section repeats the identical F1 note. |
| Density | 3 | Day cards are compact; with several sources the page becomes a long scroll with no jump links. |
| Consistency | 2 | Day headings are raw `YYYY-MM-DD` here while Runs cards human-format the same days (`Nov 22`). |
| Responsiveness | 4 | Empty state and card layout hold at 390; Replay goes full-width under 730px (`odds.module.css:61-64`). |
| Accessibility | 2 | Every league chip is a focusable `<li tabindex=0>` whose only extra info is a hover/focus tooltip — keyboard users tab through dozens of non-actions. |
| Speed of core task | 4 | One click from day card to a prefilled replay form with the correct source; nothing is fetched until the user starts. |

### Findings

**ODDS-01 · P2 · Day headings use raw ISO dates, unlike every other catalog.**
Evidence: `SavedOddsView.tsx:59` (`{day.day}` → `2026-11-22`, fixture `SavedOddsView.test.tsx:20-44`); Runs uses `dayLabel()` (`RunHistory.tsx:71-72`).
Fix: render `dayLabel(day.day)` as the heading; keep the ISO value available via `title` or sr-only text for the replay URL.
Files: `SavedOddsView.tsx:59`, `features/format.ts` (existing helper).

**ODDS-02 · P2 · League chips are focusable non-interactive elements with tooltip-only content.**
Evidence: `SavedOddsView.tsx:60-68` (`tabIndex={0}`, `title={slate.sport}` raw key like `americanfootball_nfl`); `odds.module.css:37-59` (hover/focus `::after` tooltip; `.keyEmpty` is color-dim only at `:37-40`).
Fix: remove `tabIndex` and `title`; chip text becomes COPY templates:
- games>0: `{leagueLabel} · {games} games` (`1 game` singular)
- games=0: `{leagueLabel} · no games` (keep dim styling as a bonus, text now carries it)
Files: `SavedOddsView.tsx:60-68`, `odds.module.css:23-59`.

**ODDS-03 · P3 · F1 note repeats once per source section.**
Evidence: `SavedOddsView.tsx:53-55` renders `group.f1Note` in every `SourceSection`; the test currently locks this in (`SavedOddsView.test.tsx:87` expects it twice for two sources). Note text from server (`server/app.ts:786`): `Formula 1 prices stay on FanDuel, including when this day was saved from another source.`
Fix: render the note once — under the page help (`:94`) when any section has it — and update the test expectation. Keep the sentence word-for-word.
Files: `SavedOddsView.tsx:50-55,91-99`, `SavedOddsView.test.tsx:69-93`.

**ODDS-04 · P3 · "prop files" count is storage language and always shown.**
Evidence: `SavedOddsView.tsx:70` (`{day.props} prop files.` — including `0 prop files.` per fixture `:39`).
COPY replacements: `{n} prop slates saved` / `{props===1 ? '1 prop slate saved' : …}`; hide the line when 0.
Files: `SavedOddsView.tsx:70`.

**ODDS-05 · P3 · Page help says the same thing twice.**
Evidence: `shots/saved-odds/1440.png`; `SavedOddsView.tsx:94`.
COPY — replace:
> `Opening a day fills the replay form and fetches nothing. Reading this page does not call a book.`
with:
> `Replay fills the New run form with this day's saved prices. Nothing is fetched or called until you start a run.`
Files: `SavedOddsView.tsx:94`.

**ODDS-06 · P3 · Multi-source pages have no way to jump between sources.**
Evidence: `SavedOddsView.tsx:50-79,95-99` — sections stack in `cardFrame`; with up to six sources this is a long scroll.
Fix: when `groups.length>1`, render a sticky chip row of source names linking to section `id`s (plain anchors, no JS state).
Files: `SavedOddsView.tsx:90-100`, `odds.module.css:10-15`.

**Evidence limit (ODDS-01 in inventory terms — no screenshot possible this pass).** All three fake-server shots show only the empty state (`shots/saved-odds/{1440,834,390}.png`: "No saved odds yet. A slate run stores prices in the local cache."). The fake engine's odds dir is an empty temp dir (`scripts/e2e-server.ts:236`), and this audit does not reseed/restart the shared fake server. Populated-state findings above are therefore grounded in code + the component-test fixture (`SavedOddsView.test.tsx:16-44`), which is why ODDS-02/03 are phrased as markup fixes rather than visual claims. Recommend one seeded shot (2 sources × 2 days, incl. a 0-game league) before/after fixing ODDS-01…03.

Verified good (code/test): fixed source order with unknowns alphabetical after (`SavedOddsView.tsx:21-48`, test `:69-87`), Replay carries `mode/oddsDay/source` and is the only action (`:72`), error state retries without calling a book (`:89`).

---

## Copy flags summary (word-for-word)

| Where | Current | Replace with |
|---|---|---|
| Intel help `:286` | `Analyzing picks uses Jev.` (in full sentence) | `Analyzing uses the model you pick below and may use its tokens.` |
| Intel incomplete `:360` | `Add a price to each checked leg before analyzing.` | `Complete each checked leg first: selection, market, league, and American price.` |
| Intel metrics `:337-338` | `Vig break-even` / `Hold` | `Break-even chance (incl. vig)` / `Book edge (hold)` |
| Runs help `RunHistory.tsx:130` | `Immutable run ids stay after a same-day snapshot is replaced. Archived files stay in this list.` | `Every run keeps its own permanent link, even after a newer run replaces today's slate. Replaced runs stay in this list.` |
| Runs card `:165` | `Immutable id · kept` / `Alias last · current alias` | `Kept copy — this run's link never changes` / `Today's current run` |
| Runs usage `:57-61` | `Usage not recorded` etc. | `Token usage not recorded for this run` / `{in} in · {out} out ({model} tokens)` |
| New run missing `:303` | `Missing server configuration: {missing}. Values stay in .env.` | `{label} isn't set up on this server yet (missing {missing}). Start is disabled until it is.` |
| New run mode `:18-19` | `Uses each sport's normal window.` / `One Eastern day, midnight to midnight.` | `Today's games, each sport's usual window.` / `One calendar day in Eastern time, midnight to midnight — pick the day below.` |
| Compare empty-id (new) | *(generic server error shown)* | `That run isn't in the list — it may be corrupt or deleted. Choose a left and right run.` |
| Compare same-pick `:280` | `Choose a left run and a right run.` | (when equal) `Pick two different runs — Left and Right are the same.` |
| Saved odds help `:94` | two-sentence duplicate | `Replay fills the New run form with this day's saved prices. Nothing is fetched or called until you start a run.` |
| Saved odds props `:70` | `{n} prop files.` | `{n} prop slates saved` (hidden at 0) |

Untouched per ground rules: Take/Lean/Pass/flip wording, all gate numbers (0.60 favorite / 0.80 verify at risk 50), ticket sizes/counts, preset values 25/50/75, and `shared/risk.ts`.

---

## Top 5 fixes

1. **RUNS-07 (P1) — Fix the 834px New-run layout.** Single-column form ≤1023px; mode cards stop shredding word-per-line (`shots/runs-new/834.png`, `runs.module.css:1-7,34-38,210`).
2. **RUNS-09 (P2) + RUNS-08 (P1) — Make Start trustworthy and findable.** Disable Start when the chosen model is unconfigured (with the reason wired via `aria-describedby`), and move Start into the Summary/sticky bar so its token context travels with it (`NewRunForm.tsx:291-312`).
3. **COMP-03 (P1) — Handle stale Compare preselects.** Validate `?left=&right=` against loaded valid runs; explain instead of a blank select + "could not be read" (`shots/compare/1440-distinct-attempt.png`, `ComparePage.tsx:116-147`).
4. **RUNS-01 (P1) + RUNS-02 (P2) — Give `/runs` a primary action and unambiguous titles.** Add the New run button; append the 4-char id suffix to card titles like Compare already does (`RunHistory.tsx:65-75,127-152`).
5. **INTEL-01/03 (P2) — Make disabled Analyze self-explaining.** Persistent primary styling, `aria-describedby` reasons for both unconfigured and incomplete states, and complete-the-leg copy that matches what `ready()` actually requires (`ParlayIntelligenceView.tsx:41-47,245,353-360`).
