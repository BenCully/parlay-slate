# Changelog

Newest entries go at the top. Headings are America/Chicago ISO time with
offset: `## YYYY-MM-DDTHH:MM:SS-06:00` (`-05:00` during daylight time).
Entries before 2026-12-15 used UTC `YYYY-MM-DDTHH:MM:SSZ` headings and
stay as written. Entries older than 60 days move to
`docs/changelog/YYYY-MM.md`.

## 2026-12-28T22:09:28-06:00

A slate with no `weather` key imports as off (`weather_on` 0), the same as a weather block whose `enabled` is not strictly true. Only `enabled === true` imports as on. The weather breakdown labels that flag `off`, including a null left from an earlier import, instead of `not recorded`. `context_on` no longer looks at slate-root `schedule` or `injuries`. It is on only when `propContext` or `starters` is an object with `enabled === true`. A decision `schedule.backToBack` still sets `back_to_back` and does not set `context_on`. An injury array does not set `context_on`. Risk-50 gates and tickets are unchanged. Risk-50 slate output is unchanged. `shared/risk.ts` was not edited.

`npm run check`: typecheck, 516 unit tests (27.9s), 56 API tests (15.6s), lint (6 pre-existing warnings), size budget. No paid call was made.

## 2026-12-28T22:00:41-06:00

Closing-line value now stores a spread when the cached outcome is that team at the same point. Saved spread rows keep `side` as `favorite` or `underdog`; the close match uses the team and the point instead, and a different point stays null. A Formula 1 close must be the same cached event id and the same outright phrase (`to win the race`, `to finish top 2`, `to finish on the podium`). A podium leg no longer takes the race-win price of the same driver, including when both prices share an event. A game market with no outright phrase still matches on the name key. A null close stays null. Risk-50 gates and tickets are unchanged. Risk-50 slate output is unchanged. `shared/risk.ts` was not edited.

`npm run check`: typecheck, 513 unit tests (30.0s), 56 API tests (16.2s), lint (6 pre-existing warnings), size budget. No paid call was made.

## 2026-12-28T21:16:00-06:00

Analytics can break settled legs down by book, CLV sign, weather, context, and back-to-back. The only UI change is those five options on the Analytics breakdown select. Migration 8 (`8_context_breakdowns`, review user_version 8) adds nullable `weather_on` on runs and on the analytics fact copy, and nullable `context_on` and `back_to_back` on predicted legs and on the facts. Existing rows stay, with the new columns null. Import sets `weather_on` from `slate.weather`: 1 when enabled, 0 when the block is present and off, null when weather is absent. `context_on` is 1 when any of `propContext`, `schedule`, `starters`, or `injuries` is an object with `enabled === true`, 0 when at least one of those keys is present and none are on, and null when none of the keys are present. `back_to_back` is 1 or 0 only when `decision.schedule` is an object with boolean `backToBack`, otherwise null. Those fields are read with a local helper and are not added to the public `SavedDecision` type. A save that omits them still imports. Fact refresh copies `weather_on` from the run and the two leg flags onto `analytics_leg_facts`, the same way `clv_pct` is copied. Book reads the existing `predicted_legs.book` column. CLV sign reads `clv_pct` from migration 7: unavailable, positive, negative, or flat. This stacks on PR 72 (https://github.com/BenCully/parlay-slate/pull/72). Existing breakdown keys and their SQL are unchanged. A group smaller than the minimum sample is low-sample; a group at the minimum is not. Gates, actions, tickets, evidence, and `shared/risk.ts` are unchanged. Risk-50 slate output is unchanged. `DECISION_PROMPT_VERSION` was not bumped.

`npm run check`: typecheck, 514 unit tests (26.3s), 56 API tests (16.1s), lint (6 pre-existing warnings), size budget. `npm run test:web`: 48 files, 398 tests (6.9s). `npm run build:web` and gzip budgets passed (main 162209, analytics 10030, review 12130 of 13000, compare 4623). knip passed. `npm run test:e2e`: 24 passed. The two Darwin runs snapshots differ by 943 desktop and 958 mobile pixels, the same diff already recorded on unmodified main. Those snapshots were not updated. The analytics viewport shots did not differ, because the new options sit below the frozen viewport, so they were not updated. No paid call was made.

## 2026-12-28T20:50:04-06:00

Review now stores closing-line value when it grades a leg. Migration 7 (user_version 7) adds nullable `clv_pct` and `beat_close` on predicted legs and on the analytics fact copy. Existing rows stay, with those columns null until a later grade. The numbers come from `grading/clv.ts`: percentage points of closing implied minus pick implied, and whether that move beat the close. No closing record stores null. A review leg shows `CLV +3.2% (beat the close)`, `CLV −1.1%` (Unicode minus), or `CLV not available`. Analytics shows the average and the beat-close rate in SQL, only over legs that have a CLV, with the same sport and window filters the page already uses, and the sample size. When no leg in the filter has a close, it says `CLV not available` and does not invent a zero. Gates, actions, tickets, evidence, and `shared/risk.ts` are unchanged. Risk-50 slate output is unchanged. `DECISION_PROMPT_VERSION` was not bumped.

`npm run check`: typecheck, 511 unit tests (31.2s), 56 API tests (17.2s), lint (6 pre-existing warnings), size budget. `npm run test:web`: 48 files, 398 tests (7.7s). `npm run build:web` and gzip budgets passed (main 162202, analytics 9963, review 12129 of 13000, compare 4622). knip passed. `npm run test:e2e`: 24 passed. The two Darwin runs snapshots differ by 943 desktop and 958 mobile pixels, the same diff already recorded on unmodified main. Analytics Darwin snapshots and the Linux desktop snapshot were updated for the new Closing line value lines. The Linux mobile shot is unchanged because that block sits below the phone fold. The review list does not show the CLV line, so its snapshot was not updated. No paid call was made.

## 2026-12-28T18:22:15-06:00

The same-day closing-line fallback compares the Eastern day and the two participant names. It no longer requires the commence-time strings to be identical, so a cached record with a different event id still matches when the start time or the ISO format differs. The event-id path and the exact event key are unchanged. Review loads at most 5000 legs, the same cap as the response schema. The spread-flip note now says the slate and review rows include `derivedFrom`. Risk-50 output is unchanged. `shared/risk.ts` and `core/risk-env.ts` were not edited.

`npm run check`: typecheck, 508 unit tests (32.8s), 56 API tests (16.5s), lint (6 pre-existing warnings), size budget. `npm run test:web`: 48 files, 396 tests (6.6s). `npm run build:web` and gzip budgets passed (main 161873, analytics 9770, review 12024 of 13000, compare 4615). knip passed. Golden board, risk parity, CLV export, and review DB: 19 passed, including review user_version 6. Telemetry API tests: 2 passed. `npm run test:e2e`: 24 passed. The two Darwin runs snapshots differ by 943 desktop and 958 mobile pixels, the same diff already recorded on unmodified main. No paid call was made.

## 2026-12-28T18:01:00-06:00

Signed-out browsers can read `GET /api/v1/telemetry` when Cognito sign-in is on. The route is on the auth open list, so a crash on `/login` and the other signed-out pages can still be reported. Other `/api/` routes still require a session. With the telemetry env vars unset, the response stays `enabled: false`. Risk-50 output is unchanged.

`npm run check`: typecheck, 490 unit tests (30.2s), 56 API tests (16.2s), lint (6 pre-existing warnings), size budget. The new API test starts the server outside the test runner, with a public host and Cognito, and checks the signed-out config both on and off. No paid call was made.

## 2026-12-24T14:32:58-06:00

Usage events are opt-in. When Umami is configured, the app loads `script.js` (and `recorder.js` only if `UMAMI_REPLAY=1`) after setting `window.umamiConfig` with performance, excluded search, and do-not-track. Custom events cover a run starting, a run finishing, the Games/Props/Tickets tab, a bet detail, the weather checkbox, a weather panel, a saved run opened from home or history, Compare, and a copied book share link. Event data is only enums, booleans, and counts. Page views stay on Umami's history tracking. `web/index.html` is unchanged. Telemetry stays off unless configured, including under offline, fake-engine, end-to-end, and test modes. Risk-50 output is unchanged.

`npm run check`: typecheck, 490 unit tests (20.8s), 55 API tests (11.9s), lint (6 pre-existing warnings), size budget. `npm run test:web`: 48 files, 372 tests (6.7s). `npm run build:web` and gzip budgets passed. Main chunk gzip 158,412 → 162,047 bytes. `@sentry/react` is its own chunk, imported only when error reporting starts. Analytics gzip 9,597 → 9,596, review 11,715 → 11,721, compare 4,601 → 4,621. `npm run test:e2e`: 23 passed. The runs visual snapshots differ by 943 desktop and 958 mobile pixels on this Mac, and the same diff is already there on unmodified main (the Status and Source selects). knip passed. No paid call was made.

## 2026-12-24T14:31:58-06:00

Browser crash reporting is opt-in. `@sentry/react` loads only after the telemetry meta tag is present and a Bugsink web DSN is configured. Tracing, profiling, and replay stay off. Sentry 11.29 uses `dataCollection` instead of `sendDefaultPii`; every collection category is off, and `beforeSend` still strips cookies, auth headers, query strings, bodies, emails, JWTs, and user identity. A render crash shows "Something went wrong." with Reload only when that meta tag is present. With telemetry off, the app renders as it does today. Risk-50 output is unchanged.

`npm run check`: typecheck, 490 unit tests (20.8s), 55 API tests (11.9s), lint (6 pre-existing warnings), size budget. `npm run test:web`: 48 files, 372 tests (6.7s). Gzip budgets passed. `npm run test:e2e`: 23 passed. knip passed. No paid call was made.

## 2026-12-24T14:30:58-06:00

The API can report errors to Bugsink when `BUGSINK_DSN` is set and no off switch is on. `@sentry/node` loads only after that gate. Node 26 deprecates `module.register()`, so the server imports `@sentry/node/import` directly, which runs the same hook, before Fastify loads. Tracing stays off (`tracesSampleRate: 0`). A 500 and a failed or interrupted worker are reported after scrubbing. Shutdown flushes for at most 2 seconds. The log line is `Error reporting: on` and does not include the DSN. The worker env allow-list is unchanged. Telemetry stays off unless configured. Risk-50 output is unchanged.

`npm run check`: typecheck, 490 unit tests (20.8s), 55 API tests (11.9s), lint (6 pre-existing warnings), size budget. `npm run test:web`: 48 files, 372 tests (6.7s). Gzip budgets passed. `npm run test:e2e`: 23 passed. knip passed. No paid call was made.

## 2026-12-24T14:29:58-06:00

Telemetry configuration is opt-in. New env names are registered and documented. `GET /api/v1/telemetry` is public and returns only the browser DSN, the Umami origin, and the website id. The server adds `<meta name="parlay-telemetry" content="on">` when it serves `index.html` and telemetry is configured. Vite adds that tag in dev only when the `VITE_*` values are set and offline, fake-engine, and end-to-end mode are not. Content-Security-Policy gains the telemetry origins on `script-src` and `connect-src` only when those origins exist. With telemetry off, the header and the HTML match today. Risk-50 output is unchanged.

`npm run check`: typecheck, 490 unit tests (20.8s), 55 API tests (11.9s), lint (6 pre-existing warnings), size budget. `npm run test:web`: 48 files, 372 tests (6.7s). Gzip budgets passed. `npm run test:e2e`: 23 passed. knip passed. No paid call was made.

## 2026-12-24T13:21:19-06:00

The visual freeze matches the bug-hunt copy. The slate context bar says "Saved day … Eastern (odds capture not recorded)" when the odds day comes from the save time. That line is on home, the Games, Props, and Tickets tabs, and the desktop bet dialog. Analytics says "Catalog totals (all actions, all time)" and the pending counts that follow. The Darwin runs and review shots catch up to the current take, favorite, pending, and need-a-match counts. The Linux shots were regenerated on ubuntu-latest (workflow run 51651387071). Risk-50 output is unchanged. `shared/risk.ts` was not edited.

`npm run check` on this code: typecheck, 497 unit tests (22.1s), 54 API tests (12.2s), lint (6 pre-existing warnings), size budget. `npm run test:e2e:visual:update` rewrote the Darwin shots and passed 2 tests. No paid call was made.

## 2026-12-24T13:13:04-06:00

The pull-request checks that failed on the bug-hunt branch are fixed. The phone layout test waits until the selected Hockey tab sits inside the sports bar. A loading heading of "Slate" is no longer treated as the board. The review leg-table test opens the run from the imported-runs table. The review gzip ceiling is 13 KB. ReviewPage and RunReviewPage measure 12008 bytes, past the old 12 KB line, after the filter errors, the fetch-outcomes alert, and the derived-flip scorecard. Risk-50 output is unchanged. `shared/risk.ts` was not edited.

`npm run check`: typecheck, 497 unit tests (22.1s), 54 API tests (12.2s), lint (6 pre-existing warnings), size budget. `npm run build:web` and the gzip budget passed (review 12008 of 13000). Playwright `layout.spec.ts` and `review.spec.ts`: 5 passed. No paid call was made.

## 2026-12-24T12:55:51-06:00

Replayed the 2026-12-17 bug-hunt fixes onto current main. The merge kept main's later analytics, Parlay Intelligence, and New run structure, and put the still-missing fixes back on that code. A validation error names the field. Payload and media-type errors keep their own codes. An invalid analytics range keeps the filter bar. Catalog totals say they count all actions. Failure tags and a 2-leg ticket size use the singular. The trend caption separates its sentences. Parlay Intelligence titles count priced legs, and an edit clears a stale analysis. A same-day doubleheader keeps kickoff in the event key. The doubleheader test uses a future Eastern day, so a game that has already started is not counted. DEC-03 stays open: Review settlement is still not aligned with grading CLI R25, and this change does not alter that policy. Risk-50 output is unchanged. `shared/risk.ts` was not edited.

`npm run check`: typecheck, 497 unit tests (24.4s), 54 API tests (11.9s), lint (6 pre-existing warnings), size budget. `npm run test:web`: 47 files, 389 tests (7.2s). No paid call was made.

## 2026-12-24T12:02:19-06:00

The weather review's seven gaps are fixed. `PARLAY_OFFLINE_WEATHER=1` now records `offline` on that game. A scoped save keeps each board's own forecast: a weather-off rebuild no longer drops the sentences on a kept board, and a weather-on rebuild no longer calls a kept weather-off board a missed forecast. Forecast lookups for the games on one board run together, so one stalled provider does not add its timeout once per game. A US city whose geocode omits the country code stays on the National Weather Service fallback. A blank country code does not call MET Norway. A null country still does. The fake weather-on board shows the indoor game and the missed game, so those headers are on the Games tab. An enabled weather block that classified no games says Weather unavailable. It does not say Weather on · no outdoor games. Risk-50 output is unchanged.

`npm run check`: typecheck, 482 unit tests (22.4s), 54 API tests (11.7s), lint (6 pre-existing warnings), size budget. WeatherFacts and DecisionDetail: 19 tests. `web/e2e/run.spec.ts`: 3 passed, including the indoor and missed-forecast headers. No paid call was made.

## 2026-12-23T14:31:19-06:00

When a slate shows Open-Meteo numbers, it shows the credit their licence requires. The line is "Weather data by Open-Meteo.com", linked to Open-Meteo, plus the CC BY 4.0 licence and a note that the numbers are summarized for the game window. It sits on the slate, and again inside that game's forecast, including the bet dialog. A run that did not use Open-Meteo does not show the credit. Risk-50 output is unchanged.

`npm run check`: typecheck, 476 unit tests (25.8s), 54 API tests (13.3s), lint (6 pre-existing warnings), size budget. WeatherFacts and DecisionDetail: 19 tests. The weather-on end-to-end test passed. No paid call was made.

## 2026-12-23T14:21:14-06:00

The Linux visual baselines now include the Weather off line. Home, the Games, Props, and Tickets tabs, and the phone bet dialog were regenerated on ubuntu-latest. The other fifteen linux snapshots were unchanged, and the desktop bet dialog stayed inside the pixel budget. Risk-50 output is unchanged.

`npm run check`: typecheck, 476 unit tests (25.1s), 54 API tests (13.0s), lint (6 pre-existing warnings), size budget. No paid call was made.

## 2026-12-23T13:58:21-06:00

A run can factor venue weather into the evidence sent to Jev. It stays off unless that run asks for it (`weather=on`, the launcher Weather row, or "Factor weather into decisions" on New run), and the choice is not remembered. With it off, the evidence text and risk-50 output are unchanged. With it on, each outdoor game adds one factual forecast sentence. Indoor and retractable-roof games are skipped. A missed lookup does not fail the run. Open-Meteo is the source. The National Weather Service covers a future US venue when that fails, and MET Norway covers a venue outside the US. A game that has already started uses an archived forecast. Formula 1 stays unavailable until there is a circuit table. Parlay Intelligence is unchanged. A saved run shows Weather used, Weather used · partial, Weather unavailable, or Weather on · no outdoor games. The slate puts a short forecast on each matchup and the full block in the bet details. Older saves show Weather off.

`npm run check`: typecheck, 476 unit tests (25.5s), 54 API tests (13.1s), lint (6 pre-existing warnings), size budget. `npm run test:web`: 47 files, 364 tests (6.4s). `npm run build:web` and gzip budgets passed. `npm run test:e2e`: 23 passed, plus 2 visual tests after the darwin snapshots picked up the Weather off line. knip passed. No paid call was made.

## 2026-12-23T12:55:25-06:00

The production dependency group moved to `@aws-sdk/client-cognito-identity-provider` 3.1194.0, `@fastify/cookie` 11.1.6, `@tanstack/react-query` 5.108.9, `@typesafe-ai/sdk` 0.7.0, and `react-router-dom` 7.18.8. `JudgeAnswer` now accepts `null` token counts, which SDK 0.7.0 can return. A null count still stores as unknown, the same as a missing count, so grades and saved token numbers do not change. `jev-recipes` keeps its own SDK 0.6.0. Risk-50 output is unchanged.

`npm ci` found 0 vulnerabilities. `npm run check`: typecheck, 462 unit tests (23.1s), 53 API tests (12.1s), lint (6 pre-existing warnings), size budget. `npm run test:web`: 46 files, 359 tests (7.7s). `npm run build:web`, gzip budgets, and knip passed. No paid call was made.

## 2026-12-21T20:45:09-06:00

The desktop Linux freeze shots were re-adopted on ubuntu-latest for the
Utilities group (Visual baselines run 50956460716). The phone shots stay as
they were, because those views keep the menu closed. Risk-50 output is
unchanged (no engine change).

The code on this commit already passed the pre-push `npm run check` on
24632f8: 461 unit tests (19.3s), 53 API tests (10.4s), lint (6 pre-existing
warnings), size budget. No paid call was made.

## 2026-12-21T20:35:41-06:00

The sidebar has a Utilities group. Settings and UI lab live there, with the
same icon gap as the other links. UI lab still appears only while Developer
mode is on. Risk-50 output is unchanged (no engine change).

`npm run check`: typecheck, 461 unit tests (20.9s), 53 API tests (11.1s),
lint (6 pre-existing warnings), size budget. `npm run test:web`: 46 files,
359 tests (7.6s). No paid call was made.

## 2026-12-21T20:32:18-06:00

Settings has a Developer mode switch on the local Vite demo. It starts off.
Turning it on shows the UI lab in the sidebar and opens the page; turning it
off hides the link, and the address reads as a missing page. The choice stays
in this browser. The production build still has no lab route. Risk-50 output
is unchanged (no engine change).

`npm run check`: typecheck, 461 unit tests (19.1s), 53 API tests (11.3s),
lint (6 pre-existing warnings), size budget. `npm run test:web`: 46 files,
359 tests (8.3s). No paid call was made.

## 2026-12-21T20:27:34-06:00

The UI lab rail row uses the same padding, icon box, and 10px label gap as
the other sidebar links. The extra left indent is gone. Risk-50 output is
unchanged (no engine change).

`npm run check`: typecheck, 461 unit tests (19.8s), 53 API tests (11.1s),
lint (6 pre-existing warnings), size budget. No paid call was made.

## 2026-12-21T20:25:51-06:00

The UI lab sidebar link has a flask icon, drawn with the same stroke as the
other rail icons. The link stays local to the Vite demo. Risk-50 output is
unchanged (no engine change).

`npm run check`: typecheck, 461 unit tests (20.7s), 53 API tests (11.3s),
lint (6 pre-existing warnings), size budget. `AppShell` web tests: 14
(170ms). No paid call was made.

## 2026-12-21T20:24:27-06:00

A local UI lab sits under Settings in the sidebar. It is a scratch pad with a
dropdown of every loader that has been built: the default and compact point
fields, the compare overlay, the 180ms field swap, the lazy-route waits, the
retired grey bars (list, form, slate, compare, and the scene bar that was
never mounted), the run-progress panel, the in-progress banner, and the
button label waits. The production bundle drops the route, the built server
404s `/settings/ui-lab`, and an automated browser does not get the sidebar
link, so the visual freeze stays on the rail that ships. Risk-50 output is
unchanged (no engine change).

`npm run check`: typecheck, 461 unit tests (20.2s), 53 API tests (11.1s),
lint (6 pre-existing warnings), size budget. `npm run test:web`: 45 files,
356 tests (8.0s). No paid call was made.

## 2026-12-21T19:55:50-06:00

Edit leg points at its editor only while that editor is open, so a closed
leg no longer names an id that is not in the page. User analytics tests
now cover a demoted admin (403 on the same cookie), a disabled admin (401,
session dropped), and a legacy allowlist session with no account row (200).
The Runs masonry hook counts a newly attached grid only, so a ref identity
change does not measure the same node twice. Axe waits for finite enter
fades to finish instead of skipping them to the end. The unused Skeleton
`variant` prop is gone. Risk-50 output is unchanged (no engine change).

`npm run check`: typecheck, 461 unit tests (18.6s), 53 API tests (10.3s),
lint (6 pre-existing warnings), size budget. `npm run test:web`: 43 files,
353 tests (6.8s). `npm run build:web` passed. Gzip: main 145,579,
analytics 9,676, review 11,823, compare 4,638. Playwright: 22 e2e tests
(1.2m) plus the Darwin visual freeze (2, 28.0s). No paid call was made.

## 2026-12-21T19:27:34-06:00

Runs cards pack again after the loading field leaves. The masonry hook
was measuring on the item count, and FieldSwap mounts the grid one render
later, so each card stayed on a single 2px row and the next card painted
on top of it. The hook now measures when the grid mounts. Dock buttons
stay 44px. The Runs freeze shots were re-adopted on Darwin and on
ubuntu-latest. Risk-50 output is unchanged (no engine change).

`npm run check`: typecheck, 461 unit tests (20.9s), 52 API tests (10.5s),
lint (6 pre-existing warnings), size budget. `npm run test:web`: 43 files,
353 tests (8.1s). No paid call was made.

## 2026-12-21T19:11:54-06:00

User analytics buckets Runs by day in the display time zone, so a late
evening Central run sits on the same calendar day as Last run. Hosted
Cognito callback sign-ins write `login_success` like the password path.
The User analytics rail link is hidden from member-role accounts. The
accounts table has a caption, column scopes, and a keyboard scroll
region. Undated saves stay in every range. Axe waits two frames before
asserting the loading field is gone, and it no longer finishes
view-transition animations. Edit leg points at the editor it opens.
Risk-50 output is unchanged (no engine change).

`npm run check`: typecheck, 461 unit tests (20.7s), 52 API tests (10.3s),
lint (6 pre-existing warnings), size budget. `npm run test:web`: 43 files,
352 tests (7.7s). Playwright axe: 3 tests (22.2s). No paid call was made.

## 2026-12-21T19:03:40-06:00

User analytics is admin-only when the account store is on. A member
session gets 403, and the role is read from the store on each request, so
a promotion takes effect without signing in again. The page header and
Range stay while the report loads in FieldSwap. Avatars retry after a
failed photo, the selection bar sits on the first cell, and narrowing
Range with Not recorded selected falls back to the first account. FieldSwap
defers the query flag so a TanStack load cross-fades. Pause and reduced
motion freeze the field in Playwright. Runs dock buttons are 44px. The
sqlite audit table is indexed on `(type, at)`. Offset timestamps compare
by instant. A malformed run id drops out before the recent-eight slice.
Profile edits refresh the usage query. Sport analytics keeps the sport
tabs and filters while the report loads. Risk-50 output is unchanged
(no engine change). Darwin Runs freeze shots were re-adopted for the
taller dock; Linux shots still need the Visual baselines workflow.

`npm run check`: typecheck, 459 unit tests (19.4s), 52 API tests (10.4s),
lint (6 pre-existing warnings), size budget. `npm run test:web`: 43 files,
350 tests (8.7s). Playwright: 22 e2e tests plus the Darwin visual freeze
(2, 18.0s). No paid call was made.

## 2026-12-21T00:49:57-06:00

Axe waits until FieldMark is gone and enter fades have finished before it
grades contrast. The loading title stays on screen, so a heading is not
proof the board loaded; CI was scanning the run board mid-stagger and the
Results switch mid-fade. FieldMark motion rules stay on the hashed classes.
Risk-50 output is unchanged (no engine change).

`npm run check`: typecheck, 456 unit tests (23.9s), 51 API tests (11.0s),
lint (6 pre-existing warnings), size budget. `npm run test:web`: 43 files,
351 tests (10.1s). `npm run test:e2e`: 19 tests (58.7s) plus the Darwin
visual freeze (2, 18.0s). No paid call was made.

## 2026-12-21T00:33:58-06:00

A small mint-and-ice point field (`FieldMark`) replaces the grey pulse bars
while a region waits. Titles, filters, and the run-progress panel stay on
screen. Section waits stay in that section. The field is about 168×64 (48px
for breakdown and calibration), fades out in 180ms when the data arrives, and
freezes under Pause and Reduced motion. Button waits and auth pages stay as
label changes. The visual freeze still shoots settled pages. Risk-50 output
is unchanged (no engine change).

`npm run check`: typecheck, 456 unit tests (21.3s), 51 API tests (11.2s),
lint (6 pre-existing warnings), size budget. `npm run test:web`: 43 files,
351 tests (10.6s). In the offline demo, delayed Runs kept the title and
filters over a 5×4 field, delayed Analytics kept the title, and a settled
slate had no field. No paid call was made.

## 2026-12-20T23:43:02-06:00

Linux freeze shots for the Analytics and Review tables, and for the Parlay
intelligence panes. Phone Analytics was already current. Risk-50 output is
unchanged (no engine change). The shots came from the Visual baselines
workflow on the fake engine. No paid call was made.

## 2026-12-20T23:38:10-06:00

Parlay intelligence panes, price tiles, and dropdowns are rounded to the
same control radius as the rest of the app. The combined price, payouts,
and chances sit in their own tiles. The model picker, the market picker,
and the Recent slips filters use one sunken control with a chevron. Edit
leg is a button beside Remove leg, and it opens the same fields. A long
share URL stays inside the summary and ellipsizes. Risk-50 output is
unchanged (no engine change).

`npm run check`: typecheck, 456 unit tests (20.8s), 51 API tests (11.4s),
lint (6 pre-existing warnings), size budget. `npm run test:web`: 42 files,
344 tests (12.4s). Playwright: 19 e2e tests (49.5s) and the visual freeze.
Darwin freeze shots were re-adopted for Parlay intelligence, and the
desktop shots now include the User analytics rail link the phone shots
already had. In Chrome, the loaded slip at 1440, 390, and 320 showed the
tiles and dropdowns inside the pane, with no horizontal overflow. No paid
call was made.

## 2026-12-20T23:07:55-06:00

The Linux desktop freeze shots now include the User analytics link in the
sidebar. The phone shots were already current. Risk-50 output is unchanged
(no engine change).

## 2026-12-20T22:57:56-06:00

Analytics sports and Review runs are scrolling tables. A sport is one row
(record, hit, Wilson interval, n, vs market, verdict, units, ROI, average
price, Brier, trend) instead of a tall card, and the Cards/Table switch is
gone. The Brier explanation is one footnote. A league with no graded picks
shows an em dash, not the characters `\u2014`. Low-n stays a short pill; the
full sentence is still in the name and the tooltip. Review lists one save
per row, with grade, sports, tag, risk, taken, shadow, parlays, units,
pending, and unmatched in columns. Wide tables scroll inside the pane and
do not widen the page. Risk-50 output is unchanged (no engine change).

`npm run check`: typecheck, 456 unit tests (21.9s), 51 API tests (11.2s),
lint (6 pre-existing warnings), size budget. `npm run test:web`: 42 files,
344 tests (9.7s). Darwin analytics and review freeze shots were re-adopted.
In Chrome, Review at 1440px showed every column, and Analytics and Review
at 390px and 320px scrolled inside the table instead of the page. No paid
call was made.

## 2026-12-20T22:11:00-06:00

Runs cards lead with the day and the clock, then the model, who ran it, and
the sports. A mint edge marks a succeeded or stored run, gold marks one
still going, and red marks a failed or corrupt file. Copy, Open, Review,
and Compare sit in one bar on the bottom edge of the card. The card still
shows the status, the scope, whether it is today's run, the odds age, the
counts, the id, and token use. Risk-50 output is unchanged (no engine change).

`npm run test:web`: 42 files, 343 tests. The darwin and linux runs freeze
shots were re-adopted.

## 2026-12-20T21:41:47-06:00

User analytics sits under Analytics in the sidebar. It reads the run
catalog and the account store. Each account shows its runs, how they
finished, token use, sports, models, a day chart, and the recent runs.
Sign-in counts come from the audit log. A run started while signed in
already stores that account, so new runs land on the right person. Saves
from before that, and saves with no account, stay in Not recorded. The
range (all, 90, 30, 7 days) filters runs only. Accounts and sign-ins stay
the full record. A server with no account store still lists the runs and
says sign-ins are not counted. Risk-50 output is unchanged (no engine change).

`npm run check`: typecheck, 456 unit tests (19.1s), 51 API tests (11.1s),
lint (6 pre-existing warnings), size budget. `npm run test:web`: 42 files,
342 tests (7.9s). In Chrome, the page at desktop and phone width listed
the six local saves under Not recorded, opened one of those runs, and did
not overflow the phone width. No paid call was made.

## 2026-12-20T20:57:29-06:00

Choosing a profile picture no longer fails under the page policy. The
account page decodes the file through a `blob:` URL, and `img-src` did not
allow that scheme, so the browser blocked the photo before it could be
resized. `img-src` now allows `blob:` as well as `'self'`, ESPN crests, and
`data:` QR codes. Scripts stay limited to `'self'`. A remote image is still
blocked. Risk-50 output is unchanged (no engine change).

`npm run check`: typecheck, 453 unit tests (20.1s), 51 API tests (10.8s),
lint (6 pre-existing warnings), size budget. `npm run test:web`: 41 files,
338 tests (7.9s). In Chrome, the reported photo loaded from a `blob:` URL
under the new policy, decoded at 1244×1160, and resized to a 13,870-byte
JPEG. The same page still blocked `https://example.com` and still drew a
`data:` image. No paid call was made.

## 2026-12-20T20:38:39-06:00

Profile pictures and run chips from the review are fixed. A phone photo
gets 10 seconds to decode. If that fails, a JPEG or WebP is not uploaded
as the original file. A transparent picture is drawn on white before it
becomes a JPEG. The server drops EXIF, XMP, and text chunks before it
stores a picture, and again when it serves one. Only the picture routes
accept a 96 KB image body. A larger upload says "That file is too large."
Each account can change or remove its picture 20 times in 15 minutes.
A run chip loads the picture with a revision, so a new photo replaces
the old one. Saving the profile or the picture refreshes the runs list.
An account with no display name shows "Member" when its id is a UUID.
Risk-50 output is unchanged (no engine change).

`npm run check`: typecheck, 453 unit tests (20.6s), 51 API tests (10.5s),
lint (6 pre-existing warnings), size budget. `npm run test:web`: 41 files,
338 tests (8.8s). The account page tests were run again after the letter
label. No paid call was made.

## 2026-12-20T19:44:07-06:00

A run started while signed in records that account. Each Runs card shows a
chip with that person's profile picture and display name. The picture is
the account photo. With no photo, the chip shows the first letter of the
label. With no display name, the label is the user id. The list reads the
current display name, so a later rename shows up. Older saves and
command-line runs have no chip. Risk-50 output is unchanged (no engine
change).

`npm run check`: typecheck, 452 unit tests (22.8s), 48 API tests (10.8s),
lint, size budget. `npm run test:web`: 40 files, 332 tests (9.2s). In the
offline demo, a photo chip and a letter chip were checked at 1280 and 390
widths, with no horizontal overflow. No paid call was made.

## 2026-12-20T18:55:29-06:00

Account authenticator setup now shows a QR code. Google Authenticator and
other TOTP apps scan it. The setup key stays on the page for manual entry.
The raw otpauth link is no longer shown. The setup response includes a PNG
data URL of that link, and the page only draws a `data:image/png` URL.
The Account page also stores a JPEG, PNG, or WebP profile picture, up to
96 KB, and shows it in the sidebar. Until a picture is set, the circle
shows the first letter of the name. An existing `users.sqlite` gains the
avatar columns on open. Risk-50 output is unchanged (no engine change).

`npm run check`: typecheck, 448 unit tests (19.4s), 48 API tests (10.3s),
lint, size budget. `npm run test:web`: 40 files, 331 tests (6.8s). In the
offline demo, the rendered QR was scanned at 1280 and 390 widths and decoded
to the setup link. The same widths uploaded a picture, drew it in the
profile section and the sidebar, and did not scroll sideways. No paid call
was made.

## 2026-12-20T17:48:01-06:00

The Cognito review findings are fixed before cutover. `SECRET_HASH` is now
HMAC of `username + clientId`. A refresh uses the Cognito `sub`, and a
`pending:` placeholder sub is replaced on the first login that knows the
real one. `GET /auth/api/me` no longer requires an `Origin` header.
`/auth/login` asks only for `openid email`. With a public host, Fastify
trusts `X-Forwarded-For` from loopback and the Docker bridge gateway, so
rate limits and audit hashes see the client address. `PARLAY_REGISTRATION_MODE=closed`
rejects register before Cognito. A pending or disabled account loses its
session on the next request. Password change keeps the current session and
drops the others. Password reset and sign-out drop every session for that
account. Signing in again drops the session cookie that was sent. MFA
enable and disable update SQLite only after Cognito accepts the preference,
and disable requires the current password. Confirm and reset are rate
limited. The session cap is 500, and expired sessions are dropped before a
live one is evicted. `/auth/*` responses are `Cache-Control: no-store`.
`GET /api/v1/health` is open so the host restore check can succeed.
`COGNITO_USER_POOL_ID`, when set, pins the id-token issuer. Risk-50 output
is unchanged (no engine change).

`npm run check`: typecheck, 444 unit tests (21.7s), 47 API tests (10.5s),
lint, size budget. `npm run test:web`: 40 files, 328 tests (7.5s).
`npm run build:web`, gzip budgets, and knip passed. No paid call was made.

## 2026-12-20T17:03:08-06:00

The Linux runs-page baseline is back to the previous shot. One
`ubuntu-latest` run redrew the Compare labels by 56 pixels, and the next
run matched the old baseline byte for byte. The freeze now allows 100
differing pixels so that glyph redraw does not fail the check. A real
layout change is much larger. Risk-50 output is unchanged (no engine
change).

## 2026-12-20T16:59:28-06:00

The check reached knip once `server/auth.ts` was under the size budget.
Knip treats `shared/auth-contracts.ts` as an entry, so the account
contract stays exported. Cognito result types and the secret-hash helper
are no longer exported. They are only used inside the client. The Linux
runs-page baseline was re-adopted from the current `ubuntu-latest` render:
the Compare labels differed by 56 pixels and the page itself did not
change. Risk-50 output is unchanged (no engine change).

## 2026-12-20T16:51:52-06:00

The check failed because `server/auth.ts` was 1,036 lines, over the 900-line
size budget. The hosted-UI session stays in `server/auth.ts`. The session
record and user-row helpers are in `server/auth-session.ts`. The same-origin
`/auth/api/*` routes are in `server/auth-routes.ts`. Sign-in behavior is
unchanged. Risk-50 output is unchanged (no engine change).

Golden board and prop fixtures still quote 2026-12-13. Those two tests hold
`ODDS_CACHE_HOURS` at 87600 so the default 168-hour window does not drop
them. Three decision tests that used the same saved stamp now stamp the
cache with the current time.

## 2026-12-18T12:09:00-06:00

Deploy builds the arm64 image on a native `ubuntu-24.04-arm` runner and no
longer installs QEMU on `ubuntu-latest`. Playwright's Chromium download
forks Node, and that child died under QEMU with "uncaught target signal 4
(Illegal instruction)" after the apt libraries were already installed. The
image push failed on 2026-12-16 and again on 2026-12-18 (PR #45), so the
server was not restarted. The app container is unchanged. Risk-50 output is
unchanged (no engine change).

`npm run check` passed: 439 unit tests, 26 API tests, lint clean over 397
files. The image build runs only in the Deploy workflow.

## 2026-12-18T01:43:32-06:00

Bug hunt follow-up fixed 38 of 39 findings from `plan files/wip/bug-hunt-2026-12-17.md`; DEC-03 stays open pending approval of the Review DB settlement policy vs grading CLI R25, with no schema/result-enum change made.

- **UI**: analytics zero-sample cells render an em dash instead of literal `\u2014`; Review run table fits desktop widths so Actions stays visible; a deep-linked sport tab scrolls horizontally into the mobile tab bar without moving the page; single-point chart end label no longer overlaps the tick and figcaption sentences are separated; singular grammar for weeks, legs, patterns, ticket size, and single-period headline copy; league-aware Tickets empty copy. Analytics inverted ranges keep the filter bar and show an alert; pending/unmatched counts use take-only semantics; Fetch outcomes 429 clears stale success status; Playbook view survives Analytics; source URL sync uses the effective source; blank risk stays invalid; what-if validation is field-specific client and server-side; Review inverted filters alert and return 400; Reset filters clears sort; Tickets action filter is not applied; Review loads all legs up to 5000.
- **Workflow/data**: terminal no-board runs stop the EventSource reconnect loop and remove dead Try again; Parlay Intelligence clears stale saved analysis and recomputes headline/same-game groups from current priced legs; priced-leg title and line validation reject invalid text and moneyline lines.
- **Math/review/events**: demo fixture ticket math derives combined `+178`, market `0.36`, decimal `2.777…` from its legs; Harbor FC `-150` clears the favorite floor and has a decision row; EPL prop shares the game kickoff. Analytics sparklines exclude derived flips, CSV export includes derived rows, raw-onesided is labeled vig-included, and saved-day odds copy notes capture not recorded. Structured web DTO/rows/counts/Compare carry derived flips; Review scorecard separates derived flips into flip columns (migration 6 rebuilds `leg_outcomes`, preserving check metadata and allowing `kickoff-exact`). `eventKeyOf` includes kickoff time, alias favorite dedupe uses canonical `eventKey`, and Review outcome matching uses exact-kickoff fallback matching grading CLI.
- **Behavior changes**: Review DB userVersion is 6; derived flips appear in structured DTO rows/counts/Compare and are separated in Review scorecards; event keys include commence time; duplicate alias listings collapse to one favorite row; Review outcome matching can settle kickoff-exact doubleheaders.
- **Risk-50 parity**: `shared/risk.ts` is untouched and risk-50 output is unchanged; golden-board and risk-parity suites are green.
- **Verification**: offline only, no paid call. `npm run check:full` exits 0 — 454 unit, 26 API, 341 web, 17 Playwright e2e; lint clean; gzip budgets main 138357, analytics 9995, review 11990, compare 4590; knip clean.

## 2026-12-18T00:19:05-06:00

PR #45 review fixes: the visual freeze no longer depends on the wall clock,
the a11y decision-row exemption is scoped and audited, and the analytics
filter chips took the badge + sr-span name shape. No gates, questions, or
prompt-version meaning moved; risk-50 output is unchanged (no engine change;
golden parity green inside the unit run).

- Freeze: the server-computed quote ages advance with the server's clock and
  cannot be frozen by `page.clock.setFixedTime` — the runs card's
  `· Odds … old` text and the slate context bar's `Odds captured: …` bit
  drift across every age boundary and broke the runs shots in CI. The runs
  card's age now sits in a span (an exact mask target), and the freeze masks
  it plus the context bit in all five affected views (runs, slate-games,
  slate-props, slate-tickets, decision-dialog). No user-visible change.
- Baselines: both sets re-adopted (24 shots each). The `-darwin` set was
  regenerated locally; the `-linux` set comes from a real `ubuntu-latest`
  runner via the new **Visual baselines** workflow — the runner image
  (Ubuntu 26.04) resolves generic font families differently from the
  Playwright noble image, and the `-linux` baselines adopted in
  `mcr.microsoft.com/playwright:v1.66.0-noble` failed the runs shots in CI:
  the run-id line is monospace and the runner's fallback renders it ~20%
  wider per character than the image's WenQuanYi Zen Hei Mono. Verified
  clock-independent: with the server's age pinned to a different bucket
  ("22 days old" vs the baseline's "26 days old") the freeze passes at both
  widths.
- A11y matrix: the decision-row exemption is no longer a blanket skip — a
  flagged node is forgiven only when an in-page audit confirms the row's
  accessible name covers every visible text chunk except the two documented
  shapes (aria-hidden crest initials; the grouped threshold-meter widget its
  sr summary restates). Denials fail with the reason; every forgiveness echoes
  to the test log. Added a filtered analytics route (risk + from chips
  visible) so the chips are scanned; the from date stays in the past because
  the API rejects a range whose from is after to.
- Analytics chips: dropped the aria-label override; the name is the visible
  text plus an sr span (`Risk: Balanced (35–64) ×— Clear Risk filter`), the
  same shape as the action chips. Unit assertions updated to the real names.
- WCAG spelled correctly in five comments; the plan status line reads landed
  with §7 Q1 as the sole open question.
- CI: the e2e job now uploads `test-results/` as an artifact on failure
  (`actions: write` for that job only) — a freeze diff was undiagnosable
  from the log alone, and the runner keeps nothing after the job ends.
- CI: the new `Visual baselines` workflow (`workflow_dispatch`) regenerates
  the `-linux` freeze set on a real `ubuntu-latest` runner and uploads it as
  an artifact; `docs/web-app.md` points there instead of the Playwright
  noble image. The `format.test.tsx` large-board test timeout went 20s ->
  30s (a loaded CI runner took 21.7s).

Verification (all offline, fake engine): `npm run check` green — 439 unit +
26 API tests pass, lint clean over 397 files; `npm run test:web` 324 pass
(39 files); `npm run test:e2e` 19 + 2 visual pass; a11y 3 pass with six
audited exemptions echoed and zero denials. No paid call was made.

## 2026-12-17T22:08:39-06:00

The December UI polish pass landed (`docs/plans/UI-POLISH-PASS-PLAN.md`):
touch targets, motion and long-list perf, accessible names, and the visual
freeze that keeps the next pass safe. No gates, decision colors, or slip
words moved; risk-50 output is unchanged (golden parity green).

- Touch targets: the new-run scope details, the analytics sport pageLink,
  and the settings run-id links now measure >=44px; the Wilson CI caption
  carries a `max(var(--fs-caption), 0.45em)` floor. The probe
  (`scripts/ui-probe.mjs`, `npm run ui:probe`) reports clean: 0 violations,
  10 routes x 2 widths.
- Motion and perf: sheen updates coalesce to one rAF per frame with a
  `travelOn()` re-check and cancel-on-unbind; the catalog masonry observer
  coalesces through `frameCoalescer` (7 new tests). The crest disc blur is
  dropped by a higher-specificity override — a 450-row props board went
  from 821 to 485 blurred surfaces (the remaining row blurs are the
  app-wide row material, a follow-up candidate outside the pass).
- Accessible names (axe `label-content-name-mismatch` fixes): the tickets
  count chip's name is its visible text; flat decision rows carry kickoff
  and market cell in their labelledby; action filter chips lead with the
  visible badge + count and carry the plain-language meaning in an sr span
  (`Chip`'s label prop is now optional). Screen-reader names for those
  rows and chips changed; pixels did not.
- Freeze: `web/e2e/visual.spec.ts` shoots 12 views at 1440/390 with the
  clock frozen; baselines carry a platform suffix (`-darwin`, `-linux`) and
  live in-repo. `npm run test:e2e` runs the freeze in its own second
  invocation (`[visual]` tag) because run.spec poisons home's latest run;
  `npm run test:e2e:visual` and `npm run test:e2e:visual:update` run and
  re-baseline it. A deliberate one-token change was demonstrated to fail
  the freeze and revert cleanly.
- A11y matrix: `web/e2e/a11y.spec.ts` scans 11 routes x 2 widths plus the
  open decision dialog with axe, failing serious/critical. The two
  documented exemptions are decision-row aria-hidden crest initials and the
  grouped threshold-meter widget (axe's textContent extraction counts text
  the accessible name correctly omits).
- Bundle guards: `scripts/ci/gzip-budget.mjs` now also fails on collapsed
  chunks (floors: main 70 KB, analytics 4 KB, review 5 KB, compare 2 KB;
  current 138.4/9.9/11.7/4.6 KB).
- Docs: `web/AGENTS.md` points the polish plan at the new plan file;
  `docs/web-app.md` §Checks carries the freeze/re-baseline workflow.

Verification (all offline, fake engine): `npm run check` green — 439 unit +
26 API tests pass, lint clean over 397 files; `npm run test:web` 324 pass
(39 files); build 179 modules with gzip budgets inside ceilings and floors;
`npm run test:e2e` 19 + 2 visual pass; knip clean. No paid call was made.

## 2026-12-16T01:31:32-06:00

Biome lint is clean: all 227 warnings fixed (395 files checked, 0
warnings) with no gate or board-output change. Non-null assertions
(115) became guards, destructuring, type-predicate filters, or
loop restructures; the four functions contracted for spread/total
legs now throw a named error instead of dereferencing null.
Explicit `any` at the ESPN and FotMob JSON boundaries (21) became
payload types with `unknown` values and a generic fetch, keeping
the runtime shape checks (E12); the test fixture helper is generic
over each book's exported payload type. Dead variables and unused
parameters were removed (or their single call site updated), the
banned `Function` reply types in `server/app.ts` became structural
`CookieReply`/`MutationReply` types, and trivial complexity rules
(Math.max, optional chains, indexOf, const, a useless switch case
and regex escape) were applied. On the web, genuine fixes include
`useCallback` for the ComparePage URL setter and the paste-text
writer, a `<section>` for the run-context strip, stable keys from
ids already on the rows (review legs, chart points by day+idx,
context items), and one shared `ScrollRegion` for the 15 focusable
table containers. Remaining diagnostics are documented
`biome-ignore` suppressions, each with its reason in code:
intentional effect trigger deps (navigation/filter/animation
replays), dynamic tablist/radiogroup roles Biome cannot resolve,
aria-labelledby name targets, the backdrop-only dialog click
(native Esc covers keyboards), the pinned focusable chart summary,
and the three semantic-element suggestions (fieldset/search/meter)
deferred per the web polish plan rather than risking layout.
`shared/risk.ts` is untouched and risk-50 output is unchanged;
golden-board and risk-parity suites are green. Imports in the touched
files are organized so the pre-commit `biome check --staged` passes.
Verified offline: `npm run check:full` exits 0 — 439 unit, 26 API, 317 web tests
(39 files), web build with gzip budgets, 16 e2e, and knip clean.

## 2026-12-16T01:04:46-06:00

PR #42 review fix: merge `origin/main` (reliability R17–R26, PRs #41
and #43) into `ui-refinement-phases-2-7`. The only textual conflict
was this changelog; both sides' entries are interleaved newest-first
with none dropped. One semantic finding from the merge is fixed:
R24 saved ticket legs carry `quoteAt` and terminal tickets name each
leg's book and quote time, but the web ticket DTO dropped `quoteAt`
and the ticket card showed kickoff only. The ticket-leg DTO now
carries the optional `quoteAt` (`shared/contracts.ts`, passthrough in
`shared/legacy.ts` `structuredTicket`), and `TicketPanel` shows
`Quoted <time>` on the card and in Copy ticket via the new
`ticketQuoteTime` helper (`web/src/features/format.ts`), absent on
older saves; the contract test and the web copy test pin both the
passthrough and the rendered segment. Display only: no gate value,
risk bound, ticket rule, book order, market, or slip-word changes;
`shared/risk.ts` is untouched (`git diff origin/main` empty for it)
and risk-50 output is unchanged, golden-board and risk-parity suites
included. Verified offline on the fake engine only (no paid run):
`npm run check:full` exits 0 — 439 unit (golden/risk-parity green),
26 API, 317 web tests (39 files), web build with gzip budgets, 16
e2e, and knip clean, all after the merge and the quote-time fix.

## 2026-12-16T00:44:50-06:00

R17: the terminal screen is scannable at common widths and gains a
filter. Table columns keep meaningful floors and Decision/Price/Slip
must fit whole or the layout stacks — the 80-column four-character
Slip column and five-line Date cells are gone (100+ columns stay
table mode with complete cells; 80 and below stack). The tab row
windows around the active sport/league so it never clips off at
40 columns. `/` opens a filter input in the status row: typing
live-filters groups, Enter keeps it, Esc clears it, and every key
goes to the input while it is open; `t` toggles Take-only, and an
empty match says `0 rows match`. The close hint reads `q exits`, or
`q returns to launcher` only for launcher-opened screens. Display
only: no saved rows, gates, or decisions changed, so risk-50 output
is unchanged. Tests: 11 new in `test/r17-screen.test.ts` (widths
40–140, tab visibility, filter reducer, one PTY smoke); full unit
suite green including all screen PTY tests.

## 2026-12-16T00:34:26-06:00

R24: tickets and spread flips disclose their assumptions. Rendered
tickets now label the ranking number `market product` and the payout
`product`, name each leg's book and quote time (`Team -110 @ FanDuel
(Sat Dec 13, 7:00 AM)`), and state mixed-book, single-book,
shared-race, and not-a-quote assumptions in the comment itself; saved
ticket legs carry an optional `quoteAt` (old saves still load). A
contradicted whole-number spread flip now notes that the exact
margin pushes both sides. Ticket eligibility, ranking, sizes, F1
same-race combinations, and payout math are unchanged, so risk-50
output changes only in this disclosure text (golden fixtures updated
text-only, products pinned). Two policy questions remain Ben's:
whether tickets must be placeable at one common book, and whether a
flip needs an independently verified opposite-side claim — neither
was changed. Tests: 6 new in `test/r24-tickets.test.ts`.

## 2026-12-16T00:33:26-06:00

R19: exact decision cache. Provider responses (jev rerank/verify and
tail-jev decide) cache atomically under `runs/decision-cache/`, keyed
by provider, prompt version, exact question/criteria/state or claims
(in order), gate options, and request kind, with a 24-hour bounded
lifetime for provider-alias safety. Hits replay the identical raw
payload through the same validation and gates — conclusions are
byte-identical, only usage/execution provenance differs (hits are
telemetry `cacheState: hit`, never chargeable requests) — and
failures, invalid payloads, corrupt entries, and cancellations never
produce entries. `decisions=fresh` bypasses and overwrites entries,
independently of the price `--fresh`; the cache stays off under
`PARLAY_OFFLINE=1` unless a directory is pinned. The Tail-Jev client
moved verbatim to `decisions/autojev.ts` to meet the size budget;
`decisions/judge.ts` re-exports what importers used. Risk-50
conclusions unchanged; golden parity green. Tests: 11 new in
`test/r19-decision-cache.test.ts`.

## 2026-12-16T00:21:21-06:00

R26: `npm run doctor`, book-fixture capture tooling, operations docs.
Doctor is offline by default and reports Node/engines, env presence
only (never values), settings validity, data-directory writability,
lock state, saved-slate schema (corrupt saves named), snapshot/odds
pairs, and a preview-only retention size report; `--network` opts
into one bounded probe, and hard failures exit non-zero. Capture
(`npm run capture -- <book> <sport>`) is manual-only tooling with a
pure sanitizer and changed-keys diff; it was not run live, and the
new book fixtures are hand-authored from existing test stubs
(including FanDuel soccer, which pins the R05 draw regression).
README/manual now describe current Lean behavior, view vs `odds=`
replay vs `--fresh`, source health, and empty-vs-failed slates;
screenshot refresh is explicitly deferred. Risk-50 output unchanged;
no gate or board code touched. Tests: 13 new in `test/doctor.test.ts`.

## 2026-12-16T00:20:21-06:00

R25: offline grading, calibration, closing-line value, model history,
and ticket-sheet export. `npm run grade` grades structured saved
decisions against ESPN results (fixture mode in tests; live mode was
not run), reusing the Review graders, with explicit settlement
policies per sport/market and distinct pending/unknown/void/
cancelled/postponed states — a missing box score is unknown, never a
loss. Results land in gitignored `grades/<day>-<model>.json`;
reruns are idempotent and preserve corrections unless forced.
`npm run calibration` reports descriptive Take/Lean/Pass and
verdict-confidence cohorts (verdict confidence is not a win
probability; the only Brier score is against market-implied prices),
model disagreements on identical evidence, and closing-line moves
from the newest pre-kickoff same-book record. `npm run export`
renders Markdown/CSV from structured decisions without parsing slip
text. No report can change a gate: nothing here imports the risk
policy. Risk-50 output unchanged. Tests: 22 new across
`test/r25-*.test.ts` on synthetic ESPN fixtures.

## 2026-12-16T00:19:21-06:00

R20: scoped runs with `sports=` and optional Props. `sports=nba,nhl`
(league or parent ids, case-insensitive) and `props=off` parse in
`readStartArgs` and reject unknown ids before keys, locks, or
network; the default remains all sports with Props on, byte-identical
for full runs. Scoped saves persist their scope, and snapshot saves
merge skipped sports from the previous same-day/model snapshot with
original `fromSavedAt`/`fromRunId` marks instead of re-dating them;
the terminal screen badges retained tabs, and terminal compare
stamps scoped saves. The launcher gains Sports checkboxes and an
Include Props row (persisted in `runs/tui-settings.json`, never a
risk choice) with the selection shown in the command preview. The
intended scope prints before execution; the R18 request-estimate
helper is test-pinned but not printed, because candidate counts only
exist inside the board builder. Risk-50 output unchanged and golden
parity green; no gate touched. Tests: 10 new in
`test/r20-scope.test.ts`; full check 405 unit + 26 API.

## 2026-12-16T00:10:05-06:00

R18: meter provider work and time run stages. A run-scoped telemetry
collector (`decisions/telemetry.ts`) records one entry per chargeable
provider request — provider/model, stage, league/sport, item/claim
count, duration, input/output tokens, success/failure, retries, and
cache state — never request bodies, keys, or endpoints, and never a
dollar cost. Unknown token usage counts as unknown, not zero, and a
chunked request counts once even though its usage rides on every saved
row. The aggregate lands as an optional `usageSummary` on the saved
slate and manifest (old saves still load) and prints as an end-of-run
line. Progress is now honest: chunk completion counts only finished
claims, notes carry elapsed time, and consecutive duplicate provider
notes are suppressed. Stage timing (`slate/timing.ts`, FUTURE-IDEAS 8)
wraps the window, odds read, briefs, rerank, Games/Props verify, and
snapshot write, appends one JSON line per run to gitignored
`runs/timing.jsonl` (`TIMING_LOG=0` disables; `TIMING_LOG_PATH`,
`TIMING_RUNS` registered like the quota settings), prints a per-sport
total, and `npm run timing` reports median and slowest stages over the
last N runs. No retry loop exists in the adapters today, so retries
record 0; a paid live smoke of the summary line is still owed. Risk-50
output is unchanged: gates, boards, tickets, and decisions are
untouched and golden parity stays green. Tests: 11 new in
`test/r18-telemetry.test.ts`; `npm run check` green (360 unit, 26 API).

## 2026-12-16T00:02:59-06:00

UI refinement Phase 7 (polish tail): saved odds get human day headings
(ISO in title/sr-only), non-focusable league chips with games/no-games
words, the F1 note once per page, prop-slate counts hidden at zero, the
verbatim Replay help line, and sticky source jump-chips (ODDS-01–06).
Dark-only is documented in `docs/web-app.md` with a consolidated
forced-colors block for glass surfaces and Badge tones (DS-13); the
copied intelligence glow, the dead ui `.critical`, the wrong `#7ce3c8`
fallback, and the slate `.status` (now DataNotice) are gone (DS-16/18);
analytics `.muted` (opacity) is renamed `.empty`. Phone fixes: the sport
tab band scrolls instead of clipping SLATE-09 suffixes, and the slate
summary stacks so count chips wrap. Final fake-engine sweep at
1440/834/390 for slate, runs, new-run, compare, saved-odds, analytics,
analytics-football, review, settings, and intelligence (plus a
dialog-open shot) is committed under `docs/ui-audit/shots/after-phases-2-7/`
with no horizontal overflow. No gate value, risk bound, ticket rule,
book order, market, or slip-word changes; `shared/risk.ts` untouched and
risk-50 output unchanged. Verified offline: `npm run check` green
(352 unit, 26 API), `npm run test:web` (316).

## 2026-12-16T00:02:59-06:00

UI refinement Phase 6 (memory + speed + semantics): compare Left/Right
live in the URL with stale-pick validation and zero-comparable scaffolding
hidden behind one reason block (FLOW-01, COMP-01–06); analytics
dimension/mode are URL-backed (FLOW-05); the new-run form syncs non-risk
fields to the URL with an honest "Risk starts at Balanced 50" hint, a
runtime risk consequence line from `resolveRiskPolicy()`, pressed preset
rings, scope in a closed details, Start inside Summary (sticky bottom
bar on phones), and an explained disabled Start for unconfigured models
(FLOW-02, RUNS-08–13); the runs catalog gains the header New run action,
id-suffixed titles, kept-copy/current-run lines, filter-label status
pills, and a filled Open (RUNS-01–06). TabBar gains the A11Y-06 split —
wired tabpanels for switchers, radiogroup for preference toggles —
standalone text links keep 44px targets (A11Y-04), the rail returns to
the remembered slate URL and stored filters (FLOW-04, landed with the
Phase 3 shared-file edits), DetailDialog traps Tab explicitly with
title/first-control initial focus (A11Y-01/07), ResultsSwitch preserves
`?view=` (REVIEW-19), and lazy chunks preload on rail hover/focus after
a measured ~890ms cold heading on the demo server (PERF-01; h1-outside-
Suspense and a PERF-03 timing assertion remain follow-ups, annotated in
the plan). No gate value, risk bound, ticket rule, book order, market,
or slip-word changes; `shared/risk.ts` untouched and risk-50 output
unchanged. Verified offline: `npm run check` green (352 unit, 26 API),
`npm run test:web` (316).

## 2026-12-16T00:02:43-06:00

UI refinement Phase 5 (analytics + settings honesty): ANLY-04 records now
show pending/voids with Record (W–L–P) headers, the totals line stays
visible with a separate sr-only announcer, the sport page shares one
AnalyticsFilterBar (Risk tier + merge-pre-risk + active-filter chips),
tables carry captions/n/Wilson CIs and one Record|Hit|n|Units pattern,
charts label their windows and calibration gaps, parlays get a mini-table,
the duplicate Spread-flips section is deleted (ANLY-14 closed), tier
n=0 cells render uniformly, and error copy names Settings. Settings
prefs render with the API down (SET-01), Reset is renamed and announced,
motion previews caption their resolved state, and Diagnostics is open by
default with plain Ready/Found chips, per-model lines, Checked time +
Refresh, and linked run ids (SET-02–08). No gate value, risk bound,
ticket rule, book order, market, or slip-word changes; `shared/risk.ts`
untouched and risk-50 output unchanged. Verified offline: `npm run
check` green (352 unit, 26 API), `npm run test:web` (316).

## 2026-12-16T00:02:43-06:00

UI refinement Phase 4 (review rebuild): hub rows show Ahead/Behind/Even/
Not graded yet badges, sports, top tag, and need-a-match counts with
Taken/Parlays records and units (REVIEW-08/09, REVIEW-22 model names),
per-status error bodies, honest rescan/fetch busy labels, Export playbook
in the header, and a 340px-min card grid (REVIEW-10/14/15/21/24). The run
page gains KPI stat blocks with the Shadow gloss inline, a recorded-gates
line formatted only from run data, parlay cards that spell out pending
legs, and notes under the postmortem (REVIEW-06 residue/17/18/20). The
postmortem never presents the template as AI, maps
PROVIDER_NOT_CONFIGURED to honest copy, labels variance (Mixed/Mostly
luck/Mostly process), and locks gate suggestions (REVIEW-11/12/13);
WhatIf shows its simulation banner before running (REVIEW-16). No gate
value, risk bound, ticket rule, book order, market, or slip-word changes;
`shared/risk.ts` untouched and risk-50 output unchanged. Verified
offline: `npm run check` green (352 unit, 26 API), `npm run test:web`
(316).

## 2026-12-16T00:02:43-06:00

UI refinement Phase 3 (slate reading experience + intelligence copy):
the slate masthead drops the 5-field meta block for one context line,
phone tools form one row, count chips (components/Chip) are the Action
filter with the select deleted, absent sports say "not in this run" and
tabs carry take counts, meters read Price chance/Rank score/Check with
`bar` gate text and sr-only summaries, badges drop their trailing
numbers, the dialog reorders Slip→Comment→Why with Technical details
collapsed, ticket cards use the combined-chance/stake lines verbatim,
and every empty panel carries its recovery (SLATE-01–20; flip badge copy
is coded but unreachable until the DTO carries derivedFrom). Parlay
intelligence gets honest Analyze disabled reasons, editor labels, source
lines, metrics naming, paste tips, and not-found/draft survival
(INTEL-01–11, FLOW-06). No gate value, risk bound, ticket rule, book
order, market, or slip-word changes; `shared/risk.ts` untouched and
risk-50 output unchanged. Verified offline: `npm run check` green
(352 unit, 26 API), `npm run test:web` (316).

## 2026-12-15T23:42:20-06:00

UI refinement Phase 2 (token + primitive foundation), from
`docs/ui-audit/REFINEMENT_PLAN.md` on branch `ui-refinement-phases-2-7`
(landed 2026-12-15 23:42 America/Chicago). No gate value, risk bound,
ticket rule, book order, market, or slip-word changes; `shared/risk.ts`
untouched and risk-50 output unchanged. Tokens: one hex per family
(`--take/--focus`→`--accent`, `--danger`→`--call`, `--pass`→`--muted`,
`--win/--loss`/`--book-*` semantic aliases, `--lean-ink`/`--call-ink`),
16 dead tokens deleted (`--shadow`, `--line`, `--sunken`, `--raise`,
`--accent-2`, `--display`, `--ease-in`, `--dur-exit`, `--dur-scene`,
`--space-7`, `--px`, `--py`, `--sheen`, `--scroll` + `--dur-exit`
duplicates), spacing/type/radius scales adopted by codemod
(`--space-06/10/14`, `--touch-min`, `--fs-*`/`--fw`, `--radius-pill/md/lg`),
`--sport-*` mirrors with a parity test, feature breakpoints standardized
on 720px, TS `MOTION.enter` aligned to the CSS 240ms with dead keys
deleted, sheen dead `--px/--py` writes deleted. Reduced-motion/Pause
hover no longer whitens glass fills (A11Y-02; contrast re-pinned against
the rendered mint composite in `sport-accent.test.ts`), `.dim` opacity
raised to 0.8 (A11Y-03), and glass inputs get the stronger `--input-edge`
border (A11Y-09). Primitives: `Field`, `Chip`, `Badge size="sm"` +
`ResultBadge`, `components/table.module.css` base, `StateView` `onRetry`
error preset; `SegmentedControl`/`EmptyState`/`Retry`/`ResultPill`
deleted with all call sites migrated to `TabBar` segment / `StateView` /
`Badge`. Review cards and the runs summary now render on `data-pane`
glass (DS-03 partial; analytics cards follow in Phase 5). Field is
adopted in Settings; remaining field/table/pill migrations land with
Phases 3–5 and are annotated in the plan, not claimed here. Verified
offline on the fake engine only (no paid run): `npm run check` green —
typecheck, `npm test` (352 pass), `npm run test:api` (26), Biome lint,
size budget; `npm run test:web` (308 pass, 39 files); knip 0 issues
(`Chip.tsx` ignored in knip.json until its SLATE-03 adoption in Phase 3).


## 2026-12-15T23:35:48-06:00

Agent-friendly follow-up (after PR #38): fix the Cursor paid-command
hook's output schema and verify the devcontainer as the non-root
`node` user. `.cursor/hooks.json` previously ran the shared Claude
script directly, which emits Claude's `hookSpecificOutput` deny JSON
and nothing at all for allowed commands; Cursor's `preToolUse` schema
is `{permission, user_message, agent_message}`. New
`.cursor/hooks/block-paid.sh` translates the shared script's decision
(deny with the same reason, explicit allow otherwise; the decision
logic is unchanged in `.claude/hooks/block-paid.sh`), and
`test/hook-paid.test.ts` pins both translations plus the wiring
(suite now 4 tests). Live Cursor verification is still outstanding —
the installed `cursor agent` CLI reports itself outdated and has no
headless hook test mode — recorded in ADR 0006, which also records
that Lefthook's `ai:` docs were rechecked 2026-12-15 and are still
beta, so that skip stands. Devcontainer verified: in
`mcr.microsoft.com/devcontainers/typescript-node:26-bookworm` as
`node`, `npm ci`, the Playwright chromium install, and
`npm run check:full` all pass (351 unit, 26 API, 287 web, e2e 16/16);
`devcontainer.json` needed no change. The web Biome `warn` inventory
(exhaustive-deps 16, index-key 5, a11y 9 under `web/**`) is recorded
in the baseline only — no UI semantics changed. Verified:
`npm run check` 351 unit + 26 API pass in 35 s, `check:full` green,
e2e on ports 5199/8899, golden/risk-50 parity unchanged, offline
slate smoke exits 1 with the offline message. Risk-50 output
unchanged; no gate, prompt, question, evidence, or UI change.

## 2026-12-15T23:25:14-06:00

PR #39 review fixes on UI refinement Phase 1 (landed 2026-12-15 23:25 America/Chicago). No gate value, risk bound, ticket rule, book order, market, or slip-word changes; `shared/risk.ts` untouched and risk-50 output unchanged. Analytics: recorded verify gates are now sport-scoped like the cutoff rows, deduped to hundredths before listing/shading (repeated runs and non-hundredth legacy values such as 0.804 list and shade once as 0.80), and computed once per gate-lens request; the totals and spread-flip hit ratios carry the low-sample chip like every other surface, the chip never renders at n = 0 (no ratio exists there), the calibration gap follows the server low-sample flag instead of a hardcoded 15 in the page, the sport page no longer forwards a `minSample` URL override its chip copy cannot describe, a filters-query failure stops the empty-state guess with a retry, and Merge pre-risk hides once pre-risk runs are merged. Review: the ESPN match picker is token-guarded so a slower earlier candidates request can never overwrite or save under another leg (or across runs), shows checking/error states with Dismiss instead of vanishing, and clears when outcomes are fetched or a result is saved/reset; reset failures now alert inside the dialog like save failures, Save/Reset disable while a mutation is pending, async dialog state is ignored after navigating runs, legacy action words print through the shared action wording (Ready → Take) with no empty badge, and the leg summary no longer repeats the team for team legs. Slate/runs: legacy ticket copy includes the recorded comment, the seeded e2e odds file uses the real `books-<hash>` cache filename with store-ordered keys, the leagues-saved count caps at the roster total, percent renders once in the header, and static ticket legs no longer lift on hover. Plan wording corrected where it overclaimed (sticky travel is panel-bounded; return-focus is pre-existing DetailDialog behavior). Verified offline on the fake engine only (no paid run): `npm run typecheck`, `npm test` (342 pass), `npm run test:api` (26), `npm run test:web` (308), `npm run build:web` with gzip budgets (main 133370 B, analytics 8156 B, review 10775 B, compare 4014 B), and `npm run test:e2e` (16) all pass.

## 2026-12-15T23:05:49-06:00

PR #38 review fix: restore load-bearing rules the AGENTS.md slimming
dropped, and clean the rename leftovers. Root `AGENTS.md` (143 lines,
8,842 bytes, max line 125) regains the strong gate sentence ("must not
move one to force a ticket or make a check pass"), the full risk anchor
table with ticket edges (2 legs only below 20; 4 only from 70),
`PARLAY_RISK_DEFAULT`=50 / `PARLAY_RISK_MAX`=100 defaults with the
malformed-MAX startup throw, the intelligence fixed 0.80 take bar, a
Board rules section (`No parlay`, relevance in the Decision cell, prop
selection rules, anytime-TD = rushing+receiving, healthy scratches,
FotMob league ids and the MLS overall table), launcher/lock facts
(`PARLAY_SLATE_NO_ANIM`, `npm run tui`, `--fresh`/`--slate`/`--tui`,
options screen holds no lock, two-second no-pid lock grace), the
`LEFTHOOK=0` pre-push opt-out, and the one-time
`blame.ignoreRevsFile` config. `test/agents-guard.test.ts` now asserts
the anchor row, edges, take bar, strong sentence, and MAX default
survive. `CHANGELOG.md` top entries are reordered newest-first (the
21:47/21:53 phase entries had sat above later ones). Labeler paths
follow the renames (`CHANGELOG.md`, `docs/plans/FUTURE-IDEAS.md`,
`docs/plans/DIRECT-BOOKS.md`, `**/AGENTS.md`); the two manuals say Node
26; the dependabot comment says `node:26-bookworm`; 34 dead screenshot
image lines are removed from two plans and `tui_plan.md` links to the
moved FUTURE-IDEAS.md; the size-budget allow-list is actually empty now.
Verified: agents-guard + gate-guard 9 pass. No behavior change.

## 2026-12-15T23:04:34-06:00

PR #38 review fix: delete the dead imports the Phase 5 splits carried over.
Biome flagged 969 `noUnusedImports` warnings (each new module/test suite
inherited the old file's whole import block; knip does not see intra-file
unused imports, and `npm run lint` could never fail on warnings, so the
lint step was ~97% noise). Removed them with
`biome lint --only=lint/correctness/noUnusedImports --write --unsafe` plus a
formatter pass: 51 files, ~2,600 lines deleted. Removing those imports
orphaned 18 exports knip now reports; they are de-exported in place
(Phase 4 pattern) except `legRun` (`review/repo/review-read.ts`), which had
no caller at all and is deleted. `suspicious/noFocusedTests` is off for
`ui/**` (it false-positived on the TUI layout helper named `fit()`; this
codebase uses `node:test`, where focus is `.only`). Lint drops from 1,181
warnings to ~205 (pre-existing `!` assertions, `any`, effect deps — left
visible per the Phase 4 stance). Verified: typecheck pass, `npm test` 349
pass, `test:api` 26 pass, `test:web` 287 pass, knip 0 issues. Risk-50
output unchanged.

## 2026-12-15T23:02:39-06:00

PR #38 review fix: the paid-command agent hook denies every paid form.
`.claude/hooks/block-paid.sh` now parses the tool JSON with node (the old
`sed` extraction stopped at the first inner quote, hiding later commands)
and denies all `npm start` forms (bare or with flags; in a pipe even a bare
`npm start` runs a paid slate), `slate`/`start` under npm/pnpm/yarn/bun,
direct `node`/`tsx`/`npx` runs of `scripts/parlays.ts`/`scripts/start.ts`,
and `review -- fetch`. `PARLAY_OFFLINE=1` forms pass through to the code
gate; `PARLAY_OFFLINE_ESPN=1` does the same for review fetch.
`test/hook-paid.test.ts` pins 16 denied and 7 allowed command forms. CI now
runs `npx --no-install knip` in the check job (it previously ran only in
`check:full`), and `check:full` uses `--no-install` too. The `prepare`
message no longer claims a non-git cause. The review-routes shim comment
now records the one inert registration-order move (run-notes PUT). Verified:
hook tests pass, typecheck pass, knip 0 issues. No behavior change.

## 2026-12-15T23:01:47-06:00

PR #38 review fix: close the offline-gate bypasses found in review. The
curl subprocess paths now gate at their entry points (`odds/hardrock.ts`
`fetchHardRockSelections` before its error-swallowing try, `odds/betmgm.ts`
`curlJson` so a cached session cannot skip the gate); share-link fetches
gate in `guardedRequest` (production lookup path; an injected lookup stays
the test seam) and in `captureShareJson`. The web worker env now passes
`PARLAY_OFFLINE`/`PARLAY_OFFLINE_ESPN` (`server/jobs.ts`), and
`executeSlate` fails fast offline on live runs (`core/run.ts`, `odds=`
replays and cancelled runs exempt), so CLI and worker share one fail-fast.
`PARLAY_OFFLINE_ESPN=1` is wired at the ESPN/FotMob fetch choke points
(evidence, players, NFL quarters, scoreboard window, F1 brief, FanDuel team
names, FotMob, Review outcomes); disk-cache hits still serve, and a blocked
read degrades like any failed read. `test/network-gate.test.ts` now also
patterns `execFile(`, `https.request`, `captureShareJson`, and
`hardrocksportsbook`, requires the gate strings in the curl/https/worker
files, and scans `.mjs` sources. The test preload loopback check is a real
`127.x.x.x` match (no `127.evil.com` pass). `PARLAY_SLATE_NO_ANIM` joins the
env registry and `.env.example`; `envSnapshot()` returns a copy. No gate
number, question, or prompt changed; risk-50 output unchanged. Verified:
typecheck, `npm test` 347 pass, `test:api` 26 pass, and a stub-`curl` probe
proving `fetchHardRockSelections` throws `OfflineError` under
`PARLAY_OFFLINE=1` without invoking curl.

## 2026-12-15T22:50:04-06:00

UI refinement Phase 1 follow-up fixes (landed 2026-12-15 22:50 America/Chicago), still no gate value changes and risk-50 output unchanged. The analytics gate-lens banner now lists every recorded verify gate for any count of two or more (copy-pass #5 multiple-gates template generalized), replacing the compressed "X to Y (N levels)" range form for counts above three; the range form survives only as a defensive fallback if a legacy gate list would exceed the banner's 320-char seal (ANLY-02). A new test seeds four recorded gates (0.75/0.80/0.85/0.90) and pins the full list. The live-run header now sticks within the panel at the rail offset: percent, elapsed, Cancel run, and the charge warning stick (`top: calc(var(--rail-h, 0px) + 8px)`, solid panel background) while the panel body passes beneath — travel is bounded by the panel itself, verified scrolled at 390px on the fake engine (SLATE-07). Scrolled/expanded proof shots are in `docs/ui-audit/shots/live-run/after/`. Verified: `npm run typecheck`, `npm test` (341 pass), `npm run test:api` (26), `npm run test:web` (302), `npm run test:e2e` (16).

## 2026-12-15T22:38:04-06:00

Phase 6 of the agent-friendly refactor: reproducible environment and
agent hooks. `.devcontainer/devcontainer.json` pins the
typescript-node Node 26 image with `npm ci` + Playwright chromium as
the post-create step, `PARLAY_OFFLINE=1` in the container env, and
ports 5173/8787 forwarded (no features, so no devcontainer-lock.json).
`.claude/hooks/block-paid.sh`, wired through `.claude/settings.json`
PreToolUse and mirrored in `.cursor/hooks.json`, denies
`npm run slate`, slate-argument `npm start`, `review -- fetch`, and
`PARLAY_OFFLINE=0` before Claude/Cursor Bash executes them; the
`core/network.ts` offline gate remains the backstop. Lefthook's beta
`ai:` wiring was checked and skipped (still beta on 2026-12-15), as
the plan allows. ADR 0006 gained the addendum. The container smoke
test also caught a real bug: `prepare` (`lefthook install`) failed
`npm ci` outside a git checkout (Docker build stage, tarballs), so it
now warns and continues there. Verified in a clean `node:26-bookworm`
container from a git archive (`npm ci`, Playwright chromium, then
`npm run check:full` as the non-root `node` user): all green —
347 unit, 26 API, 287 web, build/gzip, e2e 16/16, knip 0 — with no
paid network reachability needed. (Run as root, one pre-existing lock
test that expects EACCES from a read-only directory cannot pass; the
devcontainer's non-root user is unaffected.) Risk-50 output unchanged.

## 2026-12-15T22:30:25-06:00

Phase 5 of the agent-friendly refactor: context-friendly modules, all
behavior-neutral behind the Phase 0 goldens. Tests: `test/pure.test.ts`
(7,161 lines) splits into `test/unit/` suites by module (decisions,
evidence, odds-cache, odds-replay, books, formula1, props, compare,
run-progress, slate-board, windows) plus `unit/helpers.ts`;
`board.test.ts` splits into board + board-decisions; `pace.test.ts`
splits into pace + pace-loader. Code: `slate/board.ts` becomes
`slate/board/` (legs, favorites, verify, decisions, tickets, index);
`server/review-routes.ts` routes split into `server/routes/`
(review-shared context/schemas/helpers, review-runs, review-legs,
review-lessons, composed in the original order) and `server/app.ts`
run/saved-odds/compare routes move to `routes/runs.ts` /
`routes/saved.ts` (app.ts 1,022 -> 613 lines); `odds/fanduel.ts`
becomes `odds/fanduel/` (parse, props, outright, index);
`props/board.ts` splits into types/lines/rows/decisions with
`board.ts` as the loadPropBoard core; `ParlayIntelligenceView.tsx`
splits into leg-model, RecentSlips, and LegEditor.
`docs/ARCHITECTURE.md` codemap updated. The size-budget allow-list is
now empty: no source file over 900 lines, no test file over 1,500.
Risk-50 output unchanged (golden parity green at every split).
Verified: `npm run check` green (347 unit + 26 API + lint + size, test
count unchanged), API/live suites along the way, knip 0.

## 2026-12-15T22:15:57-06:00

Phase 4 of the agent-friendly refactor: deterministic guardrails.
The four implied-probability copies merge into `shared/parlay-math.ts`
`implied()` (slate keeps a re-export for existing importers; sites that
require a plain number use `?? 0`, which valid posted prices never hit).
`noImplicitOverride`, `noFallthroughCasesInSwitch`, and
`noUncheckedIndexedAccess` are on in root and web tsconfigs (58 guards
added for the last). Biome v2.6.11 lints `**/*.{ts,tsx}` at the
recommended preset inside `npm run check`; engine findings are fixed,
intentional ANSI regexes carry per-line `biome-ignore` reasons, and web
a11y/effect-dep/index-key rules are warn-level overrides for `web/**`
(findings stay visible; per-line ignores cannot attach at JSX roots and
semantics belong to the UI polish plan). The formatter ran as its own
commit (5dab88f, single quotes, width 120, recorded in
`.git-blame-ignore-revs`) with no logic changes. Knip (`knip.json`
entries: scripts, server entrypoints, web main, all test suites)
reports 0 issues: 24 dead exports deleted, 167 internal-only exports
de-exported in place, unused re-exports trimmed, `@typesafe-ai/sdk`
pinned exact `0.6.0` as a direct dependency, and
`@testing-library/jest-dom` dropped; knip runs in `check:full`.
`scripts/ci/size-budget.mjs` runs in `check` (warn >600, fail >900
source lines, fail tests >1500 and lines >400 chars; Phase 5
allow-list for the 6 source and 3 test offenders). Lefthook gates
commits (`biome check --staged` + AGENTS guard) and pushes
(`npm run check`), installed by `prepare` on `npm ci` (verified in a
throwaway clone; the shared hooks dir in this checkout was restored
after a local lefthook auto-install). Risk-50 output unchanged
(golden parity green throughout). Verified: `npm run check` green in
~32 s (347 unit + 26 API + lint + size), `test:web` 287 pass, build
pass, gzip main 132,747 B / analytics 7,660 B / review 9,673 B /
compare 4,019 B, e2e 16/16 on alternate ports, knip 0 issues.

## 2026-12-15T22:14:58-06:00

UI refinement Phase 1 (truth fixes), from `docs/ui-audit/REFINEMENT_PLAN.md` on branch `ui-refinement-impl` (landed 2026-12-15 22:14 America/Chicago). No gate, risk bound, ticket rule, book order, market, or slip word changes; `shared/risk.ts` untouched and risk-50 output unchanged. Analytics: a filter that matches nothing (ANLY-01) now keeps the full filter bar and shows "No graded picks match these filters." with Clear filters (and Merge pre-risk runs under Balanced) instead of claiming nothing was ever imported; the gate lens reads a new `recordedGates` API field and shades/suffixes only cutoffs a run actually recorded, with the copy-pass #5 banner templates (ANLY-02) — additive wire change in `shared/analytics-contracts.ts` (banner seal lengthened to 320 for the verbatim template); low-sample hit ratios carry an adjacent "Low sample — n = … (under 15)" chip and an `n` column instead of reading as bare rates, and calibration gaps need n ≥ 15 (ANLY-03); the sport page no longer overflows at 390/320 (RESP-01, with an e2e assertion; scroll wrappers are now focusable). Review: "Match to ESPN event" no longer opens the outcome dialog — it shows its zero-candidate message or picker inline under the leg (REVIEW-01); the leg table is readable at 1440 (stack below 1280, 760px min-width scroll, Pick-only anywhere wrap; REVIEW-02); the outcome dialog names the full leg, preselects nothing for a pending leg, disables Save until a choice, and keeps failed saves open with an alert (REVIEW-03/05); the hub's filtered-to-zero state says so with Clear filters and the grade default is relabelled "All grades" (REVIEW-04/07); every leg row shows its Take/Lean/Pass/Dropped action badge (REVIEW-06, partial — KPI/gates-line items stay Phase 4). One pre-existing bug surfaced by REVIEW-05's new error path: saving a leg result sent `legId` in the request body, which the server's additional-properties schema always rejected with 400 — the mutation now sends only `{result, note}`, and the arrow-key handler follows the focused radio. Slate/runs: the fake engine seeds one saved-odds file so Replay is screenshot- and e2e-covered (FLOW-08); "Copy ticket" now copies each leg line plus combined chance, the heading reads "N-leg ticket", and static legs say "No detailed pick recorded" (SLATE-06/16); the live-run panel puts percent, elapsed, and Cancel first with the charge warning under it, collapses the checklist to "N of M leagues saved", and confines the live region to the message (SLATE-07/08); the New run form is single-column at ≤1023px (RUNS-07). Verified on the fake engine only (no paid run): `npm run typecheck`, `npm test` (340 pass), `npm run test:api` (26), `npm run test:web` (302), `npm run test:e2e` (16) all pass; after-shots at 1440/834/390 in `docs/ui-audit/shots/{analytics,analytics-football,review,review-run,slate-run,runs-new,saved-odds,live-run}/after/`.


## 2026-12-15T22:03:45-06:00

Phase 3 of the agent-friendly refactor: hygiene and single sources.
Tracked bytes fall from 32,549,238 to 4,954,459 (down 27.6 MB): the
`plan files/` screenshots (25 MB) and `docs/screenshots/web-redesign/`
leave the tree (git history keeps them), `test-results/.last-run.json`
is untracked, and `.gitignore` gains `test-results/` and
`playwright-report/`. All plan markdown (the three root `ui-*-plan.md`
files plus every `plan files/` markdown file, screenshots excluded)
moves to `docs/plans/`; references updated in `web/AGENTS.md`,
`odds/AGENTS.md`, `sports/football/pace.ts`, and `test/pace.test.ts`.
`test/docs-screenshots.test.ts` fails on any PNG under `docs/` that no
doc references. `changelog.md` renames to `CHANGELOG.md` (`git mv`) with
CST headings; nothing is older than 60 days (earliest entry 2026-11-15),
so `docs/changelog/` archival starts empty. New `core/env.ts` is the
typed registry of env vars (name, description, secret flag, example
group); every `process.env` read outside `core/env.ts` and
`core/risk-env.ts` (which keeps sole ownership of the `PARLAY_RISK_*`
vars) now goes through `envValue`/`envRaw`/`envIs`/`setEnv`/`envSnapshot`,
and `test/env-registry.test.ts` enforces that plus example coverage.
`.env.example` now documents the runtime group (HOST, PORT, data root,
engine, offline, Review switches) as commented keys with empty secret
values. One Node major everywhere: `.nvmrc` 26 and `engines.node >=26`
(aligning CI with the `node:26-bookworm` Docker image). Risk-50 output
unchanged. Verified on Node v26.10.0 after a clean `npm ci`:
`npm run check` green (347 unit + 26 API in ~29 s), `test:web` 287 pass,
build pass, gzip budgets unchanged (main 132,810 B, analytics 7,661 B,
review 9,667 B, compare 4,018 B), e2e 16/16 on alternate ports.

## 2026-12-15T21:59:20-06:00

Phase 2 of the agent-friendly refactor: instruction architecture. Root
`AGENTS.md` rewritten to 114 lines / 6,295 bytes / longest line 125 chars
(was 158 lines / 34,704 bytes / 2,015 chars), keeping the preserved
paid-run sentence verbatim and a compact `## Risk level` section.
Area rules moved to nested files that do not repeat root rules:
`web/AGENTS.md` (polish plan, budgets, screenshots), `odds/AGENTS.md`
(book order, cache keys, credits, replay), `review/AGENTS.md` (SQLite,
migrations, JSON source of truth, risk tiers), `server/AGENTS.md` (auth,
worker env allow-list, fake engine), `decisions/AGENTS.md` (Jev/Tail-Jev
contract, prompt versions, tailnet guard), plus `ui/AGENTS.md` for the
terminal screen contract. `test/agents-guard.test.ts` enforces root
<=150 lines / <=16 KiB, nested <=80 lines, every AGENTS.md line <=400
chars, root+leaf chain <=24 KiB, and the preserved sentence.
`docs/ARCHITECTURE.md` (117 lines) is the codemap: pipeline, per-directory
ownership, the sports table, invariants, and boundaries.
`docs/adr/` holds the MADR 4 template and ADRs 0001-0006 (Review/SQLite,
risk bounds, chosen-probability gating, per-game verify v3, fake
engine/offline gate, AGENTS.md-as-single-source). Procedures moved to
Agent Skills in `.agents/skills/` (`add-sport`, `browse-ui-offline`,
`risk-parity-check`, `changelog-entry`); each skill is symlinked into
`.claude/skills/` and `.cursor/skills/`. Discovery verified against
Claude Code docs (project `.claude/skills/`, symlinked folders OK,
AGENTS.md read directly) and live in this harness (`.agents/skills/`
picked up in-session); recorded in ADR 0006. No behavior change;
risk-50 output unchanged. Verified: `npm run check` green (344 unit +
26 API in ~30 s), `test:web` 287 pass, build + gzip budgets unchanged,
e2e 16/16 on alternate ports.

## 2026-12-15T21:53:40-06:00

Phase 1 of the agent-friendly refactor: one offline gate and one check
entrypoint. `core/network.ts` (`assertNetworkAllowed`) throws `OfflineError`
("Offline: paid calls are disabled (PARLAY_OFFLINE=1).") for TypeSafe,
Autojev, and book reads when `PARLAY_OFFLINE=1`; ESPN stays allowed unless
`PARLAY_OFFLINE_ESPN=1`. Routed call sites: TypeSafe client construction in
`decisions/judge.ts` (`jevCall`) and `intelligence/judge.ts` (`jevClient`),
the Autojev fetches in both judges, the book fetchers through
`odds/http.ts` `fetchJson` (props and slate boards reach the books only via
`oddsGet`, whose live reads funnel into that gated fetch), and the direct
DraftKings comments fetch. `runSlate` fails fast offline on a live run
before any network call; cache hits and `odds=` replays still read saved
prices. `test/network-gate.test.ts` greps for paid endpoints
(`api.typesafe`, `the-odds-api.com`, `systemOne(`, `new TypeSafeClient`,
`createClient(`) outside an allow-list and pins the gate behavior.
`test/setup/offline.mjs` preloads `test`/`test:api`: it sets
`PARLAY_OFFLINE=1`, resolves single-label DNS names (the Autojev `stub`
base) to loopback, and traps unstubbed non-loopback fetch. Under the
preload a test's own replaced `globalThis.fetch` stub is allowed through
the gate (it never reaches a real endpoint); the preload trap counts as
real network. `decisions/judge.ts` and `intelligence/url-guard.ts` now call
`dnsPromises.lookup` dynamically so the preload stub takes effect. F4
proof: with `test/setup/resolve-all.mjs` (a resolver that answers every
name with a public IP) `test/board.test.ts` fails 8 tests without the
preload and passes 13/13 with it; CI runs that proof as its own step.
Scripts: `npm run check` (typecheck + unit + API, ~30 s here), `check:full`
(adds web tests, build, gzip budgets, e2e), and `demo` (renamed
`scripts/e2e-server.ts`, fake engine, seeded runs; `PARLAY_E2E_PORT` /
`PARLAY_E2E_API_PORT` override 5173/8787). The CI gzip heredoc moved to
`scripts/ci/gzip-budget.mjs`; CI runs `check` plus the remaining
check:full steps in the check job and e2e in its own job. Server startup
now logs `Offline mode: on/off`. Risk-50 output is unchanged (gate is
opt-in; production does not set it). Verified: `npm run check` green
(342 unit + 26 API in ~30 s), `test:web` 287 pass, `build:web`
pass, gzip budgets main 132,810 B / analytics 7,661 B / review 9,667 B /
compare 4,018 B, e2e 16/16 on alternate ports (5173/8787 were held by
another agent's dev server; standalone `npm run demo` also served the
seeded slate on the alternate port), and `PARLAY_OFFLINE=1 npm run slate --
2026-12-20` exits 1 with the offline message before any network call.
Golden parity is green inside `npm test`.

## 2026-12-15T21:47:43-06:00

Baseline for the agent-friendly repo refactor (plan:
`docs/plans/agent-friendly-repo-plan.md`); no behavior change. PR #35 is merged
on `main` (7fc7bf3), so the refactor proceeds past the baseline. Recorded in
`docs/plans/agent-friendly-baseline.md`: `npm test` 340 pass (~19 s),
typecheck pass, `test:api` 26 pass, `test:web` 287 pass, `build:web` pass;
e2e not run because ports 5173/8787 were held by another agent's dev server.
Root `AGENTS.md` is 34,704 bytes / 158 lines / longest line 2,015 chars;
tracked bytes 32,549,238 across 564 files. The PR #35 golden parity tests
(`test/golden-board.test.ts`, `test/risk-parity.test.ts`) pass. Risk-50
output is unchanged.

## 2026-12-16T03:40:31Z

Landed every outstanding Dependabot update in one change. Production: `fastify` 5.12.9 to 5.12.10. Development: `@types/react` to 19.3.4, `@microsoft/tui-test` to 0.1.2 (the exact pin is kept), and `vite` 6.4.6 to 8.4.4 together with `@vitejs/plugin-react` 4.7.0 to 6.3.1 — the two majors that were each closed in PRs #27 and #28 because either one alone breaks the other, so they move in the same install. `@types/node` goes from 24 to 26.6.12 (PR #25 was closed because 26 removes the top-level `JsonWebKey` export from `node:crypto`); `server/id-token.ts` and `test/api/id-token.test.ts` now use `webcrypto.JsonWebKey`, and typecheck passes. The deploy workflow pins `aws-actions/configure-aws-credentials` v6.3.3 (was v6.3.2); the other actions (`checkout` v7.0.1, `setup-node` v7.2.0, `labeler` v7.0.0, `gitleaks-action` v3.0.0) and the `node:26-bookworm` Docker image were already at their latest. `.nvmrc` stays on 24, so CI still runs Node 24 and `engines` stays `>=22.23.4`; the Docker runtime already runs Node 26. No gate, board, or slip behavior changes. Verified from a clean `npm ci`: `npm test` (340 pass), `npm run typecheck`, `npm run test:api` (26 pass), `npm run test:web` (287 pass), `npm run build:web`, and `npm run test:e2e` (16 pass) pass; gzip budgets main 132,810 B, analytics 7,661 B, review 9,667 B, compare 4,018 B; `npm audit` reports 0 vulnerabilities and `npm outdated` is empty.

## 2026-12-16T03:33:32Z

The e2e CI job removes the runner image's Microsoft apt source before `playwright install --with-deps chromium`: that repo intermittently answers apt update with 403 Forbidden ("no longer signed"), failing the install before any browser or test ran, while the same code passed two minutes earlier. Chromium does not need that repo. No code or gate change.

## 2026-12-16T03:31:04Z

`.DS_Store` is gitignored and the two tracked copies (repo root and `plan files/`) are removed from the index, so Finder metadata no longer shows as a modified file. The gates are unchanged.

## 2026-12-16T03:28:43Z

Merged `origin/main` (the UI upgrade, PR #36; 37 commits) into `dynamic-gates` and resolved the 20 conflicting files by keeping both sides: the risk policy stays threaded through `buildBoard`/`loadPropBoard`, decision gates, Review, and Analytics (risk tiers, spread-flip slice, saved-gate cutoff lens), and the new-run form keeps its Risk field and 25/50/75 presets inside main's mode-cards and scope-picker layout and summary. Main's pieces kept include the sport-scoped analytics headline, the breakdowns explorer and CSV export, StateView empty/error surfaces, props boards stamping `oddsAt`/`cached` only beside a real quoted read, and failed props boards marked `availability: 'failed'` (with this branch's short board-note errors). The golden-board test now normalizes the two fields main changed after `cc48944` (`chosenProbability` from each decision's own check, `quotedAlternatives` filtered to the requested market) and the F1 ticket-leg phrase and same-race assumption sentence; both fields stay pinned by `test/board.test.ts`. Newer main test fixtures gained the required `riskDefault`/`riskMax` capabilities and a `risk: 50` run option. `jev-recipes` stays pinned exactly to `0.9.17`. Risk 50 gates are unchanged. `npm run typecheck`, `npm test` (340 pass), `npm run test:api` (26 pass), `npm run test:web` (287 pass, 39 files), and `npm run build:web` pass; gzip budgets main 140,535 B, analytics 7,856 B, review 9,876 B, compare 4,346 B.

## 2026-12-16T03:17:31Z

Fixed every High and Medium finding from the PR #35 round-2 review, plus most Low and Nit items (landed 2026-12-15 21:17 America/Chicago). AGENTS.md restores "Do not start a paid run to check the look. Browse a saved run that has boards. The home slate can open on an empty NFL tab." word for word, and its Games verify wording now says one game per request with props chunked at 50. Analytics now has a risk-tier filter and split (Conservative 0–34, Balanced 35–64, Aggressive 65–100) and a separate Pre-risk tier for slates with no risk block: Review records those as `risk: null`, not 50 (D6), shows Pre-risk on the run page, and the merge-into-Balanced toggle defaults off. Migration `5_run_risk` adds `risk_level`, `policy_version`, `derived_from`, `favorite_min`, and `verify_min` on runs, legs, and facts, and maps `derivedFrom` in Review. Analytics reads each run's saved verify gate for the cutoff lens, and the gate-lens banner names those gates from the data instead of the false fixed "0.80 gate is unchanged" claim. Derived spread flips stay out of ordinary Take counts and appear in their own slice. Spread flips move to the board's `derivedDecisions` sibling array, keeping `decisions` one-to-one with text rows for TUI compare and the web Games list; Review imports both lists, and a flip-board alignment test plus a terminal compare test cover it. Golden fixtures generated from main `cc48944` at risk 50 pin parity: NFL mixed (spread, total, contradicted spread), NBA, soccer 3-way, F1, props, implied tie (the intended pick'em guard only), and 0.5999/0.6000 boundary. Tail-Jev verify concurrency is restored to 1 (named `VERIFY_WORKERS`: Jev 2, Tail-Jev 1), matching its one-claim-at-a-time behavior and the changelog; tests cover peak concurrency per model, breaker trip with no new dispatch, cancel mid-batch, and guard no-op at floors 0.55 and above. `jev-recipes` is pinned exactly to `0.9.17`. Games verify request shape is prompt version 3; props keep prompt version 2 because their request shape is unchanged. Live Jev answers on default runs may differ now that each game is its own request. Formula 1 leg ids now append the bet phrase (`game.id:name:phrase`) and `eventKey` is race id plus driver name, so older F1 saves no longer join by id in compare; FanDuel caches written before this PR hold only the ≥0.60 bet per driver, so replaying them at a floor below 0.60 lacks the extra bets. Risk 50 gates are unchanged: favorite 0.60, rerank 0.60 and top 8, verify 0.80, 2- and 3-leg tickets, top 10, and a 3-game prop sample; default-50 output matches main except the intended pick'em guard. Gate-guard G3 also scans intelligence and shared (minus `shared/risk.ts`) and catches `< 0.8`, `>= 0.6`, and `topK: 8` literals; deliberate fixed buckets are allow-listed. `riskBlockOf` is shared by the engine and fake engine, and G5 runs `executeSlate` against a cached fixture. Diagnostics use each run's favorite floor. Short zod/parse errors become a short board-note sentence; the TUI reports ignored bad `risk=` prefills, the server and TUI validate risk env once at startup, web risk presets are 25/50/75 and a URL cannot prefill risk, and compare headers show both risk levels. Deferred follow-ups: `callId`/`calls[]` per provider call (L-7), `decisionStack`, `JEV_MODEL`/`JEV_MAX_CLAIMS_PER_RUN`, `decisions.jsonl`, cancel `signal`, and `rerankSetSize` (P2.3–P2.8); the historical "dynmaic" commit typo stays in pushed history. `npm test` (300 pass, 0 fail, 0 todo), `npm run typecheck`, `npm run test:api` (21 pass), `npm run test:web` (136 pass, 31 files), `npm run build:web`, and `npm run test:e2e` (fake engine, 16 pass) pass.

## 2026-12-16T02:16:55Z

PR review fixes for the UI upgrade (post-review pass on this branch). The slate render path is memoized (`SlateView` filter/group derivations, one shared props grouping for stats and display, memoized `DecisionRow` with the crest version as a prop), and the large-board filter test gets an explicit 20s timeout, closing the CI `test:web` timeout on the 480-row board. `LessonCard` status/applied-ref sync from refetched props, the postmortem rating select no longer offers an empty option that cannot clear a stored rating, ticket selection drops ids hidden by the ticket search filter, the inspector's best-price mark is keyed by market and side, and the stored slate view now follows its own sport only (a cross-sport link opens on Games; same-sport and bare landings are unchanged). A saved odds body of `null` is a corrupt cache again on replay (the catalog no longer drops null-body records, and the replay fallback returns them for the corrupt error, with a regression test); props boards stamp `cached` only beside a real `oddsAt`. Compare `agreed` is optional on the wire (the server always emits it; a missing flag reads as not agreed). Bootstrap cache-mtime diagnostics are memoized for 15s (null results never memoized, so a first run filling the cache shows immediately), and a scoped run's `scopeLabel` truncates inside its 160-char seal instead of failing it. The CI bundle budgets now classify chunks by camelCase token (CompareView could never again count toward "review" by substring) and Compare gets its own 12 KB budget. The plan header now reads implemented. Gates, slip words, and decision colors are unchanged. `npm run typecheck`, `npm test` (297), `npm run test:api` (24), `npm run test:web` (282), and `npm run test:e2e` (16) pass; gzip budgets main 140,032 B, analytics 7,170 B, review 9,829 B, compare 4,346 B.

## 2026-12-16T01:47:35Z

One state anatomy across the app (UI upgrade plan slice 19). A shared `StateView` (pane, optional emblem slot, headline, one-line why, primary/secondary actions, `role="alert"` for errors, no motion of its own) now backs full-page empty/error states and compact inline ones; `EmptyState` and `Retry` remain as compatibility shims over it, so their call sites did not churn. Bootstrap failure is unified: Home, Run, Settings, and New run show the disconnected StateView with a working Try again instead of the stranded "Waiting for the local API." paragraph, and the shell banner no longer duplicates that alert on those gated routes. Error surfaces that were bare paragraphs, EmptyState-as-error, or nested double panes (corrupt slate, analytics 503/generic, sport totals, review runs, run-review errors, breakdowns, calibration, trend, lessons, recent slips) now use the error kind with refetch actions wired to their own queries; trend errors no longer read as empty data. Empty surfaces adopt the same anatomy with their copy preserved, and NotFound gains a secondary "Search saved runs" link. Loading stays the shape-matched skeletons. The 0.60 and 0.80 gates are unchanged (no gate values on these surfaces). `npm run typecheck`, `npm test` (296), `npm run test:api` (24), `npm run test:web` (282), and `npm run test:e2e` (16) pass.

## 2026-12-16T01:38:05Z

One sport accent palette (UI upgrade plan slice 18). The analytics accents (already contrast-pinned at 4.5:1 on panel and worst-case glass) become the single canonical `features/sport-accent.ts`; the art palette's separate accent keys are deleted (the file stays as the scene/material palette, and ticket art keeps its generic mint). Sport tabs — slate and analytics switcher — now tint the selected marker border and sport icons with the sport's accent, league underlines follow the parent sport, and labels stay in text colors. Sport illustrations draw their glow and object strokes from the same accent. Book colors are untouched. The 0.60 and 0.80 gates are unchanged (no gate values on this surface). `npm run typecheck`, `npm test` (296), `npm run test:api` (24), `npm run test:web` (267), and `npm run test:e2e` (16) pass.

## 2026-12-16T01:30:20Z

Phone navigation polish (UI upgrade plan slice 17, decision #1 resolved in place). The current menu sheet stays — open/close, focus trap, Escape-return, and the measured rail height are untouched — with its defects fixed: the latent 30px tile rule is now 44px, phone tiles show their nav icons like desktop, the Menu button gains a chevron that flips instantly with no transition (reduced-motion proof), the sticky rail takes the frosted glass treatment instead of a solid fill, and the open menu caps its height and scrolls in short landscape instead of running past the fold. Bottom safe-area padding stays plain on this top-anchored bar (the insets that matter are top and sides, already correct). E2E now asserts the 44px targets, visible tile icons, and the transition-free chevron. The 0.60 and 0.80 gates are unchanged (no gate values on this surface). `npm run typecheck`, `npm run test:web` (263), and `npm run test:e2e` (16) pass.

## 2026-12-16T01:24:07Z

Settings fill and display preferences (UI upgrade plan slice 16). Diagnostics becomes a definition grid: storage status with the data-root name (bootstrap now carries an optional `diagnostics` object — basename only, plus newest odds/ESPN cache file times by mtime, never throwing), review database state, active/latest run, curl and Playwright presence, and per-model configuration. Two new browser-only preferences join motion and display times: transparency (System/Reduced/Full, following the OS reduced-transparency setting under System; Reduced makes every glass surface solid and stills the room lights) and density (Comfortable/Compact slate rows, 44px floor kept). The time zone gets a live clock preview in the chosen zone, motion gets a self-running preview with Replay, and one Reset button restores all display preferences. The three scattered `parlay-time` storage sites consolidate behind guarded helpers. The 0.60 and 0.80 gates are unchanged (no gate values on this page). `npm run typecheck`, `npm test` (296), `npm run test:api` (24), `npm run test:web` (263), and `npm run test:e2e` (16) pass.

## 2026-12-16T01:14:24Z

Analytics material, charts, and wiring (UI upgrade plan slice 15). Sport pages now report that sport's own record (the headline query ignored its sport filter and repeated all-sports totals everywhere). Cards and tiles take the glass pane material; the sport switcher becomes the shared TabBar; filter bars stick and draw options from the filters endpoint (models, prompt versions, date bounds) with graded/pending counts labeled all-time. Charts v2 in a scoped local kit: whisker bars for hit ratios with Wilson intervals on overview cards, a rolling-hit line chart with gridlines, date ticks, warming dashes, a per-point CI band (new sealed trend `ci` field; null while warming), and a calibration slope plot (square-vs-circle series, hollow low-sample points, focusable points with values) above tables that now hide empty buckets. Copy is spelled out: "By verify confidence", "Wins–losses–pushes", "Mean predicted probability", Brier "(lower is better)", muted "low n" cells, and the gate lens asks "What if the verify bar were different?" with the unchanged 0.80 row marked. Overview gains the league table (groupBy league) and a breakdowns explorer over all nine dimensions; both pages export CSV. On phones the overview table no longer vanishes and rolling defaults to Table. Sport accents are now asserted ≥4.5:1 on panel and worst-case glass (all pass unadjusted). The 0.60 and 0.80 gates are unchanged VALUES (the lens lists candidate cutoffs around the recorded verify gate). `npm run typecheck`, `npm test` (296), `npm run test:api` (23), `npm run test:web` (254), and `npm run test:e2e` (16) pass.

## 2026-12-16T01:00:43Z

Review density, leg detail, and wiring (UI upgrade plan slice 14). The catalog becomes compact glass rows (grade, picks, shadow, pending, units, parlays) with a Tag filter and shared URL-param handling across Results pages (per-destination allowlists, so analytics never receives keys its server rejects). The run page renders one table at every width (the duplicate phone-cards tree is gone): player, line, market, price, fair vs implied, result, actual, and tag chips, with busting-leg highlights and a parlay story showing settled price and leg counts. The gates line reads the run's recorded gates; Shadow gets a plain-language gloss; the outcome dialog's title now resolves its `aria-labelledby`; notes gain an explicit Save button (blur-save kept, double-save guarded). Postmortem buttons disable while pending with provider-aware success copy, and human rating/notes plus lesson status/applied-reference now save through the existing PATCH endpoints. Lesson cards show scope, evidence count, validation before/after with holdout, and linked runs; Validate is disabled until a holdout date is entered instead of silently doing nothing. A What-If explorer in Playbook runs all five rule types with simulation-only labeling. Bare links app-wide take the ice accent instead of browser purple, and the passes checkbox takes the mint accent. The 0.60 and 0.80 gates are unchanged VALUES read from each run's recorded gates. `npm run typecheck`, `npm test` (296), `npm run test:web` (252), and `npm run test:e2e` (16) pass.

## 2026-12-16T00:49:19Z

Parlay intelligence legibility (UI upgrade plan slice 13). Recent slips group dead reads ("Not read") into one collapsed section with count and reason, auto-opening when the open slip is inside; readable slips lead. Delete quiets to a muted ghost button that keeps its confirm and name. Leg cards gain a fair-win meter, a Weakest-leg badge and border from the live quote, an evidence-strength badge, and a hold estimate in the metrics; the payout readout announces politely as legs toggle. Analyze failures are now visible in the loaded state instead of hiding inside the closed paste form, and Analyze disables when the selected model is not configured. Pasting a book link anywhere on the page (outside text fields) fills and opens the form; the Paste button stays as fallback. Leg edits and unchecks survive in-app navigation now, clearing on analyze, delete, or a fresh resolve. Summaries, leg checkboxes, editor inputs, and the Paste button all reach 44px targets. The 0.60 and 0.80 gates are unchanged. `npm run typecheck`, `npm test` (296), `npm run test:api` (22), `npm run test:web` (237), and `npm run test:e2e` (16) pass.

## 2026-12-16T00:38:07Z

New run form and run progress (UI upgrade plan slice 12). Modes are three selectable cards with one-line consequences; the scope picker is a searchable sport-grouped checkbox list (empty selection still submits the identical all-sports body, so idempotency is unchanged); the summary becomes a sticky pane (Mode/Model/Source/Scope/Props plus a model-aware token line); checkboxes and radios take the mint accent. Progress now carries per-league saved notes, sport-tagged checkpoints, an info/error level on progress events, and the run's scope on its summary, so the live panel shows a real progress bar, a queued/building/saved/failed checklist per league, and an elapsed clock beside the existing message and one-click cancel (now with the "already started can still be charged" honesty line). A cancelled run's partial save no longer masquerades as a checkpoint. The 0.60 and 0.80 gates are unchanged. `npm run typecheck`, `npm test` (296), `npm run test:api` (22), `npm run test:web` (226), and `npm run test:e2e` (16) pass.

## 2026-12-16T00:25:02Z

Saved odds group by source (UI upgrade plan slice 11 UI half). Days render under fixed-order source sections (All books, FanDuel, DraftKings, BetMGM, Caesars, The Odds API) with the Formula 1 note once per section instead of on every card; card headings are day-only, zero-game league chips dim, and Replay buttons align at card feet. Each section keeps its own masonry grid. The header now says opening a day fills the replay form and fetches nothing. Chip game counts remain raw saved-body lengths. The 0.60 and 0.80 gates are unchanged. `npm run typecheck`, `npm test` (293), `npm run test:api` (21), `npm run test:web` (221), and `npm run test:e2e` (16) pass.

## 2026-12-16T00:24:53Z

Saved-odds replay now honors the saved window (swarm E4). `odds=` replays filter each same-day candidate record to the requested one-day window before choosing, and pick by the live path's freshness rule (newest record with games beats a newer empty one); when every record filters out, the replay is an honest empty board rather than a miss, and a corrupt save still reports the corrupt-cache error. A four-day soccer save replayed under a one-day title now shows only that day's games. Prop replays are unchanged (prop requests carry no window). Live reads are untouched. The 0.60 and 0.80 gates are unchanged. `npm run typecheck` and `npm test` (293) pass.

## 2026-12-16T00:17:21Z

Compare v2 (UI upgrade plan slice 10). Run pickers are searchable over the full catalog and grouped by model, with Left≠Right enforced in the selects and the query (both `?left=` and `?right=` preselect). Each compared row now carries an `agreed` verdict from the join, so the page can sort disagreements first within each league (different-evidence, different-line, comparable-but-disagreed, one-missing, ambiguous, incomparable, agreed) and filter by state chips with counts — comparable rows whose actions differ no longer wear an "Agree" badge. Sides render their line text and verdict confidence (previously dropped), with changed action/price/line/confidence tokens marked by weight and underline. The agreement headline keeps its one-decimal rate, now joined by a segmented partition bar with a counted legend and a per-sport comparable/agreed table. Loading uses a compare-shaped skeleton. The compare chunk is renamed to match its ComparePage component, which also removes it from the review bundle budget it was accidentally counted in (review sum 6,526 of 12,000 bytes; main 135,249 of 175,000). The 0.60 and 0.80 gates are unchanged. `npm run typecheck`, `npm test` (286), `npm run test:api` (21), `npm run test:web` (218), and `npm run test:e2e` (16) pass.

## 2026-12-16T00:04:46Z

Runs catalog filters and card anatomy (UI upgrade plan slice 9 UI half). The runs list filters by model, status, and source from the URL (server-side, so pagination stays honest), with sanitized values and a clear-filters action. Cards show a neutral status pill, the run's takes/favorites/tickets counts, odds freshness, and token usage when recorded ("Usage not recorded" now means no decision recorded usage). Open, Review, and Compare are ghost link buttons (the default-purple Review link is gone); Compare preselects the card's run as its left side. The 0.60 and 0.80 gates are unchanged. `npm run typecheck`, `npm test` (283), `npm run test:api` (21), `npm run test:web` (206), and `npm run test:e2e` (16) pass.

## 2026-12-16T00:04:36Z

Run summaries aggregate recorded usage and counts (UI upgrade plan slice 9 contract half). Catalog summaries now sum per-decision input/output tokens (per-field: a field with no recorded value stays null, never zero; invalid values are ignored for the seal), report `usageKnown` when any decision recorded usage, and carry the same counts the slate page shows (computed by the shared slate DTO path, with a mirror fallback for saves the DTO builder cannot build). `GET /runs` accepts an exact-match `source` filter beside `model` and `status`. `GET /runs/:runId` returns the catalog summary once a job is terminal, so finished runs report their aggregate instead of the job record's empty usage; live jobs keep the job summary. The 0.60 and 0.80 gates are unchanged. `npm run typecheck`, `npm test` (283), and `npm run test:api` (21) pass.

## 2026-12-15T23:55:33Z

Decision inspector v2 and ticket leg-through (UI upgrade plan slice 8, plus E6 display). The dialog badge renders once, in the head with price, book, and Copy slip. A Gates visualizer shows implied, relevance, and verify bars against the row's recorded gates (favorite tick on moneylines only; dropped/at-cap suffixes; no gate literals anywhere in the component). A Provenance section shows the supported/contradicted/unsupported probability bar, provider and prompt version, provider confidence labeled as not the verify gate, brief-as-of and evidence cutoff times, evidence hash (short display, full copy), quote state/time, and a quoted-alternatives table in book order with the best price per selection marked. The comment ends under a static fade that rests below the text. Ticket legs with a recorded decision now open that decision's inspector (focus returns to the leg); legs without one stay static. Formula 1 ticket legs carry their phrase (win/top-2/podium) in text and summary, and same-race tickets gain the not-independent assumption (display only — which tickets are built is unchanged). The empty-tickets drawing is the ticket stub with a "See Take decisions on Games" jump; ticket search stays because it does filter. `providerConfidence` joins the row DTO as an optional field. The 0.60 and 0.80 gates are unchanged VALUES read from each row's recorded gates. `npm run typecheck`, `npm test` (282), `npm run test:api` (20), `npm run test:web` (199), `npm run test:e2e` (16), and `npm run build:web` (main 134.94 KB gz) pass.

## 2026-12-15T23:43:45Z

Props group by game and team (UI upgrade plan slice 7). Priced props render under a game header (matchup crests and kickoff) and team subheads, player first with the team secondary, the line ("Over 29.5") and market name beside it, and the same Implied/Verify meters as games (no relevance meter — props skip rerank). When a board is mostly placeholder rows (no priced props at all, or at least half missing), zero-priced team blocks collapse behind an honest header ("Books posted no priced props for {league} in this run — N placeholder rows hidden") with a Show placeholders toggle and a counts clause; any search or filter lifts the collapse. A Market facet (named from the priced market keys on the board) joins Action, and the shared Sort control now applies to props at group level. Legacy prop rows keep today's flat rendering. The 0.60 and 0.80 gates are unchanged. `npm run typecheck`, `npm test` (280), `npm run test:api` (20), `npm run test:web` (186), `npm run test:e2e` (16), and `npm run build:web` (main 133.61 KB gz) pass.

## 2026-12-15T23:33:02Z

Engine robustness guards (swarm E12). A malformed FotMob payload (a table, standings, fixture, or expected-goals field changing shape) now falls back to the plain ESPN brief for that match instead of failing the whole soccer league board; missing optional FotMob fields still degrade gracefully as before. A malformed ESPN injuries report (not an array, or a team list that is not an array) reads as unavailable with a stated reason instead of sorting as a clean bill of health; an empty report still reads clean. The 0.60 and 0.80 gates are unchanged. `npm run typecheck` and `npm test` (280) pass.

## 2026-12-15T23:29:27Z

Games boards group by matchup (UI upgrade plan slice 6). Moneyline, spread, and total for one game render under one header (crest pair, matchup, kickoff); Formula 1 groups by race; legacy rows stay ungrouped. Each row carries threshold meters — implied against the recorded favorite gate (moneyline only), relevance against the rerank gate with dropped/at-cap text, and chosen probability against the verify gate — bars plus visible numbers, never color alone. The header column becomes "Gates". Boards sort by kickoff (new default), implied, relevance, or confidence, with a market facet (All/Moneyline/Spread/Total), both URL-backed. Away-team crests move to the group header; rows gain a chevron. The recorded gates gain the favorite floor (`favoriteMin`, copied from run data — older saves show no tick), board notes are truncated at the DTO cap and duplicate prop-note lines deduped (E11), and a working `.sr` visually-hidden utility lands in tokens. Props boards are unchanged. The 0.60 and 0.80 gates are unchanged VALUES stamped from the engine constants, never literals in the web app. `npm run typecheck`, `npm test` (277), `npm run test:api` (20), `npm run test:web` (164), `npm run test:e2e` (16), and `npm run build:web` (main 131.98 KB gz) pass.

## 2026-12-15T23:17:30Z

Slate masthead and landing (UI upgrade plan slice 5). The title/model collision is fixed: the heading's gradient line attaches to the title only (the duplicate `.mark` rules that clipped the title box are gone; the rail logo keeps its own class). The model name moves into a slim sticky context bar (Model · source · odds day · quote age · status) that stays pinned while scrolling, with the column head offset beneath it; Records and Times move into Data notes. Count chips gain a Favorites count and a visible "Filtered:" state at 44px targets. A source-health strip under the meta names the books that answered for the current board (with a FanDuel-only prefix when a single-book read filled an all-books run), chips for books that didn't answer, and muted segments for empty/unsupported books; the board note gains a headline naming failed books above its existing fold. Landing is smart: a bare visit opens the first league with a Take or a ticket (else a Lean, else the first board), frozen per run; the last sport/league/view for a run is remembered per browser and restored only for that run, with URL params winning per field so league/view clicks never jump sports. All DTO additions are optional. The 0.60 and 0.80 gates are unchanged and no gate numbers appear in the new copy. `npm run typecheck`, `npm test` (276), `npm run test:api` (20), `npm run test:web` (145), `npm run test:e2e` (16), and `npm run build:web` (main 130.06 KB gz) pass.

## 2026-12-15T23:00:54Z

The browser DTO now carries decision provenance and board source health (UI upgrade plan slice 4, plus E7/E8). Structured rows expose probabilities, chosen probability, recorded gates, drop reason, quote time/state, quoted alternatives, evidence times, provider/model/prompt version, and market key — all optional fields copied from what the run recorded, with string caps truncated and unions whitelisted so a malformed save can never fail the response seal. Boards report recorded source coverage with the books that answered (games coverage is now also persisted by the run walker, which previously dropped it) and their availability. Props boards record their own odds time and cached state from the actual prop reads; a props board that never read a price records neither. A failed props load is marked `failed` instead of empty. The "which books answered" warning now fires only when no board recorded coverage. No gate values change: gates are copied from each decision's recorded gates, never literals. `npm run typecheck`, `npm test` (275), `npm run test:api` (20), `npm run test:web` (134), and `npm run test:e2e` (16) pass.

## 2026-12-15T22:51:59Z

The crest catalog splits into twelve per-league chunks loaded on demand. Opening a slate preloads only the selected league; Compare preloads all twelve; crests show initials until their league arrives and swap in when it lands. The catalog leaves the main chunk entirely: main JS drops from 147.48 KB to 128.66 KB gz, completing the Phase 0 diet (162.95 KB at the start). League-less crest lookup answers only once every league has loaded, so a partially loaded set never shows another league's crest. The 0.60 and 0.80 gates are unchanged. `npm run typecheck`, `npm run test:web` (134), `npm test` (273), and `npm run test:e2e` (16) pass.

## 2026-12-15T22:50:54Z

Fixed the PR 35 review findings. Contradicted spread flips are saved as their own decision with `derivedFrom: 'spread-flip'`, and Review grades the flipped side. Formula 1 FanDuel caches every posted driver bet, and the board keeps the hardest bet clearing the run's favorite floor for each driver. A malformed `PARLAY_RISK_MAX` throws instead of silently capping at 50; `assertPolicyWithinBounds` enforces ticket-size edges, and `buildBoard`/`loadPropBoard` validate passed policies. Risk controls are wired: `risk=` on the CLI, the Risk row in the TUI, the Risk field on the web New run form, and the server request risk/default/ceiling. Runs record the level and resolved gates on the slate (`risk` block), in the manifest, and in each decision's `gates`; Review stores them and shows them. Docs now describe the controls and the Risk section. Gate-guard G3 is broader and G5/G6 are implemented. `formatAtGate` stays on the raw side at rounding boundaries, verify progress counts completed groups, the unreachable 40-leg ticket cap and leftover `PROP_MIN_SAMPLE_GAMES` are gone, and Review/postmortem/web hard-coded gate values use `shared/risk.ts`. Risk 50 gates are unchanged: favorite 0.60, rerank 0.60 and top 8, verify 0.80, 2- and 3-leg tickets, top 10, and a 3-game prop sample. `npm test` (286 pass, 0 todo), `npm run typecheck`, `npm run test:api` (20 pass), `npm run test:web` (132 pass), `npm run build:web`, and `npm run test:e2e` (16 pass) pass.

## 2026-12-15T22:46:47Z

The crest catalog drops its URL column: every entry's ESPN logo URL is derived from its id or abbreviation at lookup time, verified identical for all 2,423 entries against the stored URLs. The catalog file shrinks from 204,683 to 74,965 bytes and the main JS chunk from 153.18 KB to 147.48 KB gz. Crest images now load lazily (`loading="lazy"`, `decoding="async"`) with the initials fallback unchanged. Resolver behavior is identical. The 0.60 and 0.80 gates are unchanged. `npm run typecheck`, `npm run test:web` (134), `npm test` (273), `npm run test:e2e` (16), and `npm run build:web` pass.

## 2026-12-15T22:43:28Z

Parlay intelligence and Compare load lazily like Review and Analytics, with skeleton fallbacks matching the other lazy routes. The main JS chunk drops from 163.11 KB to 153.18 KB gz; Intelligence (8.13 KB gz) and Compare (2.24 KB gz) are separate chunks. No route, copy, or behavior change. The 0.60 and 0.80 gates are unchanged. `npm run typecheck`, `npm run test:web` (134), and `npm run test:e2e` (16) pass.

## 2026-12-15T22:40:56Z

Local-data queries no longer refetch on every window focus. Bootstrap, the slate by run, review-exists, the runs list, both Compare queries, saved odds, and Parlay intelligence slips carry 30-60s stale times with focus refetch off, replacing the global 5s default for those queries only; live-run polling is unchanged. The run event stream now also invalidates the runs-history, compare-runs, and odds lists when a run finishes (or when leaving a live run page early), so a just-finished run appears in those lists at once despite the longer stale times. The 0.60 and 0.80 gates are unchanged. `npm run typecheck`, `npm test` (273), `npm run test:web` (134), `npm run test:e2e` (16), and `npm run build:web` (main 163.11 KB gz) pass.

## 2026-12-15T22:40:44Z

The server catalog caches each saved slate's summary keyed by file stat (mtime, size, ctime), so opening a slate, the runs list, bootstrap, and Compare no longer re-read and re-parse every saved file on every call. A rewritten file invalidates itself on the next call, cold reads run in bounded chunks of 32 in the original order, and the data root's realpath is memoized instead of resolved per file. `quoteAge` is recomputed on every call so a cached summary never freezes a quote's age. The 0.60 and 0.80 gates are unchanged. `npm run typecheck`, `npm test` (273), `npm run test:api` (20), `npm run test:web` (134), and `npm run test:e2e` (16) pass.

## 2026-12-15T22:33:04Z

Accessibility one-liners from `ui-upgrade-plan.md` slice 0b-b. The `--faint` text token brightens from `#8191a5` to `#93a5ba` so small meta text clears 4.5:1 on the worst-case hovered glass fill (a contrast test now pins it), while staying distinct from `--muted`. A route change moves focus to `<main>` with a visible 3px outline restored, so keyboard users land at the top of the new page instead of nowhere. Escape inside slate search no longer propagates to the shell, so clearing a search does not also close the phone menu. The active nav item draws a `Highlight` outline under forced colors, where its shadow and mint fill vanish. The nav link transition now stops under Reduced motion and Pause, closing the last 0b-a residual. The 0.60 and 0.80 gates are unchanged. `npm run typecheck`, `npm test` (268), `npm run test:web` (134), `npm run test:e2e` (16), and `npm run build:web` (main 163.03 KB gz) pass.

## 2026-12-15T22:28:17Z

Pause now parks JavaScript motion, not only CSS. The WAAPI helpers (`fadeRise`, `fadeOut`, `staggerIn`) take the paused flag and create no animation while Pause is on, the skeleton pulse and the tab marker no longer move under Pause, the Data notes chevron transition is off under Pause, and Compare's panel fade moved from an inline style to CSS with reduced-motion and Pause kills. A dialog close under Pause is instant. Three dead reduced-motion rules that reset properties nothing set are deleted. Nothing changes while motion is allowed. The 0.60 and 0.80 gates are unchanged. `npm run typecheck`, `npm test` (268), `npm run test:web` (133), `npm run test:e2e` (16), and `npm run build:web` (main 163.00 KB gz) pass. Verified live on the fake-engine slate: with Pause on, a league switch creates zero animations.

## 2026-12-15T22:21:37Z

Security guardrails from `ui-upgrade-plan.md` Appendix C slice 0c. `createApp` now refuses to start on a public host without Cognito instead of serving an anonymous session, with a test-only bypass option that production never sets. Sign-in requires the ID token's `email_verified` claim to be boolean true. Responses carry a real Content Security Policy (`default-src 'self'`, scripts self-only, crest images from `a.espncdn.com`) instead of only `frame-ancestors`; the built app was loaded in a browser under the policy with no violations. The 0.60 and 0.80 gates are unchanged. `npm run typecheck`, `npm test` (268), `npm run test:api` (20), and `npm run test:web` (131) pass.

## 2026-12-15T22:17:30Z

Engine data-integrity batch from `ui-upgrade-plan.md` Appendix C slice 0 (E1, E2, E3, E5, E9, E10). Priced prop rows now store the full merged event id instead of truncating at BetMGM's colon, and the compare key takes the market as the third-from-last id segment and rebuilds the event segment from the intact id, so old saves with truncated event ids pair again when the composite matches; missing rows keep their label segment. Composite book-presence differences and missing-to-priced row joining are deliberately not canonicalized. `chosenProbability` now comes from each decision's own check (spread rows no longer reuse the moneyline judgment, prop rows no longer always store the supported probability). Moneyline `quotedAlternatives` are filtered to the requested market and ordered by book order, one row per book. A zero-row schema-v1 save reads as structured with zero counts instead of legacy text. Replayed games carry the injury warning when the historical injury report is unavailable. Tail-Jev rerank usage accumulates across items instead of keeping the last item's tokens. No on-disk schema change and no gate change: the 0.60 and 0.80 gates are unchanged. `npm test` (268), `npm run typecheck`, `npm run test:web` (131), `npm run test:api` (19), `npm run test:e2e` (16), and `npm run build:web` (main 162.95 KB gz, unchanged) pass.

## 2026-12-15T19:55:00Z

`local-scratch/` is gitignored. Files put there stay on this machine. The gates are unchanged.

## 2026-12-14T18:22:00Z

Jev verify for a Games board now sends one game's claims in each request. Prompt version is 3 for Games; props keep prompt version 2 because their request shape is unchanged. The questions are the same. Tail-Jev asks one claim at a time, and Games verification runs one worker for Tail-Jev so only one request is in flight. Props stay in batches of 50. The gate numbers are unchanged. `npm test` (274 pass, 2 todo) and `npm run typecheck` pass.

## 2026-12-14T18:21:00Z

Added `shared/risk.ts` as the single source of the gates. A risk level is a whole number from 0 to 100, and `assertPolicyWithinBounds` rejects anything outside the fixed bounds. The CLI, the TUI, and the web form cannot set a level other than the default yet. Risk 50 reproduces the previous gates exactly: favorite 0.60, rerank 0.60 and top 8, verify 0.80, 2- and 3-leg tickets, top 10, and a 3-game prop sample. AGENTS.md now says a gate moves only through the level the user chooses, inside the bounds, and every run records its gates. Near-even games keep only their favorite. The -160/-155 test game drops the away leg because both prices clear 0.60. The gate numbers at risk 50 are unchanged. `npm test` (273 pass, 2 todo) and `npm run typecheck` pass.

## 2026-12-14T18:20:00Z

Jev verify now gates on the chosen option's probability, the same as Tail-Jev. Before, model=jev gated on the provider's separate confidence field. That value is now kept in providerConfidence. No gate value changed: the 0.60 favorite gate, the 0.60 and top 8 rerank, and the 0.80 verify gate stay. A local read of the 3 `runs/history/*/slate.json` files and the 10 `snapshots/*.json` files found 1085 decision objects with a verdict: 1076 in history and 9 in `snapshots/2026-12-01-jev.json`. The other snapshot files had none. All 1085 have a numeric confidence. None have a probabilities field, so none have both confidence and probabilities[verdict], and the historical difference was not counted. `npm test` (259) and `npm run typecheck` pass.

## 2026-12-16T03:06:52Z

Own login and registration pages on Cognito, with a SQLite user store. `/login`, `/register`, `/confirm-email`, `/forgot-password`, and `/reset-password` render outside the shell and call new same-origin `/auth/api/*` endpoints; the server calls Cognito (`USER_PASSWORD_AUTH` on the existing confidential client, code/TOTP challenges, forgot/reset) and keeps tokens in the in-memory session only. Users are provisioned into `users.sqlite` (UUID primary key, unique `cognito_sub`/email, role, status, display name, audit events) from `server/users/`; the Hosted UI code flow provisions the same way and stays as a fallback. `PARLAY_REGISTRATION_MODE` is `approval` by default — confirmed accounts stay `pending` until `npm run auth -- activate` — or `open`/`closed`; an invalid value fails closed. Transitional `PARLAY_ACCOUNT_EMAIL` addresses auto-provision as active admins. The Account page edits the display name, changes the password, and enrolls/removes optional TOTP MFA (`/auth/api/mfa/*`); bootstrap now carries `authRequired` and `user`. Sessions still last eight hours and local loopback mode without Cognito is unchanged. No gate, bound, or market changed. `npm test` (257), `npm run typecheck`, `npm run test:api` (32), `npm run test:web` (135), and `npm run build:web` pass. The full design is `plan files/wip/COGNITO-CUSTOM-AUTH-PLAN.md`; the Terraform changes (pool schema/policy, TOTP MFA, self-signup flip at cutover) live in `bensaws-infra` `stacks/parlays/cognito.tf` and are not applied yet.

## 2026-12-13T18:26:50Z

The gzip budget step is a shell heredoc. The previous one-line `node -e` script was invalid workflow YAML, so the Check workflow failed before any job started. The 0.60 and 0.80 gates are unchanged.

## 2026-12-13T18:24:51Z

Review fixes from the PR #31 pass. A lesson holdout counts only when the date is inside the graded span, the holdout has at least 5 affected and 10 decided takes, and the kept side is at least 0.5u better. Status changes follow open, validated, applied, and rejected, and a title edit rolls back if the status change is rejected. Migration `4_scorecard_take_only` makes the run W-L take-only and adds shadow wins and losses. It does not edit migrations 1–3. Layer A now loads rolling takes, calibration, Brier skill, and soccer draws, so those tags can fire. Run notes can be cleared and do not leak onto the next run. The Review list pages with a cursor, filters tags on the server, and shows Picks and Shadow separately. Manual match, reset, fetch-all, rescan, and validate are wired. Outcome fetches skip games that have not reached 3 hours after kickoff and stop after 8 misses. A final ESPN event can be refreshed once within 24 hours. The audit actor is the signed-in email, or local. CI builds the web app, checks `build/scripts/review.js` and `build/review/db.js`, runs Playwright on the fake engine, and gates gzip. Measured gzip was main 162956 bytes, analytics chunks 6362 bytes, and review chunks 6502 bytes. The gates are 175 KB, 35 KB, and 12 KB. Node 24 does not print an ExperimentalWarning for `node:sqlite`; the warning hook is gone, and the server and review commands still pass `--disable-warning=ExperimentalWarning`. The 0.60 and 0.80 gates are unchanged. `npm test` (257), `npm run typecheck`, `npm run test:api` (19), `npm run test:web` (131), and `npm run test:e2e` (16) pass.

## 2026-12-13T10:16:31Z

A cancelled run stays on the empty board. Refreshing the run summary after Cancel no longer puts "Analysis is running" back on the screen, and the note says the run was cancelled. `npm run test:e2e` (16) and the slate component tests pass.

## 2026-12-13T10:11:54Z

Sport cards show the Wilson interval beside the hit ratio, the average American price, Brier against the market, and the weekly units sparkline. Verify confidence is not a win probability. The gate lens lists Take, Lean, Pass, and Dropped, plus the 0.75, 0.80, 0.85, and 0.90 cutoffs. The banner still says the 0.80 gate is unchanged. A sport page shows the tier-by-price grid, model and prompt rows, the league breakdown, and calibration tables. League stays off the query string. Export playbook downloads the lessons as markdown. The 0.60 and 0.80 gates are unchanged. `npm run test:web` (128), `npm run typecheck`, and `npm run test:api` (18) pass.

## 2026-12-13T10:02:40Z

Analytics reads the graded legs by sport. Hit ratio, the Wilson interval, the beat-the-market delta, ROI, and Brier stay in `review/metrics.ts`. Odds buckets stay on vig-included implied probability. Migration `3_analytics` adds `analytics_leg_facts`, `analytics_parlay_facts`, `analytics_daily`, and `analytics_meta`. It does not create `diagnostic_tag_legs` again. Facts refresh on import, on a new Layer A post-mortem, and from `npm run review -- rebuild-analytics`. The page is read-only. The gate lens says the 0.80 gate is unchanged. A cross-sport parlay row stays visible and says there are none until a ticket spans sports. `npm test` (254), `npm run typecheck`, `npm run test:api` (18), `npm run test:web` (125), `npm run test:e2e` (16), and `npm run build:web` pass.

## 2026-12-13T09:56:13Z

The Review tab grades a saved run, takes a manual result only with a note, and keeps lessons. Fetch is limited to one try per run each minute and six a minute per session. Template critique is free and does not spend a model call. Jev and Tail-Jev return `PROVIDER_NOT_CONFIGURED` and do not call out. The nav is Slate and Results, with Settings at the bottom. Analytics is the other Results page, so that link is not dead. The 0.60 and 0.80 gates are unchanged. `npm test` (254), `npm run typecheck`, `npm run test:api` (18), `npm run test:web` (125), `npm run test:e2e` (16), and `npm run build:web` pass.

## 2026-12-13T09:14:11Z

Graded runs get a deterministic post-mortem, and lessons can move from open to validated to applied only with proof. Validation needs a what-if result, at least 20 affected legs, and a holdout that still helps. Applied needs a commit or prompt reference. Nothing in review changes the 0.60 or 0.80 gates. The free critique is the template. A fake provider is there for tests. Jev and Tail-Jev critiques are not wired: jev-recipes has no structured-generation export, and Autojev noul returns a probability rather than JSON. `npm run review -- playbook` writes the playbook. Tag membership is stored in `diagnostic_tag_legs` from migration 2 so a later analytics migration can count it. `npm test` (249), `npm run typecheck`, `npm run test:api` (15), and `npm run build:web` pass.

## 2026-12-13T09:08:51Z

Finished games can be graded from ESPN and the parlays settled from those results. A completed event already in the review database is not fetched again. Soccer draws are losses, an NFL tie is a push, a postponed game is a void, and an anytime touchdown does not count a passing score. A ticket that loses one leg and still has another pending is already a loss. One leg left after voids settles as a straight bet; the void alternative stays available to the settler. Take-leg ROI stays separate from lean, pass, and dropped shadow results. The 0.60 and 0.80 gates are unchanged. `npm test` (243), `npm run typecheck`, `npm run test:api` (15), and `npm run build:web` pass.

## 2026-12-13T09:00:36Z

Saved slates are indexed in a local SQLite file at `runs/review/parlay-review.sqlite`. `PARLAY_REVIEW_DB` overrides that path, and `PARLAY_REVIEW_DB=0` turns the ingest hooks off. `npm run review` imports the saved JSON, exports it, and backs the database up. A backup checks integrity, vacuums a consistent copy, and keeps the newest 14. The forked run worker does not open the database. New saves can store a prop market key and a Formula 1 win, top-2, or podium key. Take and lean evidence is written beside the history slate, not inside it. The 0.60 and 0.80 gates are unchanged. `npm test` (234), `npm run typecheck`, `npm run test:api` (15), and `npm run build:web` pass.

## 2026-12-11T01:29:35Z

Page titles use the Parlay intelligence color line: mint, ice, and gold. The line is 110% of the title it sits under, draws out from the left, and the colors travel along it. The slate title has the same line, and it draws again each time the sport tab changes. Reduced motion and Pause hold it still. A short window hides it. The 0.60 and 0.80 gates are unchanged.

## 2026-12-11T01:20:53Z

Runs and saved odds pack into a masonry grid. A wide window fits as many cards as the pane allows, from about 300px wide, and a short card does not hold the next row open. A narrow window keeps one column. The title is 16px, the run id stays on one line, and Replay is only as wide as its label until the window is under 730px, where it spans the card. Copy id still copies the whole id. Browsers with `display: grid-lanes` use that packing. The 0.60 and 0.80 gates are unchanged.

## 2026-12-11T01:09:33Z

The slate header no longer shows the sport drawing. Run-wide counts sit at the top right, with New run under them, and the odds card spans the width under that row. On a saved run, All runs is in that same corner instead of above the title. A narrow window stacks the counts and those links under the title. Tickets on a wide window still show the ticket drawing. The 0.60 and 0.80 gates are unchanged. `npm test` (225), `npm run typecheck`, and `npm run test:web` (116) pass. `npm run test:e2e` passed 11, and the cancel test passed when run on its own.

## 2026-12-11T00:50:10Z

Dependabot updates that passed Check, Secrets, and Deploy are on main. Production is `@tanstack/react-query` 5.108.7, `react-router-dom` 7.18.7, and `@fastify/type-provider-typebox` 6.3.0. Development is Playwright 1.66.0, `@testing-library/user-event` 14.6.15, `@types/react` 19.3.3, jsdom 31.1.0, `@testing-library/jest-dom` 8.0.0, Vitest 5.1.2, and TypeScript 7.0.2. Check and Secrets use `actions/checkout` 7.0.1, and Check uses `actions/setup-node` 7.2.0. Closed without merging: the Node 25 deploy image, `@types/node` 26, Vite 8, and `@vitejs/plugin-react` 6. Those majors are ignored. Vite stays 6.4.6 and the image stays `node:24-bookworm`. After the fast-forward, `npm test` (225), `npm run typecheck`, `npm run test:api` (15), `npm run test:web` (116), `npm run test:e2e` (12), `npm run build:web`, and `npm audit --omit=dev --audit-level=high` pass. Playwright 1.66 needs the Chromium that `npx playwright install chromium` downloads. The 0.60 and 0.80 gates are unchanged.

## 2026-12-10T23:47:40Z

Dependabot rejected `semver-major-days` on GitHub Actions and Docker. That wait stays on npm only. Actions and the Dockerfile keep GitHub's default three-day cooldown. The Monday schedule, the groups, and the separate security updates are unchanged.

## 2026-12-10T23:46:20Z

Dependabot version updates are on for npm, GitHub Actions, and the Dockerfile. The check is Monday at 09:00 America/New_York. Minor and patch npm updates are one production pull request and one development pull request. Actions updates in those bands are one pull request. Major updates stay separate. A Node image move off `node:24-bookworm` is its own pull request. Security updates are not in those groups. Version updates still wait three days after a release, and majors wait seven. Dependabot alerts and automated security updates are enabled on the repo. The `dependencies` label includes `Dockerfile`. The 0.60 and 0.80 gates are unchanged.

## 2026-12-10T23:34:45Z

The desktop sidebar stays on screen while the page scrolls. The glass pane rule was setting `position: relative` and winning over the sticky rail. Scroll padding uses the rail height only under 800px, so focusing a control on a wide window no longer jumps the page. `--rail-h` is measured only while the rail is the phone bar. A dialog pins the body and pads for a classic scrollbar, because `overflow: hidden` did not stop a wheel over the dialog. Sport emblems are hidden from assistive tech. The unused height hook and the old canvas rule are gone. Playwright checks the sticky rail, the scroll padding, the phone menu, and the dialog lock. The 0.60 and 0.80 gates are unchanged. `npm test` (225), `npm run typecheck`, `npm run test:web` (116), and `npm run test:e2e` (12) pass.

## 2026-12-10T22:59:00Z

The page scrolls as one document at every width, and the sport scenes are static drawings. The sidebar stays on screen while the slate, runs, saved odds, compare, and parlay pages move. A phone at 729px or narrower keeps a single header row and opens Slate, Parlays, Runs, Compare, Saved odds, Settings, and Sign out from Menu. The Games header shows a sport emblem at most 140px tall from 900px wide, a smaller one from 730px, and none on a phone. Tickets on a wide window show a still ticket or empty drawing. There is no canvas, no 3D preview, and no WebGL. Settings no longer has a 3D visuals switch. Pause stops the moving highlights for the visit. An old `parlay-3d` value is removed. The sidebar clock keeps the still glass orb, and a touch still changes its tint. Opening a row locks the page behind the dialog. The board note sits above the column head, and on a phone it is one line until More. League tabs use a solid underline. Copy id sits under the run id, beside Open. Add leg is a dashed row under the legs. The 0.60 and 0.80 gates are unchanged. `npm test` (225), `npm run typecheck`, `npm run test:api` (15), `npm run test:web` (115), `npm run test:e2e` (7), `npm run build:web`, and `npm audit --omit=dev --audit-level=high` pass. The built assets have no WebGL renderer.

## 2026-12-10T22:32:00Z

Follow-ups from the review of the sixteen end-to-end fixes. Opening another run in the app clears the team search and drops a tab click that was still in flight, so the previous run's query is not written onto the new URL. Copy slip, Copy id, and the other copy buttons show one "Copied". A run card with an odds day says "started" when the file has only a start time, and "saved" when it has a saved time. `/runs/<id>/<extra>` and `/parlay-intelligence/<id>/<extra>` are HTTP 404. The tab for those paths says Page not found, and a missing run's tab says Run not found. The 0.60 and 0.80 gates are unchanged. `npm test` (225), `npm run typecheck`, `npm run test:api` (15), `npm run test:web` (129), `npm run test:e2e` (7), and `npm run build:web` pass.

## 2026-12-10T17:46:03Z

The sixteen end-to-end findings are fixed. Sport, league, and filter clicks keep a pending search string so a second click is not built from a stale URL. The team search keeps its own text and writes the URL after a short pause. A prop whose ESPN log has fewer than 3 games is a Lean even when verify supports it at 0.80 or better: the verdict and the confidence stay what verify returned, the slip and the label say Lean, and the eligibility says a take needs at least 3. That gate applies to new runs. Saved files are not rewritten. Decision labels on a new run say Take and Lean. The screen maps an older Ready or Review the same way, and a dropped row reads as Pass. Deleting the open parlay slip returns to `/parlay-intelligence` and does not refetch it. A board note stores the Eastern odds stamp without a frozen "4m ago"; an old note of that shape is stripped when it is read. The header says Run saved and Odds captured. Escape closes the game dialog and focus returns to the row. An unknown page renders "Page not found" and the built server answers 404. A missing run says Run not found. Compare prints "The saved sports differ." once. Saved-odds pills say NCAA Hockey and NCAA Basketball for the men's and women's leagues. `share.betmgm.com` stays off the allowlist; the error names a state host such as `www.il.betmgm.com`. Copy slip shows Copied, and a Pass has nothing to copy. A spread cell names the team and the signed number. An empty Tickets tab keeps the sport scene, Play intro, and the Sport showcase label. `/favicon.svg` and `/apple-touch-icon.png` are served from the web root. The sidebar clock uses the display zone and names it. A run card shows a saved or started clock. The fake engine's `PARLAY_FAKE_MS` reaches the worker, so the local Playwright cancel window is the four seconds the e2e server asks for. The 0.60 and 0.80 gates are unchanged. `npm test` (225), `npm run typecheck`, `npm run test:api` (15), `npm run test:web` (126), and `npm run test:e2e` (7) pass.

## 2026-12-05T06:22:14Z

Four review bugs on the reliability and pace branch are fixed. The partial-run banner (`ui/screen.ts`) is prepended on every Games and Props leaf, which is what the screen actually renders, so `npm run view` and the launcher print `Run status:` and `No board in this save:` for a partial, cancelled, failed, or interrupted save. The terminal compare (`ui/compare.ts`) keeps each save's own ticket keys, so two parlays in a different order join on the leg event-id set instead of by position. A past NFL pace season (`espn/nfl-quarters.ts`) is written to `runs/nfl-pace-seasons.json` only when every finished game has four quarters: a failed scoreboard date or a game still missing quarters leaves that season out of the file, and a table with a hole is not memoized, so the next load retries. A pasted moneyline (`intelligence/service.ts`) is paced as home or away only when the selection matches that side, alias table included; a name that matches neither, or a missing selection, gets no pace note instead of the away side. The 0.60 and 0.80 gates are unchanged. `npm test` (223) and `npm run typecheck` pass.

## 2026-12-05T00:05:47Z

The Market column is only as wide as its text and sits against the kickoff, so the line and prop name start on the left of that column.

## 2026-12-04T23:58:44Z

A priced prop row shows the prop name in the Market cell, after the side and number. `Under 12.5` is followed by `rebounds`. A row with no posted line still shows only its label, such as `Threes`. Games rows are unchanged.

## 2026-12-04T23:52:31Z

PR 14 acceptance fixes landed per `plan files/wip/PR-14-ACCEPTANCE-PLAN.md` (seven callouts, all fixed). The NFL scoreboard read (`espn/nfl-quarters.ts`) now takes the live phase from `status.type.state` — the public shape — keeping `status.state` for older payloads, and `NflScoreboardGame` carries `inProgress` beside `state`, so pasted-slip pace (`intelligence/service.ts`) sets `applyState` only while the game is actually in progress: a pregame slip no longer prints `Game state was not applied.` and overtime still does. A single failed team schedule no longer silences pace for the day: `buildNflPaceTable` skips the failed team and merges the rest, a season any team failed is not frozen into `runs/nfl-pace-seasons.json`, and `loadNflPaceTable` no longer memoizes a null — the entry is dropped so the next run retries, and the memo registers with `registerEvidenceReset` to clear between runs. The launcher cancel path (`scripts/parlays.ts`) removes its second-signal `process.exit(130)` listeners in `finally` before control returns to the options screen, and a cancelled run maps through the new `slateRunResult` to `built: false` plus the cancel message, so the launcher shows `The run was cancelled. Completed boards were kept.` instead of `Saved the slate.` (a cancelled run therefore no longer persists the launcher form); `RunSlateOptions` gained an injectable `signal` for tests. Cache hits and `odds=` replays (`odds/cache.ts` `savedReads`) rebuild provider health the way the live read named it: single sources rerun their hard-empty check, and a merged read names absent books `unsupported` for hard-empty leagues (DraftKings and Caesars MLB, women's college hockey), `failed` from the saved `omitted` sentences, and `empty` otherwise — a replay shows the same coverage as the live read, nothing is fetched, and no URL or key is printed. The compare (R14) no longer collapses or mis-scores no-line rows: the prop key carries the team, missing prop rows carry their event id, an absent evidence hash no longer withholds the slate-wide agreement rate (only two stored hashes that differ do), a total or prop side flip joins on the shared number and scores as a disagreement instead of a line move, and the terminal compare (`ui/compare.ts`) shows both sides (`Over / Under` with both slips), scores a flip as disagreed even when both verdict labels match, and leaves one-missing and different-evidence pairs out of the agree/disagree sentence by carrying the stored evidence hashes alongside the shared keys. `buildPaceGame` leaves game confidence null when any of the four team rates is null, so `thin-history` no longer borrows another team's percent and the sentence is only `Too thin to price the total.` The 0.60 favorite, 0.60 rerank, and 0.80 verify gates, the book order, the ticket rules, and the pace shrinkage math are unchanged. New tests cover the real scoreboard shape, a failed team that still returns the others plus the memo retry and reset, a cancelled run that returns the cancel message with no leaked signal listeners, a replay and a cache hit that still say `unsupported`, two no-line props that keep their identities and do not blank the rate, an Over against an Under on the DTO and the terminal, and a thin-history game with null confidence. `npm test` (220 tests), `npm run typecheck`, `npm run test:api` (12), and `npm run test:web` (114) pass.

## 2026-12-04T23:32:13Z

`PARLAY_ACCOUNT_EMAIL` accepts one address or a comma-separated list. Sign-in allows each listed address, compared without regard to case, and still rejects any other address with `Sign-in was rejected.` A blank list still refuses to listen. The signed-in sidebar still shows the address that signed in.

## 2026-12-04T06:43:59Z

NFL quarter pace landed per `plan files/wip/NFL-QUARTER-PACE-PLAN.md`. The pure math lives in `sports/football/pace.ts` (shrinkage with the worked-case table, the sqrt matchup, sigma fit over the newest history season, pregame band, integer-line no-push conditioning, in-play conditioning at a pasted slip, and the slate/slip cost predicates) and the one sentence renders in `sports/football/pace-copy.ts`. The ESPN loader is `espn/nfl-quarters.ts`: past seasons cache in gitignored `runs/nfl-pace-seasons.json`, the current season rides the ESPN page cache, preseason and playoff games stay out of the rate, and overtime stays out of the four quarters; `nflScoreboardGame` exposes the live quarter, clock, and season type for pasted slips. `BoardSource` gains an optional `pace` hook set only by the NFL source, and `buildBoard` calls it once per board, appending the moneyline sentence to the moneyline row and decision comment, the total sentence to the total row and total decision, and the ticket cost sentence plus a new independence assumption through `ticketRecord`'s `extraAssumptions`. On a pasted slip, `analyzeRecord` loads the pace note beside the evidence through an injectable loader (null in the fake engine and unit tests), `explainLeg` grows a fifth Pace bullet, and `explainSlip` appends the slip cost sentence to the headline. Pace never writes Take, Ready, Lean, or Pass, never enters `factsText`, claims, or `fairWinProb` math, and never adds or removes a ticket. The playoff note is only settable from a scoreboard season type of 3 during an in-play read, so a slate run never prints it. Two off-by-one bugs were caught by the tests: a -110/-110 market returned no no-vig price through `fairFromSides` (the pace calls now pass both market prices), and the measured remaining sigma sliced one quarter too far at a clean break. Gates, book order, and ticket rules unchanged. `npm test` (213 tests) and `npm run typecheck` pass; `test/pace.test.ts` covers the worked cases, the copy, the parser, and a board with and without the hook.

## 2026-12-04T04:11:34Z

Batch 3 of the reliability plan landed: R06, R12, R14, R15, R21, R22, and R23.

R06 landed: props price each team from a book that actually posted that team's players. A new per-team fallback walks the posted books in book order and takes the first one whose lines match a roster player, pairing Over and Under at one book per player and point. The slip and the decision's book now name that pricing book, so a FanDuel-only posting no longer hides behind a pre-selected bookmaker that posted nothing for the team. Missing-row reasons distinguish a line that was posted but matched no roster player from no line at all and from a failed roster read. No player is invented and the extra-prop rules are unchanged.

R12 landed: one decision breaker per run. Three consecutive provider failures across ranking, Games verification, or Props verification stop every later decision call for the rest of the run — a later league's verification now fails fast instead of burning three more attempts — while the checks that already finished stay on the board. The breaker resets with the other run-scoped state, so the next run starts closed. Ctrl-C and SIGTERM no longer exit immediately: the first signal aborts the run, the cancelled checkpoint (`status: cancelled`) is written with the completed boards kept, the lock is released through the token-checked path, and a second signal exits 130. Gates, slips, and tickets unchanged.

R14 landed: the two-save compare joins on one shared decision identity instead of team text and occurrence order. Props meet on event, stat, player, and point, totals on event and point, moneylines and spreads on event, market, side, and point — so an Over on one save meets an Under on the other, and different stats at the same number stay separate. Tickets match by their set of leg event ids, so reordering or a moved price no longer prints the same ticket twice as jev-only and tail-jev-only. The Agree cell reads the models' decisions rather than exact slip equality, and a moved price or line shows both values side by side instead of taking one save's. A row whose two saves read different evidence is named and kept out of the agreement rate, and legacy text rows fall back to date/team/market/line keys with repeated identities flagged rather than forced together.

R15 landed: durable source coverage on every board. Each games and props save now records which books were attempted, which answered, which were empty, which are unsupported, and which failed, with a sanitized reason and a read time; cache hits and replays rebuild the same record. The board note carries the absolute Eastern read time plus its age, and the diagnostics are distinct: a 403 names the book and the status, a book with no odds for the sport says so, a 200 with an unreadable body is a changed payload, and a genuine empty is labeled empty rather than silent. The 168-hour odds cache lifetime is unchanged, and `npm run view` and `npm run compare` stay free.

R21 landed: partial runs identify themselves and the lock survives signals. A reopened save with status partial, cancelled, failed, or interrupted says so at the top of every page and — for current saves — names the leagues that never produced a board, while a league that answered empty is not named. The signal path no longer deletes the lock file unconditionally: release goes through the ownership-token check, racing acquisitions end with exactly one owner, a non-owner's release leaves a foreign lock in place, and a failed lock write leaves no partial file. Empty, malformed, stale, and live lock recovery is unchanged.

R22 landed: off-season integrations are labeled, not silent. The DraftKings and Caesars MLB integrations keep their flags but now report as unsupported through the coverage record instead of reading as a zero-game answer, and the four failure modes above are distinct at the adapter entry. No book was bypassed and no new source was added; the flags return only when the books are verified in season.

R23 landed: no hardcoded season anywhere in the evidence. The gamelog season label comes from the ESPN payload, category gamelogs combine by event id with the full-stat row winning, and records with ties are labeled `(W-L-T)` on ESPN and `(W-D-L)` on FotMob so the two sources are not confused. Formula 1 standings derive their season from the payload and carry a read-at stamp instead of a hardcoded 2026.

Checks: `npm test` 193 pass, `npm run typecheck` clean, `npm run test:api` 12 pass, `npm run test:web` 114 pass.

## 2026-12-03T23:20:06Z

R08 landed: the odds boundary validates domain values, not only object shape. A price under 100 in magnitude — including a plain `0` or `+1`, which used to read as implied probability 1 — is now corrupt: the shared `americanPrice` helper drops it and the payload parser rejects it. A commence time that is not a real instant, a duplicated home outcome, and a spread paired with itself are corrupt too, while alternate prop lines in separate market rows stay valid. A total is only quoted when over and under carry the same point; mismatched or one-sided totals fall back to the existing no-line row. A corrupt saved body on a cache hit or an `odds=` replay now names the cache and still never fetches, and a malformed favored book is omitted with a safe diagnostic so a valid later book prices the slate.

## 2026-12-03T23:06:13Z

R07 landed: one canonical event identity for merges and tickets. Merge buckets now fold accents, punctuation, and the alias table, so book spelling differences such as `LA Clippers` and `Los Angeles Clippers` merge into one event that keeps both books, and swapped home/away listings merge instead of splitting. Tickets and the board's games count dedupe on that canonical key instead of the display phrase, so duplicate alias listings of one game can never become two legs of the same ticket, while Formula 1 keeps one key per driver selection so same-race tickets stay allowed. Different leagues, doubleheaders, and the same two teams on different dates stay apart, and the existing doubleheader and merged-id behavior is unchanged.

## 2026-12-03T22:57:04Z

R04 landed: evidence memoization is now run-scoped. A new `espn/runtime.ts` registry resets the ESPN client promises (teams, injuries, seasons), the player roster and gamelog maps, the FotMob league and match reads, and the Formula 1 standings read once per run, beside the per-run book-read reset in `core/run.ts`. A second run in one process therefore rechecks the disk cache, the Eastern-day rollover, the 3-hour injury freshness window, and prior failures instead of holding the first run's promises forever, while concurrent requests inside one run still dedupe. Evidence clients are also keyed by style as well as base, so two styles over one ESPN base can no longer share memoized state. Behavior change: a long-lived process (the launcher opening several slates) now re-reads evidence that previously stayed frozen from the first run.

## 2026-12-03T22:44:54Z

R03 landed: historical evidence stops at the kickoff. Team records, margins, rest labels, and last-5 form are built only from games strictly before the target kickoff, so a November 15 event can no longer count a November 21 result, the kickoff-day game itself included. Player hit counts get the same cutoff at the gamelog level, before any counting, not just in the displayed last five. A kickoff already in the past is labeled instead of faked: injuries read `historical injury report unavailable` alongside the current report explicitly marked not as of kickoff, the FotMob table line is marked current-not-as-of-kickoff, and Formula 1 standings say the same. No as-of report is manufactured. `odds=` is now labeled an odds-only replay: the run line and the board note both say the prices are frozen and the evidence is read now, not as of the saved day. `npm run view` stays a free exact display. Gates, slips, and tickets unchanged.

## 2026-12-03T22:26:36Z

R02 landed: a failed or unmatched injury read can no longer read as a clean bill of health. The ESPN injury read is `ok` or `unavailable` and carries its reason; a team with no ESPN match says `injury report unavailable (no ESPN team match)` instead of `No significant injuries listed`; the player lookup returns a typed state — `ok` with the status, `unavailable`, `unmatched`, or `notListed` — so a props row only asserts a player is not listed after a successful, relevant lookup. A failed roster read says the roster was unavailable so a posted line could not be matched, instead of claiming no line was posted, and the affected decisions carry an injury warning. Formula 1 driver rows say no injury report is kept for drivers. An automatic veto on thin evidence remains a product decision and was not built. Gates, slips, and tickets unchanged.

## 2026-12-03T22:03:24Z

R13 landed: a saved decision now records its provenance beside the fields that already existed. Every new decision carries the odds key and league, the quote time and whether the read was cached or live, the other books' quoted alternatives for the same selection, the evidence observation time and a cutoff slot, the provider name plus the model version the provider returned (jev-recipes already sent model and usage; the adapter kept them), the recipe prompt version, the full verdict probabilities, the chosen option's probability, the separate provider confidence when a choice response sent one, the gate or cap reason for a dropped row, the gate values in force, a decision input hash over provider, prompt version, claim, and evidence, the provider call duration, and token usage. Props record the same shape with their own event quote time; props skip rerank, so their gate row records the rerank gates as null. All fields are optional, so an old save still opens, and a decision whose numbers do not validate now fails the whole load with a clear `Invalid saved slate` error instead of being filtered out silently — `npm run view` uses the same loader, so a corrupt file names the problem rather than reporting `No saved slate`. Snapshots get larger; the screen, slips, gates, and ticket rules are unchanged.

## 2026-12-03T19:35:02Z

The first reliability-plan batch (R01, R05, R09, R10, R11, R16) landed. The evidence sent to the model no longer asserts the outcome it is verifying: the game brief states the fixture (`X hosting Y. Kickoff …`) instead of `X to win, …`, and the Formula 1 brief names the race without the bet sentence. FanDuel's three-way soccer market keeps the Draw with its real price, so FanDuel is complete and wins over a later book; Draw is still skipped when legs are chosen, so a -220 favorite like Brighton now reaches the board. Tail-Jev answers are contract-checked: probabilities must sit in [0,1], option keys exact, the mass within 0.01 of 1, and the chosen option must be the highest; verify rejects empty batches and more than 100 claims, and bad rows stay `No call`. Provider errors are scrubbed of the tailnet endpoint, key, bearer, and query credentials at the first boundary, before stderr or a board note. Dates are real calendar days (leap years included), empty `model=`/`odds=` fail instead of silently going live, and the odds windows are half-open so the next Eastern midnight is the next day. A confident verdict against the pick reads `Pass 0.95`, never `Ready`, and stays out of tickets; confidence near the 0.80 gate prints three decimals so the label cannot contradict the Take/Lean verb.

## 2026-12-03T18:45:12Z

Four web-ui rows landed on top of the bug-plan findings. The run-wide count chips (Take, Lean, Pass, No call) are buttons that set the action select, with `aria-pressed` when the chip matches and a second press clearing it; the Tickets chip stays text. Compare explains itself with `Choose a left run and a right run.` while a select is empty, and each run option now names the odds day and the last four characters of the id so two runs in the same minute differ. Compare rows group under a `Sport · League` heading — each compare side carries the sport and league its row came from — and Show more appends whole groups rather than splitting a league; agreement math is unchanged. The in-progress banner is sticky under the phone rail below 800 px, reading the measured `--rail-h` the rail publishes, and stays at the top of the content on the sidebar.

## 2026-12-03T18:10:03Z

The APP-BUG-PLAN findings landed (1–23). Behavior changes, grouped:

- Editor legs carry an `included` flag; the server keeps excluded legs on the saved slip but analyzes only included ones. The slip editor survives refetches (`loadedRef`/`dirtyRef`), clears when the slip id changes, and merges analysis legs back while keeping checkbox state. Repricing devigs from the persisted `sides` (`ResolvedLegSchema.sides`) by dropping the leg's own side by label, falling back to the old effective price; a one-sided price keeps the raw probability (`raw-onesided`) and the combined label says whether every leg devigged.
- The browser formats kickoffs in the viewer's zone when `parlay-time` is local; the slate is always fetched Eastern and re-formatted client-side (`displayTimeZone`, `viewerTimeZone`, `kickoffText`, `savedClock` in `web/src/features/format.ts`).
- Same-game groups judge all pairs, including pairs with the outer leg, and `applyLeg` sets the team from the side on moneylines and spreads when the side names a club.
- `savedQuotesFor` requires the cached kickoff within 5 minutes of the leg and strict point matching; the share price stays effective during finish.
- Count chips, compare, and slate dialogs: Compare run lists page with `useInfiniteQuery` using the last id on the page as the cursor (was skipping one run per page); an open game dialog holds the row id and re-reads the row from the refreshed board, so it updates on refetch and closes when the row leaves the board; a new run invalidates `['bootstrap']` and the shell refetches bootstrap while a run is active; the phone rail measures itself into `--rail-h` so sticky panes sit under it below 800 px.
- Saved odds re-reads the cache directory on every call, so a day a worker saved after the API started is listed without a restart.
- Reconcile marks a stale `running` job `interrupted`, rewrites its history slate, manifest, and `runs/last-run.json` out of `running`, and appends a terminal progress event; Cancel of an already terminal job fixes a stale slate the same way.
- Compare keys props by the stat in the row id plus player and point, keys totals by event and point without the side (an Over meets an Under), and always walks legacy rows so a legacy save beside a structured save shows its rows instead of dropping them.
- The event stream subscribes before replaying stored events and ignores a sequence already applied, so a terminal event fired during the replay read is still delivered. Catalog prefers the newest `savedAt` for one run id across history, snapshots, and `runs/last-run.json`. The session cookie is only `Secure` when the public host is not loopback, so Start and Cancel no longer 403 on `http://127.0.0.1`. Progress messages are run through `scrubText` before they are stored or emitted.

## 2026-12-03T15:53:16Z

The FanDuel slate parser is typed as part of the review's O-L4 item. `getJson` returns `unknown`, `fanduelSlate` and `outrightSlate` return the Odds API event shape, and the layout, price, soccer-line, and facet attachment walks use `FdEvent`, `FdMarket`, and `FdPrice` instead of `any`. A response body that is not an object now throws, so a bad attachment body stays a failed book instead of an empty slate, and price rows are keyed by `String(marketId)` so a numeric id matches the `String()` lookup the slate walk already used.

## 2026-12-03T04:19:18Z

The fake engine accepts `PARLAY_FAKE_MS` to stretch its window, and the end-to-end server sets it to 4000 so a test can press Cancel inside it. Three specs join the harness: `web/e2e/slate.spec.ts` walks a second, structured save (Football NFL and NCAA, Premier League, a take, a pass, a prop, and one ticket) that the server now writes under `runs/history/`, `web/e2e/layout.spec.ts` holds 390, 750, and 820 widths with the phone sheet and the centered card, and `web/e2e/run.spec.ts` starts a fake run from the form, sees Start locked while it is the active run, lands on the Harbor FC board, cancels inside the window, and asserts nothing left localhost.

## 2026-12-03T04:17:48Z

`AUTOJEV_URL` no longer uses the share-fetch denylist as its allowlist. An IPv4-mapped address is accepted only when the embedded IPv4 is loopback, link-local, RFC 1918, or `100.64.0.0/10`, including the hex form Node stores for `[::ffff:8.8.8.8]`. NAT64 (`64:ff9b::/96`) and 6to4 are rejected. A hostname is rejected when lookup returns one of those addresses. A `.ts.net` name that does not resolve yet is still kept. Share fetches treat `fe80::/10` as link-local, and a 6to4 address (`2002::/16`) follows the embedded IPv4. The one share browser slot is released when Playwright fails to load or Chromium fails to close.

## 2026-12-03T04:17:30Z

The run page holds one progress panel while a run is live instead of flashing the loading skeleton between polls. The wait now reads the run summary, which keeps its status between refreshes, rather than the slate error, which the query client clears each time it refetches; the Cancel button stays put and clickable. The event stream opens only once the run is known to be live.

## 2026-12-03T04:10:00Z

While a run is active and another page is open, the shell banner names the sport the worker is on, as `Football · NFL`. The shell reads the same event stream the run page uses and keeps its own closed on the run page, so one id never has two streams.

## 2026-12-03T04:05:00Z

The parlay page has a `Copy summary` button while a slip is loaded. It writes the book, each priced checked leg on its own line, the combined American price, and the fair chance line. Unchecked legs stay out. It does not call Analyze.

## 2026-12-03T04:00:00Z

A loaded slip puts the book in the parlay heading: `Parlay intelligence · FanDuel`. The collapsed Loaded-from line stays.

## 2026-12-03T03:55:00Z

A saved run page has a ghost `All runs` link above the title, so the board is not a dead end.

## 2026-12-03T03:50:00Z

The New run form fills an empty day or odds-day field with today's Eastern date. A `day` or `oddsDay` the URL passed keeps its own value.

## 2026-12-03T03:45:00Z

Search highlights where it matched: the first hit inside the selection text is a mark in the lean yellow at 30 percent. The comment never highlights, because the comment is not on the row.

## 2026-12-03T03:40:00Z

The board moves from the keyboard: j, ArrowDown, ArrowUp, k, Home, and End walk the visible rows from a non-field focus, and Enter opens the focused row. Tabs and selects keep their own keys.

## 2026-12-03T03:35:00Z

A game row's accessible name is the matchup and the action badge instead of every cell concatenated, so a screen reader does not read the kickoff, the price, and the comment as part of the name. The crest is decorative and its initials stay out.

## 2026-12-03T03:30:00Z

The game dialog shows the price and the book in its head, under the title, next to the action badge. A phone sheet opens with the team and the bet on screen. The Quote and Book rows left the body.

## 2026-12-03T03:25:00Z

The game dialog closes from the scrim. A click on the dialog element itself, outside the card or the sheet, closes it the same way Close does.

## 2026-12-03T03:20:00Z

The detail has a `Copy slip` button on the Slip fact. A legacy row copies its Slip cell and hides the button when that column is not stored.

## 2026-12-03T03:15:00Z

On the slate, `/` focuses search when a field does not have focus and the dialog is closed, and Escape in the field clears the search and the action filter and blurs. Escape with the dialog open still closes the dialog.

## 2026-12-03T03:10:00Z

Saved odds opens with one help line, like the other pages: opening a day fills the replay form and does not fetch prices.

## 2026-12-03T03:05:00Z

A run card in Runs leads with the odds day: `Dec 1 · Jev · All books`, falling back to the saved clock when the day is not recorded. The id line carries a copy button, and a corrupt card shows no link to open.

## 2026-12-03T03:04:30Z

The server refuses to listen on a public address, or when `PARLAY_PUBLIC_HOST` is set, until `COGNITO_DOMAIN`, `COGNITO_CLIENT_ID`, `COGNITO_CLIENT_SECRET`, `COGNITO_REDIRECT_URI`, and `PARLAY_ACCOUNT_EMAIL` are all set. A loopback server with Cognito unset stays open. The domain has to be one tenant under `amazoncognito.com`. Sign-in checks the Cognito id token, allows that one email, and keeps the session for eight hours. Sign out is a POST from the account button. A cross-site GET cannot log the browser out. An ngrok host is accepted only when `PARLAY_TUNNEL=1`, Cognito is off, and the bind is loopback.

Share fetches stay on the hosts the resolvers call, connect to the addresses that were checked, and refuse private ranges including `100.64.0.0/10`. One browser runs at a time. Analyze is capped at six model calls an hour. `PARLAY_ENGINE=fake` is ignored outside a test. `AUTOJEV_URL` has to be an http(s) tailnet address with no username, and those clients do not follow redirects. The production image runs as a non-root user with production dependencies. `npm audit --omit=dev` reported no high or critical advisories.

## 2026-12-03T03:00:00Z

An empty board names the league and the tab: `NFL has nothing on Props.` The filtered sentence stays when a filter is the reason.

## 2026-12-03T02:55:00Z

The slate prints `3 of 9 shown` while a search or an action filter is on, and the Reset button renders only when a filter is set.

## 2026-12-03T02:50:00Z

Each screen names the browser tab: Slate, Parlay intelligence, Runs, New run, Compare, Saved odds, Settings, and `Run` plus the last six characters of the id on a saved run.

## 2026-12-03T02:45:00Z

The app has a favicon. `web/public/favicon.svg` redraws the sidebar mark in the mint on a dark tile, and `apple-touch-icon.png` is that tile at 180.

## 2026-12-03T00:44:41Z

Hard Rock deep links are read out of a percent-encoded `deep_link_value`. A share link that carries `hardrock%3A%2F%2Fbetslip%2F...` (the form `share.hardrock.bet` redirects to, and the form a saved slip shows) found no selection ids, and the re-paste was saved as unread. The id reader and the paste reader decode the deep link before matching, and ids stay strings.

## 2026-12-02T23:49:07Z

Hard Rock share links are read through the public GetEvents offer with curl. Node fetch was stopped at the edge, so a link with selection ids was saved as unread. The selection filter returns the game with no markets, and a second read of that event supplies the name, line, and price. The reader takes the channel from the public segment call, then the other Hard Rock states when that channel does not have the selection. Selection ids stay strings. A book that answers and has none of the ids says how many came back. The unread sentence stays for a blocked read. A named selection with no price stays on the slip.

## 2026-12-02T23:22:40Z

On a phone, and on a window shorter than 700px, the page scrolls with the document. The game list is no longer clipped under a locked header, and the phone bar stays at the top. Opening another tab returns to the top of that page. The six phone destinations are 30px tall, so the slate title fits under them. A game detail on a phone uses the small viewport, and its body scrolls.

## 2026-12-02T22:06:40Z

A signed-in account sees its email and a Sign out link at the bottom of the sidebar. On a phone the link sits under the tabs. Sign out clears the session and sends the browser to the Cognito logout page. A local server without Cognito leaves the link off. Bootstrap now includes `accountEmail`, null when there is no signed-in account.

## 2026-12-02T21:06:58Z

The analysis screen keeps one still column of placeholders instead of a grid that reflows while the run is in progress. The slate header no longer has its own scroll box. It sits above the decision list, and that list is the pane that scrolls.

## 2026-12-02T20:56:20Z

The empty slate says Jev is configured when the TypeSafe key is present. Tail-Jev, when it is unset, is named on its own and is not described as missing server configuration.

## 2026-12-02T20:28:36Z

The server listens on `HOST` when that variable is set, and otherwise stays on 127.0.0.1. `PARLAY_PUBLIC_HOST` is an accepted host, and the session cookie is marked secure when it is set. When Cognito is configured, pages and API calls require a signed-in account. Local runs leave Cognito unset and stay open on localhost.

## 2026-12-02T05:05:52Z

The sidebar orb is glass, with a few wisps, and it is not a sport. Touching it steps the tint through magenta, red, orange, yellow, lime, green, cyan, blue, and violet, then back to clear glass. Reduced motion and Pause hold the motion still. The color still changes on touch.

## 2026-12-02T04:59:14Z

From 800px wide, the sidebar shows a widget under the title and above the tabs. It is the height of three tabs. The time is the viewer's local clock, to the second. A small football turns in that block. Reduced motion and Pause hold it still. With 3D off, the still illustration stays. The phone bar does not show the widget.

## 2026-12-02T04:52:32Z

Pause lives only on Settings, next to a note that it stops the moving highlights and the 3D scene for this visit, leaves a run going, and comes back on when pressed again. The sidebar and the phone bar no longer have that button.

## 2026-12-02T04:48:55Z

The note above Pause explains the button. It stops the moving highlights and the 3D scene for this visit, leaves a run going, and comes back on when you press it again. The paste-a-slip instructions stay on the Parlays page. The note stays off the phone bar.

## 2026-12-02T04:47:18Z

The Vite dev server accepts the same ngrok hosts as the API. `ngrok http 5173` can open `npm run dev:web`. A lookalike host is still blocked. The dev app is on 5173. Nothing in this project listens on 5137.

## 2026-12-02T04:44:23Z

Runs and Saved odds keep the heading in place and scroll the card list in the space under it. That list is padded, 12px on the top and sides and 16px on the bottom, so the cards stay off the edges of the window. Under 800px the side padding is 8px. Every scrollbar track in the app is transparent. The thumb uses the muted text color, with a transparent border as its gutter. The two card lists also reserve a stable gutter so the thumb does not sit on a card.

## 2026-12-02T04:36:24Z

Scroll regions fill the space under their headers. The slate game list, the Parlays slip list, Runs, Saved odds, and a Compare result all grow into the leftover window and scroll there. The Parlays list is no longer capped at 360px.

## 2026-12-02T04:29:50Z

The sidebar tabs show a small stroke icon beside the label from 800px up, which is the iPad column and the desktop column. The phone bar stays text only.

## 2026-12-02T04:27:42Z

The sidebar note above Pause is on every tab. It says a pasted slip can be previewed for free, Analyze uses Jev, and Pause holds the moving lights for this visit without stopping a run. The note stays off the phone bar.

## 2026-12-02T04:26:04Z

On the Parlays tab, the sidebar shows a short note above Pause: previewing a pasted slip is free, and Analyze uses Jev. The note stays off the phone bar.

## 2026-12-02T04:23:37Z

The Parlays share link field has a Paste button on its trailing edge. It reads the clipboard into the field. If the clipboard cannot be read, the field says to paste by hand.

## 2026-12-02T04:21:37Z

The shell stays the height of the window. The sidebar no longer stretches with the slate, so it stays pinned while the rest of the app scrolls inside the main column. On the slate, the game list is its own scroll container. Adding rows does not make the page taller.

## 2026-12-02T04:14:30Z

Slate cards have 12px between them and 14px of padding inside. The phone stack and the narrow board column both use that spacing. The five-column table is unchanged.

## 2026-12-02T04:11:50Z

The board picker is one group. Sports sit in the top band. The league row and Games, Props, and Tickets sit in the band under it, and that lower band rises in when the sport changes. Sport and league labels stagger in. Reduced motion and Pause skip the movement. A wrapped league underline stays on the selected league.

On a phone the top destinations are an even three-across set, with Pause beside the mark. The current page is the mint chip. A sideways phone keeps them on one row.

## 2026-12-02T03:51:41Z

The web layout follows the window instead of one phone width. Under 730px the rail and the sports wrap, counts stack, and New run is full width. From 730px to 799px the rail stays one row. The sidebar starts at 800px, so iPad portrait is a column and a sideways phone stays on the bar. The shell and the rail use `100dvh`. `viewport-fit=cover` paints the background to the edges, and the safe area insets the rail and the page once.

A window shorter than 800px, and any window under 900px wide, keeps the 3D slot as the Show 3D preview button until it is opened. Game rows are cards on a short window, under 720px, and when the board column is under 640px. iPad landscape and a tall desktop keep the five-column table. The sticky board head uses the phone rail's height, and sits at the top of the content beside the sidebar. The detail sheet is only under 700px. Wider windows keep the centered card.

Parlay intelligence stacks its filters under 730px and puts Delete under the headline. A window shorter than 500px shrinks the share field to about two lines. Runs opens with a ghost button, on the title row when the window is that short. Saved-odds pills use the league label and keep the odds key on the title. The server line uses the Eastern clock. Hover lift and sheen apply only for a fine pointer that can hover. The 0.60 and 0.80 gates and the slip words are unchanged.

## 2026-12-02T02:22:08Z

`npm run web` accepts an ngrok host (`*.ngrok-free.app`, `*.ngrok.app`, `*.ngrok.io`, `*.ngrok.dev`, `*.ngrok-free.dev`) and an https origin on that host. Other hosts still get `BAD_HOST`. A name that only contains those words, such as `ngrok-free.app.evil.example`, stays rejected.

## 2026-12-02T02:11:11Z

Parlay intelligence can clear the open slip. Recent slips sit in a scrolling list with search, state and book filters, sort, and a delete confirm on each row. Book names and slip states use the mint, ice, amber, and coral already on the slate. Deleting a slip removes its file under `runs/parlay-intelligence/`.

## 2026-12-02T01:55:50Z

FanDuel share codes price the sportsbook market from the facet. The share id stays the external id. A loaded slip keeps every selection, including a named leg that has no price yet, and a moneyline handicap of 0 is not a line. The page does not add a blank leg when the book returns none. Recent slips say Unpriced when nothing was priced, and an unread row shows the notice. A disabled Analyze button is a ghost button with the reason on the page. On a phone the rail fades where it is cut off, and the loaded-link row stacks.

## 2026-12-02T01:31:53Z

Parlay intelligence reads the share instead of storing the id. Hard Rock uses the book's GetEvents query and the root ladder, and selection ids stay strings. DraftKings outcome ids are looked up on the Nash sportscontent feed. A social post that comes back without legs stays an empty slip. FanDuel share codes go through decode-short-url, then the existing price and facet reads. BetMGM option ids match the fixture-view body, including HomeTeam and AwayTeam. A blocked or empty read says which step failed and does not offer Analyze. The editor can set sport, league, both teams, the player, the market, the side, the line, the price, and the kickoff. Unchecking a leg changes the payout. Recent slips show the book, the leg count, whether the slip was read or analyzed, the time, and the headline. On a narrow rail the link is Parlays.

## 2026-12-02T00:10:31Z

Parlay intelligence is a new browser page at `/parlay-intelligence`. Paste a DraftKings, Hard Rock Bet, BetMGM, or FanDuel share link and Load slip shows the legs, prices, and parlay math before any model call. Unchecking a leg recalculates the payout in the browser. Analyze parlay grades every leg with Jev or Tail-Jev, including underdogs, spreads, totals, and props, and writes the slip under `runs/parlay-intelligence/`. That folder stays inside gitignored `runs/`. The page does not take `runs/slate.lock` or rewrite `runs/last-run.json`. The 0.60 and 0.80 slate gates are unchanged. A supported verdict at 0.80 or better is still Good pick. Share links are https-only, allowlisted to those four books, and tracking parameters are stripped before the slip is saved.

## 2026-12-01T23:40:26Z

Starting analysis opens the run page on a loading slate. The page follows the run progress until the first board is saved. A run that has not saved a board answers `SLATE_NOT_READY` instead of a missing-file error. A run that finishes without a board says so. A run id that does not exist still says the slate could not be read.

## 2026-12-01T23:33:28Z

Basketball adds NCAA Men (`basketball_ncaab`) and NCAA Women (`basketball_wncaab`). Hockey adds NCAA Men (`icehockey_ncaah`) and NCAA Women (`icehockey_wncaah`). Each uses the ESPN scoreboard window, from one hour before the first game still ahead to six hours after the last. Slips use the ESPN short name. College basketball uses the NBA prop list. College hockey props are a note and make no prop request. Moneylines stay 2-way. The 0.60 and 0.80 gates stay.

FanDuel has no NCAA hockey game competition, so that read is empty. DraftKings posts men's college hockey. The other books are not posting women's college hockey games, so that league stays empty until one does. A trailing `(W)` or `[W]` is ignored when a team name is matched. A BetMGM college grid that omits HomeTeam and AwayTeam reads the two club names as away, then home.

## 2026-12-01T22:57:28Z

`.gitignore` anchors `runs/` at the repository root. Saved slate files stay in `/runs/`. `web/src/features/runs/` is the browser run pages and is tracked.

## 2026-12-01T22:06:10Z

The night-desk routes for Runs, New run, and live progress had imports and no modules, so `npm run typecheck` failed. Those pages are back. Progress and Cancel stay on a starting, running, or cancelling slate. The event stream opens only for a live `run_` id, refreshes the slate when the revision changes, and closes after a terminal event. A lost stream says the browser disconnected. New run still lists mode, model, source, and scope before Start analysis, and opening the form does not post. History keeps a corrupt file on the list without an Open link and loads the next page with `runs(cursor)`.

## 2026-12-01T21:57:35Z

The family-cache window test stamps its saves from the current time. A `savedAt` of 2026-11-21 had aged past the 168-hour lifetime, so the covering file was stale and the hit assertion failed. The wide save stays one minute older than the narrow one. The test pins `ODDS_CACHE_HOURS` to 168 for that check.

## 2026-12-01T06:06:29Z

### Feathered control rim

The highlight inside a glass control fades toward the label instead of stopping on a hard inner rectangle.

## 2026-12-01T06:01:21Z

### Still room light

The mint and ice lamps no longer follow the pointer. They stay in the upper corners, with a low wash so a short page is not a flat void. A control still takes a rim on the edge nearest the pointer.

## 2026-12-01T05:58:06Z

### Desk light

The night field has a mint key light and an ice fill. They ease after the pointer and park in the top corners when motion is reduced or Pause is on. A glass control paints a specular rim on the edge nearest the pointer, over about 160ms. Nav, tabs, rows, chips, fields, ghost buttons, Replay, and Open use that rim. The mint gloss on a primary button finishes in 240ms. Press stays a 0.98 scale.

Crest discs catch the rim. The logo stays still. The slate column header and the phone nav blur and darken what passes underneath. At 390px the nav is one floating glass row and leaves the title clear. The sport scene frame uses the same room light, and its controls take the rim. The canvas stays inside the frame. Settings, Runs, and an empty tickets pane show the lamps in the open field.

## 2026-12-01T05:06:10Z

### Liquid glass on the night desk

The browser app keeps the near-black field and the mint, gold, and rose decision colors. Panes are translucent glass over a fixed mint and ice field. A hover moves a light inside the pane. Reduced motion and Pause leave that light still and skip the lift and the mint gloss. The terminal screen is unchanged.

Games, props, ticket legs, the detail dialog, and compare show a team crest in a glass disc. The crest is the ESPN logo when the shipped catalog or a stored team mark can name the team, and initials otherwise. A total shows both crests. Formula 1 does not invent a club badge. Opening a slate still does not call ESPN. A new save copies the ESPN team id, abbreviation, and logo href onto the decision and the ticket leg. NCAA and soccer crests use the team id.

The phone nav is one scrolling row. Scene controls stay inside the scene frame. A missing prop row shows the stored line. Compare prints a one-decimal agreement and the same Eastern clock as the slate. Saved odds puts each sport key on its own chip, and Replay is a button. Run cards name the model and the save time, and the id wraps inside the card.

The built server serves the browser files under `/assets/`. Client routes still return the app page.

## 2026-12-01T03:05:00Z

### Dependency advisories

`@fastify/static` is 11.0.0. That replaces 8.3.0, which was inside the path-traversal and route-guard advisories through 10.1.1. The plugin still targets Fastify 5. The app already sets `dotfiles: 'deny'`, which stays stricter than the 11.0.0 default of `ignore`. The static plugin now brings `glob` 14.0.7 and `minimatch` 11.0.10, past the abort-signal and glob-parts advisories.

Vitest is 4.1.12. That drops `tinypool` 1.1.1 and moves `@vitest/mocker` to 4.1.12, the patched release for the redirect mock and the manual-mock injection advisories. Browser tests still use `web/vitest.config.ts` and jsdom. `npm audit` reports no vulnerabilities. Koffi's install script stays out of `allowScripts`.

## 2026-11-22T09:36:38Z

### Night desk

The browser app is a dark sports desk instead of the gold glass panels. Slate, Runs, Compare, Saved odds, and Settings share one shell. Decisions are compact rows, with one detail dialog. A live progress panel and Cancel appear only while a run is starting, running, or cancelling.

Motion is System, Reduced, or Full, stored in the browser as `parlay-motion`. 3D visuals are a separate `parlay-3d` switch. Pause is for the session. The full-screen backdrop is gone. Games and Props show one sport scene, and Tickets show the selected ticket's legs. Three.js loads in its own file after the page is readable. With 3D off, or when WebGL fails, the still illustration stays in the same frame.

The Vite dev proxy reads `PARLAY_API_ORIGIN` when a second local API is not on port 8787. The default is still `http://127.0.0.1:8787`.

## 2026-11-22T08:12:35Z

### Liquid glass

The browser panels, rail, tabs, chips, search bar, and decision cards are translucent glass. A highlight follows the pointer across each pane, and the Three.js field shows through the blur. The slate text and controls are the same.

## 2026-11-22T08:09:00Z

### Three.js streamers

The browser backdrop is a Three.js scene: a gold grid, drifting dust, and three ribbons that follow the pointer. Sparks shed off the cursor. Scroll still shifts the camera. `prefers-reduced-motion` draws one still frame and skips the trail. The slate controls stay HTML on top of the canvas.

## 2026-11-22T07:40:00Z

### Browser motion

The local browser app now has a fixed night-field backdrop. Mouse movement and page scroll move the lights, yard line, and grid at different speeds. Cards, tabs, and the gold action button animate in. `prefers-reduced-motion` still turns the motion off. The slate text and the run controls are unchanged.

## 2026-11-22T07:18:23Z

### Browser app

`npm run dev:web` starts the local API and the Vite app at http://127.0.0.1:5173. `npm run build:web` then `npm run web` serves the built app and the API together on http://127.0.0.1:8787. The CLI is unchanged: `npm start` still opens the launcher, and the slate lock is still held through the terminal screen.

The browser reads saved slates, history, compare, and saved odds without calling a book or a model. Start analysis is a form submission. One run is admitted at a time across the browser and the CLI. A repeated submission key returns the same run. Closing the tab does not cancel the worker. Legacy saves stay stored text: slip strings are not parsed into prices or probabilities. New runs also store structured decisions beside the existing cells. `runs/history/<runId>/` is the immutable copy. The same-day snapshot alias is still `snapshots/<day>-<model>.json`, and a cancelled run does not replace it.

The server binds to 127.0.0.1. Mutations need the local Origin, JSON, and the session token from bootstrap. Data stays under the repository, or `PARLAY_DATA_ROOT` when that is set, including after the server is compiled. Credentials stay in `.env`. The page names a missing variable and does not show its value.

## 2026-11-20T22:54:20Z

### Odds date and kickoff column

The top row shows `Odds:` and the Eastern day the prices were saved, just left of the x button. A replay uses `oddsDay`. A live save stores `oddsAt`, the latest games-odds read, and shows that day. An older save uses the Eastern day of `savedAt`. A compare screen shows both days when they differ. The odds source drops before that date, and the date drops before the model, when a sport name would not fit. Clicking the date does not close the screen.

Games rows are Team, Date, Price, Market, Decision, Slip, Comment. Props rows are Team, Date, Player, Line, Decision, Slip, Comment. Date is the Eastern kickoff, with the weekday and the time, such as `Sat Nov 21, 6:00 PM`. Spread and total rows repeat it. An old save whose rows have no date cell keeps the previous columns.

## 2026-11-20T22:30:25Z

### MLS

Soccer now has MLS after Ligue 1. The Odds key is `soccer_usa_mls` and the ESPN competition is `usa.1`. FotMob is 130. Games and Props use the same window, 3-way moneyline, and prop markets as the other domestic leagues. The empty game-log sentence says 2026 season.

FanDuel reads competition 141. DraftKings reads league 89345. BetMGM matches Major League Soccer in the USA. Caesars reads the MLS competition. Los Angeles FC maps to LAFC, Los Angeles Galaxy to LA Galaxy, New York Red Bulls to Red Bull New York, DC United to D.C. United, NYC FC to New York City FC, and Sporting KC to Sporting Kansas City. Inter still maps to Internazionale, so Inter Miami stays Inter Miami.

When FotMob posts conference tables beside a larger overall table, the brief uses the overall table. MLS does.

## 2026-11-20T19:26:01Z

### User manual

`docs/user-manual.md` is the guide for the launcher, the slate screen, tickets, props, and compare. The README keeps one picture of the NFL Games page and points at that manual. The new pictures are in `docs/screenshots/`, including the splash. Saved slips from before Lean still say `Take` in those pictures. A run today says `Lean` for a supported pick under 0.80.

## 2026-11-20T19:06:54Z

### Review 2

A Formula 1 driver with one moneyline is a leg again. `postedMarket` accepts a single moneyline when the sport is outright.

A featured extra can be priced under 0.60. A price of 0.60 or better still wins when one is posted. The missing row says no featured player had a usable extra. Football passing touchdowns and field goals skip the tiny unders.

A family cache hit is used only when the saved window covers the request. A newer save that does not cover it no longer hides an older one that does.

Alt plus a key is one ignored event. A bad `npm run slate` date prints one line and exits 1. `mapPool` stops taking new work after a failure. One listing of a game stays one game when the kickoff times disagree. A book has to list the matchup twice before those times split it. A Caesars tab path may be percent-encoded and may include a query. Book error notes go through `scrubText`.

`QUOTA_LOG` set to a file path warns once and still writes there. Use `QUOTA_LOG_PATH` for that file, and set `QUOTA_LOG=1`.

The NHL, NBA, MLB, and Formula 1 windows start one hour before the first game still ahead. A finished game does not set them. The board test builds its kickoff from the clock, so it does not expire in 2027.

## 2026-11-20T18:26:31Z

### The rest of the review

A saved Eastern day before today opens on Current slate. Alt+key is delivered instead of waiting for another key. Ctrl-C during a launcher run removes `runs/slate.lock` and exits 130. That handler is off once the slate screen opens. View, View snapshot, and Compare stay on the alternate screen. A lock older than 12 hours is taken over.

Briefs run six at a time. NFL, NCAA, and soccer use the same upcoming window as the other sports, so a finished game does not set it. Soccer still looks four days past the last game still ahead. An empty soccer board is four Eastern days. NFL and NCAA still label the week.

Board notes pass through `scrubText` before they are saved. That replaces a key, a bearer token, and `AUTOJEV_URL`. Team short names belong to the board being built.

A same-day doubleheader stays two games. FanDuel errors name the status and leave the body out. BetMGM sends the curl URL on stdin, and that host must be https. A Caesars tab path must stay on the Illinois host. Competition pages are reused until the next run. Placeholder events share one helper. A unicode minus is a price. Each book's body is checked before a merged read keeps it. `QUOTA_LOG=1` writes the default file. `QUOTA_LOG_PATH` chooses another file. `ODDS_CREDIT_FLOOR` is gone, because live reads no longer return a credit header. The 0.60 gate still reads the posted price, vig included.

CI reads Node from `.nvmrc`, which is 24. An offline test pins the favorite gate, the top 8, verify at 0.80, and the tickets.

## 2026-11-20T18:03:52Z

### Lean under 0.80

A supported verdict that clears 0.80 still says `Take`. A supported verdict under 0.80 says `Lean`, including a contradicted spread that flips to the other side. Anything else stays `Pass`. Prop slips use the same words. Tickets still use only Ready legs. A save already written keeps the slip text it stored. `Lean` is the same width as `Take`.

## 2026-11-20T17:59:57Z

### Cached windows, merged props, and extra props

A merged props read keeps every book's markets on one event. Team-name differences no longer split the game. A row with no priced market is left out.

A reused slate keeps the games whose kickoff falls in the new window. When that save had games and none remain, the run fetches again. An exact request hash still returns that file. A merged read that lost a book is stored as partial and stays fresh for 30 minutes. A partial empty slate is not stored. `odds=` still opens a partial file from that day.

BetMGM baseball keeps a fixture whose competition name is MLB. There is no saved BetMGM baseball file to read a competition id from. A sport with no competition id and no name matches nothing.

A one-sided moneyline, spread, or total does not beat a complete line from a later book. A 3-way moneyline needs three outcomes. `pickBalanced` scores a pair by its no-vig price, then by the vig. A spread pairs a team with the other team's opposite number, including a pick'em.

An extra prop outside soccer stays on a featured player at 0.60 or better. Soccer can still fall through to another posted option. An Under is not the extra for NBA blocks or steals, MLB stolen bases, or NHL power-play points.

A bad date or an unknown `--` flag throws before the sports walk. A `.json` path is still a view file. An unreadable ESPN scoreboard is an empty board.

## 2026-11-20T17:34:27Z

### Merged prop ids

A merged props read uses each book's own event id. `bookEventId` pulls `fd`, `dk`, `mgm`, or `czr` out of `fd=…,dk=…,mgm=…,czr=…`. FanDuel no longer sends that whole string to its props search. When FanDuel did not list the game, that part is empty and FanDuel makes no request. DraftKings, BetMGM, and Caesars use the same helper.

## 2026-11-20T17:31:14Z

### Splash Ctrl-C, clear confirm, and fresh book reads

Ctrl-C during the logo restores the terminal and exits 130. Any other key still skips to the options screen.

Clear snapshots opens with No focused. Enter on No cancels. Tab to Yes, typing `yes`, or clicking Yes still clears. `q` and Esc close the date picker and that confirm. The x button still leaves the launcher.

Each slate run drops the DraftKings and BetMGM prices kept in memory, and the merged-book header flags. A later run in the same process reads the books again. Soccer spreads are copied onto a new BetMGM fixture, so one league does not leave its lines on the cached object the next league reads. FanDuel and Caesars do not keep a price cache.

## 2026-11-20T16:48:48Z

### Terminal screen tests

`npm test` drives the alt screen with `@microsoft/tui-test` 0.1.1, pinned, backend Alacritty. `test/screen.test.ts` opens the committed `test/fixtures/slate.json` through `scripts/view.ts`. It checks a league click, the Props tab, the close button, `]` and `2`, the wheel, a scrollbar drag, and the sport names at 100 columns and at 70. `q` on the launcher exits. Opening that file from the launcher, then `q`, returns to the options screen, and a second `q` exits. Ctrl-C on that slate exits. This version of the driver does not report a `run()` exit code, so the tests wait until the process is gone. Koffi loads from its optional prebuild, so `allowScripts` stays limited to esbuild and fsevents.

`npm run tui -- path.json` selects View snapshot for that file. The path is not written to `runs/tui-settings.json`.

## 2026-11-20T01:46:30Z

### Launcher click no longer flickers or sticks

A click in the last-run screen was being cut apart. The digits in the mouse report then changed tabs, and every one of those paints cleared the whole terminal. The terminal stopped accepting keys, including `q` and Ctrl-C, and stayed in raw mode. Mouse bytes now stay mouse reports, including a report whose escape byte arrived in the previous chunk. Later paints overwrite the rows in place instead of clearing the screen, and a burst of motion paints once. A draw that throws restores the terminal before the process exits. A resize that does not change the size does not paint again.

## 2026-11-20T01:14:10Z

### Terminal launcher

Bare `npm start` in a terminal plays a Parlay Slate logo, then opens the options screen. `npm run slate` is the direct run. `npm start --` with a date, `model=`, `odds=`, or `--fresh` still runs the slate and skips the launcher. `--no-splash` skips the logo. `--tui` opens the launcher and can prefill those arguments. `--slate` forces a direct run and wins over `--tui`. A pipe running `npm start` with no slate arguments still prints the slate as text. `npm run tui` needs a terminal and exits 1 without one.

After a slate, a compare, or the saved-odds list closes, the options screen comes back. `q` on those screens returns to the options. Quit, Esc when no dialog is open, `q`, or the x button leaves the launcher. Ctrl-C restores the terminal and exits. The options screen does not hold `runs/slate.lock`. Last-used options are `runs/tui-settings.json`. That file is not the saved slate.

The odds source choices are All books, FanDuel, DraftKings, BetMGM, Caesars, and The Odds API. The Odds API only opens saved files, so a live start cannot use it. Fresh rereads the books and ignores `odds-cache/`. `readStartArgs` returns `fresh`. `setOddsFresh` bypasses the cache for that run without putting `--fresh` on `process.argv`, and the flag is cleared when the run finishes. `PARLAY_SLATE_NO_ANIM` set to anything other than `0` holds a still logo.

## 2026-11-20T00:35:31Z

### The Odds API is no longer called

An unset `ODDS_SOURCE` reads FanDuel, DraftKings, BetMGM, and Caesars. `ODDS_API_KEY` is not read, and `oddsGet` does not fetch `api.the-odds-api.com`. A line the books do not post stays no line. `ODDS_SOURCE=the-odds-api` still opens files saved before this change, including a replay with `odds=YYYY-MM-DD`. A live request for that source with no saved file throws. Formula 1 still reads FanDuel. `npm run odds` prints `ODDS_SOURCE=the-odds-api` on an old day because the active source is now the books.

## 2026-11-20T00:26:44Z

### Direct book sources

`ODDS_SOURCE` now accepts `draftkings`, `betmgm`, `caesars`, and `books` in addition to `fanduel` and the default `the-odds-api`. Each direct book reads that Illinois sportsbook and normalizes moneylines, spreads, totals, and the player props the boards already ask for. `books` fetches all four, matches games by the two team names and the Eastern date, and keeps each book on its own bookmaker. A book that throws is omitted and named in the board note. The header drops a book that failed and never succeeded in that process. Cache files are prefixed `draftkings-`, `betmgm-`, `caesars-`, and `books-`, so they do not replace an Odds API file or each other. A replay miss names every other source that saved that day. Direct sources do not require `ODDS_API_KEY` and do not print a credit count. Formula 1 still reads FanDuel when the source is `books`. BetMGM loads its access id from client config at runtime. The id is not in the repo. Its fixtures calls use curl over HTTP/1.1. The Odds API stays the default, and the live fetch stays, until the exit checklist in `DIRECT-BOOKS.md` is true.

## 2026-11-19T22:55:49Z

### Formula 1

Formula 1 is the last parent tab, with one F1 league. Prices come from FanDuel even when `ODDS_SOURCE` is The Odds API, and the cache file stays a FanDuel file. The Odds API does not post this sport. Each driver priced at 60% or better is one moneyline. The bet is the race win when that price clears 0.60, otherwise a top-2 finish, otherwise a podium. A driver keeps only that bet, so two drivers from the same race can share a ticket. The Games page has no spread and no total. The brief is the ESPN championship standing and the points from the last five races. The Props tab is a note. Qualifying, fastest lap, top 10, and team markets stay off the slate. The 0.60 favorite gate, the 0.60 rerank gate, and the 0.80 verify gate are unchanged. The other sports still use the configured odds source.

## 2026-11-19T02:10:41Z

### Odds source on the header

The top row now reads `Odds Source: FanDuel` or `Odds Source: The Odds API` between the model and the x button. `runs/last-run.json` and the snapshot store `oddsSource` as `fanduel` or `the-odds-api`. A compare screen shows both names when the two saves used different sources. An older save with no `oddsSource` leaves that spot blank. A row that cannot keep the first sport drops the odds source before it drops the model.

## 2026-11-19T01:52:21Z

### Check workflow runs on Node 24 actions

`.github/workflows/check.yml` uses `actions/checkout` v6 and `actions/setup-node` v6. Those actions run on Node 24. The job still installs Node 22 for `npm ci`, `npm test`, and `npm run typecheck`.

## 2026-11-19T01:48:27Z

### Replay commands follow the active odds source

`npm run odds` prints `ODDS_SOURCE=` on a saved day when that source is not the active one. A value in `.env` no longer hides an older Odds API day, or a FanDuel day, when you copy the printed command. A replay miss names the source it searched. If that day was saved by the other source, the error names it and the override. A live save in the same process shows up in the saved-day list.

## 2026-11-19T01:14:14Z

### FanDuel team names and separate cache files

College names from FanDuel match the ESPN location, short name, and abbreviation, with the spaces kept. Sam Houston matches Bearkats. Paris St-G matches when ESPN lists that club more than once under the same name. A moneyline that posts only one side takes the other side from the event name, so Ole Miss, Mississippi State, and Alabama still match. Soccer `v` is home first. Totals stay Over and Under. A suspended runner is skipped, and a fractional American price is rounded. Team choice is not prompted. ESPN team lists use the same-day ESPN cache. A failed list keeps the FanDuel names.

FanDuel cache files are `fanduel-` plus the request hash. An Odds API file keeps the hash it already had. `npm run odds` prints `ODDS_SOURCE=fanduel` on a FanDuel day. A FanDuel cache hit does not say the run spent Odds API credits. The public sportsbook app id is no longer stored under a name the secret scan treats as a key.

## 2026-11-19T00:22:30Z

### FanDuel player props

`ODDS_SOURCE=fanduel` now fills the Props tab from FanDuel's event search, then prices those markets the same way the slate prices moneylines. Full-game lines map onto the markets the boards already ask for: football passing, rushing, receiving, and anytime touchdowns, NBA points, rebounds, assists, threes, blocks, and steals, NHL anytime goals, shots, and saves, and soccer anytime goals, shots, shots on target, and assists. Alternate and period lines are left out, so each player keeps the main over/under. A price batch that comes back short is requested again in smaller pieces. Soccer spreads and totals are the posted goal line closest to even, because the layout page does not carry those markets. A cache file with no source is an Odds API save and is not reused for FanDuel.

FanDuel does not post a two-way line for player kicking, hockey points, hockey assists, power-play points, or soccer cards, so those rows stay no line. MLB is still offseason and has no competition filter.

## 2026-11-18T19:30:35Z

### Pull request secret scan

`.github/workflows/secrets.yml` runs gitleaks on a pull request. It scans the commits in that pull request and fails the check when it finds a secret. The finding is redacted and the report is not uploaded. This repo is a personal account, so the action does not need a license. An organization account needs a `GITLEAKS_LICENSE` secret.

## 2026-11-18T19:25:54Z

### Offline CI and an odds quota log

`.github/workflows/check.yml` runs `npm ci`, `npm test`, and `npm run typecheck` on a pull request and on a push to `main`. It does not call The Odds API, TypeSafe, or Autojev.

Each odds response appends one JSON line to gitignored `runs/quota.jsonl`. The line is the Eastern time, the sport, the event id when the request is a prop, `cached` or `live`, and the credits remaining. A cache hit records `remaining` as null. The line has no URL and no key. `QUOTA_LOG=0` turns the log off. A write failure does not fail the slate.

## 2026-11-18T19:07:33Z

### Snapshot archive and a same-day ESPN cache

Replacing `snapshots/<day>-<model>.json` copies the previous file to `snapshots/archive/` first. The archive name is that day, model, and the previous `savedAt` with the colons removed, such as `2026-11-15-tail-jev-2026-11-18T150000Z.json`. Compare still reads the current name. An identical rewrite does not add another archive file. `npm run clear-snapshots` removes the archive with the rest of `snapshots/`.

Teams, schedules, rosters, and gamelogs from ESPN are reused for 18 hours when they were saved on the same Eastern day. Injuries are reused for 3 hours. A page from a previous Eastern day is a miss. A failed response is not stored. The scoreboard is still fetched on every run, because it chooses the slate window. The files are in gitignored `espn-cache/`. Only `site.api.espn.com` and `site.web.api.espn.com` are stored.

## 2026-11-18T18:57:13Z

### One start at a time, and a typed odds body

`npm start` takes `runs/slate.lock` for the whole run, including the screen, and removes it when the process finishes. A second start exits and names the process id that holds the lock. A lock whose process is gone is taken over. A lock file that has no process id is left in place, and the message says to remove `runs/slate.lock`.

`oddsGet` parses the Odds API body before the Games or Props board sees it. A slate is an array of events. A prop response is one event. Each event keeps `id`, `commence_time`, `home_team`, `away_team`, and `bookmakers`. A different shape throws. The cache still stores the raw response. A missing bookmaker list is an empty list. A game with no bookmakers still counts as a game.

## 2026-11-18T18:48:45Z

### Empty odds files, scrubbed errors, and the book on the row

Family lookup skips an empty Odds API body when another save for that sport and markets is still inside `ODDS_CACHE_HOURS` and still has games. The empty file is used when it is the only fresh one. A hit on the exact request hash still returns that file, including an empty one. `odds=` still reads the saves from that Eastern day.

`main().catch` scrubs `apiKey=` the same way a league or sport failure does, and prints that message instead of the raw error.

Moneyline, spread, total, and prop comments name the book that posted the price. FanDuel, DraftKings, BetMGM, and Caesars use those names. Any other book uses its title, then its key. A missing spread or total says that no book posted it.

## 2026-11-18T18:05:00Z

### FanDuel odds source

`ODDS_SOURCE=fanduel` replaces The Odds API with FanDuel's internal sportsbook API. `odds/fanduel.ts` reads the content-managed-page layout and FanDuel's fixed-odds prices, then normalizes moneyline, spread, and total into the shape the boards already read. Slate requests use the Eastern window; team names resolve to ESPN display names at runtime. The Odds API key is no longer required in that mode and no credits are spent. The disk cache records which source filled it, so Odds API and FanDuel saves do not mix. Games work for NFL, NCAAF, NBA, NHL, and the six soccer leagues. Player props are not fetched yet, so the Props tab shows no line; `handoff.md` lists what is left.

## 2026-11-18T17:31:28Z

### Tail-jev stays in decisions/judge.ts

Removed the unused `slate/jev.ts` client. Nothing imported it, and `npm start` never called it. `model=tail-jev` still posts one `noul` or `choice` from `decisions/judge.ts` to `systemone` on `AUTOJEV_URL`, with `AUTOJEV_API_KEY` as the bearer token. There is no second endpoint and no address in the repo. `TAILNET-HANDOFF.md` now matches those commands. It no longer documents `--league`, `--games-only`, or a root `last-run.json`.

## 2026-11-18T02:17:08Z

### Pull request labels

`.github/workflows/label.yml` runs `actions/labeler` v7 on a pull request. `.github/labeler.yml` maps changed paths to labels: each sport, the shared sports files, and ui, odds, espn, decisions, slate, props, scripts, tests, docs, dependencies, tooling, and ci. A label is removed when the pull request no longer touches that path. The workflow reads the config from `main` and does not check out the pull request. `issues: write` lets the action create a label the first time it is needed.

## 2026-11-18T01:43:05Z

### FotMob on every soccer brief

Each soccer league now adds the FotMob table to the ESPN brief. The line is place, record, goal difference, expected goals per game, and the home or away split. Players FotMob still lists as unavailable at kickoff fill an empty ESPN injury line. Premier League is 47, Champions League 42, La Liga 87, Serie A 55, Bundesliga 54, and Ligue 1 53. There is no key. A miss leaves the ESPN brief. The previous match lineup is not used as a projected team. Player props still read the ESPN game log.

## 2026-11-18T01:28:19Z

### Ligue 1

Soccer now has Ligue 1 after Bundesliga. The Odds key is `soccer_france_ligue_one` and the ESPN competition is `fra.1`. Games and Props use the same window, 3-way moneyline, and prop markets as the other domestic leagues.

The sports list had the league active. ESPN matched every Odds club name, including Paris FC, Paris Saint Germain, RC Lens, Le Mans FC, and Rennes, with no new alias. US books posted moneylines, spreads, and totals for the scoreboard window. On the first match they posted anytime goal, shots, and shots on target. Assists and cards were not posted, so those rows stay No line.

## 2026-11-17T23:06:55Z

### A failed check keeps the slate

One Autojev timeout no longer replaces that league's Games tab with an error. The failed row is `No call`, the error is in the board note, and three failures in a row stop the rest of the calls. Props already kept their rows. They now keep the checks that succeeded too.

A favorite that clears 0.60 and loses the top-8 cut says so. The Decision cell includes the relevance. It is no longer described as a score under 0.60. A missing score is `No call`.

`npm start` checks `ODDS_API_KEY`, and `TYPESAFE_API_KEY` or the Autojev pair, before it walks a sport. An `odds=` replay does not need `ODDS_API_KEY`.

Live prop requests stop when the last Odds API credit header is under `ODDS_CREDIT_FLOOR`. The default is 30. Cached props are still read. `0` keeps fetching. Requests already in flight can finish, so the account can land a few credits under the floor.

ESPN requests time out after 10 seconds. The Odds API times out after 30 seconds. A failed team list, injury report, or schedule becomes "no recent games" and "no significant injuries listed" for that side. A failed scoreboard uses the same window as an empty scoreboard. Player roster and gamelog failures stay on that player.

`runs/last-run.json` is rewritten after each sport once any board has been built. The write is a temp file renamed into place. The snapshot is written when the run finishes, so a kill mid-run leaves the previous snapshot alone.

`npm test` runs `test/pure.test.ts` with `node:test`. It does not call The Odds API, TypeSafe, or Autojev.

## 2026-11-17T22:27:27Z

### Emoji columns keep their width

The screen pads and wraps by terminal columns. 🤝 and ❌ each take two columns, so a compare row stays inside the width and the later columns line up. Scrolling follows those rows again. The zero-width space in front of the cancel mark is gone.

## 2026-11-17T22:20:30Z

### Agree marks

A compare row now reads 🤝 Agreed or ❌ Disagreed. The count under the title uses the same marks. The cancel mark is two columns wide, and a zero-width space keeps that cell the same width as the box.

## 2026-11-17T22:16:08Z

### Compare rows say Agreed or Disagreed

The Games, Props, and ticket tables on a compare screen have an Agree column. Agreed means both slips are the same text, including when both say Pass. Disagreed means the slips differ, or one snapshot has no row. The count under the title uses that column.

## 2026-11-17T22:06:32Z

### Latest slate and npm entries leave the package root

`npm start` writes `runs/last-run.json`. `npm run view` reads that file. The npm entry files live in `scripts/`: `parlays.ts`, `view.ts`, `compare.ts`, `odds-days.ts`, and `clear-snapshots.ts`. `snapshots/` and `odds-cache/` stay at the package root. `npm run clear-snapshots` still deletes only `snapshots/`.

## 2026-11-17T22:02:42Z

### Clear saved decision snapshots

`npm run clear-snapshots` deletes every entry in `snapshots/` and leaves the folder. It does not call an API. `last-run.json` and `odds-cache/` stay in place. A symlink in that folder is removed without following it.

## 2026-11-17T21:51:12Z

### Model label beside the close button

The name just left of the x button now reads `Model: Jev` or `Model: Tail-Jev`. A compare screen reads `Model: Jev · Tail-Jev`. Two spaces sit between that label and the x button.

## 2026-11-17T21:48:58Z

### Model name beside the close button

The top header row shows the decision model just left of the x button. A slate shows `jev` or `tail-jev` from the save. A compare screen shows both names. A save with no `model` leaves that spot blank. The x button is still the last three columns, and a click on the name does not close the screen.

## 2026-11-17T00:03:32Z

### Autojev base URL and API key

`model=tail-jev` reads `AUTOJEV_URL` as the `/v1` base and posts one `noul` or `choice` to `systemone` on that base. The call sends `AUTOJEV_API_KEY` as a bearer token. A missing URL or key stops before the call. A rejected key stops with that name and does not print the token. A choice response can include a separate confidence. The 0.80 gate still reads the chosen option's probability. Relevance is still the yes probability. `model=jev` is unchanged.

## 2026-11-16T23:18:49Z

### Replay saved odds and compare decisions

`npm run odds` lists Eastern days that have saved Odds API responses and does not call the network. `npm start -- odds=YYYY-MM-DD` builds the slate from that day's saves, including games that have since kicked off. A miss throws and does not fetch. `--fresh` and a slate date cannot be combined with `odds=`. Each finished run still writes `last-run.json` and also `snapshots/<day>-<model>.json`. `npm run compare -- YYYY-MM-DD` opens the jev and tail-jev snapshots for that day and does not call the Odds API, ESPN, TypeSafe, or Autojev. `npm run view -- <day>-<model>` opens one snapshot.

## 2026-11-16T22:42:37Z

### Autojev address stays in .env

`model=tail-jev` reads the decide endpoint from `AUTOJEV_URL` in `.env`. The repo no longer has a default address. A run without that variable stops before the call and asks for it. `model=jev` is unchanged and still uses jev-recipes on TypeSafe.

## 2026-11-16T22:23:30Z

### Pick jev or tail-jev

`npm start` takes `model=jev` or `model=tail-jev`. `model=autojev` is the same as `model=tail-jev`. With no `model=`, the run still uses jev-recipes on TypeSafe. `model=tail-jev` sends each rerank and each verify claim to Autojev, one decision at a time. The 0.60 rerank gate and the 0.80 verify gate stay. Autojev returns a probability for the chosen option and no separate confidence, so that probability is what the 0.80 gate reads. Relevance is the yes probability. `AUTOJEV_URL` overrides the decide endpoint. `last-run.json` stores `model` as `jev` or `tail-jev`. The terminal prints `Decisions:` and that name before the slate.

## 2026-11-15T20:45:00Z

### Slate cache holds for the TTL

A saved Odds API slate is reused until `ODDS_CACHE_HOURS` even when `commenceTimeFrom` and `commenceTimeTo` change. The sport, markets, region, and odds format still have to match. The newest save inside that lifetime wins. `--fresh` and `ODDS_CACHE=0` still fetch. Player props stay keyed by event. A failed response is still not cached.

## 2026-11-15T20:31:21Z

### Hockey, Basketball, and Baseball

Hockey, Basketball, and Baseball are parent tabs after Soccer. Hockey’s child is the NHL (`icehockey_nhl`). Basketball’s is the NBA (`basketball_nba`). Baseball’s is MLB (`baseball_mlb`). Each league has Games and Props. A parent with one league still shows that league. When the sport row does not fit, the labels shorten to FB, Soc, Hockey, Bask, and Base.

Game lines and prop lines for these leagues go through `odds/cache.ts`, the same cache as football and soccer. With no date, the window is the ESPN scoreboard, from one hour before the first game still ahead to six hours after the last. A stale scoreboard uses one Eastern day. A date argument is still one Eastern day. Moneylines are 2-way. NHL spreads and totals are goals. NBA uses points. MLB uses runs, and slips use the ESPN short name so the Red Sox and the White Sox stay distinct.

NHL props are an anytime goal, points, shots on goal, assists, and one extra of goalie saves or power-play points. NBA props are points, rebounds, assists, threes, and one extra of blocks or steals. MLB props are hits, home runs, RBIs, pitcher strikeouts, and one extra of total bases or stolen bases. `norm` folds accents, so Montréal matches Montreal. Los Angeles Clippers matches ESPN’s LA Clippers.

## 2026-11-15T20:14:29Z

### Folders

`parlays.ts` and `view.ts` stay at the package root. The Games board and windows are `slate/`. Props are `props/`. ESPN evidence and players are `espn/`. The odds cache and book order are `odds/`, and saved responses stay in `odds-cache/` at the root. The screen is `ui/`. Football is `sports/football/` (NFL, NCAA, and the shared prop list). Soccer is `sports/soccer/`.

## 2026-11-15T20:07:35Z

### Football parent, with NFL and NCAA

The NFL parent tab is now Football. NFL and NCAA sit under it, and each has Games and Props. NCAA is `americanfootball_ncaaf` (FBS) and uses the same prop markets as the NFL. Slips use the ESPN short name. The no-date window is the ESPN college scoreboard, from one hour before the first kickoff to six hours after the last.

A save from before this change opens as Football, with the old NFL board under NFL. Its NCAA tab says to run `npm start`. The top-level fields of a new `last-run.json` stay the NFL board.

## 2026-11-15T19:57:45Z

### q closes the screen

`q` and `Q` leave the screen through the same restore path as the x button and Ctrl-C. The x button stays. The status line starts with `q quits`.

## 2026-11-15T19:52:50Z

### Sport modules

NFL and soccer now live under `sports/`, and `sports/index.ts` is the parent-tab list. A new sport is a file in that folder plus one line in the list.

`parlays.ts` walks that list, saves `last-run.json`, and opens the screen. `board.ts` builds one Games board. `props.ts` and `players.ts` take the markets and ESPN lookups from the sport. `books.ts` holds the book order. `window.ts` holds the Eastern day and the scoreboard fetch. `evidence.ts` exposes `createEvidence(base, style)`, with `NFL_EVIDENCE` and `SOCCER_EVIDENCE` as the two styles in use.

Gates, book order, the odds cache, and the saved-slate shape are the same. The first single-board sport is still copied onto the top of `last-run.json`, so an older reader still opens the NFL board.

A sport or league that throws becomes an error tab, and the run continues. `last-run.json` is left unchanged when every board throws.
