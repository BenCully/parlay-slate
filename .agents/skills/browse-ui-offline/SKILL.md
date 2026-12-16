---
name: browse-ui-offline
description: Look at the Parlay Slate web or terminal UI safely with fixtures (npm run demo, e2e server, saved runs) and never with a paid run. Use for screenshots, layout checks, or "what does this page look like" questions.
---

# Browse the UI offline

Web UI:

1. Run `npm run demo` — fake engine, seeded legacy + structured saved
   runs, at http://127.0.0.1:5173 (API on 8787).
2. If 5173/8787 are taken (another checkout's dev server), use
   `PARLAY_E2E_PORT=5199 PARLAY_E2E_API_PORT=8899 npm run demo`.
3. The home slate can open on an empty NFL tab; use the seeded structured
   run to see boards with takes, props, and a ticket.
4. For layout changes, screenshot at phone and desktop widths and check
   for overflow or clipped targets.

Terminal UI:

1. `npm run view` replays `runs/last-run.json` (or `npm run view --
   <day>-<model>` for a snapshot). No API calls.
2. Render at a few terminal widths and confirm no line exceeds the width.

Never run `npm start` with a date, `npm run slate`, a real-engine web
"New run", or `npm run review -- fetch` just to see the UI. `demo` sets
`PARLAY_OFFLINE=1` and the fake engine; production scripts do not.
