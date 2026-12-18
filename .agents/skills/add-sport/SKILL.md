---
name: add-sport
description: Add a new sport or league to Parlay Slate (a sports/<name> module plus one line in sports/index.ts). Use when asked to add a league, odds key, Games/Props tabs, or a new parent sport.
---

# Add a sport

1. Create `sports/<name>.ts` exporting a `Sport` (see `sports/types.ts`).
   For a parent folder with leagues, follow an existing parent such as
   `sports/football/` or `sports/soccer/`.
2. Append it in `sports/index.ts`. Screen order is that list's order.
3. Pick the kind:
   - `kind: 'board'` — one parent tab with Games and Props, for a single
     Odds API sport key.
   - `kind: 'leagues'` — parent tab whose children are leagues, each with
     its own odds key, window, brief, and props.
4. Props: `BoardSource.profile` holds the prop markets. `null` shows
   `propsNote` and makes no prop request (use it when books post none).
5. `shortNames: true` only when slips need the ESPN short name to keep
   same-city teams distinct (Tigers/Bulldogs, Red Sox/White Sox).
6. Windows: a dated run is one Eastern day for every sport — build it with
   `easternRange` from `slate/window.ts`. The no-date window belongs in the
   sport file (usually the ESPN scoreboard rule; copy the closest sport).
7. Briefs: copy the closest style in `espn/evidence.ts`
   (`createEvidence(base, style)`); do not add a sport branch in the middle
   of the ESPN client.
8. Behavior to preserve: a thrown board becomes an error tab and the run
   continues; the NFL league (or first board) is copied to the top-level
   fields of `runs/last-run.json` for old readers (`core/run.ts`).

Verify offline: `npm run check`, plus the golden parity tests if board
construction changed. Never add a paid market or key without asking.
