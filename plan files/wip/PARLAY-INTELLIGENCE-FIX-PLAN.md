# Parlay Intelligence fix plan

Prepared December 1, 2026, after using `/parlay-intelligence` on the local app at `http://127.0.0.1:8787`.

## Progress

Done December 2, 2026, on `college-update`.

1. Read the parlay. Done. Captured fixtures are `hardrock-graphql.json`, `draftkings-outcomes.json`, `draftkings-social-post.json`, `fanduel-decode.json`, `fanduel-prices.json`, and `betmgm-fixture-view.json`. Live checks after the tests: DraftKings outcome `MEM Grizzlies`, FanDuel `San Antonio Spurs`, BetMGM `Minnesota Timberwolves -2.5`. The DraftKings social post came back without legs. Hard Rock GraphQL answered once and that body is the fixture. A later confirmation from this machine got 403, and the page says the link was seen and the slip was not read.
2. A failed pull is not a parlay. Done. Empty reads do not say "N-leg parlay" and Analyze stays disabled.
3. The editor can finish a leg. Done. Away, home, player, and price are on an unresolved card. Remove does not ask.
4. Page behavior. Done. The paste card names the book while it reads, errors stay on that card, and history uses the list fields.
5. Polish. Done in the page styles. Playwright walked 1440×900 and 390×844, including Load slip under the field on the phone width. A still with the pointer on the rim was not captured.
6. Tests. Done with the sections they cover. `npm test`, `npm run typecheck`, `npm run test:api`, `npm run test:web`, and `npm run test:e2e` passed.

## Next: FanDuel share `FX2JVXT`

Done December 2, 2026, on `college-update`.

The share id is priced through the sportsbook market on the facet (`associatedMarkets[].externalMarketId`). Both legs stay, both sides stay, and a moneyline handicap of 0 is not a line. An empty price keeps one card per selection. The page does not invent a blank leg. History says Unpriced when the book answered and no price landed, and an unread row shows the notice. Analyze is a ghost button until every checked leg has a price, and the reason is on the page. The phone rail fades at the cut. The loaded-link row stacks at 390.

Chrome, automated, on `http://127.0.0.1:5173/parlay-intelligence`, at 1440×900 and 390×844. Load slip resolved the share. Unchecking Over changed the combined price from +301 to -108. Analyze was left unpressed. The board at 8:54 PM Eastern was Chicago Bulls -108 and Over 230.5 +108. The fixture `test/fixtures/shares/fanduel-share-external.json` is an earlier capture of the same markets, Bulls -106 and Over 230.5 -140. The game was already underway, so the number moved. The market ids did not.

### Preview

Pasted, then Reading FanDuel.

![Share link pasted](screenshots/fx2-01-pasted-1440.png)

![Reading FanDuel](screenshots/fx2-02-reading-1440.png)

Loaded slip at 1440. Same game is named before Analyze. Edit leg stays closed.

![Loaded Knicks at Bulls slip](screenshots/fx2-03-loaded-1440.png)

![Bulls moneyline and Over 230.5](screenshots/fx2-04-legs-1440.png)

Over unchecked. The combined price follows the Bulls leg.

![Over unchecked](screenshots/fx2-05-unchecked-1440.png)

The new row is FanDuel · 2 legs · Read. The earlier empty read is 2 selections · Unpriced.

![Recent slips](screenshots/fx2-06-history-1440.png)

Phone width. Paste another link is under the loaded line, and the rail fades after Runs.

![Phone summary](screenshots/fx2-07-phone-390.png)

![Phone legs](screenshots/fx2-08-phone-leg-390.png)

Watched December 1, 2026, in Chrome, on the dev app at `http://127.0.0.1:5173/parlay-intelligence`, at 1440×900 and 390×844. Pasted `https://sportsbook.fanduel.com/addToBetslip?shareCode=FX2JVXT`. Did not press Analyze.

The code expands. The prices are on a different market id than the one the decoder returns. The page throws both legs away and draws one blank card.

### What the link contains

Decode returns two pairs:

- Market `42.629636045`, selection `237494`.
- Market `42.630061444`, selection `7017823`.

A facet search on those ids finds the game. Each sportsbook market keeps the share id on `associatedMarkets[].externalMarketId` and its own id on `marketId`:

- `717.200254585` is Moneyline for New York Knicks @ Chicago Bulls, NBA, open `2026-12-02T01:13:00.000Z`. Knicks `237482` is -220. Bulls `237494` is +168.
- `717.200523236` is Total Points on that same event. Over `7017823` is -112 at 230.5. Under `7017824` is -118 at 230.5.

`getMarketPrices` with the `42.*` ids returns no rows. The same call with the `717.*` ids returns both American prices. `mergeFanDuel` matches the share id to `market.marketId`, so the Bulls and Over runners never attach. `counted()` then sees zero resolved legs and returns `legs: []` with "0 of 2 selections came back from FanDuel."

The screen after Load slip:

- The button correctly reads "Reading FanDuel" while the request is in flight, and the FanDuel badge sits on the book line.
- The summary is only "0 of 2 selections came back from FanDuel."
- Under that is one checked card, "Leg 1", status Needs edit, selection "New leg", market `other`, every field empty.
- History adds "FanDuel · 0 legs · Not read" and the headline "The link did not include a readable line."
- Analyze is disabled. At 0.55 opacity the mint button still looks like the action.

### Read this slip

1. Treat the decoded market id as the external id. After the facet returns, price `market.marketId` (`717.*`). Do not price `externalMarketId` (`42.*`).
2. Match each decoded selection to the runner on the market whose `associatedMarkets[].externalMarketId` equals the share market id. The selection ids already match.
3. Keep both sides so devig can run. Knicks -220 sits opposite Bulls +168. Under -118 sits opposite Over -112.
4. A moneyline handicap of 0 is not a line. The Bulls card is `Chicago Bulls · moneyline · +168`. The total card is `Over · total 230.5 · -112`. League is NBA. Matchup is New York Knicks @ Chicago Bulls. Kickoff is that open date in Eastern time.
5. The summary says the two legs are the same game before Analyze. Both cards already know the event id.
6. If the facet names the runner and the price call is empty, keep one Needs edit card per selection with the runner, market, matchup, and line filled in. `counted()` can still say "0 of N" when nothing is priced, and it returns those N cards.
7. The page offers Add leg when the book returns `legs: []`. It does not invent a checked "New leg" under that notice. `setLegs` today does that whenever the saved list is empty.
8. Save a sanitized fixture of this shape: the decode pairs, the facet market that carries `externalMarketId`, and the priced `717.*` body. `fanduel-prices.json` is an indexed `717.*` moneyline and does not cover a share code whose market id is `42.*`.

### Polish from the same walk

- Book, saved Eastern time, and the source link render on an unread summary too. They currently render only when at least one leg has a price, so this slip hides the link that was just loaded. The link stays copyable text.
- "Not read" is for a link the book did not answer. This book answered. History uses the selection count and "Unpriced" when no price landed. "Read" stays for a slip with a priced leg. "Analyzed" stays as it is.
- Older rows still show "every checked leg.. Analyzing grades each leg and does not run until you ask." That sentence is stored on those slips. New resolves no longer write it. A row that was not analyzed shows the notice. An analyzed row shows its stored headline.
- A disabled Analyze uses the ghost treatment. The reason is visible in the summary: "Add a price to each checked leg before analyzing." The accessible name already says this. The mint fill at 0.55 opacity does not.
- At 390 the rail scrolls, and nothing shows that Compare, Saved odds, Settings, and Pause are off to the right. The last visible label is "Co". Fade the rail edge so the cut is obvious, and keep Pause reachable.
- The collapsed paste row stacks at 390. "Loaded from FanDuel." and "Paste another link" sit side by side, and the sentence wraps inside the pane. Full width, same as Load slip under the field.
- A resolved card stays closed. The editor does not open on Bulls or Over once the price is there.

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
