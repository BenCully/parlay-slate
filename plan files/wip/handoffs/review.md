# Visual review

Reviewed 2026-11-22, about 09:45–09:55 UTC. Independent read of the running app and the curated stills. No source, plan, or implementation-log edits.

- App: `http://127.0.0.1:5174` (already running). Playwright Chromium from the repo, headless, SwiftShader. Viewports 1440×900 and 375×812. Did not start another server, did not touch port 5173, did not press Start analysis.
- Live fixture: Harbor FC legacy row, Football only, NFL and NCAA. Status stored. Records are stored text. Run-wide counts say Not recorded.
- Also looked at the pixels in `docs/screenshots/web-redesign/`. Those stills are a structured Football + Soccer board (Team 0…, two tickets), plus the same legacy row. They are not what 5174 serves. Where they disagree, both are named below.
- Not seen: an active or cancelling run, a second saved run, saved-odds rows, or a slate that actually contains Hockey, Basketball, Baseball, or Formula 1. Sport-to-sport scene handoff could not be watched.

No document-level horizontal overflow at either viewport. No page errors on the routes that finished. Measured text on the slate clears the body-text bar: 12px muted labels such as “Odds source” are about 6.0:1 (`#8191A5` on `#0B0F14`), secondary text about 9.2:1, primary text about 17.8:1.

## What is already working

The desktop desk has a real hierarchy. “SLATE” is a quiet kicker, “Football · NFL” is the title, and mint “New run” is the only primary action. NFL / NCAA is a quiet text row with an underline. Games / Props / Tickets is a separate filled segment. Those three levels are distinguishable without hovering.

Decision color is doing its job on the structured stills. Take, Lean, Pass, and No call keep their text labels. The structured detail says confidence is not a win probability and shows the 0.60 gate in words. The live Harbor FC detail says the cells were not turned into prices, and it labels Team, Date, Price `-150`, Market `60.0%`, Decision, Slip, and Comment. That matches the stored legacy cells. Escape closed the dialog. Focus came back to the Harbor row as a mint outline.

Empty copy is honest. NCAA and Props say nothing is listed and point at `npm start` for the college week. Tickets says an empty list is normal and does not tell you to lower a gate. Saved odds says there is nothing cached. Compare says agreement needs a matching selection. Diagnostics, once opened, names `AUTOJEV_URL` and `AUTOJEV_API_KEY` and does not show values.

Settings does what was asked. Reduced, Full, and System show a solid selected segment. Unchecking 3D visuals removes the canvas and shows the flat football. Pause is present. Reduced Play intro does not toss the ball. Full Play intro does: the ball leaves the plinth, the laces swing into view, and it is back down by about 700ms.

The shell is no longer gold glass. Panels are flat and dark. The rail selection is a mint edge, not a glowing pill. Phone nav wraps to two rows and does not scroll sideways.

## Five most damaging issues

### 1. The first phone result is not fully on screen

- Route: `/`. Also the curated structured slate.
- Viewport: 375×812.
- State: live NFL Games, Harbor FC, 3D on, motion at the system default. Curated state is the structured Football · NFL board.
- Severity: major.
- What I saw: On the live page the Harbor card starts near y=759 and ends near y=858. The viewport is 812. “Harbor FC” and the Pass chip are in view. “Sun Nov 22, 1:00 PM”, `60.0%`, and `-150` are cut by the bottom edge. The page is 939px tall. Above that card: a two-row nav with Pause, the title, a one-line meta line, “Not recorded”, New run, a short illustration, Data notes, Football, NFL/NCAA, Games/Props/Tickets, search, and the action filter. The illustration box is worse than it looks: the section is `overflow: hidden`, content height 199px, visible height 94px, so only the bottom of the ball shows, and “Show 3D preview” sits on top of it. The word FOOTBALL is sliced.
- The curated structured phone frame (`slate-phone.png`, 375×812) never reaches a result. It stops on the Football / Soccer chips. The first card, Team 0, is on the full-page capture (`slate-phone-page.png`, 375×1970), under a two-column metadata grid, five count chips, New run, the cropped ball, Data notes, and the filters.
- Correction: On a phone, use the one-line meta the legacy header already has. Do not stack the desktop metadata grid. Cap the illustration at a short row that shows the whole ball, or put a small crop beside the title. Make Data notes a text button, not a full-width empty field. Then the first card, including kickoff and price, has to finish at or above y=812.
- Recheck: At 375×812, with no scroll, the Harbor card’s bottom is at or above 812 and the date, `60.0%`, `-150`, and Pass are all visible. Repeat on a structured board like the curated one: Team 0’s action, kickoff, and price are fully visible. The ball in the summary is not sliced by `overflow: hidden`.

### 2. The football does not read as a football, and the intro leaves the frame

- Route: `/`, Games and Props.
- Viewport: 1440×900 live and curated; 375×812 live.
- State: Full motion, 3D on, resting and during Play intro. Also 3D off, and Reduced.
- Severity: major.
- What I saw: The resting 3D object is a smooth brown loaf. A few pale stitches sit on the top rim and disappear in the shadow. There is no seam and no pointed end facing the camera. Four thin dashes sit on a dark disc. That is the pose in `slate-desktop.png`, `slate-desktop-reduced.png`, and the live frame after the intro settles. It reads as a scaled egg, which the art direction forbids.
- Full motion makes this worse before it settles. The first live paint, Props after leaving Tickets, and Play intro at about 80ms and 200ms all cut the ball through the top of the card. Only the lower half is in frame, floating above the plinth, with the laces on the side. Those are the frames where it finally looks like a football, and they are clipped. By about 700ms it has landed in the loaf pose. Switching Games → Tickets → Props plays that clipped toss again. The plan says the object should change when the sport changes, not on a view change.
- Reduced is safer and duller. Play intro leaves the loaf still. The resting Full and Reduced pictures match. The difference is real only while Full is tossing, and that toss does not fit.
- 3D off is a different drawing. `slate-desktop-3d-off.png` and the live 3D-off frame show a smaller tilted oval with a readable lace panel, a faint FOOTBALL word, and three yard strokes. The silhouette is more recognizable than the 3D ball and does not match it. On the phone the same drawing is cropped to a sliver (issue 1).
- Correction: Rest a tapered ball fully inside the card, laces and one seam toward the camera, with margin above it. Keep the toss inside that same frame. Do not replay it when moving between Games and Props. Make the SVG the same silhouette, at a size that fits the phone card without clipping. The painted FOOTBALL word needs to be visible; right now it is a faint watermark even though a text node measures as near-white, so opacity is knocking it back.
- Recheck: A frozen 1440 frame, 3D on, where the whole ball is inside the card and a person can call it an American football without reading “Football”. Play intro at 80ms, 200ms, and 700ms stays inside the card. Props after Tickets does not replay a clipped toss. The 3D-off frame and the 375 frame show that same silhouette, uncropped.

### 3. A long selection runs into the kickoff

- Route: `/`, Games. Curated structured board only. The live Harbor FC row is short and does not do this.
- Viewport: 1440×900.
- State: `slate-desktop.png` and the same board with 3D off and Reduced. Row “Borussia Monchengladbach at Athletic Club de Bilbao”.
- Severity: major.
- What I saw: Short rows align: selection, then a gap, then “Sun Nov 22, 1:00 PM”, then moneyline, then the price, then the chip. The Bilbao row does not. The team string runs flush into “Sun Nov 22, 1:00 PM”. There is no gap and no wrap. The date is no longer in its column. This is the long soccer name the plan called out, sitting on a football board.
- Correction: Give the selection column a max width and let it wrap to two lines. Keep Kickoff on a fixed column with a visible gap. Do not let the string paint under the date.
- Recheck: At 1440×900, that full Bilbao string wraps inside Selection, and clear space remains before “Sun Nov 22, 1:00 PM”. The date still lines up with the dates above it.

### 4. From the football scene, this does not look like a six-sport desk

- Route: `/` on the live app and in the curated stills. The six names do exist, but only inside New run’s Scope menu.
- Viewport: 1440×900 and 375×812.
- State: Football selected. Live slate has Football only. Curated slate adds Soccer.
- Severity: major.
- What I saw: The live sport row is one chip, Football, then NFL and NCAA. The curated row is Football and Soccer. Hockey, Basketball, Baseball, and Formula 1 are not on the desk, in the scene, or in the phone summary. The 3D scene has no sport word. The fallback’s FOOTBALL word is faint. Nothing in the artwork says this ball is one of a family. Opening New run → Scope (not submitted) lists Football · NFL, Football · NCAA, the seven soccer leagues, Hockey · NHL, Basketball · NBA, Baseball · MLB, and Formula 1 · F1. The product knows the six sports. The football page hides five of them.
- The live save only contains football, and the curated save only adds soccer. Hiding empty sports may be intentional. As shown, the main screen still fails the “six-sport idea from the football scene” check.
- Correction: Keep all six sport controls on the slate, with pictograms and names. If this save has no board, show a quiet disabled or empty state instead of removing the sport. Leave Football selected. Put a readable FOOTBALL word in the scene. Do not invent games for the missing sports.
- Recheck: On the Harbor FC slate at 1440, without opening New run, Football, Soccer, Hockey, Basketball, Baseball, and Formula 1 are all visible. Football is the only selected one. The other five do not look like active boards.

### 5. The ticket scene is a dim disc, and its controls sit below the fold

- Route: `/` with Tickets selected. Live empty state, and curated `tickets-desktop.png` for a two-leg ticket.
- Viewport: 1440×900 and 375×812.
- State: Live, 0 tickets. Curated, “Team 0 and Team 3” selected, 2 tickets.
- Severity: major.
- What I saw: Live desktop Tickets has a clear empty message, which is good. Beside it, the scene host is a large dark well. The only artwork in the 900px frame is the top of a dark disc and a thin ring, cut by the bottom edge. The canvas is about y=608, height 298, so it ends near y=906. Rotate left, Rotate right, and Reset view are at about y=914. They are not on screen. You cannot reset or turn the empty sculpture without scrolling, and scrolling reveals controls that the scene did not make room for.
- The curated two-leg scene is the populated version of the same well. Leg 1 and Leg 2 in the DOM are readable (team, price, book, time). The canvas is two dark medallions, a mint line, and a ring. The numbers 1 and 2 are the only identity. The nodes are low contrast on the plinth, small relative to the panel, and sunk under a large empty area. It does not read as a ticket with parts. It reads as a counter on a track.
- On the phone, the empty copy fits. “Show 3D preview” is cut off at the bottom of the 812px frame, over a sliver of the disc.
- Correction: On a 1440×900 Tickets view, put the scene and Rotate left, Rotate right, and Reset view fully inside the viewport. Shrink the summary chrome above Tickets or pin the controls to the host. For a real ticket, make the medallions large enough to see, light enough to separate from the plinth, and numbered so they match the DOM legs. Do not leave a blank well above them. For zero tickets, a calm plinth is fine, but it has to be fully in frame. On the phone, “Show 3D preview” must be fully visible or tucked into the summary, not sliced.
- Recheck: At 1440×900, empty Tickets shows the whole plinth and all three scene buttons without scrolling. On the curated two-leg ticket, both nodes and their numbers are obvious, and the DOM leg and the node still agree. At 375×812, “Show 3D preview” is fully inside the first screen.

## Smaller notes

- Desktop density for the one Harbor row is fine: the row is on screen (about y=651). The structured desktop stills also show at least five rows. The waste is the full-width Data notes bar and the gap under a one-row board, not a missing table.
- The detail is a centered dialog, not a side drawer. It is readable, and on the phone it fits (about y=108 to y=704). It does not visually connect to the row. A drawer is the better match to the plan, but the content is not the failure.
- New run on the desktop is a clear two-column form with one Start analysis button and a one-line summary. I did not submit it. On the phone the page is 940px tall, so the summary line is cut and Start analysis is below 812. The checkboxes are 13×13. Include props and Read books again need a taller hit area, closer to 44px, if the label is not already the target.
- Runs is one card in a large black field. “Open” is a default blue link, about 23px tall (1114×23 on desktop, 313×23 on the phone). The file id is the noisiest line. Use the same button style as the rest of the desk, and keep the id secondary.
- Compare, Saved odds, and Settings share the shell and the flat panels. They are sparse on purpose. They do not look like leftover glass. They also do not feel like the slate. That is acceptable for empty states. The blue Open link is the outlier.
- Diagnostics looks like a static label until it is opened. A chevron would help. The opened text is fine.
- Pause appears in the rail, again in the phone header, and again inside Settings. The phone header Pause takes a slot next to Saved odds and Settings.
- NCAA and Props both say “Nothing is listed” inside the panel and again as the panel title. One sentence is enough. The college-week note under NCAA is the useful one.
- Scene buttons under the football (Play intro, Rotate left, Rotate right, Reset view) are 44px tall and visible at 1440. They are not the ticket-scene buttons, which are not.
- I did not walk every keyboard pattern. Focus rings that I did see, on Play intro and on the Harbor row after Escape, are visible. Skip to content is in the DOM.

## Motion, in short

Full Play intro is a real toss, and it is clipped (issue 2). It also replays when the sport scene is remounted from Props. Reduced Play intro does not move the ball, which is what Reduced should do. Settled Full and settled Reduced look the same, so the mode difference is easy to miss once the toss is over. I could not watch Football → Soccer → Basketball. Entry fades of about 220ms (about 120ms after Reduced was selected) finish and get out of the way. There is no blank splash and the table is readable while the ball is still moving.
