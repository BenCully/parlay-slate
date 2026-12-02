# Mobile layout plan

Prepared December 2, 2026. Walked in Chrome with an iPhone 14 viewport, 390×844, on `http://127.0.0.1:5173`. The page itself does not scroll sideways. The overflow is inside rows that clip, wrap in the wrong place, or leave a control off-screen.

## Progress

Not started. The walks are recorded below. No layout code has changed.

Update this list in the same turn as the code. `Not started` means untouched. `In progress` names what is left. `Done` names the UTC date and what landed. Leave the note. A status edit in this file does not get a changelog entry. A visual change does.

1. Viewport, safe area, and `dvh`. Done 2026-12-02. `viewport-fit=cover`, theme color `#0b0f14`, `100dvh`, and one safe-area inset on the rail and the page.
2. Rail. Done 2026-12-02. The phone bar wraps under 730px, stays one row from 730px to 799px, and the sidebar starts at 800px. Short pages no longer stretch the bar.
3. Sport row and the Games / Props / Tickets control. Done 2026-12-02. Sports wrap under 730px. The segment grows up to 560px.
4. Slate header, meta, and the 3D well. Done 2026-12-02. Counts stack under 730px. The empty well is the preview button until it is opened, including a wide window shorter than 800px. The server line is an Eastern clock. Meta values wrap.
5. Game rows. Done 2026-12-02. Cards on a narrow or short window, and when the board column is under 640px. The five-column table stays at iPad landscape and desktop.
6. Sticky board header. Done 2026-12-02. The offset is the measured phone-rail height. A sidebar sticks the head at the top of the content.
7. Dialog. Done 2026-12-02. The sheet is under 700px. Wider windows keep the centered card, inset by the safe area. The body scrolls.
8. Parlay intelligence. Done 2026-12-02. Filters are one column under 730px. Delete sits under the headline there. A short window shrinks the share field to two lines.
9. Runs. Done 2026-12-02. Open is a ghost button. On a window shorter than 500px it sits on the title row.
10. Saved odds. Done 2026-12-02. Pills use the league label. The raw key stays on the title.
11. Hover, and the settings motion row if it clips. Done 2026-12-02. Lift and sheen require `(hover: hover) and (pointer: fine)`. System, Reduced, and Full still fit at 390px.
12. Checks. Done 2026-12-02. `npm test`, `npm run typecheck`, and `npm run test:web` passed. Chrome viewports and the booted iPhone 18 Pro and iPad (A16) were walked. Stills are linked under After.
13. Phone scroll and tab size. Done 2026-12-02. Under 800px wide, and under 700px tall, the document scrolls and the phone bar sticks. A route change returns to the top. The six destinations are 30px tall on a phone. The detail sheet uses the small viewport and its body scrolls.

## How an agent works this plan

Stay on the current branch. Do not commit or push unless asked. Do not start a paid run. Do not press Analyze or Start analysis.

The **Work** sections are what to build, in order. A later section depends on the breakpoints and the rail height from an earlier one. Do not restyle a page before the shell exists.

What is wrong, How to fix it, Landscape, Notch, iPad, How the pieces fit, and Preview are the evidence from December 2, 2026. Screenshots are in `plan files/wip/screenshots/mobile/`. When How to fix it disagrees with a Work section, follow the Work section. The numbered phone list was written before the iPad walk.

Each Work section has Files, Do, Done when, and Do not. Mark that section's Progress line before leaving it.

Prove the layout at these sizes. The dev app is `npm run dev:web` at `http://127.0.0.1:5173`. Soccer Premier League and Football NCAA are the populated boards. Compare, New run, and Settings are the short pages.

Two simulators are already booted in Device Hub on iOS 27.2. Use them. Do not boot a second iPhone or a second iPad, and do not shut one down to use the other.

- iPhone 18 Pro, `F9CC406F-0AEC-4520-AF5D-F74B49BAB526`
- iPad (A16), `3A944695-C6A5-43EF-82D8-82AB5BA82EA2`

`xcrun simctl openurl <udid> http://127.0.0.1:5173/` opens Safari on that device. The simulator reaches the Mac at that address. `xcrun simctl io <udid> screenshot <file>` captures the screen. Rotate from the Device Hub Device menu, Orientation. If a device is on the lock screen, swipe up to open it. There is no passcode. Chrome at the sizes in the table is still useful for measuring overflow. The Device Hub shots are the ones that show the island, the home indicator, and `100vh`.

| Name | Size | Why |
| --- | --- | --- |
| Phone portrait | 390×844 | Rail clips, cards, one-column filters |
| Small phone landscape | 667×375 | Pause clips, Formula 1 clips |
| Phone landscape | 750×340 and 756×352 | One-row rail, short height, table comes back |
| Half split | 590×734 | Phone rail, cards |
| iPad portrait | 820×1094 | Sidebar, table, short-page rail |
| iPad landscape | 1180×688 and 1180×734 | `100vh` hides Pause, scene eats the fold |
| Desktop | 1440×900 | Sidebar and table must stay |

Leave the decision colors, the 0.60 and 0.80 gates, and the slip words. Nav items stay links so the URL still changes. They look like the glass chips. A control that performs an action, or whose only job is to open a run, is a button. Skip to content stays a link. Inputs stay at least 16px so iOS does not zoom on focus. Do not sniff the user agent. iPad Safari 27.2 sends a desktop Macintosh string. Width and height pick the layout.

## Work

### 1. Viewport, safe area, and `dvh`

Files: `web/index.html`. `web/src/styles/tokens.css` (`html, body, #root`). `web/src/styles/ui.module.css` (`.shell`, `.rail`, `.workspace`).

Do:

- Viewport meta is `width=device-width, initial-scale=1, viewport-fit=cover`.
- `theme-color` is `#0b0f14`.
- The shell and the rail use `100dvh`, not `100vh`. On iPad landscape Safari, `100vh` was 763px and the visible height was 688px, so Pause sat below the web view.
- Paint the page background to the edges. Inset the controls once. The rail's inline padding is `max(10px, env(safe-area-inset-left))` and the matching right inset. The rail's top padding includes `env(safe-area-inset-top)`. The page bottom padding includes `env(safe-area-inset-bottom)`. The rail's bottom padding includes that bottom inset so Pause clears the home indicator.
- Do not also pad `body` by the same insets. That double-pads.

Done when: a phone landscape frame has no black side bands with a second inset inside them. iPad landscape shows Pause inside the visible sidebar. The home indicator does not cover Pause or the last line of a scrolled page.

Do not: treat iPad cover as an island fix. On iPad (A16), cover left the safe area at top 0, sides 0, bottom 20px. The side insets matter on the iPhone.

### 2. Rail

Files: `web/src/styles/ui.module.css` (`.shell`, `.rail`, `.active`, `.navLink`, `.brand`, `.pause`). `web/src/app/AppShell.tsx` only if a class hook is required.

The phone rail is the block at `max-width: 899px`: one row, `flex-wrap: nowrap`, a right-edge mask, and `.active` as `inset 3px 0 0`. The sidebar is the default column, `height: 100vh`, from 900px up.

Do:

- Under about 730px, wrap the destinations. Slate, Parlays, Runs, Compare, Saved odds, Settings, and Pause stay on screen at 390 and at 667. Drop the words Parlay Slate if the mark plus the links still do not fit. Pause stays a button. The selected item is a filled glass chip. Each target is at least 44px tall. Remove the mask once nothing hides past the edge.
- From about 730px to about 799px, keep one row when it fits. At 750 and 756, Pause fits today. Do not force a wrap there.
- Start the sidebar at about 800px. iPad portrait (820) is a column. A sideways iPhone (750 and 756) stays on the phone bar.
- On the phone rail, stop the grid from stretching the bar on a short page. `align-self: start` on the rail and `align-content: start` on the shell. Compare at 820 measured a 462px rail with the links in the vertical middle, because the one-column grid stretched an auto row inside `min-height: 100vh`. After the sidebar moves to 800, prove the phone rail on Compare at 390 and at 750: one band of links, not a tall empty card.

Done when: 390 and 667 show every destination and Pause. 750 shows one row including Pause. 820 shows the sidebar. 1180 shows the sidebar with Pause inside the visible column. 1440 still shows the sidebar.

Do not: wrap the 750px row just because 390 wraps. Do not leave the sidebar at 900px. iPad portrait misses it by 80px.

### 3. Sport row and the Games / Props / Tickets control

Files: `web/src/components/tab-bar.module.css` (`.sport` loses `flex-wrap` under 899px, `.segment` is `width: min(100%, 420px)`).

Do:

- Under about 730px, the six sports wrap or sit in two rows of three. No sideways hunt at 390. League chips stay as they are.
- At 750 and wider, one sport row is fine when it fits. Formula 1 was past the edge at 667 and on screen at 750.
- Let Games / Props / Tickets grow with the content, up to about 560px. At 390 it stays full width of the page. At 820 it should not sit as a 420px control under a full-width sport row.

Done when: 390 shows all six sports without a horizontal scroll. 820 shows a segment wider than 420px and still left aligned with the sports. The league underline does not move.

### 4. Slate header, meta, and the 3D well

Files: `web/src/features/slate/slate.module.css` (`.summary`, `.sceneSlot`, `.phoneMeta`, `.meta dd`, `.counts`, `.tools`). `web/src/features/SlateView.tsx` (`useMinWidth(900)` sets `presentation` and `quality`). `web/src/three/SceneHost.tsx`. `web/src/features/format.ts` (`savedClock`).

`useMinWidth(900)` already collapses the scene under 900px. The slot still reserves 168px in `.sceneSlot` under 899px, and 276px from the base rule. The server line is `Server time at load:` plus the raw ISO string in `SlateView.tsx`.

Do:

- Under about 730px, stack the count pills, then New run full width. Break the phone meta on the ` · ` separators so `succeeded` is not stranded on its own.
- At 750 and at 820, keep the counts and New run on one row. They fit.
- Do not reserve the empty well. Under 900px, and whenever the window is shorter than about 800px, the slot is only the Show 3D preview button until that button is on. Then the scene may open. The button stays.
- At 1180 with a short window (688 and 734), the inline scene must not cost 276px. Cap it or use the same collapsed slot so the sport row and the first game row are on the first screen. A tall desktop (1440×900) keeps the inline scene.
- `.meta dd` may wrap. `2026-12-01 Eastern` and `Dec 1, 6:08 PM EST` were ellipsized beside the 340px scene.
- The server line uses `savedClock`, the same Eastern clock as the run cards.

Done when: 390 has no 168px empty band and New run is full width. 750×340 shows the sport row on the first screen. 820 keeps one row of counts and does not reserve the well. 1180×688 shows a game row on the first screen, and the odds day and saved time are fully visible. 1440 still shows the inline scene.

Do not: stack the iPad counts. Do not leave `useMinWidth(900)` as the only height rule. iPad landscape is wider than 900 and shorter than 800.

### 5. Game rows

Files: `web/src/features/slate/slate.module.css` (`.head`, `.row`, `.price`). The card stack is the `max-width: 720px` block.

Do:

- Cards on a narrow or short window: 390, 590, 667×375, 750×340, and 756×352. The matchup may wrap under the crests. The price is on its own line. `.price` is `white-space: nowrap` today, so a long book name collides with the market.
- Keep the five-column table at 1180 and at 1440.
- At 820, after the sidebar, the content column is about 560px. Keep the table if the price and the action still clear the selection. NCAA names may wrap inside the selection cell. They already do at full 820. If the price collides, use cards from the content width. Do not switch cards on at `max-width: 899px`. That would throw away the table that already reads on this iPad.

Done when: a landscape phone shows cards, not the five column heads. iPad landscape and desktop show the table. A Sunderland row and a San Diego State row are readable at 820.

### 6. Sticky board header

Files: `web/src/styles/tokens.css`. Under 899px, `[data-pane][data-sticky]` is `top: 78px`.

Do: the offset is the safe-area top plus the rail's height. A wrapped rail is taller than 62px. A sidebar sits beside the board, so the header sticks at the top of the content column, not 78px down.

Done when: scrolling a soccer board at 390, the column head sits under the wrapped rail and does not slide beneath it. At 820 and 1180 the head sticks at the top of the content, level with the sidebar, and does not leave a 78px gap.

### 7. Dialog

Files: `web/src/components/dialog.module.css`. Under 899px the dialog is `position: fixed; inset: 0; height: 100dvh`.

Do:

- The sheet is only under about 700px wide. At 390 it is a sheet. The head padding includes `env(safe-area-inset-top)`. The body already pads the bottom.
- At 750×340, at 820, and at 1180, keep the centered card. Inset it by the safe area on every side. At 820 the sheet measured 820×1094 with the facts at the top and empty space below. Landscape already uses a 560×624 card.

Done when: 390 opens a sheet with Close inside the safe area. 820 opens a card, not a full-viewport sheet. 750×340 opens a card, not a sheet that covers the short window. Close stays at least 44px.

Do not: key the sheet on `orientation: portrait`. iPad portrait is portrait and 820px wide.

### 8. Parlay intelligence

Files: `web/src/features/intelligence/intelligence.module.css` (the `max-width: 720px` block, `.field`, `.historyItem`). `web/src/features/intelligence/ParlayIntelligenceView.tsx` (`RecentSlips`).

Do:

- Under about 730px, one column: search, state, book, sort, each full width. The slip is the card. Delete is a ghost button on the card's last line. The headline wraps in full. It does not sit in a side column.
- On a window shorter than about 500px, the share field is about two lines. The book chips wrap inside the card. Load slip may stay beside the field at 750. That row is fine. The chips being cut off by the window is not.
- At 820 and 1180, keep the field beside Load slip and keep the four filters on one row. They fit. Delete beside the headline is fine when the headline is not clipped.

Done when: 390 shows the full headline `None of the legs could be read` and a one-column filter stack. 750×340 shows the book chips without scrolling the page to find them. 820 still has one filter row.

### 9. Runs

Files: `web/src/features/runs/RunHistory.tsx` (the `NavLink` whose text is `Open`). `web/src/features/runs/RunHistory.test.tsx` looks for that link. `web/src/styles/ui.module.css` (`.sectionTitle`, `.idLine`).

Do: Open is a ghost button, the same control as Replay and New run. The id stays in `.idLine` and wraps. It is not the control. The title may wrap. On a window shorter than about 500px, Open sits on the title row so the first card's action is on screen.

Done when: no blue underlined Open at 390, 750×340, 820, or 1180. The hit target is at least 44px. At 340px tall, the first card shows Open without scrolling. The test looks for the button.

### 10. Saved odds

Files: `web/src/features/odds/SavedOddsView.tsx`. The pill text is `slate.sport`. `title` is already the raw key.

Do: the pill shows the league label the slate already uses. NFL, NCAA, Premier League, Champions League, La Liga, Serie A, Bundesliga, Ligue 1, MLS, NHL, NCAA Men, NCAA Women, NBA, MLB, F1. The odds keys live on the sport modules (`oddsKey` in `sports/football/ncaa.ts`, `sports/soccer/index.ts`, and the matching files). If the web bundle cannot import `sports/`, put a browser-safe map next to the view. Keep the raw key on `title`. An unknown key stays the key. Replay stays a button.

Done when: the pills on the saved-odds page do not read `americanfootball_ncaaf` or `soccer_uefa_champs_league`. Hover or focus still exposes the key.

### 11. Hover, and the settings motion row if it clips

Files: `web/src/styles/tokens.css` (`[data-glass]:hover` and the input hover rules). `web/src/components/button.module.css`. `web/src/features/intelligence/intelligence.module.css` (`.load:hover`). The settings motion row is in the settings feature.

Do: gate the lift and the sheen with `(hover: hover) and (pointer: fine)`. A tap on a phone must not leave the hover wash stuck. After the rail wrap, if System, Reduced, and Full clip, stack them. They fit at 390 today.

Done when: the hover rules do not apply under `(hover: none)`. The settings row is readable at 390.

### 12. Checks

Do:

- `npm test`, `npm run typecheck`, and `npm run test:web`. Add or update a test where a section changes a contract the tests already assert. The Open link test is one. `npm run test:api` only if a server file changed. This plan should not need one.
- Walk the viewports in the table above on the saved slate. Exercise a game row so the dialog opens, then close it. Scroll the soccer board far enough to see the sticky head. Open Compare and Runs.
- Add stills under `plan files/wip/screenshots/mobile/` with an `after-` prefix for the sizes that were broken: phone portrait rail, phone landscape first screen, iPad portrait Compare, iPad portrait dialog, iPad landscape sidebar with Pause and a game row. Link them at the bottom of Preview.
- One `changelog.md` entry for the visual change. Heading is the UTC time it landed, `YYYY-MM-DDTHH:MM:SSZ`, no milliseconds. Say what changed for each width. No secrets.
- Mark every Progress line Done, with the date and what landed.

Done when: those checks pass, the stills are linked, and the changelog entry is the newest one.

## What is wrong

### The top rail

On every screen the rail is one row that does not wrap: mark, Parlay Slate, Slate, Parlays, Runs, then a clipped Compare that reads `Co`. Saved odds, Settings, and Pause are past the edge. A fade hints that more is there. Nothing shows that the row scrolls, and Pause is the control a person needs when the 3D view is on.

The active item uses a left inset, which is the desktop rail treatment. In a horizontal row that bar sits on the side of a tab and does not read as the selected screen.

### Sport chips

Football, Soccer, and Hockey fit. Basketball, Baseball, and Formula 1 sit past the right edge of the same kind of row, with no fade. The league row under them (NFL, NCAA) is fine. Games, Props, and Tickets fit.

### Slate header

The count pills and New run share one grid. The pills wrap to three lines. New run stays on the right, alone, in the middle of that block. Tickets ends on its own line under the pills.

The meta line breaks as `Quotes 3 hr old ·` and then `succeeded` on the next line. The raw server stamp at the bottom of the board is `2026-12-02T02:29:48.878Z`.

The 3D slot is 168px tall and, until Show 3D preview is pressed, it is an empty well with a sliver of the scene. That pushes the board below the first screen.

### Game cards

A matchup such as Leeds United @ Manchester City sits on one line beside two crests. It fits on this slate. The price is `white-space: nowrap`, so a longer book name shares the line with the market and will collide before the title wraps. The card is doing too many jobs in two columns.

### Parlay intelligence

Search, All states, All books, and Newest are a wrapping flex. Search and All states share the first line. All books and Newest share the second, and Newest does not grow, so a gap sits beside it. The four controls should be one column.

On a slip row, Delete sits in a side column. The headline is squeezed and clips (`None of the legs could be read`). The fair-chance line wraps as `(~1` / `in 4.5)..`.

### Runs

Each run is a card. The action is the word Open, drawn as the browser's blue underlined link. The run id is a 32-character mono string. It wraps, and it is the loudest line after the title. The sport list wraps cleanly.

### Saved odds

The pills show odds keys: `americanfootball_ncaaf`, `soccer_uefa_champs_league`, `soccer_germany_bundesliga`. They wrap inside the pill, so the pill becomes a wide lozenge of a raw key. The slate already has short names for those leagues. Replay is a real button and can stay.

### New run, Compare, Settings

These three are the pages that already stack. Selects are full width and at least 44px. Start analysis is a button. Settings puts System, Reduced, and Full in one row. They fit, and they are tight. Compare is two selects and a lot of empty space under them. The shared rail is the problem on these pages, not the form.

## How to fix it

Phone notes from the 390px walk. The Work section is the build order. Where this list disagrees with a Work section, follow the Work section.

Do the rail and the sport row first. They are on every slate screen. Then the slate header, then the two lists that clip, then the links.

1. Rail, under 900px. Put the mark and the name on their own, or drop the words Parlay Slate and keep the mark. Let the destinations wrap onto a second line instead of scrolling under a fade. Slate, Parlays, Runs, Compare, Saved odds, Settings, and Pause all stay on screen. Pause stays a button. The selected destination is a filled glass chip, not a left inset. Keep each target at least 44px tall.
2. Sport row. Same rule. Six sports visible without a sideways hunt. Two columns of three, or a wrapping row of equal chips. Add the same fade only if a row still scrolls. League and Games / Props / Tickets stay as they are.
3. Slate header. Stack the count pills, then New run full width under them. Break the meta line on the `·` separators so a word such as succeeded is not stranded. Show the server time as an Eastern clock, the same way the run cards do, not the raw ISO string. On a phone, do not reserve 168px for the 3D well until Show 3D preview is on. The button stays.
4. Game cards. Let the matchup wrap under the crests. Put the price on its own line under the market. Do not keep the price on one unbreakable line beside the market.
5. Recent slips. One column: search, state, book, sort, each full width. The slip is the card. Delete is a ghost button under the card, or on the card's last line, and it does not steal width from the headline. The headline wraps in full.
6. Runs. Open is a ghost button, the same control as Replay and New run. The id stays available and wraps, in the quiet mono line, and it is not the thing a person taps. The card title may wrap. It does not ellipsize a time that would have fit on two lines.
7. Saved odds. Pills use the league's short name (NCAA, NFL, Champions League), not the odds key. Replay stays a button.
8. Settings motion row. If the three labels ever clip, stack them. They fit at 390 today, so this is only if the wrap from the rail change makes the page narrower.
9. Notch and chin. See the section below. The page has to paint into the island and the home indicator, and the controls have to sit inside the safe area.
10. Short landscape. See the section below. A sideways phone is wide and about 340px tall. The portrait stack is the wrong layout for that shape.
11. The 720px switch. Card layout, the stacked paste box, and the one-column compare pair turn off above 720px. A landscape iPhone is wider than that, so the desktop row comes back inside a short window. Do not move that switch to 899px. An iPad portrait is 820px wide and the five-column table is the right density there. Use cards when the window is short, or when the content column is narrow. See the iPad section.
12. Sticky offset. The board header sticks at `top: 78px` under 900px. That number matches one measured rail (16px margin plus a 62px bar). A wrapped rail is taller, and a safe-area pad will move it. Set the offset from the rail, not from a constant.
13. Run cards on a short screen. One card is taller than a landscape window, so Open is cut off the bottom of the first card. On a short screen put Open on the title row and tuck the id.

Leave the decision colors, the 0.60 and 0.80 gates, and the slip words as they are. Nav items stay links so the URL still changes. They should look like the glass chips. A control that performs an action, or whose only job is "go to this run," is a button. Skip to content stays a link.

## Landscape

Checked at three widths. iPhone 14 landscape in Chrome measured 750×340. iPhone SE (3rd gen) landscape measured 667×375. iPhone 16 Pro landscape measured 756×352. Device Hub's iPhone 16 Pro in Landscape Left matches that shape, with the home indicator drawn on top of the page.

What works when the phone is sideways:

- On the 16 Pro and the iPhone 14 width, the rail fits on one line, including Compare, Saved odds, Settings, and Pause. Do not force that row to wrap when it already fits.
- The meta line `Jev · All books · 2026-12-01 Eastern · Quotes 4 hr old · succeeded` fits on one line.
- The five count pills and New run sit on one line. New run is no longer stranded in a hole.
- Search, Any action, and Reset filters sit on one line. That row is the right shape for this width. The portrait plan's "one column of filters" is for a narrow width, not for every phone.
- Settings, the display select, and the new-run form use the width. Nothing in those forms overflowed at 750.

What does not:

- The first screen is still the rail, the title, the pills, and the empty 3D well. The well is 168px inside a window about 340px tall, so the sport chips and the board are below the fold in both Chrome and Device Hub. Show 3D preview is the last thing on the screen, sitting on the home indicator.
- On the SE width (667), Pause is clipped to `Pau` and the Formula 1 chip is past the edge. The fade is not enough. The wrap rule from the portrait plan still applies under about 730px, including a small phone on its side.
- Parlay intelligence puts the textarea and Load slip on one row, because that layout only stacks under 720px. The book chips are cut off by the bottom of the window. The field is 72px tall, which is a lot of a 340px screen.
- Runs still uses the blue Open link. The first card is taller than the window, so Open is the line that gets cut. Twenty-three Open links were on the page. The list is about 5400px tall.
- The server stamp is still the raw `2026-12-02T02:35:28.509Z`, now on one line, still not a clock.
- The NFL board on this save was empty ("0 shown", quotes 4 hours old, kicked-off games kept). The soccer cards from the portrait walk are the populated rows. This landscape pass did not get a priced row on the first screen.

The desktop table comes back too early on a short phone. `slate.module.css` hides the column head and stacks a row into a card only under 720px. A landscape iPhone is wider than 720 and narrower than 900, so a full board uses the five-column row in a short window. Keep the cards for that short window. Do not move the card rule to 899px. iPad portrait is 820px wide, and that table is readable there. The iPad section is the cut.

The same 720px line stacks the compare pair, the paste box, and the intelligence editor. In landscape those can stay side by side when they fit. Load slip beside the field is fine at 750. The book chips under it are not, because the block is taller than the window. Shrink the textarea to two lines when the height is under about 500px, and let the chips wrap inside the card instead of being the thing the window cuts.

## Notch, chin, and the home indicator

Device Hub, iPhone 16 Pro, portrait: the clock, the island, and the battery sit in a black system band. The page starts under that band. The site background does not enter it. At the bottom, Safari's address bar covers the search field. The home indicator sits under that toolbar.

Device Hub, same phone, Landscape Left: black bands remain on the left and the right, outside the page. The home indicator is drawn across the 3D well. Show 3D preview is in that strip.

`web/index.html` sets `width=device-width, initial-scale=1` and does not set `viewport-fit=cover`. Without that, Safari keeps the layout viewport inside the safe rect and paints its own black in the island, the rounded corners, and the home-indicator strip. The only `safe-area-inset` in the app is the dialog body bottom, and it does nothing until the viewport is allowed to cover.

Filling the chin means the app background reaches the physical edges, and the controls stay inside the safe rect.

- Viewport: `width=device-width, initial-scale=1, viewport-fit=cover`.
- `theme-color` set to the page background (`#0b0f14`) so the status bar matches once the page is allowed underneath it.
- `html` and `body` keep `background: var(--bg)` and use `min-height: 100dvh`. `100vh` on iOS includes the area behind the Safari toolbar, which is why the search field sits under the address bar.
- Do not pad the whole body and also pad the rail. Pad once. The rail's inline padding is `max(10px, env(safe-area-inset-left))` and the matching right inset. The rail's top padding includes `env(safe-area-inset-top)`. The page bottom padding includes `env(safe-area-inset-bottom)`. After `viewport-fit=cover`, those insets become real. Before it, they are zero, which is why a Chrome frame did not show the problem.
- In landscape the large insets are on the left and the right (the island and the opposite corner), and a smaller one is on the bottom (the home indicator). A full-bleed background with padded content is the split. Padding the whole page on the left by 59px and also leaving the black band is the failure to avoid.
- The dialog, under 900px, is `position: fixed; inset: 0; height: 100dvh` with radius only on the top corners. That is a portrait sheet. In landscape it becomes the entire short screen, and the close button has no safe-area pad, so with cover it will sit under the island. Use the sheet only for portrait (`orientation: portrait`). In landscape keep the centered card, inset by the safe area on every side. The sheet's body already pads the bottom. The head needs the top inset too.
- The sticky board header's `top: 78px` has to include the safe-area top plus the rail height. A constant will be short once the rail grows a safe-area pad, and the header will slide under the rail.

The largest text size in Device Hub did not change the page. Type is set in `px` (`body` 16px, nav 15px, buttons 14px, several labels 12px and 13px). The iOS text-size control will not rescue a clipped label. Do not rely on it. Inputs inherit 16px from `body`, so focusing a field should not make iOS zoom. Keep it that way if a control gets its own `font-size`.

`hover` styles on glass and buttons will stick after a tap on a phone. Gate the lift and the sheen with `(hover: hover) and (pointer: fine)`.

## iPad (A16)

Device Hub 27.2, iPadOS 27.2, iPad (A16), model iPad15,7. The panel is 1640×2360 pixels at 2x, so the screen is 820×1180 points in portrait and 1180×820 in landscape. There is no Dynamic Island and no home button. A home indicator sits on the bottom. Finger input reported `hover: hover` false, `pointer: fine` false, `pointer: coarse` true, and five touch points. Safari's user agent is a desktop Macintosh string (`Version/27.2 Safari/605.1.15`). The app does not branch on that string. Width is what picks the layout. Do not add an iPad check against the user agent.

Safari's layout viewport, portrait, was 820×1094 with only the address bar, and about 820×1048 once a tab strip was open. Landscape, with the tab strip open, was 1180×688. `100dvh` and `100svh` matched that 688. `100vh` was 763. The safe area, with and without `viewport-fit=cover`, was top 0, left 0, right 0, bottom 20px. Cover did not pull the page under the toolbar. The page already paints edge to edge inside the web view. The home indicator is the only inset, and it sits on the last line of content.

This is not the iPhone letterbox. The iPhone plan's cover and side insets still belong on the phone. On this iPad they do not create side bands, and they do not fix the sidebar.

### What already works in portrait

820px is wider than a phone and 80px short of the sidebar.

- The horizontal rail fits on one line when it is only as tall as its links: mark, Parlay Slate, Slate, Parlays, Runs, Compare, Saved odds, Settings, and Pause.
- Football through Formula 1 fit. Premier League through MLS fit. NFL and NCAA fit.
- The count pills and New run sit on one line. The meta line fits, including "succeeded".
- Search and Action sit on one line. Parlay intelligence keeps the field and Load slip on one row, and Search, All states, All books, and Newest on one row. Delete sits beside the slip and the headline is not squeezed.
- The five-column game table is the right density. Sunderland @ Liverpool, the kickoff, the market, `-340 · DraftKings`, and Ready 0.94 each have a column. "spread favorite" wraps onto the point. San Diego State Aztecs @ Boise State Broncos wraps inside the selection cell and stays readable. Props do the same for a player and a line.
- New run stays two columns. Compare stays two selects. Neither page needs the phone stack.
- The page does not scroll sideways.

Do not apply the phone portrait stack here. One column of filters, a full-width New run, and cards instead of the table would throw away a layout that already fits.

### The rail grows on a short page

Compare, New run, Settings, Parlay intelligence, and an empty Formula 1 board do not fill 1094px. The nav then becomes a tall empty glass card, and the links sit in the vertical middle of it. Measured heights at 820×1094: Compare 462px, New run 318px, Settings 272px, Parlay intelligence 150px, empty Formula 1 149px. A populated soccer board keeps the rail at 62px.

The shell is a grid with `min-height: 100vh`. Under 900px it is one column. Extra space in that grid stretches the auto rows, and the rail is `align-items: center`, so the links center inside the stretch. A long page has no extra space, so the bug hides.

Fix, under 900px: `align-self: start` on the rail, and `align-content: start` on the shell. The rail stays one row of links. The empty space stays below the page, not inside the nav.

### Portrait is still the phone chrome

The sidebar starts at 900px. This iPad misses it by 80px, so an 11-inch portrait screen gets the floating phone bar. The bar works, and it also steals a band above every page. Landscape already shows the sidebar working on this device.

Move the sidebar down to about 800px. iPad portrait (820) gets the column. An iPhone 16 Pro on its side (756) and an iPhone 14 on its side (750) stay on the phone bar. After the sidebar lands, the content column is about 560px. Keep the five-column table if the price and the action still clear the selection. If they collide, switch to cards from the content width, not from the viewport. A viewport rule of 899px would turn this iPad's good table into cards.

The Games / Props / Tickets control is `width: min(100%, 420px)` and left aligned. On this width it looks like a phone control under a full-width sport row. Let it grow with the content, up to about 560px.

The 3D well is the collapsed phone slot: 168px tall, 788px wide, empty until Show 3D preview. On tickets it sits under the "No ticket" message. Do not reserve that band until the preview is on. The button stays.

A game detail is a full-viewport sheet because the dialog rule is `max-width: 899px`. The sheet measured 820×1094. The facts end, and the rest of the sheet is empty. Landscape, at 1180, already uses the centered card (560×624). Use the sheet only under about 700px wide. iPad portrait gets the card. A portrait-only media query would still sheet this iPad.

Open is still the browser's blue underlined link, 23px tall, and the link stretches the width of the card (about 758px). The hit target is a thin strip across the card. Twenty-three of them were on the runs list. Make Open a ghost button. The id stays the quiet mono line.

Saved-odds pills still show `americanfootball_ncaaf`, `soccer_uefa_champs_league`, and the rest. On this width many of them fit on one line inside the pill. They are still raw keys. Use the short league names. Replay is already a full-width button.

The server stamp is still `2026-12-02T02:57:03.401Z`. Show the Eastern clock.

Safari offered Reader on Props and on Saved odds. The app stayed intact. There is no layout change to make for that.

### Landscape

1180px gets the sidebar, the inline scene, and the desktop table. The scene is on, not collapsed, because `useMinWidth(900)` sets `presentation: 'inline'`. The ball, Play intro, Rotate left, Rotate right, and Reset view are on the first screen. Sports, leagues, and the filter row fit. Parlay intelligence keeps Load slip beside the field, the book chips on one wrap, and Delete beside a full headline. Compare keeps two selects. Saved odds has room for the pills. That part is the right iPad layout.

What does not fit the height:

- The rail is `height: 100vh`. On this Safari that is 763px, and the visible height is 688px. Pause is the last item, pushed to the bottom of the 763px rail by `margin-top: auto`. Settings is the last item on screen. The space under it is empty, and Pause is below the web view. Scrolling the page does not bring it back, because the rail is sticky and does not scroll. Set the rail height to `100dvh`, and pad the bottom by `env(safe-area-inset-bottom)` so Pause clears the home indicator. Do this at every width. The phone sidebar is the same rule.
- The header row is as tall as the 276px scene. The odds-day cell clips to `2026-12-01 East…` and the saved cell clips to `Dec 1, 6:08 PM …`. Those `dd` elements are `white-space: nowrap` with an ellipsis, in a four-column grid squeezed by the 340px scene. Let the values wrap. A date should not ellipsize.
- The first game row starts just below a 734px window, and on the real 688px window the table header is below the fold. The first screen is the title, the scene, the sports, and the filters. Cap the scene when the height is under about 800px, or collapse it until Show 3D preview, the same as a phone. The sport row and the first games should be on the first screen. The inline scene can stay available. It should not cost 276px on a 688px window.
- The home indicator lies on the notice line. The bottom padding has to include the 20px inset. There is no side inset to add.

### Split and Slide Over

These two widths were measured in a touch viewport at the iPad's point size. Split View was not dragged open inside iPadOS.

A half of the landscape screen is about 590×734. That is under 720, so the game rows are cards, and the cards read well: team, kickoff, price at the right, decision under the team. The rail is still the phone row. Settings starts at x=549 and Pause ends at x=676, both past a 590px window. The wrap rule already in this plan, under about 730px, covers this width. Pause has to be on the second line, not past a fade.

Slide Over at 375×734 is the phone. Compare, Saved odds, Settings, and Pause are past the edge. The sport row scrolls. The dialog is the full sheet. The phone portrait rules apply there, including cards.

### What not to change

Decision colors, the 0.60 and 0.80 gates, and the slip words stay. Nav items stay links. Open becomes a button. Inputs stay at least 16px so a focused field does not zoom the page. The software keyboard was not opened, so that zoom was not watched. Simulate Trackpad was left off, so a trackpad's `hover: hover` was not watched. The hover gate from the phone section still applies when a pointer is attached.

## How the pieces fit

Portrait, under about 730px wide (iPhone 14 and 16 Pro upright, and an SE on its side):

- Rail wraps, or drops the words Parlay Slate, so every destination and Pause are on screen.
- Sport chips wrap the same way.
- Counts stack, New run is full width, the 3D well is collapsed until asked.
- Filters are one column.
- Recent-slip Delete does not sit beside a clipped headline.
- Open is a button.

Landscape, wider than about 730px and shorter than about 500px (iPhone 14 and 16 Pro on their side):

- Rail stays one row. It fits.
- Counts and New run stay one row. They fit.
- Filters stay one row. They fit.
- Collapse the 3D well. The sport row should be on the first screen.
- Shrink the share textarea.
- Game rows stay cards, not the five-column table.
- Run cards put Open on the title row.
- Dialog stays a card, not a full-screen sheet.
- Background fills the side bands and the home-indicator strip. Content is inset.

iPad (A16) portrait, about 820×1094:

- Sidebar, not the phone bar. The breakpoint is about 800px, so a sideways phone stays on the phone bar.
- Rail does not stretch on a short page.
- Counts, filters, the paste row, and the two-column forms stay one row. They fit.
- Game rows stay the five-column table while the content column can hold them.
- The 3D well stays collapsed until asked. Do not reserve 168px.
- Dialog is the centered card, not the sheet.
- Games / Props / Tickets grows toward the content width, up to about 560px.
- Open is a button. Pills use short league names. The server time is an Eastern clock.

iPad (A16) landscape, about 1180×688:

- Sidebar stays. Its height is `100dvh`, and Pause clears the home indicator.
- Collapse or cap the scene so the first games are on the screen.
- Meta values wrap. Dates do not ellipsize.
- Table, filters, and the paste row stay. They fit the width.
- Dialog stays the card.

Both:

- `viewport-fit=cover`, theme color, `dvh`, and safe-area padding.
- Sticky offset follows the rail.
- No blue underlined Open.
- No raw odds keys, no raw ISO stamp.
- Decision colors, gates, and slip words stay.

## Preview

Rail clipped to `Co`. Counts beside New run. Empty 3D well.

![Slate header on an iPhone width](screenshots/mobile/01-slate-top.png)

Sport row clipped after Hockey. Games, Props, and Tickets fit.

![Slate tabs](screenshots/mobile/02-slate-board.png)

Matchup and price share a card.

![Soccer cards](screenshots/mobile/04-slate-bottom.png)

Filter controls wrap into an uneven grid.

![Parlay intelligence](screenshots/mobile/05-intelligence.png)

Delete squeezes the slip headline.

![Recent slips](screenshots/mobile/06-intelligence-list.png)

Open is a blue underlined link. The run id is a raw string.

![Runs](screenshots/mobile/08-runs.png)

Odds keys as pills. Replay is already a button.

![Saved odds](screenshots/mobile/14-saved-odds.png)

Device Hub, iPhone 16 Pro, portrait. The page starts under the black status band. Safari's address bar covers the search field.

![Portrait on the iPhone 16 Pro](screenshots/mobile/sim-portrait-slate.png)

Device Hub, Landscape Left. The rail fits. The 3D well fills the rest of the screen, and the home indicator sits on that well.

![Landscape on the iPhone 16 Pro](screenshots/mobile/sim-land-slate.png)

Chrome, iPhone 14 landscape. Pause fits. The board is still below the well.

![iPhone 14 landscape header](screenshots/mobile/land14-slate.png)

Chrome, iPhone SE landscape. Pause is clipped.

![Small phone landscape](screenshots/mobile/land-se-slate.png)

Load slip sits beside the field. The book chips are cut off.

![Parlay intelligence in landscape](screenshots/mobile/land14-intel.png)

Open is still below the first run card.

![Runs in landscape](screenshots/mobile/land14-runs.png)

iPad (A16) portrait. The rail fits, including Pause. The empty 3D well is a wide band. The table is readable.

![iPad portrait, Premier League](screenshots/mobile/ipad-portrait-soccer.png)

Long NCAA names wrap inside the selection cell.

![iPad portrait, NCAA](screenshots/mobile/ipad-portrait-ncaa.png)

Compare does not fill the screen, so the rail stretches and the links sit in the middle of an empty card.

![iPad portrait, Compare](screenshots/mobile/ipad-portrait-compare.png)

Open is a blue underlined link, one thin row across the card.

![iPad portrait, Runs](screenshots/mobile/ipad-portrait-runs.png)

Pills still show the odds keys. Replay is a button.

![iPad portrait, Saved odds](screenshots/mobile/ipad-portrait-odds.png)

The detail sheet fills the portrait web view. The facts end and the rest is empty. This shot is the 820×1094 layout viewport, without Safari's chrome.

![iPad portrait width, game detail](screenshots/mobile/ipad-portrait-dialog.png)

iPad (A16) landscape in Device Hub. The sidebar is on. Odds day and Saved ellipsize. Pause is below the web view. The games are below this screen.

![iPad landscape, Premier League](screenshots/mobile/ipad-land-soccer.png)

Landscape Compare uses the sidebar. Pause is not on the screen. The two selects fit.

![iPad landscape, Compare](screenshots/mobile/ipad-land-compare.png)

## After

Phone portrait on the iPhone 18 Pro. The rail wraps, Pause is on the second row, and the sports sit in two rows. New run is full width. The 3D slot is the preview button.

![Phone portrait after the rail wrap](screenshots/mobile/after-sim-phone-portrait.png)

Phone landscape, 750×340. One rail row, including Pause. The sport row is on the first screen.

![Phone landscape first screen](screenshots/mobile/after-phone-landscape-first.png)

iPad portrait Compare. The sidebar is a column. Pause sits above the home indicator. The two selects stay on one row.

![iPad portrait Compare](screenshots/mobile/after-sim-ipad-compare.png)

iPad portrait width, game detail. The dialog is a centered card. Close stays in the head. The body scrolls.

![iPad portrait dialog](screenshots/mobile/after-ipad-portrait-dialog.png)

iPad landscape in Device Hub. Pause is in the sidebar. The odds day and the saved time are fully visible. Sunderland is on the first screen.

![iPad landscape sidebar and first game](screenshots/mobile/after-sim-ipad-landscape.png)
