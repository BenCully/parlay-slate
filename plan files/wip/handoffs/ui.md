# Product UI handoff

Night-desk browser shell is in place. Glass, gold, the full-screen stage, and the looping logo are gone from the routed app. `Stage.tsx` is still on disk and is no longer imported.

## Files changed

- `web/src/app/App.tsx` — routes only. `MotionProvider` wraps the shell. No `key={location.pathname}`. No `Stage` import.
- `web/src/app/AppShell.tsx` — skip link to `#content`, left rail, compact sticky header under 900px, Pause, active-run link hidden on that run’s own page, pathname fade via `fadeRise`.
- `web/src/styles/ui.module.css` — opaque shell, panels, fields. No backdrop blur, sheen, or gradient title.
- `web/src/components/**` — Button, Badge, SegmentedControl, TabBar, DataNotice, EmptyState, Skeleton, DetailDialog, CopyButton, SportIcon, Retry.
- `web/src/features/SlateView.tsx` and `web/src/features/slate/**` — summary, three nav levels, rows, one detail dialog, tickets, URL helpers.
- `web/src/features/runs/**` — live progress, new-run form, history with `runs(cursor)`.
- `web/src/features/compare/CompareView.tsx` — paired rows, Show more, unknown agreement.
- `web/src/features/odds/SavedOddsView.tsx` — Replay only fills `/runs/new`.
- `web/src/features/settings/DisplaySettings.tsx` — `parlay-time`, System/Reduced/Full, 3D, Pause. Diagnostics stay names, not values.
- `web/src/features/format.test.tsx` — same assertions, wrapped in `MotionProvider`.
- `web/e2e/browse.spec.ts` — h1 matches `/Slate/`. `Jev` stays visible text. Harbor FC, New run, Start analysis, and the no-POST check stay.
- New unit tests: `params.test.ts`, `RunProgress.test.tsx`, `SegmentedControl.test.tsx`, `agreement.test.ts`.

Not edited: `web/src/three/**`, `web/src/motion/**`, `tokens.css`, `api.ts`, `Stage.tsx`, `stage-scene.ts`, `sport-id.ts`, shared, server, scripts, package.json, changelog, docs, the implementation log.

## Behavior preserved

- URL params `sport`, `league`, `view`, `q`, and `action` still drive the slate. Enter on Search calls `preventDefault`. Changing sport deletes a league that sport does not have. An invalid sport, league, or view already in the URL is removed with `replace` so Back/Forward still work.
- Run-wide counts come from `slate.counts`. `counts.legacy` renders “Not recorded”, and a null count is never shown as 0. The filter count is separate (`N shown` on Games/Props). Tickets do not use the games row count, hide the action filter, and search summary plus team names.
- Props still expose the accessible name “Search”, the text “480 shown”, and a row button matching `/Player 12/`. “not a win probability” is only in the detail dialog.
- One `dialog.showModal()` for the list. Escape and Close return focus to the same row button. Legacy detail prints stored cells and a Stored label. It does not parse prices, confidence, or event ids.
- Structured detail keeps verdict, confidence in the verdict, market implied probability, quote, book, kickoff, eligibility, slip, relevance, comment, and warning. Nulls say they were not recorded.
- Tickets use `ticketLegId(ticket.id, index)` on the DOM button and on `SceneHost`. Clicking a leg sets `selectedLegId`. `onSelectLeg` does the same and focuses that button. Legacy tickets pass no invented legs. Market product is not a hit probability. Decimal product is not a sportsbook parlay price. Copy shows “Copied” for 1.8s or leaves a failure up, with `aria-live="polite"`.
- `SceneHost` is in the summary for Games/Props (`mode="sport"`) and beside the ticket for Tickets (`ticket`, or `empty` when none). Motion comes from `useMotion()`. Quality and presentation switch at 900px. Sport id comes from `sportId()`. The `three` package is not imported.
- First 8 decision rows call `staggerIn` when sport, league, or view changes. Search and the action filter do not replay it. Sport and segmented markers use `--dur-fast` and `--ease-out`. Under `data-motion='reduced'` those markers do not translate. Detail open/close uses `fadeRise` / `fadeOut`.
- Progress and Cancel render only for `starting`, `running`, and `cancelling`, and only after the slate query has a status. EventSource opens only for a live `run_` id. Revision changes invalidate `['slate', runId]` once per revision. A terminal event also invalidates that slate query and `['bootstrap']`, then closes the source. A terminal refetch is required so the panel can leave when the revision did not change. `onerror` says the browser disconnected and does not say the worker stopped. A percentage appears only when `completed` and `total` are numbers and `total > 0`, next to the sport/league or stage name.
- New run keeps current / Eastern day / odds replay, model, source, scope, include props, fresh except on replay, the replay and Formula 1 caveat, missing env names, `currentSubmissionKey` / `rotateSubmissionKey`, the busy link, and one Start analysis button. Date inputs keep their state. The summary lists mode, model, source, and scope. Opening the form does not POST.
- Runs keep alias versus immutable id as secondary text. Corrupt files stay readable and have no Open link. `nextCursor` loads the next page with `runs(cursor)` and appends it. Compare keeps every row state, does not turn a reason into 0% agreement, dims while fetching, and replaces `slice(0, 80)` with Show more. Saved odds Replay only links to the form. Settings do not print secret values.

## Tests and results

`npx vitest run --config web/vitest.config.ts web/src/features web/src/components web/src/app`

Passed after a test-only cleanup fix: 7 files, 12 tests. The first run failed one progress test because Testing Library did not auto-clean between cases. The rerun passed.

`npx tsc -p web/tsconfig.json --noEmit` passed.

Playwright was not run, as instructed. No dev server and no `npm start`.

## Not finished

- No browser screenshots and no visual pass at 320, 375, 900, 1200, or 1440. Density, overflow, and contrast are from the CSS, not from a rendered page.
- `web/e2e/browse.spec.ts` was updated for the new h1 and was not executed.
- The Three.js runtime is still the other worker’s file. This UI only mounts `SceneHost`.
- Reduced-motion and 3D behavior are wired to `useMotion()` and were not watched in a browser.
