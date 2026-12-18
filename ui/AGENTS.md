# Terminal screen rules

The alt-screen TUI (`ui/screen.ts` turns a `SavedSlate` into tabs;
`ui/table.ts` is the live screen). Browser rules: `web/AGENTS.md`.

## Layout contract

- `presentScreen` owns the alt screen. Keep every rendered line at or
  under the content width (`columns - 1`); a wider line soft-wraps and
  breaks the box. Narrow terminals use the stacked layout.
- Background stays black. For a layout change, render at a few widths
  (`npm run view`) and confirm no line exceeds the width.
- Parse stdin as a `Buffer`, never utf8 (mouse bytes corrupt). On exit,
  reset color and turn mouse tracking off. Ctrl-C restores the terminal.

## Header and navigation

- Top row: sport, model (`Model: Jev` / `Model: Tail-Jev` from the save),
  odds source, odds date, x button. A save missing `model`/`oddsSource`
  leaves that spot blank; an unknown source id also blanks it.
- Odds date: replay uses `oddsDay`; live save uses `oddsAt`; older saves
  use the Eastern day of `savedAt`. Compare shows both saves' model,
  source, odds day, and risk level (or `pre-risk`) when they differ.
- When the source or date would hide a sport, the source drops first,
  then the date; the model stays. Clicking model/source/date never closes.
- Short sport names when they still do not fit: FB, Soc, Hockey, Bask,
  Base, F1. Football shows NFL/NCAA; hockey and basketball show NHL or
  NBA plus NCAA Men/Women; single-league parents still show their league.
- Keys: Tab/Shift-Tab/Left/Right/1/2 move Games/Props; `[`/`]` sport;
  `,`/`.` league; wheel scrolls 3 lines; bar click/drag jumps; `q` or the
  x button closes. Esc closes only with no dialog open.
- Tabs window around the active sport/league, which always stays visible
  (R17). Table columns keep meaningful floors (Decision/Price/Slip never
  fragment); below them the layout stacks instead.
- `/` opens a filter input in the status row; keys typed while it is open
  go to the input, never to navigation. Enter keeps the filter, Esc
  clears it. `t` (input closed) toggles Take-only. The hint reads
  `q returns to launcher` only when launched from the launcher.

## Saved-slate contract

- `SavedSlate` lives in `shared/saved-slate.ts` (re-exported from
  `ui/screen.ts`). `oddsSource` is `fanduel`, `draftkings`, `betmgm`,
  `caesars`, `books`, or `the-odds-api`.
- Games is first under each league. Games columns: Team, Date, Price,
  Market, Decision, Slip, Comment. Props: Team, Date, Player, Line,
  Decision, Slip, Comment. Date is Eastern kickoff with weekday and time.
- Old files still open: a direct NFL board shows as Football > NFL with an
  NCAA tab saying to run `npm start`; a file with no `sports` does the same
  from its top-level NFL board. Rows without a date cell keep old columns.
