# Finish the open plans

This is the implementation pass for the plan files that still have open work. It is the request those files were waiting for. Work one plan at a time, in the order below. Finish its open items, push that plan's branch, and write its pull request description here before starting the next plan.

`AGENTS.md` still wins on gates, slip words, secrets, and the changelog. Where a child plan says "do not commit or push" or "this review did not authorize implementation," this file wins for this pass only. Do not push `main`. Do not open or merge a pull request. Ben merges.

## Progress

Not started. Update this table in the same turn as the work. A status edit in this file does not get a changelog entry. A behavior change still gets one in `changelog.md`.

`Not started` means the branch does not exist. `In progress` names the item in flight and what is left. `Done` names the UTC time, the branch, and the tip commit. `Blocked` names the item and why the rest of that plan still continued.

| Order | Plan | Branch | Status |
| --- | --- | --- | --- |
| 1 | `review.md` (O-L4 only) | `finish-plans-12-03-26` | Done 2026-12-03T15:53:16Z, branch `finish-plans-12-03-26`, tip f7dd010 |
| 2 | `APP-BUG-PLAN.md` | `finish-plans-12-03-26` | Done 2026-12-03T18:10:03Z, branch `finish-plans-12-03-26`, tip 4aed0da |
| 3 | `WEB-UI-IMPROVEMENTS-PLAN.md` (rows 6, 7, 15, 21) | `finish-plans-12-03-26` | Done 2026-12-03T18:45:12Z, branch `finish-plans-12-03-26`, tip 24eda2a |
| 4 | `PARLAY-SLATE-RELIABILITY-AND-DECISION-QUALITY-PLAN.md` | `finish-plans-12-03-26` | Batch 2 done 2026-12-03: R13, R02, R03, R04, R07, R08 at tip 993c0df (plus earlier R08 commit) on `finish-plans-12-03-26`, pushed. Batch 1 (R01, R05, R09, R10, R11, R16, tip 3c09091) done earlier. R18 + FUTURE-IDEAS 8 done 2026-12-16 on `close-reliability-security`; R20, R25, R26, R19, R24, R17 also done 2026-12-16 there (R24 compatible fixes; single-book/flip-claim policy decisions open). All R01–R26 tracker items Done. |
| 5 | `FUTURE-IDEAS.md` (the remainder) | `future-ideas` | Not started |
| 6 | `SECURITY-PLAN.md` (live checks only) | `close-reliability-security` | Done 2026-12-16, branch `close-reliability-security`: 4 live read-only checks recorded in SECURITY-PLAN progress (8787 loopback-only with 80+443 internet-facing; `parlay-deploy` verified; Cognito confidential + admin-only creation; no live `--no-sandbox`). |
| 7 | `REACT-WEB-APP-MIGRATION-PLAN.md` (W18 only) | `close-reliability-security` | Done 2026-12-16, branch `close-reliability-security`: shipped Cognito satisfies W18 (see migration-plan tracker for evidence and Ben-only remainders); G1 public-host test assertions added, 4/4 pass. |

## Leave alone

These files are finished. Do not reopen them because an old sentence still says "Not started."

- `plan files/complete/`
- `MOBILE-LAYOUT-PLAN.md`. Items 1–13 are Done. The opening sentence is stale.
- `PARLAY-INTELLIGENCE-PLAN.md` and `PARLAY-INTELLIGENCE-FIX-PLAN.md`
- `CODE-REVIEW-PLAN.md` as a review. Its four should-fix items are in scope on `app-bug-plan`, below.
- `review2.md`
- `UI-REDESIGN-AND-MOTION-PLAN.md` and `UI-REDESIGN-IMPLEMENTATION-LOG.md`
- `ui-improvements-plan.md` and `ui-polish-plan.md`
- `WEB-UI-IMPROVEMENTS-PLAN.md` rows 1–5, 8–14, 16–20, and 22–26. They landed on 2026-12-03. The sentence that says rows 24–26 are uncommitted is stale.
- `FUTURE-IDEAS.md` section Done, and Direct book sources.
- `SECURITY-PLAN.md` code items 1–7. They landed with pull request 11.
- `REACT-WEB-APP-MIGRATION-PLAN.md` W01–W17.

## Rules for every branch

1. Read `AGENTS.md`, then the child plan, then the item you are about to touch. Re-read the current source before editing. A plan line can be older than `main`.
2. Fetch `origin/main`. Start the branch from `origin/main`, except where a later section names a different base. If the worktree is dirty with someone else's edits, stop. Do not stash or reset them.
3. Use a clean worktree for the branch when the checkout is already on another branch. The repo lives at `parlay-slate/`. `origin` is `gh:BenCully/parlay-slate.git`.
4. Set the row to `In progress` in this file and in the child plan before the edit. Set it to `Done` in the same turn the code lands, with the UTC time and what changed. Keep the child plan's original evidence.
5. One item at a time. A finding that would change a rule under "Do not change these rules unless asked" stops as `Needs decision`. Continue the other items. Do not lower the 0.60 favorite gate, the 0.60 rerank gate, the top 8, or the 0.80 verify gate. Tickets stay 2- and 3-leg moneylines, one leg per game, top 10. Book order stays FanDuel, DraftKings, BetMGM, Caesars. Do not add a paid source or a new key.
6. Add a regression test at the call site the screen or the route uses. An offline test is the default. Do not call a book, ESPN, TypeSafe, or Autojev from `npm test`.
7. After a code change, run `npm test` and `npm run typecheck` from `parlay-slate/`. Also run `npm run test:web` when `web/` changed, `npm run test:api` when `server/` or `intelligence/` changed, and `npm run test:e2e` when a browser flow changed. For a terminal layout change, confirm no rendered line is wider than `columns - 1`.
8. A behavior change gets one `changelog.md` entry in that same turn. The heading is `YYYY-MM-DDTHH:MM:SSZ` with no milliseconds. A plan-status edit, a comment, or a type-only change does not.
9. Commit on the plan branch as each item lands. The commit identity for these commits is Ben Cully `<10446787+BenCully@users.noreply.github.com>`, set for the commit only. Do not change global git config. Do not commit `.env`, `.env.settings`, `runs/`, `snapshots/`, `odds-cache/`, `espn-cache/`, or a captured body that still has a token, a cookie, or a URL with a key.
10. Push the branch to `origin` after each landed item (`git push -u origin <branch>`). Do not force-push. When GitHub `check` and `scan` fail, fix them on the same branch and push again.
11. When every in-scope item is `Done`, `Blocked`, or `Needs decision`, write that plan's pull request description in the section at the bottom. Do not run `gh pr create`. The description has to match the pushed tip.

If this file is not on `origin/main`, carry it onto every plan branch. Do not put it on `main` unless Ben asks.

## Shared work, built once

The reliability plan says to reuse the future-ideas designs instead of inventing a second one. Build each row on the branch in the last column. On the other plan, mark the matching item `Done` and name that branch. Do not implement it again.

| Work | Future ideas | Reliability | Branch |
| --- | --- | --- | --- |
| Extend `SavedDecision`. Do not add `SavedPick` | Groundwork, already started | R13 | `reliability-and-decision-quality-plan` |
| Grade, calibration, model history, closing line, export | 1, 2, 3, 4, 12 | R25 | `close-reliability-security` (Done 2026-12-16; live grade smoke + compare-screen history + launcher export remain) |
| Price age and source health | 6, the stale-price half | R15 | `reliability-and-decision-quality-plan` |
| Injury recheck | 6, the recheck half | — | `future-ideas` |
| Scoped sports | 7 | R20 | `close-reliability-security` (Done 2026-12-16) |
| Model usage and claim progress | — | R18 | `close-reliability-security` (Done 2026-12-16) |
| Stage timing log and `npm run timing` | 8 | R18 records duration, not this report | `close-reliability-security` (Done 2026-12-16 with R18; `runs/timing.jsonl` + `npm run timing` exist) |
| Decision cache | Later, the decision-cache half | R19 | `close-reliability-security` (Done 2026-12-16) |
| Odds index, then SQLite | Database for the cache, and the SQLite half of Later | — | `future-ideas` |
| Doctor and book fixtures | 9, 10 | R26 | `close-reliability-security` (Done 2026-12-16; live capture + screenshots remain manual) |
| Decision provider object, Autojev and ESPN retries, `/health` before a walk | Decision providers | R12 is the shared breaker, not this object | `future-ideas` |
| Tail-jev pool of 2 or 3 | Later | — | `future-ideas`, after the retries |
| Best price comment | 5 | — | `future-ideas` |
| Terminal filter and compact scan | 11 | R17 | `close-reliability-security` (Done 2026-12-16) |
| Scheduled morning run | 13 | — | `future-ideas` |
| Snapshot prune | 14 | R26 step 6 is the size report, not the prune | `future-ideas` |

## 1. `review`

Base: `origin/main`.

Scope is one row in `plan files/wip/review.md`: O-L4, Partial. The status cell names the attachment parser. The file is wider than that sentence. `odds/fanduel.ts` still uses `any` in `getJson`, `fanduelSlate`, `outrightSlate`, and the attachment walk. Type the exported slate functions so they no longer return `any`. A bad attachment body stays a failed book. Mark O-L4 `Done` only when `fanduelSlate` does not return `Promise<any[]>`. Leave the other review rows as they are. R08 must not type those same functions a second time.

## 2. `app-bug-plan`

Base: `origin/main`.

`plan files/wip/APP-BUG-PLAN.md` is the list. All 23 findings are in scope. Read each finding's Where, What happens, Why, and Fix, and the bullets under findings 13 and 23. Those bullets are separate fixes. Do finding 14 before the other slate findings. Do finding 19 in the same pass as finding 8.

`CODE-REVIEW-PLAN.md` should-fix 1, 2, and 3 are bug findings 4, 3, and 2. Should-fix 4 is the second bullet of finding 13: `intelligence/fake.ts` still hardcodes two Hard Rock selection ids. When those land, add a line to the code-review progress log that names the commit. Do not edit the review's evidence.

The third bullet of finding 13 describes `isPrivateAddress` from before the security work. Re-read `intelligence/url-guard.ts`. If `fe80::/10`, `100.64.0.0/10`, and connecting to the checked address are already there, mark that bullet `Done` and name the security commit. Do not reopen it. The other finding 13 and 23 bullets are still open until the current source shows otherwise. `pushProgress` still copies `note.message` without `scrubText`. `secureCookie` is still true whenever `PARLAY_PUBLIC_HOST` is set.

Follow the bug plan's check list. Do not press Analyze or Start analysis against a live model. Browser checks use the fake engine.

## 3. `web-ui-improvements-plan`

Base: `app-bug-plan` if that branch is not on `main` yet. Otherwise `origin/main`. Say which base the pull request uses.

Scope is the four rows still marked Not started:

- 6. Count chips set the action filter. Depends on bug finding 6.
- 7. Compare explains itself, and each run option names the day. Depends on findings 8 and 19.
- 15. The in-progress banner stays under the rail. Depends on finding 9.
- 21. Compare groups rows by sport and league. Depends on finding 22.

Read the matching section in `WEB-UI-IMPROVEMENTS-PLAN.md` and implement that section. Do not redo a row already marked Done. After the web change, run `npm run test:web` and the e2e spec that covers the screen. For row 15, check 390, 750, and 820. Do not start a live model.

## 4. `reliability-and-decision-quality-plan`

Base: `web-ui-improvements-plan` when that branch exists and is not on `main`. Otherwise `app-bug-plan` when that branch is not on `main`. Otherwise `origin/main`. Do not merge any of these into `main`. Finding 22, web-ui row 21, and R14 all join compare rows. Keep the earlier behavior and add the reliability acceptance on top.

This plan's own sentence that implementation was not requested is superseded by this file. Implement R01 through R26 in the batches the child plan already lists:

1. R01, R05, R10, R11, R09, R16.
2. R13, then R02, R03, R04, R07, R08.
3. R06, R12, R14, R15, R21, R22, R23.
4. R17, R18, R19, R20, R26.
5. R24, then R25.

For each ID, read its section and meet its acceptance. Where a future-ideas "How" is still accurate, use it. Where it names a file or a type that `main` no longer has, follow the current source.

`shared/saved-slate.ts` already has `SavedDecision`, `SavedTicket`, and `schemaVersion`. `slate/board.ts` already writes `decisions` next to `groups`. Do not add the `SavedPick` type from `FUTURE-IDEAS.md`, and do not hang a second array off `ui/screen.ts`. The future-ideas groundwork is that existing array. R13 is still open: extend `SavedDecision` with the provenance it does not have yet. Grading and export read `decisions`.

R17 includes the terminal filter from future-ideas item 11: `/` to search, Take-only, and keys that stay in the input while it is open. Meet the R17 width checks at the same time. R20 includes the `sports=` filter from item 7 and a Games-only run, which item 7 does not mention. R26 step 6 is a size report. It is not the prune in item 14.

When an ID lands, mark the matching future-ideas item `Done` and point at the commit: items 1, 2, 3, 4, 7, 9, 10, 11, and 12, the stale-price half of item 6, and the decision-cache half of Later. Leave item 8 open unless R18 already wrote the stage log.

R08 does not retype `fanduelSlate` when the `review` branch already did. If that branch is not in this base, do that typing here once.

These need a product decision if the fix would change a protected rule. Stop that part as `Needs decision` and ship the compatible first step the child plan already allows: the 168-hour default odds lifetime, an evidence veto, the forecasting criteria, unifying the two models' confidence, the contradicted-spread flip, ticket eligibility, and Formula 1 same-race tickets. A calibration report must not change a gate.

R25 and R26 tests stay on fixtures. Do not run a live grade, a live doctor, or a live capture as part of this pass. A sanitized fixture is committed only after it has been read and has no token, cookie, or key. `grades/` stays gitignored.

Old saves without `decisions` still open. `npm run view` keeps rendering `groups`.

## 5. `future-ideas`

Base: `reliability-and-decision-quality-plan` if that branch is not on `main` yet. Otherwise `origin/main`. Skip a shared row only after the reliability branch marked it `Done`. Do not rebuild it.

`FUTURE-IDEAS.md` still says the check workflow installs Node 22. `.nvmrc` is 24, and CI reads that file. Do not move CI back to Node 22. The live Odds API call is gone. Do not add a retry for it.

In-scope remainder, in this order:

1. Source-aware odds index in the files that exist. `readFamily` stops rereading every JSON file on a miss. The index carries `source`. `odds=YYYY-MM-DD` and `npm run odds` read the same rows the file cache reads now, including the FanDuel prefix. Do not migrate `odds-cache/` onto SQLite in the same step.
2. SQLite, only after that index is what those two commands use. One gitignored local file. No new package and no server. Confirm `node:sqlite` imports on the Node 24 CI job before that job uses it. Leave `runs/last-run.json` and `snapshots/<day>-<model>.json` as the screen contract. Do not put a key or a request URL in the database.
3. Decision provider object. Pass it into the board builder the screen already calls. `model=autojev` stays an alias of `tail-jev`. No plugin loader. Retry Autojev and ESPN a small number of times on timeout and 5xx. Do not retry a book read that already returned a price. Call Autojev `/health` once before a long tail-jev walk, and fail without printing the address.
4. Tail-jev pool of 2 or 3, after those retries exist. Cache hits skip the pool. Do not run an unbounded pool.
5. Best price across books (item 5). The comment may name a better book. The gate, the implied column, and tickets keep the existing book order.
6. Injury recheck half of item 6. The opt-in re-verify stays off unless Ben asks, because it spends model calls.
7. Stage timing (item 8), only the part R18 did not write. If `runs/timing.jsonl` and `npm run timing` already exist, mark item 8 `Done`.
8. Scheduled morning run (item 13). Implement `screen: false` and the example plist. Do not install the job, and do not start a live slate. The plist must not contain a key.
9. Snapshot retention (item 14). This is the prune. R26's size report is not this. Default archive keep is 14 days. Unset `SNAPSHOT_KEEP_DAYS` still keeps every snapshot. Never prune today's run, and never prune a snapshot whose grade still has `pending` rows.

Mark each of these `Done` in `FUTURE-IDEAS.md` with the date and the commit. Leave the "Leave alone" section as it is.

## 6. `security-plan`

Base: `origin/main` at the tip that includes the earlier plan branches if they have been merged. If they have not, base on `origin/main` anyway. This pass does not change application code unless a live check proves a repo line is still wrong.

The code items are Done. The open work is the four checks the plan left unverified:

- The security group and any proxy expose 443 only. Port 8787 is not open to the internet.
- `parlay-deploy` does not run the container privileged, does not mount the Docker socket, and does not print the env file.
- The Cognito app client is a confidential client, self-registration is off, and only this operator's email can be created.
- The live process does not add `--no-sandbox`.

Read the live resource. Record the field you read and its value in the security plan's progress section. Do not change the security group, the pool, the instance, or the deploy script. Do not print a client secret, a token, or an env file. If a check cannot be read, mark that bullet `Blocked` and name the command that failed. A blocked check does not get marked Done.

## 7. `react-web-app-migration-plan`

Base: `origin/main`.

Scope is W18 only. Public and multi-user hosting stays out of scope. Do not build a second login.

Read `server/auth.ts`, `server/exposure.ts`, `docs/web-app.md`, and the security plan's landed notes first. Cognito, the eight-hour session, logout POST, and the public-host fail-closed bind already shipped. If that is the private access W18 describes, mark W18 `Done` with what already exists and what was not re-checked on a second device. Verify a second device only if Ben asks. If a gap is still in the repo, fix that gap and add the test the migration plan's security row already names. Do not deploy.

## Pull request descriptions

Write one description here when that branch is finished. Replace the placeholder. Keep secrets out. Name the base branch when it is not `main`.

### `review`

O-L4 only, per the finish-plans pass.

## Summary

- `odds/fanduel.ts` no longer uses `any` in the slate path: `getJson` returns `unknown`, `fanduelSlate` and `outrightSlate` return `FdSlateEvent[]` (the Odds API event shape plus the two sport fields `parseOddsBody` strips), and the layout, price, soccer-line, and facet attachment walks are typed with `FdEvent`, `FdMarket`, `FdPrice`, and `FdRunner`.
- A FanDuel response body that is not an object now throws, so a bad attachment body stays a failed book instead of silently producing an empty slate.
- Price rows are keyed by `String(marketId)`, matching the `String()` lookup the slate walk already used.
- No other review row was touched. O-L4 was `Partial` (455ec7e) and is now `Done`.

## Checks

- `npm test` 142/142 pass; `npm run typecheck` clean.
- No network in the tests; no live book call.

### `app-bug-plan`

Done on `finish-plans-12-03-26`, same branch as the review plan. Base: `origin/main`.

## Summary

- All 23 findings in `APP-BUG-PLAN.md` are implemented and marked Done, each Done line naming 2026-12-03 and its tests. Findings 14 and 19 landed in the required order (14 before the other slate findings; 19 in the same pass as 8).
- Editor legs carry an `included` flag; excluded legs stay on the saved slip and are skipped by analysis. Repricing devigs from persisted `sides` with a label-match-then-price fallback for old saves; a one-sided price keeps the raw probability.
- Kickoffs are fetched Eastern and formatted in the browser's zone when `parlay-time` is local. Same-game groups judge all pairs; `applyLeg` sets the team from the side.
- `savedQuotesFor` matches a cached event within 5 minutes and strict points; the share price stays effective.
- Compare run lists page by the last id on the page (`useInfiniteQuery`); an open game dialog re-reads the refreshed board and closes when the row leaves; a new run invalidates bootstrap and the shell refetches while a run is active; the phone rail publishes `--rail-h` for sticky panes.
- Saved odds re-read the directory each call. Reconcile/Cancel of a dead run marks it `interrupted` and fixes stale `running` slates, manifests, and `runs/last-run.json`, appending a terminal progress event.
- Compare keys props by stat + player + point and totals without the side, and always walks legacy rows so a legacy save is shown, not dropped.
- Event streams subscribe before replay; catalog prefers the newest `savedAt` per run id; the session cookie is non-Secure on loopback; progress messages are scrubbed. Finding 13's third bullet is closed as pre-existing (security commit 4f8ec16); the review should-fix 4 line was added to `CODE-REVIEW-PLAN.md`'s progress log.
- The 0.60 favorite gate, 0.60 rerank gate with top 8, and the 0.80 verify gate are unchanged; tickets stay 2- and 3-leg moneylines.

## Checks

- `npm test` 158 pass; `npm run test:api` 12 pass; `npm run test:web` 113 pass; `npm run typecheck` clean.
- No network in the tests; no live book or model call; browser checks used the fake engine.

### `web-ui-improvements-plan`

Done on `finish-plans-12-03-26` (user override: all plans land on this branch), tip 24eda2a, on top of the app-bug-plan commit 4aed0da. Base: `app-bug-plan` as realized on the same branch — its findings 6, 8, 9, 19, and 22 are that branch's 4aed0da.

## Summary

- Row 6: the Take, Lean, Pass, and No call count chips are buttons that set the action select, `aria-pressed` when matching, second press clears. The Tickets chip stays text.
- Row 7: Compare shows `Choose a left run and a right run.` while a select is empty, and each run option reads `Jev · Dec 1, 6:08 PM EST · odds Dec 1 · a1b2`.
- Row 15: the in-progress banner is sticky under the phone rail below 800 px using the measured `--rail-h`; on the sidebar it stays at the top of the content.
- Row 21: compare sides carry the sport and league their row came from; rows group under a `Sport · League` heading and Show more appends whole groups. Agreement math is unchanged.

## Checks

- `npm test` 158 pass; `npm run test:web` 114 pass; `npm run typecheck` clean; `web/e2e/layout.spec.ts` passed at 390, 750, and 820 through `npm run test:e2e`.
- Known pre-existing failure, not from these rows: `web/e2e/run.spec.ts` cancel case fails the same way at f7dd010, before any of this work. No live model was started.

### `reliability-and-decision-quality-plan`

Done 2026-12-16 on `close-reliability-security`: R17, R18, R19, R20, R24, R25, R26 landed (R01–R16, R21–R23 were already Done on `main` trackers). Base: `origin/main`.

## Summary

- R18: per-request provider telemetry counted exactly once (unknown ≠ zero), persisted `usageSummary`, honest post-chunk progress with elapsed time, stage timing + `npm run timing`.
- R20: `sports=`/`props=off` scoped runs validated pre-network, snapshot merge with origin marks, TUI Sports/Props rows.
- R19: exact decision cache (24h TTL, `decisions=fresh`), byte-identical conclusions on hits, hits never presented as fresh calls.
- R24: disclosure-only ticket/flip labels (per-leg book + quote time, market-product labeling, whole-number push note). **Needs decision:** single-book ticket eligibility; independent opposite-side flip claim.
- R25: offline grading/calibration/CLV/model-history/export on fixtures, reusing Review graders; no report can change a gate.
- R26: offline `npm run doctor`, capture tooling + sanitizer (not run live), hand-authored book fixtures, docs reconciled, size report only.
- R17: column floors + complete-or-stacked tables, active tab always visible, `/` filter + Take-only with focus isolation.
- Blocked: none. Risk-50 conclusions unchanged throughout (R24 text only); golden/risk parity green.

## Checks

- `npm run check` green (434 unit + 26 API at R17 landing); `npm run check:full` run before batch report.
- No live grade, live capture, live smoke, or paid run was made; live steps remain manual/Ben-owned as noted per item.

### `future-ideas`

Not started.

### `security-plan`

Done 2026-12-16 on `close-reliability-security`. Live read-only checks only; no infrastructure or app code changed.

## Summary

- SG `parlay-bencully` exposes 80 (Caddy cert challenge/redirect) + 443; 8787 is loopback-only on the host and in the container port bindings, and Caddy reverse-proxies only to `127.0.0.1:8787`.
- `parlay-deploy` verified live: container not privileged, no CAP_SYS_ADMIN/CAP_ADD, no Docker socket mount, env file never printed.
- Cognito pool `AllowAdminCreateUserOnly=true`; client is confidential (`REGULAR`, secret present, code flow). App allowlist still gates sign-in.
- Live image/process has no `--no-sandbox` (no Chromium in flight at audit instant; live build grep clean).
- Blocked: nothing. Reworded: the plan bullet said "443 only"; the accurate statement is 80+443 internet-facing, 8787 loopback-only.

## Checks

- Read-only AWS CLI (`bensaws`, `us-east-1`) + SSM read-only host commands, 2026-12-16. No secrets printed.

### `react-web-app-migration-plan`

Done 2026-12-16 on `close-reliability-security` (W18 only). No second login built, nothing deployed.

## Summary

- Shipped Cognito (fail-closed public bind, JWKS verify, email allowlist, 8h session, logout POST+CSRF) already satisfies W18's private-access requirement; unauthenticated reads/mutations/streams are denied by code+tests.
- Fixed the one concrete repo gap: public-host tests now assert unauth events/mutation →401 and wrong/missing CSRF →403.
- Not re-checked (Ben-only): second-device sign-in, live proxy streaming/restore, cloud-region book/Tail-Jev reachability, actual operating costs.

## Checks

- `test/api/public-host.test.ts` 4/4 pass (offline); targeted auth/exposure/id-token/interrupted-job set 11/11 pass.

Use this shape:

```
## Summary

- What a person can do now that they could not do before, one line per landed item.
- Needs decision and Blocked items, with the reason.

## Checks

- The commands that passed, with the counts.
- A check that was not run, and why.
```
