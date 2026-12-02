# Parlay Intelligence fix plan

Prepared December 1, 2026, after using `/parlay-intelligence` on the local app at `http://127.0.0.1:8787`.

The first build is in the app. This file is the repair. Do the pull first. The page can look finished after a link resolves into real legs.

Watched on December 1, 2026, in Chrome, at 1440×900 and 390×844.

- Pasted the Hard Rock sample from the original plan, including the surrounding share sentence. Load slip saved `slip_8778d570bcdca7af`.
- Opened the already analyzed DraftKings post `slip_ed88870baf93526d`.
- Rejected `https://example.com/not-a-book`.
- Did not press Analyze on the new Hard Rock slip. The DraftKings slip had already been analyzed.

## What the walk showed

Load slip accepts the link, detects the book, and saves a record. It does not read the parlay.

The Hard Rock paste kept all four selection ids and then showed four cards titled **Leg N · Sport**. Each line was `Hard Rock selection <id> · Unknown matchup`, status **Needs edit**, and the note "Hard Rock Bet did not return this selection." The summary said it was a 4-leg parlay, then "None of the legs could be read from the link." Combined odds, fair hit chance, and the $10 payout never appeared. **Analyze parlay** was still a mint button.

The DraftKings social post was worse. The post UUID was stored as the selection. The card read `DraftKings outcome 6f63ed06-4ea0-440c-a1d2-6f6c7115cef7 · Unknown matchup`. Someone had already pressed Analyze. Jev returned **Unverified** and "This sport is outside the ESPN evidence," which is the wrong failure. The post was not read. There was no sport to grade. The model details drawer said "Verdict none. Evidence not scored. Devig unknown."

Recent slips listed two identical "DraftKings · 1 legs" links and two identical "Hard Rock Bet · 4 legs" links. The list API already has the time, the analyzed flag, and the headline. The page ignores them.

A rejected host printed "Paste a DraftKings, Hard Rock Bet, BetMGM, or FanDuel link." as plain text between the paste card and the previous slip. The failed DraftKings card stayed on screen and still offered Analyze.

Playwright is `present` on this machine. The capture still returned nothing useful. The offline tests stay green because `test/fixtures/shares/` is written in the parser's own shape, and `web/e2e/intelligence.spec.ts` runs the fake engine.

## Do not change

- The 0.60 price gate, the 0.80 support gate, slip words, book order, or the slate walk.
- `runs/slate.lock`, `runs/last-run.json`, and `snapshots/`.
- Secrets, keys, and request URLs. Do not print a share URL that still carries a token.
- Decision colors. Take stays mint, Lean amber, Pass muted, Fade and No call coral.

## 1. Read the parlay

This is the first change. A loaded slip shows the book, the matchup, the market, the line, and the price for every leg the link actually contains. A miss says which step failed and does not invent a one-leg parlay out of a post id.

The four books stay DraftKings, Hard Rock Bet, BetMGM, and FanDuel. Caesars is a comparison book, the same as today.

### What is broken

Selection ids are parsed. The lookup behind them is not a client those books answer.

- Hard Rock ids come out of `hardrock://betslip/...` correctly, including from a sentence pasted around the URL. `odds/hardrock.ts` then POSTs an invented GraphQL query to `api.hardrock.bet` and `api.hardrocksportsbook.com`. A miss falls through to Playwright. `captureShareJson` aborts every host that is not `hardrock.bet`, `draftkings.com`, `fanduel.com`, or `betmgm.com`, so a call to `hardrocksportsbook.com` never lands. `looksLikeSlip` keeps only a body with top-level `legs` or `selections`. `readHardRockSelections` also understands `data.betslip.selections`, and the filter drops that body before the reader sees it. There is no rendered-text fallback.
- DraftKings `/social/post/<uuid>` tries `.../sites/US-IL-SB/api/social/v1/posts/<uuid>` on `sportsbook.draftkings.com` and `sportsbook-nash.draftkings.com`. That path is not the sportsbook client in `odds/draftkings.ts`. The working client talks to `sportsbook-nash.draftkings.com/sites/US-IL-SB/api/sportscontent`. When the social read fails, the resolver saves the post UUID as `selectionRef` and one empty leg. `?outcomes=` does not call DraftKings at all. It emits one empty leg per id.
- FanDuel `shareCode` only becomes legs when a redirect `Location` already contains `marketId[i]` and `selectionId[i]`. A share code that comes back as JSON, or as a different query, becomes one empty "FanDuel share / code" leg. Indexed ids do call `getMarketPrices`, on a copy of the URL in `intelligence/resolvers/fanduel.ts` rather than through `odds/fanduel.ts`.
- BetMGM `?options=` triplets parse. The fixture match uses `market.id` and `option.id`. A fixture-view body that names those ids on another field becomes "BetMGM did not return that selection." Promo short links depend on one redirect hop.
- `intelligence/crossbook.ts` can only price a leg that already has a home team and an away team, and only for moneyline, spread, and total, and only from the first 40 odds-cache files. It cannot rescue a leg whose identity never resolved.

### How to fix it

Record one sanitized response per platform, then parse that shape. A fixture written to match today's parser does not count. Strip account ids, cookies, and tracking before the file is committed. Keep the files under `test/fixtures/shares/`.

| Platform | Links the test must open | Done when |
| --- | --- | --- |
| DraftKings social | `/social/post/<uuid>` with `?slipAdd` and with `?addToBetSlipKey=` | Legs have outcome id, event, market, selection, point, and American price. The post UUID is not a selection id. The shared parlay price is kept when the payload has one. |
| DraftKings outcomes | `?outcomes=<id>,<id>` | Each id is looked up on the existing Nash client. A known id becomes a leg. An unknown id stays a single editable row and is labeled as an outcome id. |
| FanDuel share code | `addToBetslip?shareCode=` on `sportsbook.fanduel.com` and `account.sportsbook.fanduel.com` | The code expands to market id plus selection id, then `odds/fanduel.ts` returns the event, runner, line, and both sides. |
| FanDuel indexed | `marketId[i]` and `selectionId[i]` already on the URL | Same leg shape, with no share-code hop. |
| BetMGM options | `?options=<fixture>-<market>-<option>` and a `promo.*.betmgm.com` short link | The triplet hits the fixture-view body `odds/betmgm.ts` already understands. Home and away come from participants. |
| Hard Rock deep link | `deep_link_value=hardrock://betslip/<id>,<id>` inside a share sentence, and the same ids on a `share.hardrock.bet` redirect | All ids stay strings. Each id maps to a name, market, event, and price. |
| Hard Rock short link | `https://share.hardrock.bet/<app>/<slug>` with no ids in the paste | The redirect or the captured payload supplies the ids, then the same mapper runs. |

Resolver rules for all four:

- Call the book's existing odds client when it already knows the market. Add a share-specific read next to that client. Do not invent a second GraphQL schema.
- Playwright stays the fallback for a shell or a 403. Allow the host that actually serves that book's JSON. Keep downloads off, service workers blocked, and the 12-second cap. Keep a body the reader can parse, including a nested betslip. If the JSON is opaque, read the rendered slip text and mark those legs `needs-edit` with the visible name filled in.
- Say which step failed. "DraftKings did not publish that shared post" is for a post the API names as missing. A blocked or unparsed payload says the link was seen and the slip was not read.
- Do not create a leg whose only identity is a post id. Zero parsed legs returns a slip with `legs: []` and a notice. The page then offers Add leg.
- After a leg has teams or a player, fill the other side from the same market so devig can run. Then compare FanDuel, DraftKings, BetMGM, and Caesars at the same point. Props stay in that comparison when the cached market has the player and the line.

Confirm one live link per book on this Mac after the fixture test is green. Save the sanitized body from that read into the fixture if the fixture was still a guess. `npm test` stays offline.

## 2. A failed pull is not a parlay

The Hard Rock result was titled "4-leg parlay" and offered Analyze while every price was empty. The DraftKings result spent a Jev call on a UUID.

- Copy uses one period. `explainSlip` currently builds `Slip loaded. ${chance}.` and `chance` already ends with a period, so the screen shows "leg..".
- The headline before analysis is one plain sentence. A slip with no prices says the link did not include a readable line. It does not say "Analyzing grades each leg and does not run until you ask."
- **Analyze parlay** stays disabled until every checked leg has a selection, a market, and an American price. Unchecked legs are not sent. A `needs-edit` leg is not graded.
- A leg with no league is **Needs edit**, not **Unverified**. Unverified stays the grade for a real leg whose sport has no ESPN evidence.
- The summary counts resolved legs. "1-leg parlay" is for one read leg. An unread link does not use that title.
- The notice names the count that loaded: "0 of 4 selections came back from Hard Rock Bet."

## 3. The editor can finish a leg

The form asks the user to complete the leg and then hides the fields Jev needs. Matchup stays "Unknown matchup" because home and away are not editable. A prop has no player field. There is no remove.

Each unresolved card edits, in this order: sport, league, away, home, player, market, side, line, American price, kickoff. Selection label is the last field, filled from those values when they change. A resolved card keeps Edit leg closed.

Add leg and Remove leg sit on the card. Remove asks nothing. The last remaining empty card can be removed, and the summary returns to the unread state.

Checked legs drive the math on the card. Unchecking updates the combined price, the $10 and $100 payouts, the fair hit chance, and the headline. Analyze sends the checked legs only.

## 4. Page behavior

These showed up while moving through the page.

- Load slip shows a pending state on the paste card. Name the book it is reading. A capture that takes several seconds does not leave a dead button.
- The resolve response is shown immediately. Today `onSuccess` throws that body away and waits for a second GET of the new slip id. Keep the navigation. Seed the cache with the response so the cards do not flash out.
- Opening a saved slip shows the book and the saved Eastern time. The source link stays available as text the user can copy. The paste box starts empty on a direct open.
- A rejected link leaves the current slip in place and puts the error on the paste card. The error uses the existing danger text. It is not body copy wedged between two panes.
- Recent slips are a vertical list. Each row shows the book, "1 leg" or "N legs", whether it was read or analyzed, the time, and the headline. The open slip is marked. Two failed DraftKings posts cannot look like the same row.
- The list query already returns `analyzed`, `headline`, `createdAt`, and `updatedAt`. Use those fields.
- Model sits with Analyze. The corner select on a 1440 screen, and the select dropped under the intro on a 390 screen, are far from the button that spends the call. Show the missing-key line beside that control, the same way New run does.
- After a successful load, collapse the paste box to one line that names the book. The full URL does not stay a two-line field above the slip. Detected book is a badge, not a suffix on "Supported:".

## 5. Polish

The night desk, the mint action, and the decision colors stay. This page should use the same pane, the same sunken field, and the same specular rim as the slate. Extra craft is spacing, type, and the light on these controls. No new theme.

Watch the live page at 1440 and at 390. Sit on the paste field, Load slip, a leg card, and a history row. A still shot with the pointer on the control shows a rim a person would notice. Reduced motion and Pause park the rim and do not lift the card.

### Paste

The paste pane has no padding, so the "Share link" label sits on the top border. At 390 the supported line wraps and "Rock Bet" lands on that border. Give the pane the same 16px padding as the other cards. The label sits inside.

The textarea and Load slip share `align-items: stretch`, so the mint button grows to the full height of the field. Keep Load slip at the 44px control height, aligned to the bottom of the field on a wide screen. At 390 the button is full width under the field. The URL wraps inside the field. It does not open an inner scrollbar beside a square button.

The supported books are quiet type under the field. The detected book is a small badge on that row.

### Summary

When the slip has prices, the summary is one pane with the book, the leg count, and a metric row: quoted price, combined price, $10 pays, $100 pays, fair hit chance, vig break-even. The numbers are the strong type. The headline is one sentence under them.

When the slip has no prices, the pane is a short notice. It does not repeat the same failure in the title, the headline, and the notice. Analyze is present and disabled, with the reason in the button's accessible name.

### Legs

A resolved leg reads like a slate row. Team or player, market and line, American price, fair chance, then the grade badge. The matchup and the Eastern kickoff are the secondary line. A longshot pill and the grade badge have a gap. They do not sit flush, which is how Unverified and Needs edit render now.

An unchecked leg dims. The checkbox stays a 22px control, the same size as the rest of the app.

An unresolved leg is one card, not four copies of the same empty form stacked down the page. The selection id is secondary mono type, not the title. "Leg 1 · Sport" becomes "Leg 1" until a league is known.

Bullets keep `+`, `~`, and `−` in the decision colors. The model drawer stays closed. Its type is the muted size. "Verdict none. Evidence not scored." does not appear for a leg that was never graded.

### History and the rest of the page

History rows are glass rows, not browser-default blue underlined links. The open row carries the accent inset the nav uses.

Add leg is a ghost button in the actions row under the last card, with the same 8px gap as the other action rows. It does not stick to the card border.

The page ends after the history. The empty black field under the cards is the room. Do not fill it with a second panel.

The phone rail already scrolls. "Parlay intelligence" is long enough that Compare is clipped at 390. In that rail the label is **Parlays**. The page title stays **Parlay intelligence**.

## 6. Tests

`npm test` stays offline. One live read per book is a manual check after the fixtures pass, not a CI request.

### Per platform, in `npm test`

Extend `test/share-resolvers.test.ts` so each row in the table above has its own test. The fixture is a captured payload. The assertion is the leg list: count, matchup, market, point, American price, and both sides when the market has them. A Hard Rock id that is only a string of digits stays a string.

Add a capture-filter test. A nested betslip body is kept. A menu payload is dropped. A host on that book's allowlist is requested. Any other host is aborted.

Add a route test in `test/api/intelligence.test.ts` that resolves one fixture per book through the fake engine and returns those leg labels. The current test covers a single Hard Rock link and the fake Chiefs and Bulls copy.

### Page

`ParlayIntelligenceView.test.tsx` currently loads the happy fake slip, unchecks a leg, and analyzes. Add:

- An unread Hard Rock result renders no Analyze-enabled button, no "4-leg parlay" title, and an editor with away, home, player, and price.
- An unread DraftKings post does not render the post UUID as the pick title.
- Unchecking a priced leg changes the fair hit chance and the headline.
- History says "1 leg" and "4 legs", and the open slip is current.
- A rejected host announces the error and leaves the previous slip mounted.

### End to end

`web/e2e/intelligence.spec.ts` stays on the fake engine. Run one paste per book, from the four fixture links, and assert the leg label from that fixture. Keep the uncheck and the analyze steps on the Hard Rock case. Walk 1440×900 and 390×844. At 390, Load slip is under the field and the leg title is inside the card. No line overflows the viewport.

### Checks when the work lands

`npm test`, `npm run typecheck`, `npm run test:api`, `npm run test:web`, and `npm run test:e2e`. Then one live Load slip per book on the local app. Update `changelog.md` in that same turn. A status edit in this file does not get a changelog entry. The visual change does.

## Work order

1. Section 1. The pull, with the recorded fixture for each platform.
2. Section 2. Stop treating an unread link as a parlay, and stop the Jev call.
3. Section 3. Editor fields, remove, and checkbox math.
4. Section 4. Pending state, history, errors, and where the model sits.
5. Section 5. Polish, watched at 1440 and 390.
6. Section 6. The tests land with the section they cover, not after the page is already styled.
