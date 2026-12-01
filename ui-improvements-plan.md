# UI improvements plan

Beautification plan for the browser app. Every surface should feel fresh and liquid-glass, and a hover should move a light across that glass. This file is the working list. Update it in the same turn as the work. The rule is in `Agents.md` under "UI improvements".

Walked `http://127.0.0.1:8787/` on 2026-12-01 in a separate Chrome window. The home slate opens on Football / NFL, which was empty. The full boards are on `run_e5513a0d9a19aceae34a4c5a73a99364` (NCAA 33 games and 120 props, Premier League 21 games, NHL 6, NBA 12). Use that run, plus an empty sport (MLB or Formula 1), Compare, Saved odds, Settings, and New run. Do not press Start analysis. Do not press Replay in a way that submits. Opening the replay form is fine.

## Direction

Keep the night desk. Near-black field, mint `#72e6ba` as the primary action, and the decision colors fixed: Take `#72e6ba`, Lean `#f3c66c`, Pass neutral, No call `#f28f91`.

Liquid glass is the material, not a return to the gold panels from `2026-11-22T08:12:35Z`. That pass was removed on purpose in the night-desk redesign. Do not bring back the gold grid, the full-screen stage, or gold buttons.

Glass has to have something to blur. The page background is a flat `#0b0f14`, and `--glass-blur` is `none`. Put a quiet field behind the shell: a dark gradient and a few soft mint and ice lights, fixed to the viewport. The sport scene stays in its slot. It is not a full-page backdrop. The field is what Runs, Compare, Settings, and New run refract. The scene slot refracts the sport scene as well.

A pane is glass when it has all of these:

- A translucent fill, not an opaque `#151d26` slab.
- `backdrop-filter` blur, with a solid fallback when blur is unavailable.
- A 1px light edge, brighter along the top.
- A soft shadow so the pane sits off the field.
- Room for a pointer sheen. The sheen is a highlight painted from `--px` and `--py`, clipped to the pane.

Text stays on the current `--text`, `--muted`, and `--faint`. If a pane is too clear to read, darken the fill. Do not gray the type down to make the glass show.

## Hover

Hover is the light moving inside the pane. It is not a flat color swap.

On pointer enter, for any glass control or pane that can be hovered:

- The sheen follows the pointer inside that element. Set `--px` and `--py` from the pointer position relative to the element, not from the old full-page stage.
- The edge brightens on the side nearest the pointer.
- The pane lifts by 1px and the shadow deepens. Rows lift inside the list and do not shift the next row.
- Primary buttons get a short gloss sweep across the mint. Ghost buttons become glass instead of jumping from `--panel` to `--raised`.
- Duration stays near the current tokens: hover 120ms to 200ms, `--ease-out`. No bounce.

Leave these alone while the pointer is down: the press scale on buttons can stay at `0.98`. Do not add a second motion on top of it.

Reduced motion (`parlay-motion` reduced, or `prefers-reduced-motion`) and Pause:

- No traveling sheen, no lift, no gloss sweep.
- A hovered pane may lighten in place.
- Tab markers may jump to the new tab without sliding.
- The existing opacity-only page entrance stays.

Keyboard focus keeps the 3px mint outline. The sheen must not cover it.

## Do not change

- The 0.60 price gate, the 0.80 support gate, slip words, book order, or markets.
- Decision badge colors and their ink colors.
- What a control does. Count chips stay counts. They are not new filters.
- The terminal screen in `ui/table.ts`. This plan is the browser app.
- Secrets, keys, and request URLs. Do not start a paid run to judge the look.

## What the walk showed

Computed styles on the live page: body `#0b0f14`, rail `#10161d`, scene and cards `#151d26`, blur `none`, no background image. `--raise` is an alias of `--panel`. `--px` and `--py` exist and nothing in the current CSS reads them for a sheen.

The desk is readable and the mint, gold, and rose chips are the right accent. It feels like flat panels on a void. Short pages end in a large empty black area. Hover on a nav link or a decision row is a small fill change and is easy to miss.

Specific notes from the walk. The 2026-12-01 pass below addresses them:

- The rail is an opaque column. The active item is a flat inset mint bar. Pause sits alone at the bottom with no glass.
- The slate header, meta grid, and count chips are loose type on the page background. The chips are the strongest color on the page and do not respond to the pointer.
- The sport scene sits in an opaque rounded box. Play intro, Rotate, and Reset view are four flat buttons under the canvas. On a phone, Show 3D preview drops those controls out of the 96px slot and they cover the rows. Keep the controls inside the scene frame at every width.
- Data notes, search, the action select, and Reset are sunken opaque fields. Reset is easy to confuse with Reset view in the scene.
- Sport tabs, league underlines, and the Games / Props / Tickets control animate their marker and nothing else. Unselected tabs have no hover material.
- Decision rows are full-width buttons with a hairline divider. Hover is a flat fill. A selected row is an inset mint bar. The column header is faint and easy to lose.
- Props that have no player and no price repeat the team name, the word "prop", and "Not recorded". The line has to be visible in the row so a long list still scans. Do not invent a player.
- No row, dialog, ticket leg, or compare line shows a team logo. The sport tabs already have sport icons. Those are not crests. A saved decision stores the team name and the opponent name. It does not store an ESPN id, an abbreviation, or a logo address.
- The detail dialog is an opaque card. Close sits in an empty corner away from the title. A long comment needs an obvious scroll inside the pane. On a phone the sheet is cut off at the bottom of the viewport.
- Tickets on this run are an empty card beside an empty stage. Both are the same flat fill. When a ticket exists, the pick, the leg, and the copy button need the same glass and the same hover sheen.
- Runs cards are identical slabs titled "Jev". The raw id is the only way to tell them apart. Open is a full-width ghost bar. Nothing lifts on hover.
- Compare starts as two empty selects on a blank page. After a choice, the agreement line prints a long float (`89.4366…%`). Run names are raw ISO timestamps. State labels sit as plain centered text. Pair cards do not hover.
- Saved odds prints raw sport keys in one wrapping line. Replay is a default blue link, not a control.
- Settings groups, the motion segment, and Diagnostics are flat. The page is mostly empty field below the fold.
- New run is two opaque fieldsets, a summary strip, and a mint button, then empty black. The button is the only surface with any life, and its hover is a brightness filter.
- Skeletons, retry, the disconnected banner, and the live progress panel were not the focus of the walk. They use the same flat panel and must take the glass treatment so a run in progress does not look like a different app.
- Phone nav wraps to two crowded rows. A single scrolling glass row will fit the five links without stacking Pause into the title.
- Text layout is uneven. Long matchups wrap under the badge on a phone. The detail dialog cuts a comment off at the sheet edge. Saved odds dumps sport keys into one wrapping line. Compare prints a long float and a raw timestamp that run past a comfortable line. Run ids are long unbroken strings. A crest will make each of those rows tighter, so the type has to be set before the logo lands.

## Work order

Do these in order. Mark each item in the surface list when it lands. One item can span several files. Do not restyle a surface ahead of the shared material or it will be redone.

1. Tokens and the quiet field. Turn glass on in `web/src/styles/tokens.css`. Add the fixed field on the shell. Define one glass treatment the other files can use.
2. Pointer sheen. One small helper that sets `--px` and `--py` on the hovered element, and CSS that paints the highlight. Honor reduced motion and Pause.
3. Shell. Rail, brand, nav, active state, Pause, banners, skip link.
4. Slate header, chips, scene frame, scene controls, data notes, tabs, filters.
5. Decision rows, empty states, detail dialog.
6. Team logos on games, props, tickets, the detail dialog, and compare. The mark sits in the glass disc from the shared pane treatment, so this follows the row work.
7. Tickets, including the empty ticket state. Logo work and ticket glass can land together.
8. Runs, Compare, Saved odds, Settings, New run, progress, skeleton, retry.
9. Phone widths. Nav, scene controls, rows, dialog, and the crest at 390px. Check 390px and the desktop width used in the walk (1440).
10. Text layout is not a later pass. Each item above is done only when its type fits the pane at both widths. The rules are in the section below.

## Surfaces

Status is `Todo`, `In progress`, or `Done`. A Done line names the date and what changed. Do not delete an open note. Move it under the item or into the log.

| Item | Status | Where it shows |
| --- | --- | --- |
| Quiet field behind the shell | Done 2026-12-01. Fixed mint and ice lights on the viewport | Every page, including the empty area under short pages |
| Glass tokens and one shared pane treatment | Done 2026-12-01. `[data-pane]` and `[data-glass]` in `tokens.css` | `web/src/styles/tokens.css`, then the modules below |
| Pointer sheen on hover, still under reduced motion and Pause | Done 2026-12-01. `bindSheen` sets `--px` and `--py`. Reduced and Pause lighten in place | Every glass control |
| Rail, brand, nav, Pause | Done 2026-12-01. Glass rail, sheen on the links, Pause stays in the row | `web/src/styles/ui.module.css`, `web/src/app/AppShell.tsx` |
| Banners and the skip link | Done 2026-12-01. Banners use the pane. The skip link stays mint | Shell |
| Slate header, meta, count chips, New run chip | Done 2026-12-01. Meta is a pane. Chips are glass and still only show counts | `web/src/features/slate/slate.module.css` |
| Scene frame and controls, including the phone overlap | Done 2026-12-01. Controls stay in the frame. The phone slot is 168px | `web/src/three/host.module.css` |
| Data notes | Done 2026-12-01. The disclosure is a pane | `web/src/components/data-notice.module.css` |
| Sport, league, and Games / Props / Tickets | Done 2026-12-01. Unselected tabs take a sheen. Markers stay glass | `web/src/components/tab-bar.module.css` |
| Search, selects, Reset | Done 2026-12-01. Fields are sunken glass. The slate button says Reset filters | Slate filters and `ui.module.css` fields |
| Decision rows and the column header | Done 2026-12-01. Rows are glass and lift without shifting the next row. The header is a pane | `slate.module.css` |
| Team logos | Done 2026-12-01. Crests from a shipped ESPN catalog, or initials. New saves also store the id, abbreviation, and logo href | Games, props, ticket legs, the detail dialog, and compare. See the section below. |
| Repeated prop rows that do not show a line | Done 2026-12-01. A missing prop shows the stored line, such as Anytime TD | `web/src/features/slate/DecisionList.tsx` |
| Empty states | Done 2026-12-01. The empty card is a pane | `web/src/components/empty.module.css` |
| Detail dialog, backdrop, scroll, phone sheet | Done 2026-12-01. Title and Close stay put. The body scrolls. The phone sheet fills the viewport | `web/src/components/dialog.module.css` |
| Ticket picks, legs, and the empty ticket state | Done 2026-12-01. Picks, legs, and the empty card use the same glass | `web/src/features/slate/tickets.module.css` |
| Buttons, including Start analysis | Done 2026-12-01. Mint keeps a gloss sweep. Ghost buttons are glass. Press stays at 0.98 | `web/src/components/button.module.css` |
| Badges stay the decision colors and gain a glass edge only on Pass and neutral | Done 2026-12-01 | `web/src/components/badge.module.css` |
| Runs cards | Done 2026-12-01. The title is the model and the slate clock. The id is its own wrapping line | `ui.module.css` row cards, `RunHistory.tsx` |
| Compare selects, agreement line, pair cards | Done 2026-12-01. Clocks replace raw timestamps. Agreement prints one decimal. Pair cards hover | `web/src/features/compare/compare.module.css` |
| Saved odds cards and Replay | Done 2026-12-01. One chip per sport key. Replay is a ghost button | `SavedOddsView.tsx` |
| Settings groups and Diagnostics | Done 2026-12-01. Groups are panes | `web/src/features/settings/settings.module.css` |
| New run fieldsets and summary | Done 2026-12-01. Fieldsets and the summary are panes. The mint button keeps the gloss | `web/src/features/runs/form.module.css` |
| Progress, skeleton, retry | Done 2026-12-01. The same pane and glass edge | `progress.module.css`, `skeleton.module.css`, `retry.module.css` |
| Phone nav, phone rows, phone dialog | Done 2026-12-01. One scrolling nav row. Rows stack. The sheet fits 390px | The same modules at `max-width: 899px` and `390px` |
| Text stays inside the pane | Done 2026-12-01. Matchups break after @. Ids and sport keys wrap inside the card. Prices stay whole | Every surface. Rules are in the section below. |

## Team logos

Show the team's crest in the web UI. Sport icons on the sport tabs stay as they are.

Where it shows:

- A moneyline, spread, or prop row leads with the picked team's crest, then the selection text.
- A total has no single team. Show both crests, small, in matchup order.
- The detail dialog puts the same crest beside the title. The opponent's crest can sit with the opponent's name. It stays smaller than the picked team.
- Each ticket leg shows that leg's crest beside the team name.
- A compare side shows a crest when its label names a team the resolver knows.
- Formula 1 rows are drivers. Show the constructor crest only when the save records that team. Otherwise use the driver's initials. Do not draw a club badge for a driver.

How to resolve it:

- Opening a slate must not call ESPN, a book, or a model. The crest is an image, or initials.
- The evidence team list already has the ESPN team id and abbreviation (`espn/evidence.ts`). It does not keep a logo address. When a board is saved, copy the id and the abbreviation onto the decision and the ticket leg. Read the logo href from the team payload when ESPN includes one. Confirm that href on one team in each league before constructing a path. NCAA abbreviations collide, so a constructed crest uses the team id, not the abbreviation alone.
- An older save has names only. Resolve those with the name aliases the matcher already uses, including LAFC, Red Bulls, D.C. United, Montréal, and the LA Clippers. A miss shows initials. Do not invent a team, and do not leave a broken image.
- The image is decorative. The row already says the team name, so the image alt is empty.
- The crest sits in a glass disc, about 28px on the desk and 24px on a phone. The row sheen may cross the disc. The image itself does not slide, spin, or scale. Reduced motion and Pause leave it still.
- A failed load falls back to initials in that same disc. The row text does not wait on the image.

The terminal screen does not gain logos.

A crest is a fixed box. The selection text starts after it and does not slide underneath it. A long matchup breaks between the two names, not under the badge.

## Text layout

Type has to sit in the pane. Glass, a crest, and a hover lift must not push a word outside its box, under another control, or off the viewport.

Rules for every surface:

- A label, tab, button, badge, or chip stays on one line. If the full string cannot fit, ellipsize it and keep the full string on the dialog or in a title tooltip. Do not ellipsize a price, a slip, or a comment.
- Prose and team names wrap on word boundaries. Do not break "Hoosiers" or "Broncos" in the middle. A matchup may break after `@`, between the two names.
- A long token that has no spaces, such as a run id or a raw sport key, stays inside the card. Break it only when the line cannot hold it. Prefer one chip or one quiet line per key, not a single comma dump.
- Row tracks do not collide. On the desk, selection may use two lines. Kickoff, market, price, and the action badge each keep their column. On a phone, stack matchup, then time, then market and price, then the badge. The badge does not sit on top of the team name.
- The crest is a fixed box. Text starts beside it. Adding the logo does not shrink the badge or the price into the selection.
- A dialog scrolls inside the sheet. The title and Close stay put. A long comment can be read to the end. The sheet does not clip the last line against the viewport.
- Scene controls stay in the scene frame. They do not cover a row, a note, or a heading.
- Percents and products use a short format (`89.4%`, not a long float). A timestamp shown as a label uses the same clock style as the slate, not a raw ISO string that runs out of the select.
- Hover lift does not add a scrollbar or shift the next row.
- Check the desk width used in the walk (1440), the stacked layout under 900, and a 390px phone. Also check a row with a long college name, a prop with no price, an empty board, and a compare card.

The terminal screen already keeps each line inside `columns - 1`. This section is the browser app. Do not change that terminal rule.

## Verify

After a visual change, browse the built or dev app. Use `run_e5513a0d9a19aceae34a4c5a73a99364` so the boards have rows. Also open an empty sport, Compare with two runs chosen, Saved odds, Settings, and New run without submitting.

Check hover on the rail, a sport tab, a row, a card, a field, and the mint button. Then set Motion to Reduced and confirm the sheen does not travel. Check a 390px viewport and confirm the scene controls stay inside the scene.

When logos land, confirm a crest on an NCAA game row, a prop row, a ticket leg if that run has one, and the detail dialog. Confirm a total shows two crests. Confirm a name the save does not know, and a failed image, both show initials. Confirm Formula 1 does not invent a club badge.

For text, on both the desk and a 390px phone, confirm a long matchup stays off the badge, a comment in the detail dialog can be scrolled to the end, Saved odds does not dump keys into one ragged line, and a compare agreement and a run id stay inside their cards. No word should paint outside its pane.

Run `npm run test:web` and `npm run typecheck` when CSS modules or components change. Update `changelog.md` for the visual change. A status edit in this file does not get a changelog entry.

## Log

- 2026-12-01: Next pass is `ui-polish-plan.md`. Light on the field, a specular rim, and a shorter hover. No visual change in that note.
- 2026-12-01: Glass pass landed. The shell has a fixed mint and ice field. Panes use one translucent treatment with blur, a light top edge, and a pointer sheen. Reduced motion and Pause leave the sheen still. Team crests come from a shipped ESPN catalog, with initials when a name or an image misses. New saves copy the ESPN id, abbreviation, and logo href onto the decision and the ticket leg. The built app serves `/assets/` so the browser files load.
- 2026-12-01: Plan written from the Chrome walk. No visual change yet. Glass is off in the current tokens.
- 2026-12-01: Team logos added. Rows store a team name only. Crests are a later item, with initials when a save has no logo. No visual change yet.
- 2026-12-01: Text layout added. Each surface is done only when its type fits the pane at desk and phone width. No visual change yet.
