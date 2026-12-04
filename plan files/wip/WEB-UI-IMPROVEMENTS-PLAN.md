# Web UI improvements

Prepared December 2, 2026. These are recommendations for the browser app. They are not the bugs in `APP-BUG-PLAN.md`. Fix a bug there first when a row below says it depends on one. Do not start this list until that row's dependency is done.

Nothing here changes the 0.60 favorite gate, the 0.60 rerank gate, the 0.80 verify gate, or the slip words. Do not press Analyze or Start analysis against a live model. The fake engine is the one used by `npm run test:e2e`.

## Progress

All rows are done except the four blocked below. Working on this branch, no commits; the rows through 23 landed in commit b9b7b6a, and rows 24 to 26 sit uncommitted with `SlateRoute`'s stable run panel.

Blocked until APP-BUG-PLAN lands its findings: row 6 (finding 6), row 7 (findings 8 and 19), row 15 (finding 9's rail measurement), row 21 (finding 22's prop join, which the current key still merges). Those findings landed on `finish-plans-12-03-26` (tip 4aed0da), and the four rows landed on the same branch the same day.

Update this list in the same turn as the code. `Not started` means untouched. `In progress` names what is left. `Done` names the UTC date and what landed. A status edit does not get a changelog entry. A visual or behavior change does.

### Quick

1. Page title follows the screen. Done 2026-12-03. `AppShell` sets `document.title` from the path: Slate, Parlay intelligence, Runs, New run, Compare, Saved odds, Settings, and `Run` plus the last six characters of the id on `/runs/:id`.
2. Favicon. Done 2026-12-03. `web/public/favicon.svg` redraws the AppShell mark in the mint, with a dark tile from the theme color, and `apple-touch-icon.png` is that tile at 180.
3. "3 of 9 shown". Done 2026-12-03. `SlateView` prints `1 of 9 shown` when a search or an action filter is on, and keeps `9 shown` unfiltered.
4. Reset stays hidden until a filter is on. Done 2026-12-03. The button renders only when `q` or `action` is set.
5. An empty board names the league and the view. Done 2026-12-03. The unfiltered empty state says `NFL has nothing on Props.`; the filtered sentence stays.
6. Count chips set the action filter. Done 2026-12-03. Each Take, Lean, Pass, and No call chip is a button that sets the action select to that value with `aria-pressed` when it matches; a second press clears. The Tickets chip stays text. Test in `SlateRoute.test.tsx`.
7. Compare explains itself, and each run option names the day. Done 2026-12-03. With a select still empty the page says `Choose a left run and a right run.` instead of a blank; `runOption` is now `Jev · Dec 1, 6:08 PM EST · odds Dec 1 · a1b2` — the odds day and the last four characters of the id sit after the clock.
8. A run card leads with the day, and the id can be copied. Done 2026-12-03. The card title is `Dec 1 · Jev · All books` — odds day when the summary has one, else the saved clock; the source moved up from the second line. `CopyButton` sits on `.idLine`.
9. Saved odds gets the same one-line help as the other pages. Done 2026-12-03. One sentence under the title: opening a day fills the replay form and does not fetch prices.
10. The game dialog closes from the scrim. Done 2026-12-03. A click on the dialog element whose target is the dialog closes it; the sheet and the card get the same click.
11. Copy the slip from the detail. Done 2026-12-03. `Copy slip` sits in the Slip fact; a legacy row copies its Slip cell and hides the button when there is none.
12. Slash focuses search. Escape clears it. Done 2026-12-03. `/` outside a field with the dialog closed focuses search; Escape in the field clears `q` and `action` and blurs.
13. Price and book sit in the dialog head. Done 2026-12-03. The badge, `priceText`, and `book` render under the title; the Quote and Book rows left the body.
14. New run fills today's Eastern day. Done 2026-12-03. An empty day or odds-day field defaults to today's America/New_York date; a `day` or `oddsDay` in the URL keeps its own value.
15. The in-progress banner stays under the rail. Done 2026-12-03. The in-progress banner is sticky on the phone widths, `top: calc(var(--rail-h, 0px) + 8px)`, reading the same measured rail height finding 9 publishes, with the glass backdrop so rows do not show through. On the sidebar it stays at the top of the content. Checked with `web/e2e/layout.spec.ts` at 390, 750, and 820.
16. A history run has a way back to Runs. Done 2026-12-03. A ghost `All runs` link sits above the slate on `/runs/:id`.
17. A loaded slip puts the book in the heading. Done 2026-12-03. The heading is `Parlay intelligence · FanDuel` while a slip is open; the collapsed Loaded-from line stays.
18. A game row's name is the matchup and the action. Done 2026-12-03. `aria-labelledby` points at the selection and the action badge; the crest is decorative so its initials stay out of the name.

### Medium

19. Move through the board from the keyboard. Done 2026-12-03. j, k, ArrowDown, ArrowUp, Home, and End walk the visible rows from a non-field focus; Enter opens the focused row through its own click. Tabs and selects keep their own keys.
20. Search highlights the match. Done 2026-12-03. The first match inside the selection text is a `<mark>` in the lean yellow at 30 percent; the comment never highlights.
21. Compare groups rows by sport and league. Done 2026-12-03. Each compare side now carries the sport and the league its row came from (`CompareSideSchema` and the row sides gained nullable `sport`/`league`); the view groups rows under a `Sport · League` heading, keeps the agreement sentence above the groups, and Show more appends whole groups rather than splitting a league. Agreement math is unchanged.
22. Copy the parlay summary. Done 2026-12-03. One ghost `Copy summary` writes the book, each priced checked leg, the combined price, and the fair chance line; unchecked legs stay out.
23. The rail names the sport while a run is in progress. Done 2026-12-03. The shell reads the same event stream while `activeRunId` is set, shows `Football · NFL` on the banner, and keeps the stream closed on the run page.

### End to end

24. Walk a structured slate. Done 2026-12-03. `e2e-server.ts` writes a second structured save under `runs/history/` (Football NFL and NCAA, Premier League, a take, a pass, a prop, one ticket); `web/e2e/slate.spec.ts` opens it, switches sport and league, reads the verdict in the dialog, closes from the scrim, filters to Take, and asserts the pass row is gone and nothing posted.
25. Check three widths for overflow and the dialog. Done 2026-12-03. `web/e2e/layout.spec.ts` holds 390×844, 750×340, and 820×1100 with no document overflow; the phone sheet tops 90 percent of the viewport with the six rail links inside it, and the 820 dialog is a centered card.
26. Start and cancel a fake run. Done 2026-12-03. `PARLAY_FAKE_MS` stretches the fake engine's window (the e2e server sets 4000); `web/e2e/run.spec.ts` starts from the form, sees Start locked on a fresh page, lands on the Harbor FC board, cancels inside the window, and asserts nothing left localhost.

## How an agent works this plan

Stay on the current branch. Do not commit or push unless asked. One row at a time. Mark it before leaving it.

Quick rows are copy, a label, a title, or a small control on a screen that already exists. Medium rows add a behavior someone has to learn. The end-to-end rows extend `web/e2e/` and `scripts/e2e-server.ts`. They stay on the fake engine and must not call a book, Jev, or Tail-Jev.

After a web change, run `npm run test:web` and `npm run typecheck`. After an end-to-end change, run `npm run test:e2e`. A behavior change gets one `changelog.md` entry, heading `YYYY-MM-DDTHH:MM:SSZ`.

## Quick

### 1. Page title follows the screen

`web/index.html` sets the document title to Parlay Slate for every route. Set it from `AppShell` on `location.pathname`: Slate, Parlay intelligence, Runs, New run, Compare, Saved odds, Settings, and the run id's short form on `/runs/:id`. A browser tab then says which page is open.

### 2. Favicon

The head has no icon. Draw the existing mark (`AppShell` `Mark`) as a small SVG favicon and an apple touch icon, in the mint already used for the mark. No new artwork.

### 3. "3 of 9 shown"

`SlateView` prints `${rows.length} shown`. When a search or an action filter is on, print `3 of 9 shown` so a filter that hides rows is obvious. Unfiltered, keep `9 shown`.

### 4. Reset stays hidden until a filter is on

Reset filters is always in the row. Render it only when `q` or `action` is set. The row gets shorter on a phone, which is where that button wraps today.

### 5. An empty board names the league and the view

The empty state says "Nothing is listed in this view." Name the league and the tab: "Premier League has nothing on Games." Keep the filtered sentence ("Nothing in this view matches the filter") when a filter is the reason.

### 6. Count chips set the action filter

The Take, Lean, Pass, and No call counts are text. Make each one a button that sets the action select to that value, and aria-pressed when it matches. A second press clears it. Do this after APP-BUG-PLAN finding 6, or the chip and the list will disagree on Dropped and No line.

### 7. Compare explains itself, and each run option names the day

Before both selects have a value, the page is a form and a blank. One line: "Choose a left run and a right run." `runOption` is `Jev · Dec 1, 6:08 PM EST`, so two runs in the same minute look the same. Add the odds day and the last four characters of the id. Do this with APP-BUG-PLAN findings 8 and 19, or the nicer label still only covers the first page, and Show more still skips a run.

### 8. A run card leads with the day, and the id can be copied

`RunHistory` titles the card with the model and `savedClock`. Put the odds day first when the summary has one: `Dec 1 · Jev · All books`. The 32-character id stays in `.idLine`. Add the existing `CopyButton` on that line so the id does not have to be selected by hand.

### 9. Saved odds gets the same one-line help as the other pages

Runs, Compare, and New run say that the page does not call a book. Saved odds goes straight to the cards. Add one sentence: opening a day fills the replay form and does not fetch prices. Replay stays the button it is.

### 10. The game dialog closes from the scrim

`DetailDialog` closes from Close, Escape, and the cancel event. A click on the backdrop does nothing, because a native dialog does not dismiss that way. On `click` of the dialog element, close when `event.target` is the dialog. The sheet on a phone and the card on a wider window both get the same click.

### 11. Copy the slip from the detail

`CopyButton` exists and is used for tickets. The detail prints `row.slip` as text. Put Copy next to that fact, with the label "Copy slip". A legacy row copies the slip cell when that column is present, and hides the button when it is not.

### 12. Slash focuses search. Escape clears it

On the slate, `/` moves focus to the search field when the dialog is closed and the target is not an input. Escape in that field clears `q` and `action` when they are set, and blurs the field. Escape with the dialog open still closes the dialog. Do not steal `/` from the parlay share box or the new-run form.

### 13. Price and book sit in the dialog head

The head is the matchup. The price, the book, and the action badge are in the scrolling body, so a phone sheet can open with the team and no bet. Move the badge, `priceText`, and `book` into the head, under the title. The body keeps the verdict, the two probabilities, the slip, and the comment.

### 14. New run fills today's Eastern day

Choosing "One Eastern day" or "Saved odds replay" shows an empty date input. Default it to today's America/New_York date when the field is empty and the URL did not pass `day` or `oddsDay`. A replay link from Saved odds already passes `oddsDay`. Do not overwrite that.

### 15. The in-progress banner stays under the rail

The banner is the first thing in `.workspace`. On a phone the document scrolls, so the banner scrolls away. Make it sticky, directly under the rail, using the rail's height the same way APP-BUG-PLAN finding 9 does for the column head. On the sidebar it stays at the top of the content.

### 16. A history run has a way back to Runs

Home and `/runs/:id` render the same slate. From a history run there is no control back to the list except the Runs tab, which is easy to miss once the board is open. When the path is `/runs/:id`, put a ghost "All runs" link above the title.

### 17. A loaded slip puts the book in the heading

The parlay page heading stays "Parlay intelligence" after a load. The book is a small line under it. When a slip is open, set the heading to `Parlay intelligence · FanDuel` (the `bookLabel` already on the slip). The collapsed "Loaded from FanDuel" line can stay.

### 18. A game row's name is the matchup and the action

The row is one button, and its accessible name is every cell concatenated, including the comment when that text is inside the button. Set `aria-labelledby` to the selection and the action badge. The kickoff, market, and price stay in the button for sighted reading and stay out of the name.

## Medium

### 19. Move through the board from the keyboard

The terminal moves with j and k. The browser board is a list of buttons and has no row-to-row keys. When focus is not in a field and the dialog is closed, j and ArrowDown move to the next row, k and ArrowUp to the previous, and Enter opens the dialog. Escape closes it, which it already does. Home and End move to the first and last visible row. The motion skips when the search field or a select is focused.

### 20. Search highlights the match

`matchesQuery` already checks the team, the player, the slip, and the comment. The row does not show where it matched. Wrap the matched span in `<mark>` inside the selection text only, case-insensitive, and style the mark with the existing lean yellow at low opacity so it does not fight the Take color. Do not highlight inside the comment, because the comment is not on the row.

### 21. Compare groups rows by sport and league

The result is one flat list of cards, 80 at a time. Group the rows that share a sport and a league under a heading, and keep the agreement sentence above the groups. Show more still appends 80 rows, and it appends whole groups rather than splitting a league. This is a layout over the current `CompareDto`. It does not change how agreement is calculated. APP-BUG-PLAN finding 22 is the join bug. Do that first if the groups would otherwise merge two props.

### 22. Copy the parlay summary

The extracted slip shows the book, the combined price, the fair chance, and each leg, and none of that is one copy. Add one ghost button, "Copy summary", that writes plain text: book, each checked leg on its own line, combined American price, and the fair chance line. Unchecked legs are left out. Use `CopyButton`'s copied and failed states. This does not call Analyze.

### 23. The rail names the sport while a run is in progress

The banner says a run is in progress and links to it. It does not say which sport the worker is on. `useRunEvents` already has `sport` and `league` on the run page. Lift that snapshot to the shell, or read the same event stream from `AppShell` while `activeRunId` is set, and show `Football · NFL` on the banner. Pause the stream when the run page is already open so two streams are not open for one id. Reduced motion does not apply. This is text, not a new animation.

## End to end

`npm run test:e2e` starts `scripts/e2e-server.ts`, which writes a one-row legacy slate into a temp directory and runs the API with `PARLAY_ENGINE=fake`. Playwright then hits Vite at `http://127.0.0.1:5173`. Two specs exist: `web/e2e/browse.spec.ts` opens that legacy row and the new-run form, and `web/e2e/intelligence.spec.ts` loads four fixture slips and analyzes Hard Rock through the fake. Both stay offline. The three additions below fit that harness.

### 24. Walk a structured slate

The browse spec never opens a dialog, never changes sport, and never filters, because the temp file is one legacy NFL row. Extend `e2e-server.ts` with a second structured file under `runs/history/` that has Football (NFL and NCAA) and one soccer league, a take, a pass, a prop, and one ticket. Add `web/e2e/slate.spec.ts` that opens that run, switches sport and league, opens a row, reads the verdict sentence, closes the dialog, filters to Take, and asserts the pass row is gone. Assert no POST except the ones this spec did not make. Do not click Start analysis.

### 25. Check three widths for overflow and the dialog

`intelligence.spec.ts` already measures two boxes at 390. Add `web/e2e/layout.spec.ts` that opens the structured run at 390×844, 750×340, and 820×1100. At each width assert `scrollWidth` is not greater than `clientWidth` on `documentElement`. At 390 open a game and assert the dialog is wider than 90 percent of the viewport. At 820 assert it is a centered card narrower than the viewport. At 390 assert the six rail links and Settings are inside the viewport. This locks the phone bar, the sheet, and the card without a screenshot diff.

### 26. Start and cancel a fake run

`server/fake-engine.ts` finishes in about 200ms, or returns `cancelled` when the signal aborts, and writes a Harbor FC board. It does not call a book or a model. The browse spec refuses every POST, so this needs its own file, `web/e2e/run.spec.ts`. Submit New run with the default model and source. Assert the URL is `/runs/run_…`, the progress text appears, and the Harbor FC row shows after the fake finishes. Start is disabled while that run is the active one. A second test starts a run and presses Cancel during the 200ms window, with the fake engine's timer raised through an env var if 200ms is too short to click. Assert the page says cancelled and that no request left `127.0.0.1`.
