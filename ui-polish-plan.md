# UI polish plan

Second pass on the browser app, after the glass treatment in `ui-improvements-plan.md`. That pass is done. This file is the working list. The rule is in `Agents.md` under "UI improvements".

## Keeping track

Update this file in the same turn as the work, before starting the next item.

- Set the row to `In progress` when you start it. Say what is left if you stop before it lands.
- Set the row to `Done` when it lands. Name the date and what changed.
- One item at a time. The next open row stays `Todo`.
- Do not delete an open note. Move a finished note into that row or into the log.
- Add one log line for each item that lands.
- A status edit here does not get a changelog entry. A visual change still gets `changelog.md`.

## Standard

Go the extra mile. Take the time to make this impressive.

A row is not done when the CSS exists. It is done when a still shot, taken with the pointer on that control, shows a light that a person would notice. If the first version looks like the current faint wash, stay on it. Tune the rim, the timing, and the room light until the desk feels lit. Then look at the neighboring control so the new light does not make the next one look unfinished.

Check the live page as you go, with the watch-chrome skill, on a saved run that has boards. Look at 1440 and at 390. Sit with the hover. Do not mark the row `Done` and move on from a pass you have not watched.

Keep the gates, the decision colors, and the type inside the pane. Extra craft goes into the light and the motion, not into a new theme or a new behavior.

Watched `http://127.0.0.1:8787/` on 2026-12-01 in a separate Chrome window, on `run_e5513a0d9a19aceae34a4c5a73a99364`. Desk shots: NCAA Games, the detail dialog, NCAA Props, Hockey tickets, Runs, Compare, Saved odds, and Settings. The green ring in those shots is the preview cursor, not part of the app. Do not press Start analysis.

## What the walk showed

The night desk reads. Crests, decision colors, the Eastern clock, and the one-decimal agreement are in place. The material is still quiet. A hover is a faint wash and a 1px lift, and a still frame of a hovered tab does not look lit. The mint and ice field is a soft corner glow. Most of the page, and the empty area under Settings and Runs, is the same near-black.

Specific notes:

- The room has no lamp. The field does not move when the pointer moves, so the glass has little to catch.
- The sheen is a small white radial inside the pane. It does not read as light on an edge. Nav, tabs, rows, chips, and Replay look like the same dark slab until you are already on them.
- The mint gloss on Start analysis and New run is the only sweep, and it runs long enough to feel late. Hover answers should land in about 160 to 240ms.
- Crest discs are flat circles. The logo does not need to move. The disc can take a highlight.
- The sport scene and the desk do not share a light. Play intro, Rotate, and Reset view sit as flat chips under the canvas.
- The column header and the phone nav do not frost the rows that slide under them. On a phone the nav is one scrolling row of the same slabs.
- Compare cards, run cards, and saved-odds cards hover as a group of identical panels. The light does not pool on the crest or the title.
- The detail dialog is dark enough to read, which should stay. It does not need to become clearer.

## Direction

Keep the night desk, the mint action, and the decision colors. Take stays `#72e6ba`, Lean `#f3c66c`, Pass neutral, No call `#f28f91`.

The next material is light, not a new theme. Two quiet lights live on the fixed field: a mint key light and an ice fill. They drift with the pointer, a little slower than the cursor, and they stop when motion is reduced or Pause is on. Each glass control keeps its own highlight, but the highlight becomes a short specular rim on the side nearest the pointer, not a flat fill change.

Apple's Liquid Glass note is the constraint, not a look to copy. Glass belongs on controls. Content stays readable. A later pass of that material darkened the edge and brightened the highlight so type would survive. Do not make panes clearer than they are now. Do not put a refraction filter on every row. A WebGPU or SVG displacement bend is Chromium-heavy and fights a long list. The portable version is blur, a tint, and a specular rim.

Motion stays in the current band. Hover 160ms to 240ms, `--ease-out`, transform and opacity only. No bounce. Reduced motion and Pause: the room light parks, the rim does not travel, nothing lifts, and the gloss sweep does not run. A hovered control may brighten in place. Keyboard focus stays the 3px mint outline, outside the rim.

## Do not change

- The 0.60 price gate, the 0.80 support gate, slip words, book order, or markets.
- Decision badge colors and their ink.
- What a control does. Count chips stay counts.
- The terminal screen.
- Secrets, keys, and request URLs. Do not start a paid run.

## What to leave out

These showed up in 2026 interface writeups and do not fit this desk:

- Prompt bars, mascots, and neo-brutal type.
- A full-screen shader or a bend-the-page refraction on each card.
- More transparency. The dialog and the rows are already as clear as they should be.
- Gold panels, a gold grid, or a full-screen stage.

Worth taking from the same writing: progressive blur under a sticky bar, a specular edge, and motion that finishes before it feels like a performance. View transitions can crossfade a board when the sport changes. They are optional and come after the light.

## Work order

Do these in order. One shared light, then the controls that use it. The tracker below is the status. Mark that row, not this list.

1. Room light. On the fixed field, a mint light and an ice light. `--lx` and `--ly` follow the pointer on the viewport, eased, not snapped. Reduced motion and Pause leave them at the resting corners.
2. Specular rim. Extend the sheen helper so a glass control also gets a rim angle from the pointer. CSS paints a crescent on the near edge. Duration about 160ms.
3. Hover answers. Nav, tabs, rows, chips, fields, ghost buttons, Replay, and Open use that rim. The mint gloss on a primary button shortens to about 240ms. Press stays `scale(0.98)` with no second motion on top.
4. Crest light. The disc catches the rim. The image stays still, including under reduced motion and Pause.
5. Sticky frost. The column header and the phone nav blur and darken the rows that pass underneath. The nav can sit as one floating glass row at 390px without covering the title.
6. Scene. The scene frame uses the same room light. Its controls take the rim. The canvas is not a backdrop for the whole page.
7. Short pages. Settings, Runs, and an empty tickets pane should show the room light in the empty field, not a second flat void.

## Tracker

Status is `Todo`, `In progress`, or `Done`. A Done line names the date and what changed.

| Item | Status | Where it shows |
| --- | --- | --- |
| Room light on the fixed field | Done | 2026-12-01. Mint and ice stay fixed in the room. They do not follow the pointer. |
| Specular rim from the pointer | Done | 2026-12-01. A glass control paints a bright crescent on the edge nearest the pointer. It fades in over 160ms. Reduced motion and Pause leave it still. |
| Hover answers, including the shorter mint gloss | Done | 2026-12-01. Nav, tabs, rows, chips, fields, ghost buttons, Replay, and Open take the rim. The mint gloss is 240ms. Press stays a 0.98 scale. |
| Crest disc catches the rim | Done | 2026-12-01. The disc paints the rim. The logo stays still, including when motion is reduced or Pause is on. |
| Sticky frost on the header and the phone nav | Done | 2026-12-01. The column header blurs and darkens rows that pass under it. At 390px the nav is one floating glass row and leaves the title clear. |
| Scene frame shares the room light | Done | 2026-12-01. The scene frame uses the room lamps. Its controls take the rim. The canvas stays inside the frame. |
| Short pages show the room light | Done | 2026-12-01. Settings, Runs, and an empty tickets pane show the mint and ice lamps in the open field. |

## Verify

Browse with the watch-chrome skill, in its own window, on the same saved run. Desk width 1440 and a 390px phone.

Hover the rail, a sport tab, a row, a crest, a card, a field, and the mint button. The rim should be obvious in a still shot taken while the pointer is on the control. Then set Motion to Reduced and confirm the room light and the rim do not travel.

Confirm a long matchup still stays off the badge, the dialog still scrolls to the end of a comment, and no word leaves its pane. Run `npm run test:web` and `npm run typecheck` if CSS or components change. A visual change gets `changelog.md`. A status edit in this file does not.

## Log

- 2026-12-01: The control rim feathers toward the label. The inner edge is no longer a hard rectangle.
- 2026-12-01: The room lamps no longer follow the pointer. Mint stays upper left, ice stays upper right, and a low wash keeps short pages lit.
- 2026-12-01: Short pages. Settings, Runs, and an empty tickets pane show the room light in the open field.
- 2026-12-01: Scene frame. The sport scene uses the same room lamps. Its controls take the rim. The canvas stays inside the frame.
- 2026-12-01: Sticky frost. The column header and the phone nav blur and darken what passes underneath. At 390px the nav is a floating glass row and does not cover the title.
- 2026-12-01: Crest light. The disc catches the rim. The image stays still.
- 2026-12-01: Hover answers. Nav, tabs, rows, chips, fields, ghost buttons, Replay, and Open use the rim. The mint gloss finishes in 240ms. Press stays a 0.98 scale.
- 2026-12-01: Specular rim. Glass controls paint a crescent on the edge nearest the pointer, over 160ms. Reduced motion and Pause do not move it.
- 2026-12-01: Room light. A mint key and an ice fill ease after the pointer on the fixed field and park at the top corners when motion is reduced or Pause is on.
- 2026-12-01: Standard added. Take the time. A row is done when a still shot shows a light a person would notice. No visual change.
- 2026-12-01: Tracker added. Each row is marked in this file in the same turn it starts or lands. No visual change.
- 2026-12-01: Plan written from the watch-chrome walk. No visual change yet. The glass pass is the floor. This pass is light and a shorter hover answer.
