# PR 14 acceptance

https://github.com/BenCully/parlay-slate/pull/14

Branch `bugfixes/12-03-26` at `37e0cca`. Base `main` at `38aaacf`. Three commits: reliability batch 3 (`1718315`), the quarter-pace spec (`24f7c0b`), and the pace implementation (`37e0cca`).

Reviewed against `origin/main` on 2026-12-04. Each callout below was checked in the current files. Nothing here is committed. The pull request body does not include this plan.

## Hold

Do not merge while the seven items below are open. Pace math, the run breaker, and the gate rules can stay. The failures are in the scoreboard read, the pace memo, the launcher cancel path, cache coverage, and compare identity.

## Already holding

- The 0.60 favorite gate, the 0.60 rerank gate with top 8, and the 0.80 verify gate are unchanged.
- Pace does not write Take, Ready, Lean, or Pass. It does not enter the evidence string, the claim, `factsText`, or `fairWinProb`, and it does not add or remove a ticket.
- The worked shrinkage rows match `plan files/wip/NFL-QUARTER-PACE-PLAN.md`.
- The decision breaker resets with the run and does not count `BreakerOpen` as another failure. Finished checks stay on the board.
- DraftKings and Caesars MLB stay flagged empty. Women's college hockey stays empty. No new book source was added.

## Checks recorded on the branch

These were recorded when each change landed. They were not re-run for this review.

- At `1718315`: `npm test` 193 pass, `npm run typecheck` clean, `npm run test:api` 12 pass, `npm run test:web` 114 pass.
- At `37e0cca`: `npm test` 213 pass, `npm run typecheck` clean.

The pace tests use a flattened scoreboard (`status.state`), so they do not catch callout 1.

## Callouts

Status for each row: **Fixed 2026-12-04** (uncommitted at the time of the fix; see the work log for the commit).

Work log (2026-12-04, branch `bugfixes/12-03-26`):

- 1: **Fixed.** `readScoreboardGame` reads `status.type.state` (with `status.state` kept for the older shape) and returns `inProgress` beside `state`, so overtime and a missing clock still say the game started while a pregame game does not. `intelligence/service.ts` sets `applyState` only while `inProgress` is true, so a pregame slip carries no `Game state was not applied.` note and the slate never took the in-play branch anyway. The test fixture in `test/pace.test.ts` now uses the real scoreboard shape and checks `inProgress` for live, overtime, pregame, and missing-clock cases.
- 2: **Fixed.** `buildNflPaceTable` wraps each team's season read: a failed team is skipped, the teams that answered still merge, and a season any team failed is not frozen into `runs/nfl-pace-seasons.json` so a later run completes it. `loadNflPaceTable` drops the memo entry for a failed or empty table instead of keeping a null, and `tableMemo` registers with `registerEvidenceReset` so it clears with the other evidence caches. The new loader test drives three phases over one memo key: all teams fail (null), one team answers (the null was not kept), and after `resetEvidenceCaches()` the reload picks up the team that answers now.
- 3: **Fixed.** `runSlate` names the second-signal handlers and removes them in `finally` (a `once` listener that never fired is removed by `off` too), so the launcher's next Ctrl-C reaches the options screen instead of a bare `process.exit(130)`. A cancelled outcome maps through the new `slateRunResult` to `built: false` plus the cancel message, so the launcher shows `The run was cancelled. Completed boards were kept.` instead of `Saved the slate.` — note this also means a cancelled run no longer persists the launcher form (`result.ok` is false). `RunSlateOptions` takes an injectable `signal` for tests; `test/slate-run.test.ts` runs a pre-aborted run offline and checks the result, the signal listeners, and the released lock.
- 4: **Fixed.** `odds/cache.ts` rebuilds provider health from a saved record with `savedReads`: a single source reruns its hard-empty check against the saved request's sport key, and a merged read names each absent book `unsupported` for a hard-empty league, `failed` from the saved `omitted` sentences, and `empty` otherwise. Cache hits and `odds=` replays therefore show the same health as the live read, with the same sanitized reason, and nothing is fetched. `singleReads` now takes the sport key instead of the URL. The new test in `test/pure.test.ts` covers a merged cache hit, a merged replay (DraftKings and Caesars MLB unsupported), a saved `omitted` sentence recovering as `failed`, and a single-source DraftKings MLB replay as `unsupported`.
- 5: **Fixed.** The prop compare key now carries the team (`shared/legacy.ts` `decisionKeyOf`), and missing prop rows carry their event id (`props/board.ts` `MissingRow.eventId` into the saved decision), so two no-line rows of one label keep separate identities instead of collapsing to `|prop|<label>||`. `agreementOf` no longer withholds the slate-wide rate for an absent hash: only two stored hashes that differ become `different-evidence` and leave the rate out. The `evidenceMissing` branch in `compareSlates` is gone. Tests: two no-line rows join as three comparable rows with rate 1, and the differing-hash case still withholds.
- 6: **Fixed.** `lineDiffers` no longer treats a different side as a line move: a side flip joins on the shared number, `JoinedRow.sideFlip` marks it, the note says the saves picked opposite sides, and `agreementOf` scores it as a disagreement. The terminal (`ui/compare.ts`) shows both sides (`Over / Under`, both slips), scores a flip as `❌ Disagreed` even when both verdict labels match, and its Agree cell leaves one-missing and different-evidence pairs out of the agree/disagree sentence by carrying the stored evidence hashes through `boardKeys` → `alignGroups` → `gameJoin`, matching `agreementOf`. The updated test in `test/compare-props.test.ts` and the new terminal test in `test/pure.test.ts` cover both.
- 7: **Fixed.** `buildPaceGame` leaves game confidence null when any of the four rates is null, so `thin-history` no longer borrows another team's percent, and the sentence is only `Too thin to price the total.` (moneyline: `Too thin to price the moneyline.`). The thin fixture in `test/pace.test.ts` asserts the null confidence and both exact sentences.

## After the fixes

Re-run `npm test` and `npm run typecheck`. The new tests should cover the real scoreboard shape, a single team failure that still returns the other teams, a launcher cancel that does not say `Saved the slate.`, a replay that still says `unsupported`, two no-line props that do not blank agreement, an Over against an Under, and a four-rate game with one null confidence.

Recorded 2026-12-04 after the fixes, on the working tree of `bugfixes/12-03-26`:

- `npm test`: 220 pass (was 213 before the fixes).
- `npm run typecheck`: clean.
- `npm run test:api`: 12 pass. `npm run test:web`: 114 pass.

The `After the fixes` list above is covered: real scoreboard shape (pace.test.ts), one failed team still returns the others (pace.test.ts loader test), the launcher cancel message and no leaked signal listeners (test/slate-run.test.ts), a replay and a cache hit that still say `unsupported` (pure.test.ts), two no-line props that do not blank agreement (compare-props.test.ts), an Over against an Under scored as a disagreement on the DTO and the terminal (compare-props.test.ts and pure.test.ts), and a four-rate game with one null confidence (pace.test.ts).

### 1. Pasted totals never see a live clock

- File: `espn/nfl-quarters.ts:342`, `intelligence/service.ts:70`, `sports/football/pace.ts:489`
- `readGameState` requires `status.state === 'in'`. The public NFL scoreboard puts the phase on `status.type.state` (`in`, `pre`, `post`). `period` and `displayClock` sit beside `type`, which this function does read. `nflScoreboardGame` therefore returns `state: null` for a live game.
- The unit fixture in `test/pace.test.ts` uses `{ state: 'in', period, displayClock }`, so the parser test passes.
- `analyzeRecord`'s loader always passes `applyState: true`. When conditioning does not move the mean, including a null state, the sentence adds `Game state was not applied.`
- The spec adds that sentence only for overtime, a missing clock, or a missing linescore. A game that has not started keeps the pregame band with no note. The slate never takes the in-play branch.
- Accept when: the parser reads `status.type.state`, `applyState` is set only while the scoreboard says the game is in progress, and a pregame slip does not carry the note. Add a fixture in the real scoreboard shape.

### 2. One failed team schedule silences pace for the day

- File: `espn/nfl-quarters.ts:62`, `espn/nfl-quarters.ts:115`, `slate/pool.ts:14`
- `buildNflPaceTable` loads every team through `mapPool`. The pool fails on the first throw. The team schedule call in `seasonRows` does not catch. The scoreboard fallback for missing linescores does.
- `loadNflPaceTable` catches the rejection and stores `null` in `tableMemo` for the Eastern day. `registerEvidenceReset` does not clear that map, so the next slate in the same process (the launcher stays up) reuses the null.
- The spec says a team that fails is missing from the table and the board still builds.
- Accept when: a failed team is skipped, the teams that answered are still merged, a failed table is not memoized, and the map resets with the other evidence caches.

### 3. A cancelled launcher run looks finished and arms a hard exit

- File: `scripts/parlays.ts:44`, `ui/tui/launch.ts:21`
- The first SIGINT or SIGTERM aborts the run, which is right. It also registers anonymous `process.exit(130)` listeners. `finally` only removes `onSigint`. After the run returns, the launcher keeps going. The next Ctrl-C calls `process.exit(130)` before the options screen can leave the alt screen and turn mouse tracking off.
- A cancel that already wrote a board returns `built: true` and `close: 'quit'`. The launcher replaces that with `Saved the slate.` whenever `built` is true, then clears `process.exitCode`.
- Accept when: the second-signal handlers are removed before control returns to the launcher, and the options screen shows the cancel message (`The run was cancelled. Completed boards were kept.`) instead of `Saved the slate.`

### 4. A replay drops the unsupported-book label

- File: `odds/cache.ts:695`, `odds/cache.ts:605`, `odds/direct.ts:288`
- A live read marks a hard-empty book `unsupported` (DraftKings and Caesars MLB, women's college hockey, non-FanDuel Formula 1). Cache hits and `odds=` replays rebuild coverage from `answeredReads` plus `omittedReads` only. The saved body has no `reads` array.
- `answeredReads` calls a book in the body `answered`, and an empty body `empty`. `omittedReads` only recovers `did not post this league`, which is a fetch failure. The unsupported flag is not in either place, so the replay omits those books or labels the empty body `empty`.
- Nothing is fetched, and the reason text has no key and no request URL. A live MLB read and a replay of that same save do not show the same provider health. That is the R15 and R22 requirement.
- Accept when: a cache hit and an `odds=` replay still name those books `unsupported`, with the same sanitized reason as the live read.

### 5. No-line props collapse compare and can blank the agreement rate

- File: `shared/legacy.ts:431`, `props/board.ts:798`, `shared/compare-rows.ts:110`
- A missing prop is saved with `eventId: ''`, `player: null`, and `point: null`. Its id is `${team}:${label}:missing`. `decisionKeyOf` takes the stat from `id.split(':')[1]`, so every no-line row of the same label shares `|prop|<label>||`.
- Two such rows make the set ambiguous. `joinRows` keeps the first pair and drops the rest.
- A unique label joins as `comparable` with `lacksEvidence`, because `decisionRecord` was given no evidence string and stores `evidenceHash: null`. `agreementOf` then treats that as missing evidence, and `compareSlates` withholds the agreement rate for the whole slate, including games that do have hashes. No-line rows are normal on a props board.
- Accept when: the missing-row key includes the team and the event, and a no-line row's absent hash does not withhold the slate-wide rate. Withhold a row only when both sides were verified and stored two different hashes.

### 6. An Over/Under flip is not scored as a disagreement

- File: `shared/compare-rows.ts:122`, `ui/compare.ts:178`, `ui/compare.ts:40`
- Totals and props are keyed without the side, so an Over meets an Under. That join is what R14 asked for. `lineDiffers` then treats a different `side` as a moved line, the pair becomes `different-line`, and `agreementOf` leaves it out of the rate. The note says the price or line differs even when the point and the price match and only the chosen side changed.
- On the terminal, `gameJoin` keeps the left row's Team cell, so `Over` hides `Under`. `agreeCell` compares the verdict text only, so two `Ready` labels on opposite sides count as agreed. A one-sided `—` counts as disagreed. `ui/compare.ts` does not read `evidenceHash`, so a different-evidence pair with the same verdict stays inside the agree/disagree sentence. The API path excludes those rows.
- Accept when: a side flip stays joined and counts as a disagreement, not as a line move. The terminal shows both sides. One-missing and different-evidence rows stay out of the agree/disagree totals, matching `agreementOf`.

### 7. Thin history still prints another team's confidence

- File: `sports/football/pace.ts:358`, `sports/football/pace-copy.ts:28`
- `thin-history` stores `confidence: null`. The game reducer drops nulls before the minimum, so one team with no history and three rates at 74 becomes `confidence: 74` with `worstPath: 'thin-history'`. The sentence is `Pace 74% thin-history.` and then `Too thin to price the total.`
- The spec says a team without four history seasons is not priced, and game confidence is the minimum of the four rates. 74% is the other teams' number. A failed team load (callout 2) is one way to get here. A thin history on one side is another.
- Accept when: any null confidence leaves the game confidence null, and the sentence is only `Too thin to price the total.` No percent sits beside `thin-history`.

## After the fixes

Re-run `npm test` and `npm run typecheck`. The new tests should cover the real scoreboard shape, a single team failure that still returns the other teams, a launcher cancel that does not say `Saved the slate.`, a replay that still says `unsupported`, two no-line props that do not blank agreement, an Over against an Under, and a four-rate game with one null confidence.
