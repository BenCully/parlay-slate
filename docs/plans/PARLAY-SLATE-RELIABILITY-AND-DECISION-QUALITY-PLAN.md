# Parlay Slate Reliability and Decision Quality Plan

Reviewed November 22, 2026 (America/Chicago), on `main` at `07f577d8dd9075f68096b2a88b10c75b7cf1423c`.

Status: **Review complete; implementation not started.** This is an implementation handoff, not a record of fixes already made.

The app starts, reads live books, calls Jev, saves results, and has a useful terminal interface. Its highest-priority problems are the independence and freshness of the evidence, soccer price normalization, and the distinction between a model's verification confidence and an actionable pick. Fix those before adding prediction features or judging performance from historical replays.

## 1. Instructions for the implementing agent

1. Read [AGENTS.md](../../AGENTS.md). Preserve the 0.60 price gate, 0.60 relevance gate, top 8, 0.80 verification gate, moneyline-only tickets, 2/3-leg combinations, one leg per game, top 10 by market-product ordering, sport hierarchy, and book preference. Do not lower gates to manufacture tickets.
2. This request authorized review and this plan. It did **not** request implementing these changes. A later implementation request supplies that scope. Do not treat suggestions below as edits already approved to protected rules.
3. Read [review.md](review.md), [review2.md](review2.md), and [FUTURE-IDEAS.md](FUTURE-IDEAS.md) for history. Most earlier findings are marked done. The new reproductions below concern the reviewed HEAD. Reuse the structured-pick, grading, decision-cache, and doctor ideas instead of creating competing implementations.
4. Use this tracker during implementation: set an item to `In progress` before working; record files, checks, and remaining limitations when done. Keep the original evidence intact. Statuses: `Open`, `In progress`, `Done`, `Partial`, `Blocked`, `Needs decision`, `Not a bug`. If evidence disproves a finding, record why.
5. After implementation changes, run `npm test` and `npm run typecheck`, and add the required UTC entry to [CHANGELOG.md](../../CHANGELOG.md). Add meaningful regression coverage at the public call site, not only a helper that the app might bypass.
6. Keep tests offline. Make paid smoke tests opt-in. Never commit `.env`, cache bodies containing credentials, private endpoint addresses, or raw provider logs. Do not commit or push unless requested.
7. Preserve legacy six-cell rows and current seven-cell rows when changing saved formats. Add structured fields alongside rendered cells initially. Do not require users to regenerate old snapshots.

### Rule decisions to keep separate from routine fixes

The following need an explicit product decision if implemented: changing the 168-hour default odds lifetime; treating unavailable evidence as an eligibility veto; changing the forecasting/verification criteria; unifying Jev and Tail-Jev confidence semantics; changing the contradicted-spread flip; changing ticket eligibility or Formula 1 same-race combinations. The plan provides compatible first steps for these. No approval is needed just to document a problem or implement an already-requested fix within the current rules.

## 2. What was actually exercised

### Environment and isolation

- Installed runtime: Node `v26.13.1`, TypeScript `5.9.3`, `jev-recipes` `0.9.17`. Repository CI selects Node 24 through `.nvmrc`; this review did not independently run Node 24 locally.
- Original working tree was clean. A real slate session held `runs/slate.lock`; an initial `npm start -- model=jev` correctly refused a second run.
- To avoid interrupting that session or replacing the user's saves, the runtime review used a temporary copy of the repo with its own `runs/`, `snapshots/`, odds cache, and ESPN cache. Installed dependencies were shared. The real local credentials were used without printing them.
- Production code and existing plan files were not edited for the review. Probe scripts and runtime artifacts were kept outside the repository. No bets were placed.

### Baseline and live checks

| Exercise | Result | Limit of the evidence |
| --- | --- | --- |
| `npm test` | **106 passed, 0 failed**; includes real PTY tests | Passing tests do not cover all findings below. |
| `npm run typecheck` | Passed | Runtime payload validity and betting semantics need other checks. |
| `npm start -- model=jev` in isolated copy | Completed all six sport parents / 13 leagues, saved last run and snapshot, archived the prior same-day snapshot | Odds came from copied cache; model decisions were live. |
| Full-run workload | **44 favorite groups, 132 Games rows, 480 Props rows, 621 verify claims** | Counts describe this run, not a fixed daily workload. |
| Full-run results | **0 tickets**; Props had 5 Take, 65 Lean, 410 Pass, including 134 No line rows | A no-ticket slate is valid. Missing rows require coverage diagnosis, not weaker gates. |
| Fresh NFL Games probe | Read books again, built 11 favorites, made live Jev rerank and verify calls | Props were deliberately skipped only for this focused probe. |
| Fresh NFL book health | FanDuel, BetMGM, Caesars answered; DraftKings returned **403**, named in the board note | No bypass was attempted. This does not establish permanent DraftKings failure. |
| Fresh FanDuel-only EPL Games probe | Fetched three games but rendered **0 qualifying favorites**, despite Brighton being **-220** | Reproduced the three-way parser issue in R05. |
| Live controlled Jev probes | Nine verify claims and three rerank items; returned model `jev-1.14.0` | Synthetic cases establish behavior, not predictive accuracy. |
| Measured targeted usage | **32,507 input + 2,301 output = 34,808 Jev tokens** | This is the four instrumented requests from the controlled probes and fresh NFL probe only. The full 621-claim run used additional unmetered tokens. Do not present 34,808 as the total review cost. |
| Real terminal interaction with live saved output | Opened launcher, viewed slate, clicked Props, changed sport/MLS, changed back to Games, returned to launcher, quit | Used `@microsoft/tui-test` with a PTY, not a non-TTY text dump or a visual mockup. |
| Terminal widths | Inspected 140, 100, 80, 60, and 40 columns; measured unused last column at 100/80/60/40 | Layout fit those tested widths; readability and hidden active tabs still need work. |
| `npm run odds` | Listed saved days and replay commands | Read-only; no provider calls. |
| `npm run compare -- 2026-11-22` | Correctly reported the missing Tail-Jev snapshot with recovery commands | There was no real same-day model pair. Compare alignment was exercised with synthetic saved data, not fabricated Tail-Jev output. |

The full run's qualifying favorites were NFL 11, EPL 1, UCL 14, La Liga 2, Serie A 3, Bundesliga 1, Ligue 1 2, MLS 3, NHL 3, NBA 4; NCAA, MLB, and F1 had zero. Those empty leagues were exercised as empty states, not live seasonal coverage certification. Tail-Jev was tested with mocked responses for failure/validation behavior; this review did not run a live Tail-Jev slate.

### Concrete evidence from the probes

- **Self-supporting evidence:** with the same Celtics/Warriors records and recent scoring facts, Jev returned `unsupported`, confidence **0.98**, supported probability **0.01**. Adding `Boston Celtics to win, playing at Golden State Warriors. Kickoff ...` changed it to `supported`, confidence **0.97**, supported probability **0.98**. With no usable statistics plus a pick prefix, it still returned `supported` at **0.61**. These are actual live responses from one probe run, not deterministic expected scores for a test.
- **Three-way soccer:** 95 cached merged soccer events contained FanDuel `h2h` markets with two outcomes; DraftKings had three in 95. The parser removes FanDuel's DRAW/TIE before `postedMarket(..., { threeWay: true })` requires three. The fresh EPL reproduction confirmed the end-user effect.
- **Time leakage:** an offline schedule with games on November 10 and November 21, queried for a November 15 kickoff, produced a `2-0` record and last-five average **55.0**, including the later **100-0** game. A player log similarly included both **10** and **100**, average **55.0**. The later result must not be available to that historical pick.
- **Stale in-process evidence:** a second `getBrief` after advancing `Date.now()` by 48 hours made no additional team, injury, or schedule fetch. An injury 503 remained cached in the client as an apparently clean report.
- **Invalid probabilities:** mocked Tail-Jev `noul: 1.2` passed rerank; `{ supported: 1.2, contradicted: -0.1, unsupported: -0.1 }` produced `confidence: 1.2`, `status: ready`.
- **Misleading readiness:** a mocked, confident `unsupported` verdict rendered a moneyline as **`Ready 0.95` / `Pass`**. Tickets correctly excluded it, but the Decision cell was wrong.
- **Prop fallback:** FanDuel posted Alpha Player's points; DraftKings posted Beta Player's points. Alpha appeared, while Beta said **No points line was posted**, because one bookmaker was selected before matching a team's players.
- **Event identity:** same-date `Los Angeles Clippers` versus `LA Clippers` produced two merged events in a direct helper reproduction.
- **Compare identity:** left contained Alpha on November 22 and November 29; right contained only November 29. Compare paired the right November 29 pick with the left November 22 pick, using team text and occurrence order.
- **Inputs:** `2026-02-30` was accepted and normalized to March 2; `odds=` was accepted as a live run. Non-TTY `scripts/start.ts --typo`, with an intentionally empty test key, reached the key check instead of rejecting the option. No model request was made for that invalid-argument probe.
- **Day boundary:** `inWindow(nextEasternMidnight, start, nextEasternMidnight)` returned true, contrary to the one-day exclusion of the next day.
- **Error redaction:** a mocked Tail-Jev error echoing a synthetic private endpoint appeared in `Ranking failed: ...` before the board's later scrub. No real private address was used in this reproduction.
- **Recovery:** an empty lock file could not be reclaimed automatically.

## 3. Tracker and delivery order

P0 means fix first because the decision may be supported by its own generated text. P1 means correctness, privacy, or substantial reliability. P2 means usability, cost, observability, or follow-on capability. `Confirmed` means a live/offline reproduction or direct code evidence; `Improvement` is a proposed capability, not a claim of a reproduced bug.

| ID | Priority | Work item | Evidence | Status | Implementation / checks |
| --- | --- | --- | --- | --- | --- |
| R01 | P0 | Separate proposed outcomes from factual evidence | Live + code | Done 2026-12-03 | `espn/evidence.ts` getBrief states the fixture (`X hosting Y. Kickoff …`) with no asserted result; `sports/formula1/brief.ts` describeDriver names the race without the bet sentence. Tests in `test/pure.test.ts` (`R01`) and the F1 describeDriver assertions. Gates, tickets, and slip words unchanged. |
| R02 | P1 | Preserve unknown evidence and injury status | Offline + code | Done 2026-12-03 | `espn/evidence.ts` returns typed states: `loadInjuries` is `ok`/`unavailable` with the scrubbed reason (`InjuryReport`), `teamBrief` renders `injury report unavailable (reason)` on failure and `injury report unavailable (no ESPN team match)` when the team does not match — the old `no significant injuries listed` after a failure is gone; `injuryFor` returns `InjuryReading` (`ok` with status text, `unavailable`, `unmatched`, `notListed`), so only a successful relevant lookup reads clean. `props/board.ts` describe uses `injurySentence`, a failed roster read says `roster was unavailable on ESPN` instead of `No line was posted`, and the affected prop decision carries `warning`. `slate/board.ts` moneyline decisions carry the injury warning. F1 driver rows say `no injury report is kept for drivers`. An automatic veto on thin evidence is **Needs decision** and was not built. Tests: `test/pure.test.ts` failed-ESPN case now asserts unavailable wording and the 503/player lookup state; a new case keeps `ok`/`unmatched`/`notListed` apart in brief and `injuryFor`; a props case keeps a failed roster from saying no line was posted and carries the injury warning. |
| R03 | P1 | Make historical evidence and replay semantics honest | Offline + code | Done 2026-12-03 | Kickoff cutoff through the evidence interface: `espn/evidence.ts` `teamBrief` filters the season to games strictly before the kickoff (`game.date < commence`, target game included in the exclusion) before record, margin, rest, and last-5; a failed schedule still degrades without fabricating a record. `espn/players.ts` `recentStat` takes a `cutoff` and drops log rows at or after the kickoff before any hit counting (not just the displayed last five). `props/board.ts` passes `Date.parse(commence)` into both and records `evidenceCutoff` on the decision (game decisions too, via `slate/board.ts`). A kickoff already in the past is labeled: injuries say `historical injury report unavailable` plus what the current report says `(not as of kickoff)`, `injuryFor` refuses to read the current report for a past kickoff, FotMob table lines get `(current table, not as of kickoff)`, and F1 standings get `Standings are current, not as of the race`. No as-of report is manufactured. `odds=` is labeled `odds-only replay`: `slate/board.ts` `cacheSentence` and the `core/run.ts` start line both say prices are frozen and evidence is read now, not as of that day; `npm run view` stays a free exact display. Tests: `test/pure.test.ts` case proves the Nov 15 event excludes the Nov 21 gamelog result and the Nov 15 kickoff-instant row (cutoff is exclusive), excludes a Nov 21 schedule game and a Nov 15 tied game from the record (1-0, not 1-1-1), keeps the no-cutoff read whole, and the failed-ESPN case asserts the historical wording. |
| R04 | P1 | Expire/reset evidence memoization between runs | Offline + code | Done 2026-12-03 | New `espn/runtime.ts` holds a reset registry: `registerEvidenceReset` / `resetEvidenceCaches`. `espn/evidence.ts` `buildClient` gets a `reset()` that clears `teamsPromise`, `injuriesPromise`, and the `seasons` map and registers it; `createEvidence` now keys clients by base plus the style's values (the style is serializable config), so two styles over one base no longer share a client. `espn/players.ts` `createPlayers`, `sports/soccer/fotmob.ts` `createFotmob`, and `sports/formula1/brief.ts` `loadDrivers` register resets for their `rosters`/`logs`, `leaguePromise`/`matches`, and `pending` maps. `core/run.ts` `executeSlate` calls `resetEvidenceCaches()` once per run, next to `resetBookReads`'s existing per-run behavior — so the CLI and the browser worker both recheck the disk cache, the Eastern-day rollover, the 3-hour injury TTL, and prior failures instead of holding this run's promises for the process life. Concurrent requests within one run still dedupe. Tests: `test/pure.test.ts` case runs three runs in one process — failure, reset-recovers (call 2), reset reuses the fresh disk entry (still call 2), and a backdated entry past the injury TTL refetches (call 3); a players case recovers a failed roster after a reset and shows the gamelog memo. A simulated 48-hour advance is covered by the backdated entry. |
| R05 | P1 | Preserve FanDuel soccer draw until leg selection | Fresh live + cache + code | Done 2026-12-03 | `odds/fanduel.ts` no longer strips DRAW/TIE from the canonical h2h, so FanDuel's three-way soccer market is complete and wins over a later book; `slate/board.ts` already skips Draw at leg construction, so Draw is never a parlay candidate. Test `test/soccer-draw.test.ts` runs FanDuel layout/prices stubs through `fanduelSlate -> parseOddsBody -> postedMarket -> buildBoard`: Brighton -220 reaches the board, three outcomes in the market, no Draw row. |
| R06 | P1 | Select usable prop markets per team | Offline + code | Done 2026-12-03 | `props/board.ts` adds a per-team book fallback: `teamMarketLines` walks the posted books in `BOOKS` order and returns the first book whose posted lines match a roster player, pairing Over and Under at one book per player and point. `coreRow`/`extraRow` take the chosen `TeamMarket`, so the slip names that book's price and `decision.book` is the pricing book instead of a pre-selected bookmaker. Missing-row reasons distinguish `a line was posted, but no posted player matched` from `no line was posted` and from a failed roster read. Tests: `test/pure.test.ts` R06 case prices a team's player from DraftKings when FanDuel posted nothing for that team (slip `Take Mahomes anytime TD -150`, `decision.book` DraftKings) and asserts the unmatched-player reason. Limits: the extra prop still stays on a featured player or the kicker, skips tiny unders, and no player is invented. |
| R07 | P1 | Use stable event identities for merge and tickets | Offline + code | Done 2026-12-03 | `odds/direct.ts` exports `participantKey` (accent folding, women's-mark strip, punctuation fold, and the shared alias table) and `eventKeyOf(sport, event)` — sport, alias-folded participants in sorted order-independent form, and the Eastern day. `matchKey` (merge buckets) now uses it, so book spelling differences such as `LA Clippers` vs `Los Angeles Clippers` merge into one event that keeps both books, and swapped home/away ordering merges instead of splitting. `slate/board.ts` carries `eventKey` on every `Leg` (canonical event key for normal games; the driver-selection id for Formula 1 outright legs, so the same-race permission is preserved), the ticket combination filter dedupes on `eventKey` instead of the `game` display phrase, and the board's games count uses it too. Doubleheader clustering, stale-start behavior, and the existing merged-id tests are untouched. Tests: `test/pure.test.ts` covers alias merge, swapped-side merge, two dates staying apart, order independence, and sport separation; `test/board.test.ts` proves two alias listings of one game can never pair into one ticket while other tickets still exist. |
| R08 | P1 | Validate normalized payloads and market pairs | Offline + code | Done 2026-12-03 | Domain validation at the odds boundary. `odds/http.ts` `americanPrice` drops any value under 100 in magnitude — including numbers — so a `0` or `+1` display odds reads as no price instead of implied probability 1. `odds/cache.ts` `parseOutcome` rejects prices under 100 in magnitude or non-finite; `parseEvent` rejects a commence time that is not a real instant; `parseBook` rejects duplicate side names within one market row (a duplicated home outcome or a spread paired with itself), while alternate lines in separate market rows stay valid. `slate/board.ts` `getLegs` builds a total only when over and under carry the same point; mismatched or one-sided totals become the existing `no-line` row instead of quoting a broken pair. A corrupt saved body on a cache hit or a replay throws `The saved odds cache is corrupt: Odds API returned an unexpected payload. …` and still never fetches; a malformed favored book is omitted with a safe diagnostic so a valid later book prices the slate. FanduelSlate typing from f7dd010 left alone. Tests: `test/pure.test.ts` covers 0/±1/±99/±∞/NaN prices, `not-a-date` commence, duplicate home outcome, self-paired spread, alternate lines, `americanPrice` floor cases, the corrupt-replay rejection with zero fetches, and the FanDuel-garbage/BetMGM-valid merge; `test/board.test.ts` covers mismatched and one-sided totals versus a matched total. |
| R09 | P1 | Validate CLI/calendar dates and day boundaries | Offline + code | Done 2026-12-03 | `slate/window.ts` gains `isCalendarDay` (round-trip, leap years); `readStartArgs` uses it for the slate date and `odds=`, rejects empty `model=`/`odds=` before any key check, and `scripts/start.ts` passes launcher prefill through the same parse in non-TTY mode so a typo fails before keys, locks, network, or model calls. `inWindow`, FanDuel's two slate filters are half-open (`from <= kickoff < to`). `isCalendarDay` replaces the shape-only regex in the TUI commands/settings/options and `scripts/compare.ts`. Tests in `test/pure.test.ts` (`R09`): leap day accepted, 2026-02-30/2025-02-29 rejected, empty named args rejected, and the real `scripts/start.ts` entry spawns and exits 1 on `--typo` with no key check. Eastern-day definition unchanged. |
| R10 | P1 | Validate Tail-Jev probabilities and result identity | Offline + code | Done 2026-12-03 | `decisions/judge.ts` noul/choice results now require probabilities in `[0,1]`, exact known option keys, a mass within 0.01 of 1, and a choice that agrees with the highest probability (ties allowed); `verify` rejects 0 and more than 100 claims per call. Invalid rows leave `No call` through the existing failure path. Tests in `test/pure.test.ts` (`R10`). Gates unchanged. |
| R11 | P1 | Scrub errors before every output boundary | Offline + code | Done 2026-12-03 | `decisions/judge.ts` failureText scrubs through `scripts/scrub.ts` before a problem is reported, and the decide() HTTP error path scrubs the provider message (endpoint, key, bearer, query credentials) before throwing. Test in `test/pure.test.ts` (`R11`): a 502 body carrying the synthetic endpoint, key, bearer, apiKey param, and HTML produces a problem naming neither value. |
| R12 | P1 | Share provider failure handling across a run | Code; targeted mock acceptance needed | Done 2026-12-03 | `decisions/judge.ts` gains a run-scoped decision breaker: `resetDecisionBreaker`, `decisionBreakerOpen`, `decisionBreakerProblem`, `noteDecisionFailure`/`noteDecisionSuccess`, and `BreakerOpen`. Three consecutive provider failures across rerank, Games verify, or Props verify open it for the rest of the run; `rerank` and the tail-jev loop catch `BreakerOpen` and stop with `stopped: true`. `slate/board.ts` `verifyAll` drops its local counter, checks the breaker before each 50-claim chunk, and breaks without counting the open state as a new failure, keeping the checks that finished. `core/run.ts` calls `resetDecisionBreaker()` beside `resetEvidenceCaches()`, so the next run in the same process starts closed. `scripts/parlays.ts` wires an `AbortController` to SIGINT/SIGTERM: the first signal aborts the run so `executeSlate` writes its `status: cancelled` checkpoint before the token-checked lock release, and a second signal exits 130. Tests: breaker spans rank/Games/Props with a per-run reset, finished checks are preserved and later calls fail fast, cancellation interrupts a pending provider call (`RunCancelled`). Limits: process-scoped per run, not shared across processes; gates unchanged. |
| R13 | P1 | Store structured picks, evidence, and run provenance | Improvement; prerequisite | Done 2026-12-03 | `shared/saved-slate.ts` extends `SavedDecision` (no `SavedPick`, no second array): sport/league, `quoteAt` + `quoteState` (cached/live), `quotedAlternatives` (other books' quotes, market/side/book/price/point), `evidenceObservedAt` + `evidenceCutoff` slot, `provider` + `providerModel` (jev-recipes model now kept; tail-jev reads payload `model`), `promptVersion` (`DECISION_PROMPT_VERSION` in `decisions/judge.ts`), full `probabilities`, `chosenProbability`, separate `providerConfidence` from a choice answer, `dropReason`, `gates`, `inputHash` over provider+prompt+claim+evidence (`slate/records.ts` decisionRecord), `executionMs`, and `usage`. `slate/board.ts` collects quoted alternatives in `getLegs` and stamps every game decision; `props/board.ts` stamps per-event quote time and observedAt. Run status stays the `RunFileStatus` values `core/run.ts` already writes. `shared/legacy.ts` validates the new numbers and fails the whole load with an `Invalid saved slate` message; `scripts/view.ts` `readSavedSlateFile` uses the same loader so a corrupt file no longer reports `No saved slate`. Tests: `test/board.test.ts` R13 case (provenance on every decision, alternatives from DraftKings, gate/cap reason, round-trip without id or precision loss, redaction of the stub key/url/bearer over every new field) and `test/pure.test.ts` (input-hash identity, invalid decision row rejected, view invalid-file error). Old saves open; `npm run view` still renders `groups`; the web DTO is unchanged. Limited: evidence text stays hashed (durable reference only), provider usage is null when a provider sends none, and props leave `league` null. |
| R14 | P1 | Compare the same events, markets, and evidence | Offline + code | Done 2026-12-03 | `shared/legacy.ts` exports `decisionKeyOf` — prop = event/stat/player/point through the row id's market segment, total = event+point, moneyline/spread = event/market/side/point — and `decisionKey` delegates to it, so `shared/compare-rows.ts` and `ui/compare.ts` share one identity. `compareSlates` joins through the shared `joinRows`/`agreementOf` helpers with states comparable/different-line/different-evidence/one-missing/ambiguous/incomparable; only comparable rows count toward the rate, and the reason names how many rows read different evidence. `ui/compare.ts` zips each board's `decisions` with its flat text rows so groups key on `event:<id>` and rows on `decisionKeyOf` (used only when both sides can produce them, so a structured save beside a legacy save still lines up by team); tickets match on the sorted set of leg event ids, not slip text; the Agree cell reads the decision instead of exact slip equality; a moved price or line shows both values (`-150 / -135`). Tests: DTO over meets under, different stats stay separate, a different evidence hash keeps the row out of agreement with its reason, legacy rows still display; the terminal compare joins on shared keys, shows both prices, and matches reordered ticket legs. Legacy fallback keys stay on date/team/market/line text, and a repeated identity gets an occurrence suffix rather than a forced match. |
| R15 | P1 | Show actual price age and durable source health | Live + code; policy choice | Done 2026-12-03 | `SourceCoverage` on `SavedProps` (and games boards) records attempted, answered, empty, unsupported, and failed books with used/configured, a sanitized reason, and an `at` stamp. `odds/direct.ts` `booksFetch` classifies each book (failed/unsupported/empty/answered) and exports `sportKeyOf`; `odds/cache.ts` `buildCoverage` groups `BookRead`s and rebuilds coverage on cache and replay hits. `slate/board.ts` persists per-board coverage and the cache sentence carries the absolute Eastern read time plus age; `props/board.ts` persists per-tab coverage with the latest `savedAt`. Distinct diagnostics: a 403 names the book, an unsupported sport says which book has no odds for it, a 200 with an unreadable body is a changed payload, and a hard empty is labeled instead of silent. Tests: hard-empty DraftKings/Caesars adapter entries make no fetch, the four failure modes produce distinct messages, `buildCoverage` grouping, and cache-hit reads rebuild. Limits: the 168-hour odds cache lifetime is unchanged and any shorter live TTL remains a separate decision; `npm run view` and `npm run compare` stay free. |
| R16 | P1 | Make verdict, confidence, and eligibility explicit | Offline + live + code | Done 2026-12-03 | `slate/board.ts` decisionLabel reads the verdict first: supported + 0.80 cleared is `Ready`, supported short of it is `Review`, and an unsupported or contradicted check is `Pass <confidence>` at any confidence, matching props/spreads. Confidence display uses a new threshold-aware `formatConfidence` (three decimals near 0.80) in the label, gate sentences, and props labels, so 0.799 no longer prints as a cleared 0.80. Slip verbs, the saved action (`actionFromVerdict`), tickets, and gate semantics unchanged. Tests: `test/board.test.ts` R16 case (unsupported 0.95 reads `Pass 0.95`, never Ready, and stays out of tickets) and the existing gates test. |
| R17 | P2 | Make the terminal scannable at common widths | Real PTY | Done 2026-12-16 | Per-header column floors (Decision 12, Slip 10, Price 6, Date 13…) with shrink priority protecting action columns: a slate table renders only when Decision/Price/Slip fit whole, otherwise it stacks earlier — 80-col fragmented Slip/Date gone, 100+ stays complete table mode. Tab row windows around the active index so the active sport/league is always visible at 40 cols (source/date drop order preserved). FI-11 filter in `presentScreen`: `/` status-row input (all keys routed to input while open, mouse ignored then, Ctrl-C still restores), Enter keeps, Esc clears, `t` Take-only, `0 rows match` empty state; `q exits` vs `q returns to launcher` via `fromLauncher` threaded from the TUI launcher. Tests: `test/r17-screen.test.ts` (11) at 140/120/100/80/60/40 with long live-shaped rows (no line over width-1, complete-or-stacked), tab visibility, filter reducer, resize purity, plus a PTY smoke typing the filter; existing PTY click/wheel/ctrl-c tests pass; risk-50 unchanged (display only). Limits: windowed-tab clicking at 40 cols shares the tested hits path but has no dedicated PTY case; compare pages ignore the filter argument. |
| R18 | P2 | Meter provider work and expose useful progress | Live; improvement | Done 2026-12-16 | `decisions/telemetry.ts` records one entry per chargeable provider request (provider, model, stage, league/sport, item/claim count, duration, input/output tokens with null=unknown, success, retries=0 today since no retry loop exists, cacheState for R19); chunked usage counts once per request, not per saved row; cache hits are traceable but excluded from chargeable totals; breaker-open records nothing. Aggregate persists as optional `usageSummary` on the saved slate + manifest and prints an end-of-run line. Progress counts only finished claims (premature "Checking X of N" fixed in `slate/board/verify.ts` and the tail-jev loops), carries elapsed time, and suppresses consecutive duplicate notes. Stage timing (`slate/timing.ts`, FUTURE-IDEAS 8) appends `runs/timing.jsonl` per run and `npm run timing` reports medians/slowest. Tests: `test/r18-telemetry.test.ts` (11 new) covers chunked Games+Props reconciliation, partial failure, simulated retries/cache hits, and view/compare producing no usage; `npm run check` 360 unit + 26 API green, golden parity intact, risk-50 unchanged; no gate touched. Limits: dry-run estimate helper exists (`estimateDecisionRequests`) but its CLI wiring lands with R20; live smoke of the summary line not run (no paid runs). |
| R19 | P2 | Cache decisions by exact input and provider version | Improvement; existing idea | Done 2026-12-16 | `decisions/cache.ts`: atomic gitignored JSON entries under `runs/decision-cache/` keyed by provider kind, `DECISION_PROMPT_VERSION`, kind, exact question/criteria/state or ordered claims, and gate options (`minConfidence`/`topK`/`minRelevance`); 24h TTL bounds mutable-alias staleness, returned `providerModel` recorded in-entry. Jev rerank (whole batch), jev verify, and tail-jev `decide()` store validated RAW payloads; hits replay identical mapping/gates (conclusions byte-identical; `usage=null`/`executionMs=0`, telemetry `cacheState: hit` — never presented as fresh calls; breaker untouched). Corrupt/version-mismatch/expired entries miss and recover; failures, invalid payloads, and cancellations write nothing. `decisions=fresh` (CLI/direct + per-run reset in `core/run.ts`) bypasses independently of price `--fresh`; cache is off under `PARLAY_OFFLINE=1` unless a dir is pinned. Tail-Jev client split verbatim to `decisions/autojev.ts` for the size budget. Tests: `test/r19-decision-cache.test.ts` (11 new) — zero duplicate calls on identical rerun per path, misses on evidence/point/provider/prompt/gate changes, corruption/TTL/refresh, no-entry-on-failure/cancel, view/compare never import the cache; risk-parity green, risk-50 conclusions unchanged. Limits: TUI does not thread `decisions=fresh` yet. |
| R20 | P2 | Allow scoped runs and optional Props | Improvement; existing idea | Done 2026-12-16 | `sports=` (league/parent ids) + `props=off` in `readStartArgs`/`scripts/route.ts`, validated in `sports/index.ts` before keys/lock/network; `scripts/parlays.ts` builds scope/includeProps (default all+Props unchanged); `core/run.ts` asserts known scope and prints the intended scope pre-run. Scoped snapshot saves merge skipped sports from the previous same-day/model snapshot with `fromSavedAt`/`fromRunId` marks in `scripts/snapshot.ts` `mergeScopedSnapshot` (never re-dated), persist `scope`, badge retained tabs in `ui/screen.ts`, and stamp terminal compare; TUI Start/Replay gain Sports checkboxes + Include Props persisted in `tui-settings.json` (never risk). Tests: `test/r20-scope.test.ts` (10) — NFL Games-only makes no other-sport/Props fetches, unknown ids throw pre-network, merge keeps originals, legacy loads, settings round-trip; golden/risk parity green, risk-50 unchanged. Limits: R18 estimate helper is test-pinned but not printed (counts only exist inside `buildBoard`); web compare header has no scope (contracts untouched) — retained rows still drop out of agreement on evidence hash. |
| R21 | P2 | Improve partial-run and lock recovery | Offline + code | Done 2026-12-03 | The same-process signal path no longer deletes the lock unconditionally: `scripts/parlays.ts` aborts the run on the first SIGINT/SIGTERM so `executeSlate` writes its cancelled checkpoint and the `finally` releases through the token-checked `releaseOwnedLock`; a second signal exits 130. Tests: two racing acquisitions end with exactly one owner, `releaseOwnedLock` leaves a foreign-token file in place (and the restart's own release also leaves it), a write failure into a read-only directory leaves no partial lock, and restart after release re-acquires; the empty/malformed/stale/live cases and stale takeover were already covered. A reopened partial or cancelled save says so: `ui/screen.ts` `statusLines` names the run status and, on a schemaVersion 1 save, the leagues with no board — a league that answered empty is not named — and every banner line stays within the width. Tests: the partial banner names NCAA and the soccer leagues, a succeeded or pre-version save shows nothing, and the width holds at 40/60/100. Limits: only current saves can name missing leagues; older saves show the status word only. |
| R22 | P2 | Diagnose source coverage and restore seasonal support | Live + code | Done 2026-12-03 | The DraftKings and Caesars MLB `empty: true` integrations stay, but they are labeled unsupported through the new coverage instead of reading as a silent zero-game answer; women's college hockey and the non-FanDuel F1 notes are unchanged. The four failure modes are distinct at the adapter entry: a 403 names the book and the status, an unknown sport says that book has no odds for it, a 200 with an unreadable body is a changed payload, and a hard empty is labeled empty. Tests: `test/pure.test.ts` covers the DraftKings 403, unknown-sport, and changed-payload messages with zero fetches. Limits: no book was bypassed, no new source or key was added, and no seasonal MLB reactivation was attempted; the flags come back only when the books are verified in season. |
| R23 | P2 | Improve sport-specific evidence correctness | Code; targeted fixtures needed | Done 2026-12-03 | No hardcoded season anywhere: `espn/players.ts` derives the season label from the gamelog payload (`Log.season`), combines the regular-season and category gamelogs by event id with the full-stat row winning, and carries the season into its messages. `espn/evidence.ts` `recordOf` labels records with ties `(W-L-T)`; `sports/soccer/fotmob.ts` `tableLine` labels FotMob records `(W-D-L)` so the two sources are not confused. `sports/formula1/brief.ts` derives the standings season from the payload with a `readAt` provenance stamp (`StandingRead`, `standingsSeason`) instead of a hardcoded 2026; `espn/cache.ts` gained `readEspnCacheStamped` for that. Tests: gamelog derived stats count measured zeros as values (average rounding 0.25 → 0.3), the under count, and the absent passer-only touchdown game; the W-D-L and F1 wording cases were updated. Limits: offline fixtures only, no live probe. |
| R24 | P2 | Explain ticket execution, products, and spread flips | Code; product decisions | Done 2026-12-16 (compatible fixes; 2 decisions open) | Disclosure only — eligibility, ranking, sizes, F1 same-race permission, payout math, and flip behavior unchanged. Rendered tickets label `market product`/`product`, show each leg's book + quote time (`slate/board/tickets.ts`, `Leg.oddsAt` stamped in `slate/board/legs.ts`), and state mixed-book/single-book/shared-race/not-a-quote assumptions in the comment; `SavedTicketLeg.quoteAt` persists (legacy validator accepts old saves). Whole-number contradicted flips append the push disclosure in `spreadComment`. Golden fixtures updated text-only (products/legs pinned). Tests: `test/r24-tickets.test.ts` (6) + golden/risk-parity green. **Needs decision (unchanged behavior):** must tickets be placeable at one common book? Must a contradicted flip require an independently verified opposite-side claim? |
| R25 | P2 | Add grading, evaluation, and portable exports | Improvement; existing ideas | Done 2026-12-16 | Reuses Review graders (`review/grade.ts`, `settle.ts`, `match.ts`, `prop-stats.ts`, outcomes parsers) behind explicit `grading/settlement.ts` policies: pending/win/loss/push/void/cancelled/postponed/unknown distinct, soccer-draw ML loss, spread/total push, DNP void (incl. MLB pitcher policy), missing box score = unknown, F1 position-vs-phrase, ticket void-leg drop with <2 live legs = void. `npm run grade` (fixture mode tested, live mode gated via `core/network.ts` and NOT run) writes gitignored `grades/<day>-<model>.json` idempotently; `npm run calibration` reports descriptive slip/confidence cohorts (verdict confidence ≠ win probability; Brier only vs market-implied), identical-evidence model disagreements, and CLV from the newest pre-kickoff same-book cache record (`readCatalog` exported); `npm run export` renders MD/CSV from structured decisions. No module imports or changes `shared/risk.ts`. Tests: 22 in `test/r25-*.test.ts` over synthetic ESPN fixtures (each sport/state, doubleheader, corrections, CLV, export round-trip); risk-50 unchanged. Limits: live grade smoke, web compare history screen, and launcher Export action not built. |
| R26 | P2 | Add doctor, fixtures, and current operational docs | Improvement + docs audit | Done 2026-12-16 | Offline `npm run doctor` (`scripts/doctor.ts`): Node/engines, env presence only, settings validity, data-root writability, lock classification mirroring `scripts/lock.ts`, saved-schema validation naming corrupt files, snapshot/odds pairs, preview-only size report; `--network` is one bounded opt-in probe; `--json` supported. Capture tooling (`scripts/capture.ts`, `CAPTURE_DIR` hooks in `odds/http.ts`/`odds/betmgm.ts`, pure sanitizer + key-diff) built but NOT run live; hand-authored synthetic fixtures in `test/fixtures/books/` for FanDuel/DK/BetMGM/Caesars incl. the soccer-draw regression. README/manual reconciled (Lean, view vs `odds=` vs `--fresh`, source health, empty-vs-failed; screenshot refresh deferred), FUTURE-IDEAS stale CI/scrubber prose fixed. Tests: 13 in `test/doctor.test.ts` (temp-root doctor, corrupt/hard-fail, sanitizer, fixture normalizers); risk-50 unchanged. Limits: live fixture capture and screenshot refresh are manual Ben steps; snapshot prune remains out of scope (report only); CI Node coverage unchanged (`.nvmrc` 26). |

Suggested batches:

1. **Immediate correctness:** R01, R05, R10, R11, R09, R16. These are focused changes with concrete reproductions.
2. **Evidence and data contract:** R13, then R02/R03/R04/R07/R08. Coordinate the types once so each fix does not invent a different metadata shape.
3. **Reliable execution and comparison:** R06, R12, R14, R15, R21, R22/R23.
4. **Usability and cost:** R17, R18, R19, R20, R26.
5. **Evaluation and expansion:** R24/R25 after identity, timestamps, and frozen evidence are trustworthy.

## 4. Proposed fixes and acceptance criteria

### R01 — Remove the answer from the evidence

**Files:** `espn/evidence.ts` (`getBrief`), `sports/formula1/brief.ts` (`describeDriver`), `slate/board.ts` (rerank/claim construction), `decisions/judge.ts`.

**Problem.** `getBrief` prefixes factual material with `${leg.team} to win`. The F1 brief appends the proposed win/top-2/podium bet, even when no championship data exists. `jev-recipes/verify` asks whether supplied evidence states or implies the claim. The app itself has inserted the assertion that it wants verified. The live ablation above demonstrates that this changes the verdict materially.

**Fix path.**

1. Build a factual `GameEvidence` object containing fixture context, dated observations, and source status. Keep the proposed outcome in the claim only. Use neutral context such as `Boston Celtics at Golden State Warriors; scheduled kickoff ...`.
2. Keep `leg.pick` as a candidate label for rerank, but do not include an assertion of the outcome inside the evidence passed to verify. Apply the same discipline to F1 and prop evidence.
3. Add prompt/evidence version metadata so old decisions cannot be reused after this fix (R13/R19).
4. First ship this data-quality fix with all gates intact. Then evaluate a **separate** product proposal: a textual entailment check is not a calibrated forecast. Five historical games do not establish a future winner, total, or prop result. If an evidence-based forecasting stage is desired, specify it separately and retain verification for factual support. Do not quietly change the recipe criteria or relabel verifier confidence as win probability.

**Acceptance.** Offline fixtures assert that evidence contains no generated win/cover/prop prediction. F1 missing-data text contains no asserted finish. Mock-provider integration captures the exact state sent for each claim. A small opt-in live ablation confirms the removed prefix cannot be the source of support; do not assert exact model probabilities in CI. Zero tickets after the correction remains acceptable.

### R02 — Distinguish unavailable reports from healthy players

**Files:** `espn/evidence.ts` (`loadInjuries`, `teamBrief`, `injuryFor`), `espn/players.ts`, `props/board.ts` (`describe`), `slate/board.ts` (`decisionComment`), soccer/F1 evidence adapters.

**Problem.** An injury failure becomes `no significant injuries listed`; `injuryFor` returns null for both failure and a successful no-match. Props then assert the player is not Out/Doubtful/Questionable/IR. A failed team match produces similarly reassuring injury prose. The offline 503 reproduction reached both model evidence and the board's `No significant injuries on either report` text.

**Fix path.** Return typed evidence states: `ok`, `unavailable`, `unmatched`, `notListed`, plus observation time and reason. Render `Injury report unavailable` for failures. Emit a clean health statement only after a successful, relevant lookup. Keep roster mismatch, no recent observations, and an empty successful report distinct. Carry evidence warnings to each affected pick, not just stderr. An automatic veto on incomplete evidence is a separate rule decision; truthful wording and diagnostics can land first.

**Acceptance.** Stub injuries with 503, timeout, malformed JSON, empty successful report, and a real Out player. Verify the evidence and rendered comments for each path. A failed roster read must not say the book posted no player when matching was impossible.

### R03 — Prevent future-result leakage and identify odds-only replay

**Files:** `espn/evidence.ts` (`loadSeason`, `teamBrief`), `espn/players.ts` (`gamelog`, `recentStat`), `sports/formula1/brief.ts`, `sports/soccer/fotmob.ts`, `scripts/parlays.ts`, `odds/cache.ts`, replay UI/manual.

**Problem.** Team records/form use every completed game returned now, including games after a historical target kickoff. Player stats have no cutoff parameter. `odds=` freezes prices but still reads current evidence and makes new decisions; current injuries, tables, and F1 standings cannot reconstruct what was known on the saved day.

**Fix path.**

1. Pass an explicit evidence cutoff through the evidence interface. For historical pregame review, exclude the target event and observations at/after the cutoff before calculating record, margin, rest, and player hit counts. Do not merely filter the final displayed last-five list.
2. Store the exact evidence used at decision time, including `observedAt`, cutoff, source dates, and a content hash (R13). Separate event time from the time the app observed a report.
3. Label today's existing mode **odds-only replay; current evidence**. Keep it useful without claiming it is a backtest. Add an explicitly frozen-evidence replay only when the recorded material exists.
4. If historical injuries/table/standings were not captured, say `historical evidence unavailable`. Do not manufacture an as-of report from a current endpoint. Preserve `npm run view` as a free exact display replay.

**Acceptance.** The November 15 fixture excludes the November 21 result and reports one earlier game. Test same-time boundaries, target-game exclusion, roster/season selection, current versus frozen replay, and missing historical evidence. Frozen replay must not read live ESPN/FotMob or silently substitute a current report.

### R04 — Bound in-memory evidence caches to a run or a real expiry

**Files:** `espn/evidence.ts` (`clients`, `teamsPromise`, `injuriesPromise`, `seasons`), `espn/players.ts` (`rosters`, `logs`), `sports/soccer/fotmob.ts`, `sports/formula1/brief.ts`, `scripts/parlays.ts`.

**Problem.** The launcher reuses module-level clients indefinitely. Their promises bypass the disk cache's 3/18-hour and same-Eastern-day limits. Failed or empty results are also memoized. Book reads reset at each run; evidence reads do not. Restarting the process currently changes freshness behavior.

**Fix path.** Prefer run-scoped evidence clients. Otherwise add explicit reset functions and invoke them once before a new run, with bounded successful TTLs and eviction of failed promises. Deduplicate concurrent requests within the run. Include style/season in client identity rather than keying `createEvidence` solely by base URL. Reset FotMob league/match and F1 driver promises too.

**Acceptance.** Two runs in one process must reuse valid disk entries but recheck expired injuries, midnight rollover, and prior failures. A simulated 48-hour advance must trigger refresh. Add a failure-then-recovery case. Ensure no duplicate requests explode during one board build.

### R05 — Keep the soccer draw in normalized FanDuel markets

**Files:** `odds/fanduel.ts` (`fanduelSlate`), `odds/books.ts` (`marketReady`), `slate/board.ts` (`getLegs`), FanDuel fixtures/tests.

**Problem.** `fanduelSlate` removes outcomes whose kind is DRAW/TIE. The three-way completeness check then rejects FanDuel, so merged soccer silently loses the preferred book and FanDuel-only soccer can become empty. Fresh EPL contained Brighton **-220**, yet the Games board showed no favorites.

**Fix path.** Preserve and normalize the draw outcome in the canonical `h2h` market, including its actual price. Skip Draw/Tie only when constructing parlay candidates, where that logic already belongs. Require distinct home, away, and draw selections for soccer. Do not weaken the completeness check to accept a two-outcome soccer market.

**Acceptance.** Add a sanitized three-runner FanDuel layout/price fixture and test `fanduelSlate -> parseOddsBody -> postedMarket -> buildBoard`. FanDuel must win over later books when complete, Brighton must reach the 0.60 gate, and Draw must never become a leg. A truly incomplete FanDuel market must still fall back to the next complete book. Existing NFL/F1 behavior must remain intact.

### R06 — Fall back to the next usable prop book for each team

**Files:** `props/board.ts` (`loadPropBoard`, `postedLines`, `coreRow`, `extraRow`), `odds/books.ts`.

**Problem.** One book is selected for a prop market before roster/team matching. A market containing only Alpha's players prevents Beta from using a valid DraftKings line. One-sided or unmatched outcomes can similarly hide a later usable market. `No line` then overstates what the book data actually says.

**Fix path.** Iterate books in the existing preference order **per team and market**, resolve eligible players, and select the first usable team offering. Keep Over and Under paired at one book, one player, and one point. Keep each selected core/extra's provenance. Preserve featured-player and tiny-under rules. Distinguish `not posted`, `roster unavailable`, `player unmatched`, `partial market`, and `book unavailable`.

**Acceptance.** Reproduce Alpha-only FanDuel and Beta-only DraftKings: both teams receive points rows. Test later-book fallback on unmatched players and incomplete pairs, plus a complete preferred-book case. Do not merge one book's Over with another's Under. Missing extra rows are allowed when nothing usable exists.

### R07 — Normalize event identity once and use it everywhere

**Files:** `odds/direct.ts` (`matchKey`, `clustersOf`, `mergeBookEvents`), `espn/evidence.ts` name helpers, `slate/board.ts` (game identity and combinations), `ui/compare.ts`.

**Problem.** Merge buckets use lowercase raw names and Eastern day. Alias differences can split one event; same-day repeat fixtures need more than team/day identity. Tickets use `leg.game` text for uniqueness. Two NFL opponents on different dates with identical names can be incorrectly treated as one game; duplicate aliases can evade deduplication.

**Fix path.** Define a shared canonical event identity containing sport/league, resolved participants, scheduled kickoff and disambiguator, with an ESPN event ID when known and all book IDs retained. Use existing alias/accent helpers without unsafe fuzzy merges. Preserve doubleheader and reschedule handling. Tickets should deduplicate canonical event IDs, not display phrases. Keep a separate race ID and driver-selection ID for F1 so the current same-race permission is preserved.

**Acceptance.** Alias variants merge once; different leagues do not merge; doubleheaders stay separate; two different dates for the same teams remain distinct; swapped home/away ordering is handled deliberately. Duplicate listings never create two legs from the same game. Preserve existing doubleheader and stale-start tests.

### R08 — Validate domain values, not only object shape

**Files:** `odds/cache.ts` parsing/cache-hit path, `odds/http.ts` (`americanPrice`), `odds/books.ts`, `odds/lines.ts`, `slate/board.ts` (`getLegs`), ESPN/FotMob payload readers.

**Problem.** Finite numbers and nonempty strings are insufficient. Price `0` is accepted and becomes implied probability **1**. Moneyline/spread completeness counts outcomes without establishing distinct participants. Totals need identical points. Invalid timestamps can survive parsing. Several upstream readers use `any` and optional chaining but still assume arrays/objects; a parseable wrong payload can look empty or throw later.

**Fix path.** Validate canonical event timestamps, participants, allowed American price representation (normally magnitude at least 100), finite line points, distinct sides, opposite spread points, and same-point totals. A malformed favored book should not beat a valid later one. Validate upstream top-level arrays and essential fields; use small typed parsers at provider boundaries, not a wholesale framework rewrite. For an invalid cached body, quarantine/report it: live mode may refetch; replay must report corruption and must not fetch.

**Acceptance.** Add cases for 0, +/-1, NaN/infinite prices, invalid commence time, duplicate home outcomes, mismatched totals, self-paired spreads, and malformed `events`/`teams`/`seasonTypes`. Confirm a bad provider is omitted with a precise safe diagnostic. Valid empty successful boards must remain distinguishable from schema failures.

### R09 — Reject bad arguments and use half-open Eastern windows

**Files:** `scripts/start.ts`, `scripts/route.ts`, `decisions/judge.ts` (`readStartArgs`), `slate/window.ts`, `odds/http.ts` (`inWindow`), direct adapters, TUI date/settings parsers.

**Problem.** Regex-shaped dates can normalize to another day. Empty `odds=` silently becomes live behavior. Non-TTY start discards unrecognized launcher arguments and runs `direct([])`, potentially spending tokens for a typo. The upper window boundary is inclusive, admitting next-day midnight.

**Fix path.** Add one calendar-date validator that round-trips year/month/day, including leap years. Use it for CLI, picker/settings, compare, and replay. Reject empty named parameters and unknown arguments before key checks, locks, network, or model calls. Keep legitimate launcher flags and `.json` prefill behavior explicit; define a clear non-TTY response for view-only input. Standardize all event windows as `from <= kickoff < to`, including FanDuel's handwritten filtering and cached family filtering.

**Acceptance.** Spawn the **actual `scripts/start.ts` entry** in non-TTY mode with `--typo`, `11/20`, `odds=`, impossible dates, and legitimate flags. Assert failure and zero mocked network calls for invalid input. Test leap day, spring/fall DST days, one instant before end, exact end, and next-day games. Preserve the documented Eastern-day definition.

### R10 — Reject invalid Tail-Jev probabilities and enforce result contracts

**Files:** `decisions/judge.ts` (`noulResult`, `choiceResult`, `verify`, provider adapter boundary), `test/pure.test.ts`, board integration tests.

**Problem.** Tail-Jev checks finite numbers but not range, probability mass, or agreement between `choice` and its highest probability. Invalid 1.2/-0.1 values became ready decisions in the reproduction. Jev's installed recipe parser already has stricter range/mass/top-choice checks. Tail-Jev also lacks the documented 100-claim ceiling in its direct adapter call, though callers normally chunk at 50.

**Fix path.** Validate `[0,1]`, exact known option keys, probability sum within a documented rounding tolerance, selected maximum (with tie tolerance), unique IDs, and 1..100 claim count. Keep Tail-Jev's gate on chosen-option probability. Validate result IDs against submitted IDs and treat missing/duplicate/unrequested results as contract failures rather than silently overwriting a Map. Do not clamp invalid values into valid picks.

**Acceptance.** Cover negative/over-one/NaN values, missing/extra options, inconsistent choice, bad mass, ties, duplicate IDs, 0/101 claims, and valid rounded distributions. Board integration must leave affected rows `No call`, retain the board, and exclude them from tickets.

### R11 — Scrub at the first error-output boundary

**Files:** `decisions/judge.ts` (`failureText`, `decide`, both catch/log sites), `scripts/scrub.ts`, UI/entry error handling.

**Problem.** Board notes are scrubbed later, but Tail-Jev logs raw provider messages first. An echoed configured endpoint reaches stderr. Replacing only the bearer key in `decide` is insufficient for the repo's prohibition on printing the private address.

**Fix path.** Use the central scrubber before logging, storing, returning a problem, or constructing a user-visible error. Prefer allowlisted error codes/status plus bounded sanitized messages over raw HTML/payload dumps. Audit direct console paths as well as top-level catches. Keep diagnostics useful without request URLs or keys.

**Acceptance.** With synthetic env values, inject errors containing the exact endpoint, key, bearer token, query credentials, and an HTML body. Capture stdout/stderr and saved JSON. None may contain the synthetic secrets. Include rerank and verify failures that occur before board-level handling.

### R12 — Make the circuit breaker and cancellation apply to the whole run

**Files:** `decisions/judge.ts`, `slate/board.ts` (`verifyAll`, `propTab`, `ranked.stopped` path), `scripts/parlays.ts`, provider lifecycle.

**Problem.** Failure counters reset in each rerank/verify invocation. A stopped rank can skip Games verify while Props still calls the same provider; subsequent leagues start over. An unavailable Tail-Jev can therefore incur repeated 120-second waits. Jev failure handling similarly lacks a shared run status. This is a code-path finding; a live outage was not induced.

**Fix path.** Introduce a run-scoped `DecisionProvider`/context with a shared breaker, abort signal, and structured error category. Once three consecutive failures trip the breaker, make no further decision calls in that run and mark remaining rows `No call: provider unavailable`. Keep successful completed rows. Fail fast on auth/config errors. Add bounded retry only for eligible transient errors, accounting for possible duplicate model charges; do not retry a priced response blindly. Preflight Tail-Jev only through an endpoint whose contract is verified locally. Cancel should abort outstanding work and preserve finished results.

**Acceptance.** Mock a full multi-league run with failures spanning rank, Games, and Props. Assert the global call cap, no overlap of Games/Props verification, fast auth failure, partial result preservation, and reset on the next independent run. Test cancellation while a fetch is pending. Do not add unbounded concurrency or retries.

### R13 — Add structured, versioned saved records

**Files:** `ui/screen.ts` types, `slate/board.ts`, `props/board.ts`, `scripts/parlays.ts`, `scripts/snapshot.ts`, future provider/run metadata modules.

**Problem.** `SavedSlate` principally stores `string[][][]`. Event IDs, exact claims/evidence, raw probabilities, provider model version, source health, and per-prop timestamps disappear. Compare, grading, caching, and explanations then have to infer meaning from display text.

**Fix path.** Extend the groundwork in `FUTURE-IDEAS.md` with an additive `schemaVersion` and structured picks. Use a stable run ID and retain:

- event/selection identity, sport/league, participants, kickoff, market, player/stat, side/point;
- selected quote/book, all relevant quoted alternatives, quote observation time, cached/live state;
- exact claim, factual evidence or a durable content-addressed reference, evidence availability/cutoff/source timestamps/hash;
- rerank relevance and gate/cap reason; verdict; chosen-option probability; separate provider confidence when present; full verdict probabilities; eligibility reason;
- provider name **and returned model version**, recipe/prompt version, gate values, decision input hash, execution time, usage;
- ticket leg IDs, source compatibility, market product and quoted payout assumptions;
- run status (`running`, `complete`, `partial`, `failed`, `cancelled`), started/completed times, scope, per-league status and durable source health.

Do not put keys or private URLs in this structure. Keep `groups`, `ticketGroups`, and legacy top-level NFL compatibility initially. Use validated loaders with a clear `invalid saved slate` error instead of type-asserting arbitrary JSON and reporting all corruption as `No saved slate`.

**Acceptance.** Round-trip new saves without losing numeric precision or IDs. Old fixtures still render. Every actual decision maps to a structured record; represent missing-line rows with a reason rather than invented numeric quotes. An interrupted run has an explicit partial status. Invalid schemas fail safely. Add a redaction assertion over all newly saved fields.

### R14 — Compare like-for-like and distinguish missing from disagreement

**Files:** `ui/compare.ts` (`keyedGroups`, row keys, joins, agreement), `scripts/compare.ts`, structured saved types.

**Problem.** Display team plus occurrence order is not event identity. Price/market/date are taken from one side, even when inputs differ. Agreement is exact slip-string equality, so price changes or harmless ordering can look like model disagreements; equal Pass slips can conceal different reasons. Current comparison does not establish that the models read the same evidence.

**Fix path.** Join structured canonical event + selection + market + point/player IDs. Show both prices/lines when different. Compare action/verdict separately from numeric confidence and price. Add `one model missing`, `different market`, and `different evidence` states, excluding incomparable rows from agreement rates. Show evidence and odds hashes/cutoffs. Match ticket leg sets independent of text order. For legacy saves, include date/context in a conservative fallback and flag ambiguous rows rather than forcing a match.

**Acceptance.** The two-date Alpha reproduction must match November 29 to November 29. Cover doubleheaders, same team/different opponent, moved lines, opposing totals, missing model rows, reordered ticket legs, equal actions with different prices, and different evidence hashes. Keep the missing-snapshot CLI message that already worked.

### R15 — Persist source health and expose quote age where the user acts

**Files:** `odds/cache.ts` (`mergedHealth`, `readDirect`, cache records), `scripts/parlays.ts` (`latestOddsAt`, `currentSlate`), `ui/screen.ts`, `props/board.ts`, `.env.settings.example`.

**Problem.** Source labels are derived from a process-local health map. A new `npm run view` cannot reconstruct which books actually answered from `oddsSource: books`. Cache hits do not rebuild durable health. One later success can also mask another league's failure. The header's latest timestamp across sports can make older quotes appear current, and Props do not retain their own quote times. Successful price caches default to **168 hours**, which is an explicit existing rule, not an accidental implementation bug.

**Fix path.** Save per-board/per-market attempted, answered, used, empty, unsupported, and failed books, with sanitized reasons and timestamps. Distinguish configured source from source actually used. Persist Props quote times. Render absolute Eastern time plus age on the active board/pick, with `viewed at` separate from `saved at`. Show stale and already-started warnings without triggering refresh or model calls merely by viewing. Explain when F1 is FanDuel-only even if the configured source is merged. First add truthful age/health UI; propose a shorter live-price TTL as a separate decision, keeping long-lived replay retention independent.

**Acceptance.** Fresh partial read, cache hit, save, and a separate view process must show the same provider health. Test mixed ages across NFL/soccer/Props and F1 source attribution. Viewing old output is free. Decide and document any TTL policy change before changing the default.

### R16 — Separate verdict confidence from a ready betting action

**Files:** `slate/board.ts` (`decisionLabel`, `judgmentFor`, slip/comment helpers), `props/board.ts`, `ui/screen.ts`, docs.

**Problem.** Moneyline `decisionLabel` uses only check status, so a high-confidence unsupported/contradicted verdict displays Ready. Props/spreads label those Pass. Small supported confidences can show Lean because the existing rule allows it; the live La Liga example was Lean at **0.35**. Rounding 0.799... to 0.80 can also make displayed gate copy contradictory. Jev's adapter uses the recipe's separate confidence, while Tail-Jev uses the chosen verdict probability; the live probes showed these numbers can differ.

**Fix path.** Make display eligibility depend on both verdict and gate, consistently across markets: supported + ready => Ready/Take; supported below gate => Review/Lean; unsupported/contradicted => explicit verdict/Pass (respect the existing spread-flip exception). Preserve No call and dropped gate/cap reasons. Show the raw confidence meaning and chosen-option support separately in detail. Reuse threshold-aware formatting like `formatRelevance` for confidence. Keep current provider-specific gate semantics unless a change is explicitly decided.

**Acceptance.** Exercise all three verdicts at 0.79/0.80/0.95, missing results, low-confidence support, and rounding near thresholds through `buildBoard`, not only slip helpers. Unsupported 0.95 must never say Ready or enter a ticket. Old saved text must not be silently rewritten as if newly evaluated.

### R17 — Provide a compact scan view and keep the active tab visible

**Files:** `ui/table.ts` (column sizing, stacked rendering, header visibility), `ui/screen.ts`, `ui/compare.ts`, `ui/tui/options.ts`, PTY tests.

**Problem.** At 80 columns the live MLS row used a four-character Slip column: `Lean Nashville` broke into fragments including `Nash`, `vill`, `e`. A Date cell wrapped over five lines and a long comment filled most of the viewport. At 40 columns, MLS was the active league but its tab was clipped off the header. Width containment passed, yet the screen was difficult to use.

**Fix path.** Default to a compact table with team/match, concise kickoff, price, action, and support; open full evidence/comment detail on selection or an explicit key. Or switch to stacked mode earlier using meaningful minimum cell widths. Offer Ready/Lean/Pass/No call filters and team/player search, with counts; retain an all-rows view. Keep the selected sport/league visible through horizontal tab scrolling or a compact active breadcrumb. Keep model/source/age accessible in detail when header space is limited. Clarify `q returns to launcher` when launched there. Keep black background and byte-safe mouse handling.

**Acceptance.** PTY tests must use realistically long seven-cell live-shaped rows at 140/120/100/80/60/40 columns, not just short fixture markers. Check selected-tab visibility, complete action/price readability, no soft wrap into the last column, keyboard/mouse parity, filter/search focus isolation, resize, scroll, and terminal restoration. Recheck compare layout with real-length labels.

### R18 — Meter model usage and show progress by useful units

**Files:** `decisions/judge.ts` adapters, `slate/board.ts`, `scripts/parlays.ts`, `odds/quota.ts` or a separate decision telemetry module.

**Problem.** Jev recipes return model and usage, but the adapter drops them. The app logs odds quota even though current live book calls have no paid Odds API credits, while actual Jev spend is invisible. `Checking 50 of 192` appears before that chunk completes, and no run duration or summary explains the cost of Props.

**Fix path.** Persist per-request provider/model, stage, league, item/claim count, duration, input/output tokens, success/failure, retry and decision-cache state. Aggregate into a run summary; count unknown usage as unknown, not zero. Never invent dollar costs without a configured tariff. Show completed versus scheduled claims, source work, elapsed time, and remaining stages. Deduplicate repeated provider notes. Keep telemetry free of request bodies/keys/private endpoints. Offer a dry-run estimate of candidate/request counts without implying exact token charges.

**Acceptance.** Mock known usage across chunked Games and Props, partial failure, retries, and cache hits. Totals reconcile exactly once per chargeable request. `view`/`compare` produce no decision usage. A live opt-in smoke prints a useful summary with redacted metadata.

### R19 — Reuse exact decisions without reusing stale conclusions

**Files:** provider interface, a new `decisions/cache.ts`, `scripts/parlays.ts`, `.gitignore`, docs. Depends on R01/R13/R18.

**Fix path.** Implement the existing decision-cache idea with atomic gitignored JSON entries first. Key by provider/model identity, recipe/prompt version, normalized exact question/criteria/state, evidence hash/cutoff, and relevant options. Rerank cache identity must include the full candidate set and ordering if caching whole-batch outputs. Do not cache failures as successes. Invalidate on changed injuries/quotes/claims/prompt/provider version. Handle provider aliases resolving to a mutable model explicitly: record the returned version and use a bounded lifetime or a configured pinned model. Expose an intentional refresh-decisions option separately from price refresh.

**Acceptance.** An identical rerun makes zero duplicate provider requests for cached decisions. Changed evidence, provider, prompt, line point, or relevant context misses. Bad cache JSON recovers safely; cancellation cannot leave a valid-looking partial entry. Cache hits remain traceable and must not be presented as fresh calls.

### R20 — Let the user run only the scope they need

**Files:** `scripts/route.ts`, `decisions/judge.ts` argument parser, `scripts/parlays.ts`, sport selection, TUI commands/options/settings. Depends on R13/R18.

**Fix path.** Add validated sport/league selection and an optional Games-only run. Preserve the current all-sports default. List the intended scope and model-work estimate before execution. Do not load Props, rosters, or their verify claims when Props are disabled. Keep Games verification before Props. A scoped save must either have its own identity or explicitly mark retained old leagues with their original run IDs/timestamps; never re-date old rows as fresh. Validate CLI/TUI parity.

**Acceptance.** NFL Games-only calls no other sport or Props dependency. Unknown league fails before network. A merged saved view clearly distinguishes updated and retained sections. Compare does not treat differently scoped data as the same full run.

### R21 — Recover malformed locks and identify partial runs

**Files:** `scripts/lock.ts`, `scripts/parlays.ts` signal handling, `scripts/snapshot.ts`, saved status UI.

**Problem.** A crash between exclusive file creation and PID write leaves an empty lock; automatic takeover only works with a parsed PID. Partial `last-run.json` is intentional, but has no explicit completion marker. A same-process SIGINT handler unconditionally removes the lock path, unlike the ownership check in normal release.

**Fix path.** Add a unique ownership token and verify it before unlinking on every release/signal path. Recover empty/malformed abandoned locks using age plus a short creation grace period, without breaking a process still writing its lock. Keep the documented stale policy unless separately changed. Record stable run ID/status/progress with every atomic checkpoint (R13). Preserve the previous complete snapshot until a replacement completes. Clean up only owned temp files; handle SIGTERM and Ctrl-C consistently.

**Acceptance.** Test empty/malformed/stale/live lock cases, two racing acquisitions, non-owner cleanup, write failure, SIGINT/SIGTERM mid-provider-call, and restart after interruption. No two processes may own the same run concurrently. A reopened partial save must say partial and identify unprocessed leagues.

### R22 — Report real book/market coverage and remove permanent off-season switches

**Files:** `odds/draftkings.ts`, `odds/caesars.ts`, `odds/fanduel.ts`, `odds/betmgm.ts`, `odds/direct.ts`, `props/board.ts`, source-health UI.

**Problem.** Live coverage varied substantially: NHL had 40/50 No line rows; NBA 34/70. This does not by itself prove a parser bug—books may not have posted those markets yet. Separately, DraftKings and Caesars configure MLB with `empty: true`, and their slate/prop paths unconditionally return empty/placeholders. That will not automatically recover when MLB returns. The full review did not certify in-season MLB or an active F1 race.

**Fix path.** Add coverage diagnostics by league/book/market: expected request, response parsed, market recognized, player matched, line usable, and omission reason. Treat unsupported integration separately from a successful zero-game response. Replace permanent MLB off switches with working in-season discovery/normalization backed by fixtures, or label that integration explicitly unsupported until verified. Keep F1 intentionally FanDuel-only. Refresh the currently missing NHL/NBA markets later in the posting cycle before attributing them to a parser defect. Never bypass a 403 or add new paid sources.

**Acceptance.** Use representative fixtures for each supported sport/book and test through the adapter entry point. Demonstrate seasonal reactivation without editing a hardcoded flag. A 403, genuine no games, unsupported sport, and changed schema produce distinct diagnostics. No fake player or extra is invented to fill the screen.

### R23 — Strengthen sport-specific evidence and season handling

**Files:** `espn/evidence.ts`, `espn/players.ts`, all sport profiles, `sports/formula1/brief.ts`, `sports/soccer/fotmob.ts`.

**Problem / scope.** Season labels are hardcoded to 2026/2026-27 while endpoints choose their own current season. Player gamelog parsing selects one season type/category, and needs realistic postseason/category fixtures. Team record prose uses wins-losses-ties while FotMob table prose uses wins-draws-losses without labeling the difference. Missing injury status is already covered by R02; do not duplicate that fix.

**Fix path.** Derive competition season metadata from the fixture/evidence response and select it explicitly for historical requests. Define regular-season/postseason policy per sport. Combine the intended gamelog categories by unique event ID and date rather than silently accepting whichever category appears first. Keep game dates in structured observations. Label soccer record ordering. Validate stat key availability and derived stats (rushing+receiving TDs, cards, total bases, power-play points) against sanitized real-shaped fixtures. Distinguish absent data from a measured zero and include sample size. Add F1 dated race/standing provenance without violating its current market restrictions.

**Acceptance.** Fixtures cover a season rollover, postseason, multiple categories, sparse/no-stat games, football passer TD exclusion, goalkeeper saves, soccer cards, MLB derived totals, and F1 points versus finishing positions. Historical requests must not be labeled as another season. Do not assert new live endpoint capabilities until tested.

### R24 — Make ticket execution assumptions and spread-flip logic reviewable

**Files:** `slate/board.ts` (ticket construction, `spreadSlip`), structured quote/ticket types, `ui/screen.ts`, docs.

**Problem.** A ticket can combine legs selected from different books, but its text omits each leg's book and displays one product payout. That is not a verified single-book parlay quote. `Hit` multiplies vig-included market probabilities; F1 same-race legs are explicitly allowed, so independence cannot be assumed. Existing comments partly explain the product, but the headline is stronger. A contradicted negative spread is also not always a winning opposite-side bet: a whole-number push satisfies neither side's strict win condition.

**Compatible fixes first.** Show each leg's book and quote timestamp. Label the ranking number `market product` and state that it is not a calibrated hit probability. Label payout as a product of individual decimal prices, excluding a guarantee of a book's combined quote. Show shared race/event correlation and same-book availability as metadata while preserving existing allowed F1 combinations and ranking. Distinguish a real supported forecast from verification confidence.

**Decisions needed.** Decide whether actionable tickets must be placeable at one common book, and whether a contradicted spread requires an explicit independently verified opposite-side claim. Do not silently change either protected behavior. If enabled, construct actual same-book quote combinations while keeping favorite gates and ranking rules explicit; model opposite-side support including push conditions, not merely `-point` substitution.

**Acceptance.** Synthetic mixed-book, same-book, F1 shared-race, and integer-spread cases clearly disclose their assumptions. Payout math is correct for the displayed individual prices. If policy changes are approved, regression tests pin the new eligibility/flip behavior. No implied ability to submit a bet is added.

### R25 — Measure outcomes and make saved decisions portable

**Files:** follow the grading/calibration/model-history/CLV/export groundwork in `FUTURE-IDEAS.md`; likely new `scripts/grade.ts`, reporting/export modules, opt-in results cache. Depends on R03/R07/R13/R14/R24.

**Fix path.** Grade structured pregame picks against final ESPN results using canonical event identity. Keep pending, win, loss, push, void, cancelled/postponed, and missing-stat/unknown states distinct; a missing box score is not a loss or a void. Define sport/book settlement policies explicitly, including pitcher participation, overtime, and F1 classification, before claiming book-accurate settlement. Do not assume every DNP or one-leg residual ticket settles the same way everywhere. Store final result provenance and support corrections.

Report Take/Lean/Pass outcome cohorts, sample size, flat-stake returns where settlement is known, price movement for the same book/market, and model disagreements on identical evidence. Report verifier confidence as **confidence in a support verdict**, not predicted event probability. Calibration of a win forecast requires an actual forecasting score. Separate forward-captured evaluation from odds-only replays with current information. Keep evaluation reports from automatically changing gates. Add JSON/CSV/Markdown export with full names, market, point, book, kickoff, age, and decision reason.

**Acceptance.** Fixtures cover each sport and settlement state, model/evidence cohorts, doubleheaders, corrections, unknown results, and idempotent reruns. No future information enters the pregame inputs. Export round-trips IDs and quotes without parsing Slip strings. Demonstrate descriptive performance with sample sizes; do not claim improved returns based on one slate.

### R26 — Add diagnostics, fixture capture, and one current operational guide

**Files:** `scripts/doctor.ts` (new), package scripts, `test/fixtures/`, existing tests, README/manual/AGENTS and plan cross-links, CI config when needed.

**Fix path.**

1. Add offline `npm run doctor`: runtime/version, env **presence only**, valid source/settings, cache directory read/write, malformed locks, saved schema, available replay/model pairs. Network diagnostics should be an explicit option with bounded requests and clear effects; no automatic paid decisions.
2. Capture sanitized representative FanDuel soccer layout/prices/Props and ESPN/FotMob evidence fixtures. Existing DK/MGM/Caesars fixtures and helper tests are useful, but R05 shows the need to test full normalization and board call sites. Never commit raw authorization, device/session, or private endpoint data.
3. Keep CI offline and run the two required checks on the supported Node 24 environment. Add broader Node coverage only if retaining a documented older floor is an actual support goal.
4. Update README and manual examples to current Lean behavior/screenshots during the next intentional screenshot refresh. Explain view versus odds-only replay versus frozen replay, price refresh versus decision refresh, source health, historical limitations, and how an empty slate differs from a failure.
5. Reconcile stale statements in `FUTURE-IDEAS.md`: it says CI installs Node 22 and describes an older scrubber, while the current workflow selects `.nvmrc` = 24 and `scripts/scrub.ts` has broader redaction. Add links to completed/new tasks instead of copying more contradictory prose.
6. Add non-destructive retention/size reporting before pruning historical artifacts. Any pruning command needs previewable scope and must preserve pinned/evaluation runs and their evidence references. Do not schedule background work unless the user requests it.

**Acceptance.** A new agent can install with the documented Node version, diagnose missing configuration, run offline checks, inspect a saved slate for free, and reproduce one opt-in live smoke without exposing secrets. Corrupt saves are reported as corrupt. Fixture tests catch the FanDuel draw regression. Docs match actual command behavior and cost boundaries.

## 5. Cross-cutting data and test design

### Recommended small interfaces

Keep the existing sport modules. Add a few explicit interfaces rather than a plugin system or server database:

- `RunContext`: run ID, scope, evidence cutoff/mode, abort signal, provider, shared circuit breaker, telemetry, evidence clients.
- `DecisionProvider`: rerank/verify with typed results, version/usage/error metadata; normalize transport differences at this boundary while preserving documented gate semantics.
- `EvidenceObservation`: factual value, event/source time, observed time, availability/reason, content hash; references must resolve after temp files disappear.
- `SavedPick` / `SavedTicket`: structured stable identities and quote/decision provenance alongside current rendered cells.
- `SourceCoverage`: configured/attempted/answered/used/unavailable/unsupported/empty status per relevant league/market.

Use the existing atomic file pattern. Start with JSON and source-aware indexes. `readFamily` currently scans/parses cache files repeatedly; index immutable record metadata and retain raw versions by content/hash or timestamp when needed for replay. Same-request refreshes currently overwrite their file, so a saved-day catalog is not a complete immutable price history. Do not promise historical replay retention until the run manifest references retained records. Move to SQLite only if actual scale warrants it, with migration/rollback and the existing replay-source isolation preserved.

### Regression coverage to add first

| Test layer | Required cases |
| --- | --- |
| Evidence construction | Neutral fixture context; no generated outcome in evidence; failed reports remain unknown; cutoff and same-time exclusion; season/sample size. |
| Adapter contract | Three-way FD soccer through real normalization; per-team props fallback; invalid probabilities; malformed upstream JSON shapes; finite legal prices and paired lines. |
| Board integration | Every verdict/gate combination; No call versus dropped; top 8 and all fixed gates; canonical one-game uniqueness; provenance records. |
| Orchestration | Multiple runs in one process; provider breaker across leagues/stages; no Games/Props verify overlap; scoped run; cancellation/checkpoint/restart. |
| Persistence/compare | Legacy and new schema; corruption; durable book health; per-pick timestamps; identical-event/market joins; incomparable inputs. |
| CLI | Invalid input rejected before spending; empty named args; actual start entry; half-open day boundaries and DST. |
| Real PTY | Long live-shaped rows at common/narrow widths; active tab visible; compact/detail/filter focus; mouse/keyboard; terminal cleanup. |
| Optional live smoke | One narrow league, measured usage, at least one actual Jev request, fresh book read when requested, sanitized saved provenance. Do not make CI depend on network/model availability. |

### Validation commands and completion checklist

For each implemented batch:

```sh
npm test
npm run typecheck
```

For UI work, use the saved fixture/slate and real PTY at several widths. Do not invoke a paid full slate just to test layout. For a deliberate live smoke, check for an existing run lock first and use an isolated run directory/copy if another session is active. `npm run odds`, `npm run view`, and `npm run compare` are read-only; `odds=` makes new decisions and is not a free display replay.

A batch is complete only when its reproduction is fixed, regression tests pass, old saves remain readable, no protected rule was changed without an explicit decision, provenance/error outputs are scrubbed, and the tracker/changelog/docs match the actual result. Final release validation should include at least one live narrow smoke and a realistic saved-slate PTY walkthrough; note unavailable off-season integrations rather than calling them verified.

## 6. Review limitations and things that should stay

Keep the existing modular sport definitions, direct-book source preference, cached odds reuse, safe legacy Odds API replay, atomic saves, snapshot archival, terminal cleanup, and offline CI. The app correctly refused the concurrent run, preserved the original session during this review, continued through empty leagues, and explained a missing compare snapshot.

This review does not establish betting profitability, correctness of every live market at every book, in-season MLB operation, live Tail-Jev service quality, or a real F1 race ticket. Fresh book checks covered NFL and FanDuel EPL; most of the full slate's prices were cached. The controlled Jev probes are evidence of response behavior, not a statistically significant model evaluation. Do not reinterpret zero tickets or a sparse off-hours Props board as proof that the gates are wrong.

## 7. Double-check record

Post-write verification completed: all 26 tracker items match unique finding sections; all Markdown file links resolve; no configured API-key or private-endpoint value matches the document; no trailing whitespace or unbalanced code fence was found. Runtime counts and measured token arithmetic were recalculated from the review artifacts. Git status contains only this new plan. The original active session was left alone; review-generated saves stayed in the isolated copy. The temporary copy containing duplicated credentials was removed after verification. The baseline remains 106/106 tests and a clean typecheck; no application code changed, so those results were not represented as new post-fix validation.

Checks applied:

- all 26 tracker IDs have a corresponding proposed fix and acceptance criteria;
- arithmetic reconciles: 44 favorite groups / 132 Games rows; 480 Props rows = 5 Take + 65 Lean + 410 Pass; 134 No line rows are a subset of Pass, not an extra count;
- measured 34,808 tokens is explicitly a lower bound excluding the full run's unmetered usage;
- live, synthetic/offline, code-only, and untested coverage are distinguished;
- no real key/private endpoint appears in the document;
- relative Markdown links resolve, only this new plan is a tracked working-tree change, and the original run/snapshots were not overwritten;
- no code fix is described as completed, and decisions about protected rules remain visible.

Implementation work log (append when work is requested):

| UTC time | ID | Status | Files / result / remaining work |
| --- | --- | --- | --- |
| — | — | — | No implementation performed as part of this review. |
| 2026-12-04T04:11:34Z | R06, R12, R14, R15, R21, R22, R23 | Done | Batch 3 landed. R06: `props/board.ts` per-team book fallback (`teamMarketLines`), slip/book from the pricing book, unmatched-player reason. R12: run-scoped decision breaker in `decisions/judge.ts` spanning rerank/Games/Props verify, `slate/board.ts` `verifyAll` rewire, per-run reset in `core/run.ts`, abort-based SIGINT/SIGTERM in `scripts/parlays.ts` so the cancelled checkpoint is written before the token-checked lock release. R14: shared `decisionKeyOf` (`shared/legacy.ts`) used by `shared/compare-rows.ts` and `ui/compare.ts`, ticket matching on leg event-id sets, Agree reads the decision not the slip, both prices shown on a moved line, different-evidence rows named and excluded. R15: `SourceCoverage` persisted per games/props board with distinct 403/empty/unsupported/changed-payload diagnostics and absolute Eastern read time. R21: signal path keeps the token-checked release, racing/non-owner/write-failure/restart lock tests, partial-save banner naming missing leagues. R22: MLB/hockey/F1 flags labeled unsupported, not silent-empty. R23: season labels from payloads, `(W-L-T)` vs `(W-D-L)` provenance, F1 standings season + read-at. Checks: `npm test` 193 pass, `npm run typecheck` clean, `npm run test:api` 12 pass, `npm run test:web` 114 pass. Remaining work: batches 4 and 5 (R17, R18, R19, R20, R24, R25, R26) are open; live smoke and a realistic PTY walkthrough are still owed before any release claim. |
| 2026-12-16T06:10:00Z | R18 | Done | Branch `close-reliability-security`. Per-request provider telemetry (`decisions/telemetry.ts`) with exactly-once chunk reconciliation, unknown-usage counts, cache-state field for R19, optional `usageSummary` persisted on saves/manifests, honest post-chunk progress with elapsed time, and duplicate-note suppression; stage timing + `runs/timing.jsonl` + `npm run timing` (FUTURE-IDEAS 8). 11 new tests in `test/r18-telemetry.test.ts`; `npm run check` 360 unit + 26 API green; golden parity green; risk-50 unchanged.Remaining: R17, R19, R20, R24, R25, R26; dry-run CLI wiring with R20; live smoke owed (no paid run made). |
| 2026-12-16T06:21:00Z | R20, R25, R26 | Done | Branch `close-reliability-security`. R20: `sports=`/`props=off` validated pre-network, scoped snapshot merge with origin marks, TUI Sports/Props rows (10 tests). R25: offline grade/calibration/CLV/model-history/export reusing Review graders on synthetic fixtures, `grades/` gitignored, no gate imports (22 tests). R26: offline `npm run doctor` + `--json`/`--network`, capture tooling + sanitizer (not run live), hand-authored book fixtures, README/manual reconciled, retention size report only (13 tests). Lead-verified `npm run check`: 405 unit + 26 API green, golden/risk parity green, risk-50 unchanged. Remaining: R17, R19, R24; live grade/capture/screenshot steps are manual. |
| 2026-12-16T06:34:00Z | R19, R24 | Done | Branch `close-reliability-security`. R19: exact decision cache (`decisions/cache.ts`, 24h TTL, `decisions=fresh`), raw-payload replay with byte-identical conclusions, hits as telemetry-only; Tail-Jev split to `decisions/autojev.ts` (11 tests). R24: ticket/spread-flip disclosure text only (market-product/payout labels, per-leg book+quoteAt, whole-number push note), golden fixtures text-only updated, lead-stamped `Leg.oddsAt` (6 tests). Full check 422 unit + 26 API green; risk-50 conclusions unchanged (R24 text only). Needs decision: single-book ticket eligibility + independent opposite-side flip claim. Remaining: R17 only. |
| 2026-12-16T06:44:00Z | R17 | Done | Branch `close-reliability-security`. Column floors + complete-or-stacked guard (no fragmented Slip/Date at 80 cols), active-tab windowing at 40 cols, FI-11 `/` filter with focus isolation + `t` Take-only, accurate `q` hint via `fromLauncher`. PTY smoke + width tests at 40–140 in `test/r17-screen.test.ts` (11 new). Display only; risk-50 unchanged. All R01–R26 tracker items are now Done (R24 with two policy sub-decisions recorded Needs decision). |
