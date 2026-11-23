# Motion handoff

2026-11-22T09:00:56Z. No production change. `web/src/motion/preferences.tsx` and `web/src/motion/animate.ts` already matched the frozen contract, so they were not edited.

## Tested

Command (once, passed, not retried):

```bash
npx vitest run --config web/vitest.config.ts web/src/motion
```

Result: 2 files, 33 tests passed (`preferences.test.tsx` 24, `animate.test.ts` 9). No server. No full `npm test` or typecheck.

Coverage:

- Preference precedence. `system` follows `matchMedia('(prefers-reduced-motion: reduce)')`. Stored `reduced` and `full` override that value. An unknown stored value falls back to `system`. Returning the setting to `system` follows the current OS value again.
- Media-query `change` listener. A system setting updates `resolved`, `documentElement.dataset.motion`, and `scrollBehavior` (`auto` when reduced, empty string when full). Unmount removes the listener. A later change does not move the dataset. StrictMode leaves one listener.
- Missing `matchMedia` stays system / full and does not throw.
- `parlay-3d`: missing, `''`, `1`, and any other non-`0` value are on. `0` is off. `setThreeD(false)` writes `0` and `setThreeD(true)` writes `1`. The next mount reads that value. 3D does not change the motion setting.
- Pause is memory only. `setPaused` and `togglePaused` update `dataset.paused` (`on` / `off`) and do not write localStorage. The next mount starts unpaused. Pause does not change motion or 3D.
- `localStorage` `getItem` or `setItem` throwing does not crash. A failed read keeps system and 3D on. A failed write keeps the in-memory choice and leaves storage unchanged.
- `useMotion` outside `MotionProvider` throws.
- `fadeRise` full keyframes are opacity 0→1 with `translateY(8px)` → `translateY(0)`, duration `MOTION.enter` (220), delay honored, `EASE_OUT`, `fill: 'both'`.
- `fadeRise` reduced keyframes are opacity only (no `transform`), duration 120, linear, and a passed delay is not applied.
- `fadeOut` is opacity only in both modes (full 160 / `EASE_IN`, reduced 80 / linear).
- When `Element.animate` is missing, `fadeRise` and `fadeOut` return null. `staggerIn` does not throw.
- A fake `animate()` records the keyframe choice above. jsdom has no Web Animations API.
- `staggerIn` animates at most the first 8 elements. Full delays are `index * 20`. The last of those ends before 400ms (140 + 220). Reduced delay is omitted. Later elements are not animated.
- `cancelMotion` cancels current animations. `fadeRise` / `fadeOut` cancel an in-flight animation first. A missing `getAnimations` does not throw.

## Fix

None.

## Helper

None added.

Section 5 does not need another function, and indicator slides should stay CSS on the existing duration tokens:

- Drawer and page enter/exit: `fadeRise` and `fadeOut`. Full enter rises 8px. Reduced fades do not animate `transform`.
- First decision rows: `staggerIn` (cap 8, 20ms, reduced delay 0).
- Filter removal, compare dim, and skeleton exit: `fadeOut` (160ms, inside 120–180).
- Marker, hover, press, disclosure, and copy feedback: CSS transitions using `MOTION` (`marker` 180, `hover` 120, `press` 80, `exit` 160, `filter` 150). No second timing scale.
- Scene and drawer lengths stay `MOTION.scene` (400) and `MOTION.drawer` (240) for CSS / the scene host. `fadeRise` itself uses `MOTION.enter` (220).

`MOTION.enter` is 220ms. `web/src/styles/tokens.css` `--dur-enter` is 240ms. Both sit in the plan's enter range. Tokens were not edited.
