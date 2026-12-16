# App bug plan

Prepared December 2, 2026, from the working tree. The browser app was open at `http://127.0.0.1:5173`. The saved slate on that server was one structured run: Soccer, Premier League, 9 game rows, 0 props, 0 tickets. Analyze was not pressed. No new slate was started.

This file is the list to fix. It does not change the app. Older reviews in `review.md`, `review2.md`, and `CODE-REVIEW-PLAN.md` are history. Findings below were checked against the current source.

## Progress

In progress. Working the findings on branch `finish-plans-12-03-26`; finding 14 first, then 1-13, 15-18, 20-22, 19 with 8, and the 13/23 bullets. Update this list in the same turn as the code. `Not started` means untouched. `In progress` names what is left. `Done` names the UTC date and what landed. Leave the note. A status edit in this file does not get a changelog entry. A behavior change does.

1. Parlay intelligence edits are wiped, and Analyze drops unchecked legs. Done 2026-12-03. The editor clears on a new slip id, skips the saved-slip copy while there are unsaved edits (refetch no longer re-checks legs), Analyze posts every leg with an `included` flag, the server keeps excluded legs on the saved slip, and the analysis covers only the included legs. Tests in `ParlayIntelligenceView.test.tsx` and `test/api/intelligence.test.ts`.
2. A share that comes back with no priced leg throws away the editable rows. Done 2026-12-03. BetMGM and Hard Rock `counted` return the needs-edit legs with the notice instead of an empty list. Tests in `share-resolvers.test.ts`.
3. One-word player props are read as game totals. Done 2026-12-03. A player market keeps a one-word surname as the player, so `Mahomes Over 26.5` on a player-points market classifies as a prop; a bare `Over 45.5` on a game total stays a total. Test in `share-resolvers.test.ts`.
4. FanDuel query pairs can join the wrong market to the wrong selection. Done 2026-12-03. `indexed` keeps the sparse indexes, so `selectionId[2]` pairs with `marketId[2]` and a hole skips the pair. Test in `share-resolvers.test.ts`.
5. Display time is not the viewer's clock, and several pages ignore the setting. Done 2026-12-03. The browser formats with `Intl.DateTimeFormat().resolvedOptions().timeZone` when `parlay-time` is local: the slate always fetches Eastern kickoffs and re-formats rows, the Saved cell, run cards, compare clocks, and slip times follow the display zone, and the slate day stays Eastern. Tests in `format.test.tsx`.
6. The action filter does not match the counts. Done 2026-12-03. `matchesAction` groups the way `countsOf` does: Pass holds `dropped` rows, No call holds `no-line`, and legacy text maps Ready to take and Review to lean. Test in `format.test.tsx`.
7. A negative line cannot be typed in the leg editor. Done 2026-12-03. The line input holds raw text while the person types, so a leading minus survives, and a blank clears the point. Test in `ParlayIntelligenceView.test.tsx`.
8. Compare only offers the first page of runs. Done 2026-12-03. The compare selects page through the whole catalog (`useInfiniteQuery` fetching until the cursor runs out), with a retry when an older page fails. Test in `catalog-pages.test.ts` covers the server paging.
9. The column head sticks under the phone bar when the table is on. Done 2026-12-03. AppShell measures the rail with a `ResizeObserver` into `--rail-h` (never hardcoded), and under 800px the sticky head sits at that offset instead of the top, so it stays below the phone bar. Beside the sidebar the head stays at the top. Tests in `rail-height.test.tsx`.
10. A cached quote can replace the posted share price. Done 2026-12-03. `savedQuotesFor` only quotes a cached event at the leg's kickoff and only when the points match on both sides; `finishLeg` keeps the share price effective, and a better saved price stays a `bestPrice` plus a note on the card. Tests in `crossbook.test.ts`.
11. Editing a price makes the vig-included chance look fair. Done 2026-12-03. Saved legs keep their market's posted `sides`, so a price edit on the server devigs both sides with `fairFromSides` again; a leg with no other side keeps the raw probability, and the combined number is labeled `Hit chance, vig included` until every included leg devigged. Tests in `intelligence-edits.test.ts`.
12. Same-game correlation skips the first leg against the third, and Side does not change the team. Done 2026-12-03. The same-game group judges every pair, so an outer-pair conflict marks the ticket conflicting (the fake engine follows the same all-pairs rule), and a Side edit on a moneyline or spread sets `team` from the club named in the Side. Tests in `intelligence-edits.test.ts` and `ParlayIntelligenceView.test.tsx`.
13. Smaller follow-ups. Done 2026-12-03. A leg with no kickoff keeps the brief but now says the form is current as of today, not form at kickoff (`intelligence/evidence.ts`). The fake Hard Rock read takes its selection ids from the pasted link, like the DraftKings fake (`intelligence/fake.ts`; the offline test link now carries the fixture's two ids). The url-guard bullet was already covered by the security work in commit `4f8ec16`: `fe80::/10` through `febf::/10`, `100.64.0.0/10`, and `198.18.0.0/15` are rejected, and `guardedRequest` pins the checked addresses into the connect (`pinnedLookup`), re-checks the remote address, and streams with a 2 MB cap.
14. A sport tab that is not in the save shows another sport's board. Done 2026-12-03. `SlateView` keeps the requested sport empty when the save has no board for it, so the "is not in this save" state renders; the first sport is the fallback only when nothing was requested. Test in `SlateRoute.test.tsx`.
15. A filter or a shorter tab leaves the scroller on blank space. Done 2026-12-03. `SlateView` resets the board scroller, the window, and `#content` to the top whenever the sport, league, view, query, or action changes. Test in `SlateRoute.test.tsx`.
16. Starting a run does not refresh Home or the busy banner. Done 2026-12-03. A accepted run invalidates `bootstrap` so Home and the banner see the new `activeRunId`, AppShell refetches bootstrap on a route change while a run is active, and leaving a run page before a terminal event invalidates bootstrap on unmount. Test in `NewRunForm.test.tsx`.
17. Ticket kickoffs are raw UTC. Done 2026-12-03. Ticket legs print `kickoffLabel` in the display zone, and stored text that is not a timestamp keeps as saved. Test in `format.test.tsx`.
18. An open game stays on the row from the click. Done 2026-12-03. The dialog holds the row id and renders the row read back out of the current board, so a refreshed slate updates confidence, slip, and comment, and the dialog closes when the row leaves the board or the view changes. Test in `SlateRoute.test.tsx`.
19. Show more skips one run at each page. Done 2026-12-03. `pageRuns` uses the last id on the page as the cursor, so the next page starts after it instead of dropping the run that followed the old cursor. Test in `catalog-pages.test.ts`.
20. Saved odds stays on the first read until the API restarts. Done 2026-12-03. `readCatalog` re-reads the cache directory on every call instead of keeping one in-process promise, so a day a worker saved after the API started is listed without a restart. Test in `odds-list.test.ts`.
21. A restarted run stays on screen as running, and Cancel does not clear it. Done 2026-12-03. Reconcile marks a stale job `interrupted`, rewrites its history slate and manifest (and `runs/last-run.json` when it belongs to that run) out of `running`, and appends a terminal progress event; Cancel of an already terminal job fixes a stale slate the same way. Test in `test/api/interrupted-job.test.ts`.
22. Compare joins the wrong props and drops a legacy save. Done 2026-12-03. `decisionKey` keys a prop by the stat in its row id plus player and point, and a total by event and point without the side, so an Over meets an Under as one comparison; `compareSlates` always walks both maps, so a legacy row pairs with a legacy row (shown incomparable) or shows as one-missing beside a structured save instead of being dropped. Tests in `compare-props.test.ts`.
23. Smaller server follow-ups. Not started.

Do 14 before the other slate items. It shows the wrong board. Do 19 with 8. The cursor bug is why the second page is wrong.

## How an agent works this plan

Stay on the current branch. Do not commit or push unless asked. Do not start a paid run. Do not press Analyze or Start analysis against a live model.

Read `AGENTS.md` first. Leave the 0.60 favorite gate, the 0.60 rerank gate, the 0.80 verify gate, and the slip words. A fix that would change those rules stops and is marked `Needs decision`.

Work the findings in the order below. Each one has Where, What happens, Why, and Fix. Mark that finding's Progress line before leaving it. Add a test that fails if the fix is reverted, at the call site the screen or the route uses.

After a code change, run `npm test` and `npm run typecheck`. Run `npm run test:web` when a file under `web/` changed. Run `npm run test:api` when a file under `server/` or `intelligence/` changed. One `changelog.md` entry for the behavior change. Heading is the UTC time it landed, `YYYY-MM-DDTHH:MM:SSZ`, no milliseconds.

## What was checked

- Routes and shell: `web/src/app/App.tsx`, `AppShell.tsx`, `api.ts`.
- Slate: `SlateRoute.tsx`, `SlateView.tsx`, `DecisionList.tsx`, `params.ts`, `format.ts`, `slate.module.css`.
- Runs, compare, settings, saved odds.
- Parlay intelligence page, `intelligence/service.ts`, resolvers, `url-guard.ts`, `fake.ts`, `shared/parlay-math.ts`, `shared/legacy.ts`, `shared/time.ts`.
- Server catalog, run list, and auth session flow, read only.
- Chrome at 390×844 and 780×900 on the local dev app. The phone column head is `display: none` at 390 because the rows are cards. At 780 the Premier League board was too short to pin the table head (9 rows, max scroll 404px in a 900px window).

## Not bugs

These came up and are the current behavior. Do not "fix" them as part of this plan.

- Phone destinations are 30px tall. That landed on purpose in changelog `2026-12-02T23:22:40Z` so the slate title fits under the bar.
- Pause is only on Settings. Changelog `2026-12-02T04:52:32Z` removed it from the rail.
- The dev app returned one console 404 while loading. The slate, bootstrap, and crest requests that were listed all returned 200 or 304. The 404 was not tied to a broken screen.
- `fadeRise` leaves `translateY(0)` on the page. In this Chrome the sticky head still stuck. Do not treat that animation as the sticky bug.
- A slate with no ticket, and a props tab with no rows, is a normal result.

## Findings

### 1. Parlay intelligence edits are wiped, and Analyze drops unchecked legs

Where: `web/src/features/intelligence/ParlayIntelligenceView.tsx` lines 67-86 and 104-127. `intelligence/service.ts` `applyEdits` lines 44-77. The analyze route in `server/intelligence-routes.ts` lines 47-57.

What happens: Unchecking a leg, editing a price, or removing a card is only in React state. Three things throw that work away.

- The effect copies `saved.data` into `legs` and checks every leg whenever that query changes. `web/src/main.tsx` sets `staleTime` to 5 seconds and `refetchOnWindowFocus` to true. Coming back to the tab after that restores the saved slip and checks every leg again.
- Switching recent slips does not clear the editor. A new `slipId` with no loaded record hits `if (!saved.data || saved.data.slip.slipId !== slipId) return` and leaves the previous legs in place. Until the next slip loads, Analyze still posts the previous `slip.slipId`. If the next slip 404s, the old legs stay on the new URL.
- Analyze posts only the checked legs. `applyEdits` returns that list and the route saves it over the slip. An unchecked leg is deleted from `runs/parlay-intelligence/`. The page copy says unchecking recalculates the payout. It does not say the leg will be removed.

Why: The effect bails out instead of clearing when the id changes, and it treats every query update as a fresh load. The server treats the posted legs as the new full slip.

Fix: Clear the editor as soon as `slipId` changes. Copy the saved slip in only when that id's record arrives, and do not do it again while the person has unsaved edits. Keep unchecked legs on the saved slip and tell the model which legs are in the parlay. Add a test that refetches the slip query and still shows an unchecked leg, a test that navigating to another id does not analyze the previous slip, and a test that analyze keeps a leg the request marked excluded.

### 2. A share that comes back with no priced leg throws away the editable rows

Where: `intelligence/resolvers/betmgm.ts` `counted` lines 144-148. `intelligence/resolvers/hardrock.ts` `counted` lines 113-117.

What happens: BetMGM returns `{ legs: [], notice }` when zero legs have status `resolved`. Hard Rock does the same when every leg is `needs-edit`. The notice says `0 of N selections came back`. The editor the other books use never appears, so the person cannot fill in the team and the price.

Why: DraftKings and FanDuel keep a card per selection when the price is missing. These two `counted` helpers drop the array instead.

Fix: Return the `needs-edit` legs with the notice, the same way a partial read already does when at least one leg resolved. Test a fixture where the book answers and none of the prices land.

### 3. One-word player props are read as game totals

Where: `intelligence/resolvers/shape.ts` `playerName` lines 163-167 and `classifySelection` lines 136-151.

What happens: A selection such as `Mahomes Over 26.5` on a market named `Player Points O/U` is stored as a total, side Over, point 26.5, with no player. The claim sent to the model is the total, not the player prop. Evidence for the player's recent stat is skipped.

Why: `playerName` returns null unless the cleaned name has two words. The prop branch is then skipped. The next branch treats Over plus a market that says points as a game total.

Fix: When the market is a player market, keep a one-word name as the player. Keep the two-word rule only for a bare `Over 45.5` on a game total. Test `Mahomes Over 26.5` against a player-points market name, and test that `Over 45.5` on a game total stays a total.

### 4. FanDuel query pairs can join the wrong market to the wrong selection

Where: `intelligence/resolvers/transport.ts` `indexed` lines 18-26, used by `pairsFromQuery` lines 5-15.

What happens: `marketId[0]=a&marketId[2]=c&selectionId[0]=x&selectionId[1]=y` becomes markets `[a, c]` and selections `[x, y]`. The pair is `(c, y)`. `y` was `selectionId[1]`, not `selectionId[2]`. The loaded slip shows the wrong side of a different market.

Why: `indexed` writes a sparse array, then `filter(Boolean)` closes the holes, so the indexes no longer match. Sequential FanDuel links hide this. A link with a gap, or a pasted query someone edited, does not.

Fix: Pair by the original index and skip holes. Do not compact first. Test the query above.

### 5. Display time is not the viewer's clock, and several pages ignore the setting

Where: Settings writes `parlay-time` in `web/src/features/settings/DisplaySettings.tsx` lines 14-28. The slate asks the API for `zone=local` in `SlateRoute.tsx` lines 71-76. The server resolves that in `shared/legacy.ts` line 304 with `Intl.DateTimeFormat().resolvedOptions().timeZone`, which is the server process, not the browser. `savedClock` in `web/src/features/format.ts` lines 22-32 always uses `America/New_York`. Compare calls `compare(left, right)` with no zone (`CompareView.tsx` line 28). Runs and the parlay page call `savedClock` or `kickoffLabel` with the Eastern default.

What happens: On https://parlay.bencully.com, or any host whose process zone is not the viewer's zone, "Local time, display only" prints the server's zone. On the same slate page the Saved cell stays Eastern because it uses `savedClock`, while kickoff labels follow the server zone. Runs, Compare, and Parlay intelligence never change.

Why: The label says the viewer's local time. The formatter never receives that time zone.

Fix: Format in the browser with `Intl.DateTimeFormat().resolvedOptions().timeZone` when the setting is local, and use that for kickoffs, the Saved cell, run cards, compare clocks, and slip times. Keep Eastern as the slate day. The setting must not change which calendar day a run uses. Test a fixed ISO timestamp in a zone other than New York.

### 6. The action filter does not match the counts

Where: `web/src/features/format.ts` `matchesAction` lines 57-61. The select in `SlateView.tsx` lines 201-207. Counts in `shared/legacy.ts` lines 282-288. Actions in `slate/records.ts` `actionFromVerdict`.

What happens:

- Structured rows use `take`, `lean`, `pass`, `no-call`, `no-line`, and `dropped`. The select has Take, Lean, Pass, and No call. No line and Dropped have no choice. Pass does not include Dropped.
- The header count adds Dropped into Pass (`pass` or `dropped`). The Pass filter is smaller than the Pass count.
- No line is counted as No call, and the No call filter does not show those rows.
- A legacy row matches `decisionText.toLowerCase().includes(action)`. Ready does not contain `take`. Review does not contain `lean`. `No call` does not contain `no-call`.

Why: The filter compares the stored action id, and the count uses a different grouping. Legacy text is a third vocabulary.

Fix: Map the select to the same groups as the counts: Pass includes `dropped`, No call includes `no-line`. For a legacy row, match Ready to Take, Review to Lean, Pass to Pass, and No call / No line to No call. Test one structured row of each action and one legacy Ready row.

### 7. A negative line cannot be typed in the leg editor

Where: `ParlayIntelligenceView.tsx` line 506. The line input does `Number(event.target.value)` on every change and stores that as `leg.point`. The value is `leg.point ?? ''`.

What happens: Spread and puck-line prices are negative. The first key is `-`. `Number('-')` is `NaN`. `NaN ?? ''` stays `NaN`, and the controlled input does not keep the minus. The line the person is typing disappears. A positive line still types, because `3` is a number.

Why: The field is numeric state, and the intermediate text is not a number.

Fix: Keep the input as text until it is a complete number, and commit `point` when the value parses. Empty clears the point. Test typing `-3.5` through the minus and the decimal.

### 8. Compare only offers the first page of runs

Where: `CompareView.tsx` line 20 calls `runs()` once. `web/src/app/api.ts` `runs` asks for `limit=50` and can take a cursor. The Runs page uses `useInfiniteQuery` and a Show more button. Compare does not.

What happens: After 50 saved runs, older runs are on the Runs page and missing from both Compare selects. Two runs saved in the same minute also share one label (`Jev · Dec 1, 6:08 PM EST` from `runOption`), so the ones that do fit can look identical. The option value is the id, so the choice still works. The label does not say which day or which id.

Why: Compare never reads `nextCursor`. The label omits the slate day and the id.

Fix: Page the catalog the same way Runs does, after finding 19. The cursor currently skips a run, so following it as written still loses one id per page. Put the Eastern day and a short id on each option. Test a catalog with 51 runs and assert both end ids can be selected.

### 9. The column head sticks under the phone bar when the table is on

Where: `web/src/styles/tokens.css` lines 295-298 set `[data-pane][data-sticky]` to `top: 0`. `web/src/styles/ui.module.css` lines 415-430 stick the rail at `top: 0` under 800px, with `z-index: 6`. The head is `z-index: 3`. `slate.module.css` lines 344-345 hide the head at `max-width: 720px` and at `max-height: 500px`.

What happens: From 721px to 799px wide, and taller than 500px, the five-column table is on and the phone bar is also on. Scrolling a long board pins Selection / Kickoff / Market / Price / Action at the top of the viewport, underneath the bar. On a phone at 390 the head is hidden because the rows are cards, so this does not show there. The current Premier League save has 9 rows and could not pin the head at 780×900. A props board or a full Sunday slate will.

Why: The sticky offset is no longer the rail height. Document scroll replaced the old inner pane, and the constant `78px` offset was removed with it.

Fix: On the phone bar, set the head's `top` to the rail's height, including the safe-area top. Beside the sidebar, keep `top: 0`. Measure the rail. Do not hardcode 78px. A test can set a CSS variable from that height. Check a window around 760×900 with enough rows that the head reaches the bar.

### 10. A cached quote can replace the posted share price

Where: `intelligence/crossbook.ts` `loadSavedEvents` lines 15-33 and `quotesFromEvent` lines 49-66. `intelligence/resolvers/shape.ts` `finishLeg` lines 186-191 and `betterPrice` lines 225-228.

What happens: After a book read, the slip can show a price that was not on the share. The replacement comes from `odds-cache/`. The reader takes the first 40 JSON files `readdir` returns, in directory order, and does not look at kickoff. The same two club names match an older game. A missing point on either side counts as the same line (`leg.point == null || outcome.point == null`). If that cached American price pays more than the share, it becomes `effectiveAmericanPrice`. The combined price and the Analyze price follow it.

Why: The cache lookup is a team-name scan with a better-price upgrade. It is not a lookup of this event at this number.

Fix: Use a cached number only when the event time matches the leg and the points match. Do not treat a missing point as a match. Do not let a cache file outrank the price the share just returned unless that rule is explicit on the card. Test two saved games for the same clubs, with different prices, and assert the share price stays.

### 11. Editing a price makes the vig-included chance look fair

Where: `ParlayIntelligenceView.tsx` `pricePatch` lines 530-536. `quoteSlip` in `shared/parlay-math.ts` lines 124-125 uses `fairWinProb ?? rawImpliedProb`. The screen labels that product "Fair hit chance" at line 223. `reprice` in `intelligence/service.ts` lines 112-121 does the same on the server and passes only the new price into `fairFromSides`, so the other side of the market is dropped.

What happens: One change in the American price field clears `fairWinProb` and stores the vig-included probability as `rawImpliedProb`. The summary still says fair hit chance, and the $10 and $100 payout notes follow that product. The number moves even when the other side of the market was already known.

Why: A missing fair probability falls through to the raw implied probability, and the label does not change.

Fix: Recompute with `fairFromSides` and the leg's other posted prices. When the other side is unknown, keep the raw probability and label it as vig-included. Test an edit of one side of a two-sided market and assert the fair chance still uses both sides.

### 12. Same-game correlation skips the first leg against the third, and Side does not change the team

Where: `intelligence/service.ts` lines 175-181 pair each leg only with the next one. `intelligence/reasoning.ts` `groupRelation` lines 168-181 looks up every pair, then returns `unchecked` when a pair was never stored. The editor's Side field is `ParlayIntelligenceView.tsx` line 506, and `applyLeg` lines 522-527 does not set `team`. `claimFor` in `intelligence/evidence.ts` line 43 uses `leg.player || leg.team || leg.side`. The card heading at line 434 uses the same order.

What happens: Three legs from one game get two judgments, 1 against 2 and 2 against 3. A conflict between 1 and 3 stays `unchecked`, so the ticket is not marked conflicting. On the card, changing Side from one team to the other updates the selection text and leaves `team` on the original club. The heading and the Jev claim stay on that club.

Why: The model call is a chain, and the summary treats a missing pair as unchecked rather than unjudged. Side and team are separate fields, and the claim prefers team.

Fix: Judge every pair in the same-game group. When Side is the team on a moneyline or a spread, set `team` from that Side. Test three same-game legs where only the outer pair conflicts, and a Side edit that changes the claim.

### 13. Smaller follow-ups

These are real and smaller. Do them after 1-9, or with the finding they sit next to.

- A missing kickoff uses `new Date().toISOString()` as the evidence window in `intelligence/evidence.ts` line 92. A leg with no kickoff is graded against "now". If the game is already over, the brief is the wrong window. Mark the leg needs-edit, or say the brief is current form rather than form at kickoff.
- `intelligence/fake.ts` lines 41-45 hardcode two Hard Rock selection ids. The offline resolver ignores the ids in the pasted link. Live resolve does not use this file. The fake engine and the offline tests show legs the link did not contain. Read the ids from the link, as the DraftKings fake does.
- `isPrivateAddress` in `intelligence/url-guard.ts` lines 22-36 treats `fe80:` as the whole link-local range and misses `fe81` through `febf`. It also allows `100.64.0.0/10` and `198.18.0.0/15`. Share hosts are allowlisted book names, so this is a DNS-answer hole, not an open URL. `guardedRequest` checks the lookup, then `fetch`es the hostname again (lines 89-91), so a rebind between the check and the connect is not stopped. It also reads the body when `Content-Length` is absent, then rejects past 2MB (lines 99-102). Reject those ranges, stream with a byte cap, and connect to the address that passed the check.
- Recent slips stop at 100 (`server/intelligence-routes.ts` line 77, `listSlips` default). There is no next page. Older slips stay on disk and disappear from the list.
- `api.ts` `parse` calls `JSON.parse` with no catch. An HTML error page becomes a thrown syntax error instead of an `ApiError`, and the screen shows the generic failure.
- The same `runId` is listed once. `server/catalog.ts` scans history, then snapshots, then `runs/last-run.json`, and skips a repeated id. The snapshot alias (`2026-12-01-jev`) is dropped when the history file was seen first. The run still opens. The alias line on the card is missing.
- Saved-odds pills for `icehockey_ncaah` and `basketball_ncaab` both read NCAA Men. The women's keys both read NCAA Women (`web/src/features/odds/league-label.ts` lines 13-17). A day that cached both sports shows two identical pills. The raw key is the `title`, which a phone does not show on hover. Put the sport on the pill. Replay still starts the whole day.

### 14. A sport tab that is not in the save shows another sport's board

Where: `web/src/features/slate/params.ts` lines 19-28. `web/src/features/SlateView.tsx` lines 57-58 and 217-220.

What happens: The desk always offers Football, Soccer, Hockey, Basketball, Baseball, and Formula 1. `selectionFromParams` keeps a known sport even when this save has no board for it, and the empty state is written for that case. The view then does `slate.sports.find(...) ?? slate.sports[0]`. The fallback is almost always a real sport, so the empty state does not run. On a save that only has Premier League, Soccer stays selected in the title and the rows are the first sport in the file. The title can read `Soccer · NFL` while the games are football.

Why: Two layers disagree. Params says the sport is missing. The view treats a missing sport as the first sport.

Fix: Fall back to `sports[0]` only when no sport was requested. If the requested label is a desk sport and it is not in the save, leave the selection null and render "is not in this save". Test a one-league slate and a click on a sport that slate does not have.

### 15. A filter or a shorter tab leaves the scroller on blank space

Where: `web/src/features/slate/slate.module.css` lines 229-231. `.scroll` is `overflow: auto` on a wide window. `SlateView.tsx` does not reset it when the query, the action, the sport, the league, or the view changes. `AppShell.tsx` lines 39-43 reset the window and `#content` only when `location.pathname` changes. A sport change is a search param.

What happens: Scroll down a long board, then search until one row matches, or switch from Props to Games. The count says `1 shown` and the scroller is still parked below the new rows, so the board looks empty. On a phone the document scrolls, and the same switch leaves you mid-page.

Why: Nothing sets `scrollTop` back to 0 when the list changes. The shell reset does not see query changes.

Fix: On sport, league, view, or filter changes, set the board scroller and the window back to the top. Test a list taller than the pane, scroll it, then apply a filter that leaves one row.

### 16. Starting a run does not refresh Home or the busy banner

Where: `web/src/features/runs/NewRunForm.tsx` lines 52-57. `onSuccess` navigates and does not invalidate `['bootstrap']`. `web/src/main.tsx` lines 8-11 keep bootstrap fresh for 5 seconds. `App.tsx` Home uses `latestRunId`. `AppShell.tsx` lines 36-37 and 90-94 use `activeRunId` for the banner and do not refetch on route change.

What happens: Start analysis, then open Slate within a few seconds. Home is still the previous slate, and there is no "run in progress" banner. Start analysis stays enabled until the server answers `RUN_BUSY`. The run page itself is the new id, because navigation does not depend on bootstrap. Leaving that page before a terminal event also skips the invalidate in `use-run-events.ts`.

Why: The shell query stays mounted and is still fresh, so a route change does not read the new active run.

Fix: Invalidate bootstrap when the run is accepted. While a run is active, refetch bootstrap when the route changes. Test that Home and the banner see `activeRunId` immediately after a successful start.

### 17. Ticket kickoffs are raw UTC

Where: `shared/legacy.ts` lines 194-199 copy `leg.kickoff` onto the ticket leg. `web/src/features/slate/TicketPanel.tsx` line 94 prints that field next to the price and the book. Games use `kickoffLabel` from `shared/time.ts`.

What happens: A Games row says `Sun Nov 22, 6:00 PM`. The same kickoff on Tickets says `2026-11-22T23:00:00Z`. Local versus Eastern does not apply.

Why: The ticket leg kept the Odds API stamp, and the panel prints it as stored.

Fix: Format the ticket leg with `kickoffLabel` in the same zone as the games board. Test one ticket leg against the games label for the same instant.

### 18. An open game stays on the row from the click

Where: `SlateView.tsx` lines 71-76 and 247-254. `selected` is the `RowDto` from the click. Nothing clears it when the slate, the sport, the league, or the view changes.

What happens: During a run, open a game and leave the dialog up. The next progress event refreshes the slate. Confidence, slip, and comment stay on the old object. Browser Back changes the query while the dialog is open and leaves that row over the new board.

Why: The dialog renders the captured object. It does not read the row back out of the current board.

Fix: Store the row id and render the current row. Close the dialog when that id is gone or the board identity changes. Test a slate refresh that changes the comment while the dialog is open.

### 19. Show more skips one run at each page

Where: `server/catalog.ts` `pageRuns` lines 182-191.

What happens: The next cursor is `entries[start + limit]`, the first id that was not on this page. The next request sets `start` to that id's index plus one. With 51 runs and a limit of 50, Show more asks for the 51st id and then starts after it. That run never appears. Each later page drops another one.

Why: The cursor is the first excluded id, and the reader treats a cursor as an id to skip.

Fix: Set `nextCursor` to the last id returned, and keep `start = index + 1`. Test 51 entries at limit 50 and assert the second page is the last run, not empty.

### 20. Saved odds stays on the first read until the API restarts

Where: `odds/cache.ts` `readCatalog` lines 329-335 keeps one in-process promise. `store` sets `catalog = null` at line 484, and that runs in the worker process. `listSavedOdds` at line 385 reads that catalog. `GET /api/v1/saved-odds` is the API process.

What happens: Open Saved odds, then let a slate write new prices. Open Saved odds again without restarting the server. The new day is missing. Replay is filled from the old list.

Why: The API process never wrote the file, so it never clears its copy. The worker's `catalog = null` does not reach the API.

Fix: Re-read the directory on each `listSavedOdds` call from the API, or drop the cache when the directory changes. Test two calls in one process with a file added between them.

### 21. A restarted run stays on screen as running, and Cancel does not clear it

Where: `server/jobs.ts` `reconcile` lines 105-108 writes the job file as `interrupted` and does not change the history slate. `shutdown` lines 227-234 sets `cancelling` in memory and signals the worker. It does not append a terminal progress event. `SlateRoute.tsx` line 97 treats the slate file as live when its status is `starting`, `running`, or `cancelling`, and it stops polling `/runs/:id` once a board exists.

What happens: Start a run, let one sport save, then stop the API. Open that run. The progress panel stays up because the slate file still says `running`. Cancel of an already terminal job returns that job and does not rewrite the slate, so the panel stays.

Why: The job record and the slate file are updated on different paths. The screen trusts the slate file.

Fix: When reconciling or shutting down, write the history slate as `interrupted` or `cancelled` and append a terminal progress event. Drive the panel from the job status once the job is terminal. Test a job file marked `interrupted` beside a slate that still says `running`.

### 22. Compare joins the wrong props and drops a legacy save

Where: `shared/legacy.ts` `decisionKey` lines 352-355. The key is `eventId|market|player|side|point`. Every prop row uses `market: 'prop'`, so the stat is not in the key. `shared/compare-rows.ts` lines 143-148 walks structured keys only when either save has a structured row.

What happens: The same player, side, and number on points and on assists becomes one row. Over on the left and Under on the right never meet, because `side` is part of the key. Each shows as one-missing and stays out of agreement. An older text snapshot compared with a structured run contributes no rows. The comment above `compareSlates` says legacy rows join when team, date, market, and line are unique. They are not walked in the mixed case.

Why: The identity is coarser than the bet, and the mixed path never reads the legacy map.

Fix: Put the prop stat in the key. Key a total by event, market, player, and point, not by the chosen side, so opposite sides are one comparison. Always walk both maps. Pair legacy with legacy, and mark a legacy row beside a structured row as incomparable instead of dropping it. Test two props at the same number, an over against an under, and a legacy file beside a structured file.

### 23. Smaller server follow-ups

These sit with finding 13. Do them after 19-22. Done 2026-12-03. All four landed in this pass; tests in `test/api/interrupted-job.test.ts` and the existing `test/api/` suites.

- The event stream awaits `eventsAfter`, then subscribes (`server/app.ts` lines 448-453). `emit` only notifies current listeners. A terminal event in that gap is not sent and is not replayed. After a board exists, the page does not poll the job. Subscribe first, then replay, and ignore a sequence already applied.
- History is listed before `runs/last-run.json`, and a repeated `run_` id is skipped (`server/catalog.ts` lines 122-152). `remember` in `core/run.ts` lines 141-142 writes last-run first, then history. A stop between those writes leaves the newer last-run hidden behind the older history file, which can still say `running`. Prefer the newest `savedAt` for one run id.
- `secureCookie` is true whenever `PARLAY_PUBLIC_HOST` is set (`server/app.ts` line 188). A browser drops a `Secure` `ps_session` on `http://127.0.0.1`. `sessionFor` then mints a new CSRF secret per request (`server/app.ts` lines 252-260), so Start and Cancel return 403. Set `Secure` only for the HTTPS host. Leave the loopback cookie non-secure.
- `pushProgress` copies `note.message` onto the event stream (`server/jobs.ts` line 306) without `scrubText`. Worker stdout is scrubbed. A model error that echoes a URL would show in the browser. Run `scrubText` before `emit` and before the event is stored. A live error that always contains the URL was not seen.

## Checks for the last pass

- `npm test`, `npm run typecheck`, and `npm run test:web`. `npm run test:api` if a server or intelligence file changed.
- On the dev app, edit a loaded slip, switch away and back, and confirm the edit is still there. Do not press Analyze.
- Filter Pass and No call on a board that has a dropped row and a no-line row.
- Type a negative line in the leg editor.
- Open Compare with more than one page of runs, once that fixture exists.
- At about 760×900, scroll a long board and confirm the column head sits under the phone bar, not beneath it.
- Set Display times to local and compare one kickoff with the browser zone. Eastern must still be the slate day.
- On a one-league save, open a sport that save does not have and confirm the empty state, not another sport's rows.
- Scroll a long board, filter it to one row, and confirm that row is at the top.
- Open a ticket and confirm the kickoff matches the Games clock, not a raw `Z` stamp.
