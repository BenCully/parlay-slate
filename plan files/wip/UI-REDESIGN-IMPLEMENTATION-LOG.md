# UI redesign implementation log

Lead owns this file. Workers write `plan files/wip/handoffs/<role>.md` and do not edit this log.

## 1. Current checkpoint

- Status: core U01–U09 are in. Independent review findings R1–R5 were fixed and the affected screenshots were recaptured.
- Resume browser check with a fake engine. Do not use the user's `npm run dev:web` on port 5173. `npm run test:e2e` needs that port free.
- Branch: `interface`. HEAD: `0d9bc0feaf9ae7e98f9c069bf2aead8b0fd9fe88`. Uncommitted redesign is in the working tree. Do not reset, commit, or push.
- UI worker was cancelled once before it wrote files, then resumed and finished. Handoffs: `plan files/wip/handoffs/ui.md`, `motion.md`, `three.md`, `review.md`.
- Browser evidence is in `docs/screenshots/web-redesign/`. The isolated server used a fake engine and a temp data root. It has been stopped.
- Blockers: none. Nothing was committed.

## 2. Work package ledger

| Work ID | Status | Owner | Changes / paths | Checks and observed results | Visual evidence | Remaining work |
| --- | --- | --- | --- | --- | --- | --- |
| U01 | Done | Lead | Tokens, scene contract, SceneHost, motion provider, `runs(cursor)` | See the verification ledger | `docs/screenshots/web-redesign/` | None |
| U02 | Done | Product UI | Shell, controls, opaque surfaces | Web typecheck and vitest passed. Glass is gone | Desktop and phone slate shots | None |
| U03 | Done | Product UI | Slate header, rows, one dialog, tickets | Format test still sees 480 shown and Player 12 | `slate-desktop.png`, `detail-desktop.png`, `legacy-phone.png` | None |
| U04 | Done | Product UI | Progress only for starting, running, cancelling. New run form | `RunProgress.test.tsx`. A live worker was not started in the browser | `new-run-desktop.png` | Watch a fake active run in the browser |
| U05 | Done | Motion | Preferences and WAAPI helpers | 33 motion tests. Reduced Play intro does not toss the ball | Review notes in `handoffs/review.md` | None |
| U06 | Done | Three.js | Six sports, runtime, fallback | Scene tests passed. Each sport was screenshotted | `sport-*.png`, `slate-desktop.png` | Hockey puck sits a little on edge |
| U07 | Done | Three.js and Product UI | Ticket legs and medallions | `tickets-desktop.png` shows numbered nodes and the rotate buttons | `tickets-desktop.png` | None |
| U08 | Done | Product UI | Runs, Compare, Saved odds, Settings | Same shell. Open is a button. Empty states are honest | `runs-desktop.png`, `compare-desktop.png`, `odds-desktop.png`, `settings-desktop.png` | None |
| U09 | Done | Lead | `docs/web-app.md`, `changelog.md`, screenshots, review fixes | `npm test`, typecheck, test:api, test:web, and build:web passed. Browse spec passed on port 5174 | `docs/screenshots/web-redesign/` | `npm run test:e2e` needs port 5173 free |

## 3. Subagent assignments

Workers share the checkout. Only the owner writes a path.

Frozen, lead-owned, do not edit:

- `web/src/styles/tokens.css`
- `web/src/three/contract.ts`
- `web/src/three/SceneHost.tsx`
- `web/src/three/SceneHost.test.tsx`
- `web/src/three/host.module.css`
- `web/src/features/sport-id.ts`
- `web/src/features/sport-id.test.ts`
- `web/src/app/api.ts`
- `web/src/motion/preferences.tsx` and `web/src/motion/animate.ts` (motion may add tests and fix a proven bug, and must keep the export names)
- `plan files/wip/UI-REDESIGN-IMPLEMENTATION-LOG.md`
- `changelog.md`, `docs/web-app.md`, `package.json`, `package-lock.json`
- `shared/**`, `server/**`, `scripts/**`, engine and CLI files

Product UI may edit `web/src/app/App.tsx`, `web/src/app/AppShell.tsx`, `web/src/components/**`, `web/src/features/**` except `sport-id.ts`, `web/src/styles/ui.module.css`, `web/e2e/browse.spec.ts`, and feature CSS modules. Product UI must not edit `web/src/three/**` or `web/src/motion/**`.

Three.js may replace `web/src/three/runtime.ts` and add files under `web/src/three/` except the frozen list. `fallback.tsx` may be updated so the still art matches the sculpture. Do not edit `SceneHost.tsx`.

Motion may add `web/src/motion/*.test.ts` and `web/src/motion/*.test.tsx`.

Do not delete `web/src/app/Stage.tsx` or `stage-scene.ts` in this wave. The UI removes the backdrop import. The lead deletes the old stage after the showcase is wired.

## 4. Verification ledger

| Check | Result |
| --- | --- |
| `npm test` | Passed. 108 tests. 2026-11-22. |
| `npm run typecheck` | Passed. Engine, server, and browser. |
| `npm run test:api` | Passed. 2 tests. |
| `npm run test:web` | Passed. 14 files, 60 tests. |
| `npm run build:web` | Passed. Three.js is `runtime-*.js`, separate from the app chunk. |
| `npm run test:e2e` | Failed to bind. The user's `npm run dev:web` already listens on 127.0.0.1:5173. The same `browse.spec.ts` passed against the isolated fake engine on 127.0.0.1:5174. |
| Browser review | In progress. Screenshots in `docs/screenshots/web-redesign/`. Isolated app: `node --import tsx web/e2e/shot-server.ts` at http://127.0.0.1:5174. Fake engine, temp data root. Independent review is running. |

## 5. Visual findings

Independent review: `plan files/wip/handoffs/review.md`. Rechecked after the fixes by reading the new screenshots.

| ID | Route / viewport / state | Defect | Owner | Fix | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- |
| R1 | `/` 375×812 legacy | First card was cut off | Lead | Phone header is one line, sport tabs scroll in one row, data notes move below the list | `legacy-phone.png`. Card bottom measured at y=808 | Resolved |
| R2 | `/` 1440 Games | Football read as a loaf and the toss clipped the card | Lead | Pointier ball, laces toward the camera, camera pulled back on the same ray, intro only from Play intro | `slate-desktop.png` | Resolved |
| R3 | `/` 1440 Games | Long team name ran into the kickoff | Lead | Row text wraps. Selection max width 36ch | `slate-desktop.png` Bilbao row wraps | Resolved |
| R4 | `/` both sizes | Only sports in the save were shown | Lead | Football, Soccer, Hockey, Basketball, Baseball, and Formula 1 stay in the sport row. A missing board says it is not in this save | `slate-desktop.png` | Resolved |
| R5 | Tickets 1440×900 | Dim nodes and controls below the fold | Lead | Lighter, larger medallions. Scene height 240px so the buttons sit in the card | `tickets-desktop.png` | Resolved |

## 6. Chronological notes

- 2026-11-22T08:40:53Z: Checkout is clean at `0d9bc0f` on `interface`. The gold glass UI and full-screen stage are the committed app.
- Contract freeze: near-black surfaces, mint `#72e6ba` primary, decision colors fixed (Take mint, Lean `#f3c66c`, Pass neutral, No call `#f28f91`). No glass blur. Sans only.
- Motion: `parlay-motion` is `system | reduced | full`. `parlay-3d` is `1` or `0` (`0` off). Pause is session state. `useMotion()` and `MotionProvider` live in `web/src/motion/preferences.tsx`. `fadeRise`, `fadeOut`, `staggerIn`, and `MOTION` live in `web/src/motion/animate.ts`. Reduced motion is opacity only.
- Scene: one `SceneHost`. `import('./runtime')` is the only renderer entry. `mountScene` is the export the worker must keep. 3D off does not construct a renderer. Phone `presentation="collapsed"` stays on the SVG until "Show 3D preview".
- Leg identity is `ticketLegId(ticketId, index)` from `web/src/three/contract.ts`. Team names are not ids.
- `runs(cursor)` pages the history API at 50. Callers that omit the cursor keep the first page.

## Art direction refinements

Keep section 3 of the plan. Showcase column is about 360–440px by 220px on a wide desktop, smaller from 1200px, and a 96px-tall crop under 900px. Sport accent colors belong to the sculpture only. Decision badges do not change color when the sport changes.
