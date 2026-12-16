# Three.js handoff

The sport showcase and ticket constellation replace the runtime stub. `SceneHost` still owns lifecycle. This pass did not edit `SceneHost.tsx`, `SceneHost.test.tsx`, `host.module.css`, `contract.ts`, the implementation log, or the plan.

## Files

- `web/src/three/runtime.ts` — `mountScene(canvas, initial, hooks)` with the same `SceneHandle` (`setState`, `resize`, `dispose`).
- `web/src/three/camera.ts` — one three-quarter camera. `placeShowcaseCamera`, `screenRight`.
- `web/src/three/sports.ts` — procedural football, soccer, hockey, basketball, baseball, and Formula 1 meshes, intros, and grounds.
- `web/src/three/tickets.ts` — leg medallions, legacy sculpture, empty plinth. `legIdOf` walks to a saved leg id.
- `web/src/three/palette.ts`, `ease.ts`, `kit.ts` — shared colors, easing, disposal, opacity, and the contact-shadow texture. No `three` import in `palette.ts` or `ease.ts`.
- `web/src/three/fallback.tsx` — still art uses the same palette, tapered / panel / puck / seam / tire silhouettes, and a three-quarter lean. Export remains `SportFallback`. The svg keeps `data-sport-illustration`.
- Tests: `camera.test.ts`, `sports.test.ts`, `tickets.test.ts`, `runtime.test.ts`.

`three` is imported only from `runtime.ts` and the modules it imports (`camera`, `sports`, `tickets`, `kit`), plus the tests.

## Camera frame

y-up, right-handed. One camera. It is not parented to the subject, and the lights are not either.

- Position `(1.72, 1.28, 2.62)`, look-at `(0, 0.45, 0)`, fov 28, near 0.08, far 30.
- `getWorldDirection` is about `(-0.531, -0.256, -0.808)` (from +x/+y/+z back toward the subject, slightly down).
- Screen-right is `camera.matrixWorld` column 0, about `(0.836, 0, -0.549)`. For this three-quarter view that is mostly world +x and also -z. It is not world +x the way a +z-facing camera would be.
- A ray through NDC +x hits a larger world x on the plane `y = 0.45` than the center ray. `camera.test.ts` asserts the view direction, that screen-right, and the world-x hit. Those fail if the camera faces the other way or if screen-right flips to -x.
- Pointer drag yaws `subjectRoot.rotation.y` and tilts `rotation.x` (Euler `YXZ`). That is a turntable, not a second sin/cos camera basis. Hover uses the same subject axes. `sin`/`cos` in `sports.ts` are profiles, seams, spoke placement, and intro arcs only.
- Subject roots sit on y = 0. A dark disc is the contact shadow. No shadow map and no postprocessing.

Desktop meshes / triangles, one subject: football 6 / 1236, soccer 6 / 2316, hockey 9 / 1628, basketball 6 / 4080, baseball 7 / 2592, Formula 1 12 / 2308. A 3-leg ticket is 13 / 1108. A crossfade keeps two of those, still under 40 draws and 60k triangles.

## Behavior pinned in the runtime

- WebGL constructor failure, a null context, or `webglcontextlost` calls `onFailure` and disposes. `mountScene` does not throw for those. `dispose` is safe twice. Context restore is not automatic; the host shows the still illustration.
- `resize` uses the pixel ratio it is given and does not raise it.
- Delta time is capped at 0.05s. Raycaster, NDC, and pose values are reused. The loop stops when the intro, crossfade, yaw, hover, ticket build, and accent are done.
- `paused` stops the loop and leaves the pose. Reduced mode snaps yaw, skips intro, hover, and tweens, draws on `setState` and `resize`, and does not schedule frames.
- Full mode plays the sport intro on first mount and again when `introToken` changes, then stops. Sport, mode, ticket id, leg ids/numbers, quality, or seed changes crossfade about 400ms in the same scene. Selection, labels, and an unchanged sport do not rebuild. Seed does not randomize geometry.
- Hover tilts a few degrees and eases back on leave. Drag uses `setPointerCapture` on the canvas only. `resetToken` clears drag and returns to rest. `yawSteps` is `π/12` per step around world up.
- Ticket nodes move into place over 360ms and accent over 140ms. Reduced snaps. Picking calls `onSelectLeg` with a saved id. Legacy, zero legs, and empty mode have no pick ids.

## What I ran

`npx vitest run --config web/vitest.config.ts web/src/three` — 5 files, 15 tests, passed (including `SceneHost.test.tsx`: 3D off renders no canvas).

`npx tsc -p web/tsconfig.json --noEmit` — passed.

No dev server. No Playwright. No commit.

## Limitations

- jsdom cannot create a drawing buffer here. Runtime tests mock `WebGLRenderer`. Camera, mesh, intro, and raycast tests use real three math and do not rasterize. I did not see a frozen frame of the six sports or the ticket, so material balance and the exact on-screen size (the 60–75% height target) are not visually confirmed. Football length/height, puck flatness, tire vs hub roughness, soccer roll = distance / radius, and ground normals facing +y are checked numerically.
- Ticket digits are 7-segment meshes for 0–9, not text textures, so they stay valid without canvas 2D text.
- The Formula 1 coral accent is only on the curb and the one-shot track light. Decision colors are not used as sport identity.
