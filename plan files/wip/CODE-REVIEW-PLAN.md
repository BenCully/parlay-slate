# Code Review: college-update → main

Branch `college-update` (6 commits ahead of `origin/main`, 187 files, ~9.8k insertions).

## Scope

Three workstreams in one PR:

1. **College basketball/hockey split** (`de306cb`) — `sports/basketball/`, `sports/hockey/`, index wiring.
2. **Parlay Intelligence** (`7a5ef46`, `acb84b7`, `012f4d8`) — new `/parlay-intelligence` page: `intelligence/`, `server/intelligence-routes.ts`, `shared/contracts.ts`, `shared/parlay-math.ts`, `shared/share-link.ts`, book resolvers, odds clients, fixtures, tests.
3. **Mobile layout polish** (`7bc8f0c`, `fe5da74`) — `web/src/styles/`, `SlateView`, `AppShell`, `RailWidget`, `rail-scene.ts`, `ui.module.css`, plus `MOBILE-LAYOUT-PLAN.md` screenshots.

## Baseline

All green, run on the branch working tree:

- `npm run typecheck` — clean (root, server, web)
- `npm test` — 133 pass (offline)
- `npm run test:api` — 3 pass (offline, fake engine)
- `npm run test:web` — 83 pass (vitest)
- `npm run test:e2e` — 2 pass (Playwright; fake engine, synthetic keys, local server, ~4s)

## Checklist

### Phase 1 — College sports split — DONE (subagent + spot-checks)
- [x] Read `sports/basketball/*` and `sports/hockey/*` against the rules in `AGENTS.md` — gates, windows, short names, prop lists, empty notes all match the docs
- [x] Verify `sports/index.ts` wiring, screen order — unchanged; order still `[football, soccer, hockey, basketball, baseball, formula1]`
- [x] Check prop notes vs NBA/NHL prop lists, 0.60/0.80 gates — college basketball reuses NBA markets/core/extra; college hockey passes `profile: null` (note only); gates untouched
- [x] Check name-alias handling (`(W)`/`[W]`, BetMGM college grid) — `(W)` strip in `matchKey` only; BetMGM all-untyped grid fallback tested; mixed-typed grid dropped silently (nit)

### Phase 2 — Parlay Intelligence — DONE (subagent + own pass)
- [x] Read `intelligence/` end to end — fixtures sanitized; store/routes/math/judge/reasoning verified
- [x] URL guard / SSRF — solid; nits in `isPrivateAddress` (fe80::/10 incomplete, no CGNAT/benchmark ranges, 2MB cap post-read)
- [x] Resolvers — FanDuel/DraftKings/BetMGM/Hard Rock all read; sparse-index pairing bug + one-word-prop misclassify + 0-of-N legs-drop confirmed
- [x] `parlay-math` / `share-link` — verified correct; deny-list tracking-param nit
- [x] Routes + app — host/origin guard, error shapes, no secrets; `test-results/` tracked (net-unchanged) nit
- [x] judge + reasoning — gates, slip words, chunking, 100-claim cap verified
- [x] `ParlayIntelligenceView` — disabled-Analyze reason, delete confirm, filters, phone layout — reasonable
- [x] Fixtures — 7 files, sanitized, no keys/tokens/URLs

### Phase 3 — Web / mobile layout — DONE (own pass)
- [x] Read `tokens.css`, `ui.module.css`, `SlateView`, `AppShell`, `RailWidget`, `rail-scene.ts`, `index.html` — hover gated to `(hover: hover) and (pointer: fine)`; `100dvh`; safe-area insets; `viewport-fit=cover`; `theme-color`; reduced-motion/pause gating all present
- [x] `SlateView` restructure — sticky mast + `.scroll` container; inline scene now `wide && tall` (was wide-only); phone meta row — reasonable
- [x] `RailWidget` — ResizeObserver/IntersectionObserver gating, canvas dispose, onFailure fallback to still, clock tick — reasonable
- [x] No line-width or overflow regression found by code read; e2e + web tests green

### Phase 4 — Cross-cutting — DONE
- [x] `changelog.md` entries match what landed (newest-first; 2026-12-02 entries); no secrets
- [x] Docs (`AGENTS.md`, `README.md`, `docs/user-manual.md`, `docs/web-app.md`) consistent with code
- [x] Plan files progress claims vs reality — MOBILE-LAYOUT-PLAN all rows Done (matches code); FIX-PLAN all rows Done (matches code)
- [x] `test-results/.last-run.json` — net-unchanged in the branch (added+reverted within it); tracked artifact, worth gitignoring
- [x] `.gitignore` anchoring — `/runs/` does not break tracked `web/src/features/runs/`
- [x] `npm run test:api` + `npm run test:web` — pass; e2e — pass

### Phase 5 — Findings — DONE (this file)
- [x] Synthesize findings with file:line refs, severity, merge recommendation — below

## Findings

Severity: **blocker** = merge-blocking; **should-fix** = fix in this PR or a fast follow; **nit** = polish, not a blocker.

### Should-fix (intelligence)

1. **`intelligence/resolvers/transport.ts:5-21` — sparse-index queries pair the wrong market with the wrong selection.** `indexed()` builds a sparse array (`values[index] = value`) then `.filter(Boolean)` compacts it, destroying index alignment. Confirmed by running the logic: `marketId[0]=a&marketId[2]=c&selectionId[0]=x&selectionId[1]=y` → markets `[a,c]`, selections `[x,y]` → pairs `(a,x)` and `(c,y)` — `c` is paired with `y`, but `y` was `selectionId[1]`, not `selectionId[2]`. Real FanDuel links are sequential so this is latent, but the guard exists for untrusted input. Fix: keep the sparse array, pair by index, skip holes.

2. **`intelligence/resolvers/shape.ts:163-168` (`playerName`) + `classifySelection` (`:127-157`) — one-word player props misclassify as totals.** `playerName` requires ≥2 words, so "Mahomes Over 26.5" cleans to "Mahomes" → `null` → the prop branch is skipped. With a market name like "Player Points O/U", the `(over || under) && /total|points|goals|runs/i` branch matches → classified as `total` with side `Over`, point 26.5. The leg loses its player/statKey (no recent-stat evidence) and the claim becomes "Over 26.5" instead of "Mahomes Over 26.5". The ≥2-word heuristic guards against bare "Over 45.5"; consider a player-name fallback when the market is a player market.

3. **`intelligence/resolvers/betmgm.ts:144-149` and `intelligence/resolvers/hardrock.ts:110-116` — `counted()` returns `legs: []` on 0-of-N, dropping editable rows.** A BetMGM/Hard Rock slip with 1 of 3 selections unreadable shows an empty slip with a notice and no editable legs — the exact "editor can finish a leg" behavior the fix plan shipped for DraftKings/FanDuel. Fix: return the legs with their `needs-edit` status and a notice, matching the other two resolvers.

4. **`intelligence/fake.ts:43-45` — fake Hard Rock resolve ignores the link's selection ids.** `ids = ['8524803380690944416', '1445395385322439065']` is hardcoded; the test link carries 4 ids (`891421064219984292, 8524803380690944416, 2171092886297379214, 1721086519627874728`) and `1445395385322439065` is not even in it. Offline mode shows "resolved" legs for selections the link never contained. The DraftKings/FanDuel/BetMGM fakes read the ids from the link.

### Nits (intelligence)

- `intelligence/resolvers/betmgm.ts:22` — market matcher `optionId(item) === triplet.marketId || marketKey(item) === triplet.marketId` is redundant; `optionId` is defined as `marketKey` (`:74-85`).
- `intelligence/resolvers/fanduel.ts:258-267` — `externalMarketId` only ever runs through `mergeFanDuel`; `readMarket` (`:122`) always sets `externalMarketId: null`. Worth a comment.
- `intelligence/leagues.ts:77` — sport hint has no F1 branch (the `sport.includes('f1')` check); F1 is covered via ALIASES, but a leg with sport='formula 1' and an un-aliased league returns null and blocks analysis.
- `intelligence/evidence.ts:92` — `commence: leg.kickoff ?? new Date().toISOString()`. A missing kickoff fetches the brief for "now"; for a past game the brief describes the wrong window. Consider marking the leg needs-edit instead.
- `intelligence/crossbook.ts:62-66` — side matching uses loose `includes` on the fold key; a short side like "Sox" matches "Red Sox" (intended) but also any outcome name containing that string. Cosmetic for quotes, not for leg correctness.
- `odds/hardrock.ts:153` — GraphQL channel hardcoded to `ILLINOIS_ONLINE` with region `us`. Name it as a constant.
- `intelligence/url-guard.ts:29-31` — `isPrivateAddress` only matches `fe80:` prefix (misses `fe81`–`febf` of `fe80::/10`), and misses CGNAT `100.64/10` and benchmark `198.18/15`. The 2MB cap (`:70-76`) is enforced post-read, not during streaming, so a hostile response without content-length is read fully into memory first.
- `shared/share-link.ts:62-71` — `stripTracking` is a deny-list (`wm|tdpeh|pid|fbclid|gclid|mc_cid|mc_eid|utm_*|af_*`). An unlisted param (e.g. `session_id`, `jwt`) would be stored in `sourceUrl` and returned by the API. Slips today carry no tokens; a deny-list is weaker than an allow-list for "no secrets in saves".
- `server/app.ts:56-59` — `isTunnelHost` requires ≥1 subdomain label, so a bare `ngrok.app`/`ngrok-free.app` is rejected with BAD_HOST (deliberate, documented). `server/app.ts:261` — sessions never expire server-side and the cookie is `secure: false`; fine for a local app.
- `intelligence/judge.ts:218-243` — tail-jev's one-question-at-a-time fallback discards the once-call's usage (only fallback calls are counted), and `hasQuestions` requires a truthy answer, so a legitimate `0`/`false` answer would silently trigger the fallback and double the calls.
- `server/intelligence-routes.ts:106` — the list headline rewrites any stored headline containing the magic string "Analyzing grades". Low risk, but the sentinel should live in one place.
- `scripts/scrub.ts` — `scrubText` redacts `apiKey=…`, bearer tokens, and the four known secret values (≥8 chars). It does not redact arbitrary query-param tokens (`?token=…`), so an error message containing a raw URL with an unlisted token would leak it. Today's error paths don't include URLs; latent.
- `intelligence/fake.ts:94` — fake analysis sets `relations` only for the first two legs, so other same-game pairs show 'unchecked' even in offline mode. Consistent with "unchecked until analyzed" but the fake does analyze.

### Nits (sports split)

- `odds/draftkings.ts:432-448` — `LEAGUE_LABEL` has no `icehockey_wncaah` entry (`icehockey_ncaah` is mapped, women's hockey is absent). Benign today because wncaah is `empty: true` and skipped in `loadDraftKingsPicks` (`:493`), but if the league is un-emptied, DraftKings picks will come back with `league: null`. One line fixes it.
- `odds/betmgm.ts:330-346` — the college-grid fallback ("away is first, home is second") only fires when `!typed && ordered.length === 2`. A grid where one club is typed (say `HomeTeam`) and the other is not returns `{ home, away: '' }` and the event is silently dropped at `:391`. The test covers only the all-untyped case. Conservative rather than wrong, but it fails silently.
- `shared/names.ts:57-60` — the `(W)`/`[W]` strip is applied in `matchKey` only. `nameKey` (player-name matching) and `canonName` (club matching) do not strip it. Harmless today (NCAA leagues use the football match path; player names carry no mark); latent.
- `sports/football/ncaa.ts` vs `sports/basketball/ncaa.ts` / `sports/hockey/ncaa.ts` — empty-scoreboard behavior differs between the two NCAA parents: football passes `{ datedEmpty: true, label: board => ...week... }` (empty board → "NCAA week N", date-stamped window); basketball/hockey pass no options (empty board → plain label, one Eastern day). Matches the docs but the two NCAA parents behave differently in the same situation. Intentional-looking.
- `sports/basketball/ncaa.ts:23` — `seasonLabel: '2026-27 season'` vs `'2026 season'` for NCAA football. Cosmetic; only feeds the props note text.
- `web/src/features/slate/crests.ts:15` — no `NCAA Men`/`NCAA Women` key in the crest catalog. `constructedLogo` maps both to `idLogo('ncaa', mark.espnId)` (works with a saved mark; tested). The markless fallback `lookup(name, 'NCAA Men')` returns null; crests lean on `lookupAny`, which returns null when a name appears in more than one NCAA league. Web-side only.
- Query phrasing vs the AGENTS.md rule — NCAA basketball/hockey ask "Which NCAA men's basketball team is very likely to win this game?" (and hockey equivalents); the rule says "which college team in that league is very likely to win this game". Docs and code are consistent with each other; the code is looser than the literal rule text. Not worth changing.

### Nits (web / mobile)

No should-fix findings. Verified: hover lift/sheen gated to `(hover: hover) and (pointer: fine)`; `100dvh` + `viewport-fit=cover` + `theme-color`; safe-area insets on rail and page; reduced-motion/pause gating for orb/rail/3D; `SlateView` sticky-mast + `.scroll` restructure with inline scene now `wide && tall` (was wide-only); `RailWidget` observer gating, dispose, still-fallback, clock tick; `index.html` viewport/theme-color. No line-width or overflow regression found by code read; e2e + web tests green.

### Cross-cutting

- `test-results/.last-run.json` is tracked and net-unchanged in the branch (added then reverted within it). It is a Playwright artifact that changes on every e2e run; worth gitignoring alongside `runs/`.
- `.gitignore` anchoring — `/runs/` does not break tracked `web/src/features/runs/` (only root-level `runs/` is ignored). Correct.
- Changelog / docs / plan-file progress claims all match the code. No secrets in the log.

## Progress log

- 2026-12-01T23:30:00Z — plan created; baseline typecheck + `npm test` (133 pass)
- 2026-12-02T00:30:00Z — Phase 1 (sports split) subagent review complete — no blockers; 7 nits
- 2026-12-02T00:45:00Z — Phase 2 (intelligence) subagent review complete — 4 should-fix + 13 nits; own pass confirmed #1/#2/#3/#4
- 2026-12-02T01:00:00Z — Phase 3 (web/mobile) own pass complete — no should-fix findings
- 2026-12-02T01:05:00Z — Phase 4 cross-cutting done; `npm run test:api` (3 pass), `npm run test:web` (83 pass), `npm run test:e2e` (2 pass) all green
- 2026-12-02T01:10:00Z — Phase 5 findings synthesized; merge recommendation below
- 2026-12-03T18:10:03Z — Should-fix 4 (fake Hard Rock reads the pasted link's selection ids instead of the two hardcoded ones) landed on `finish-plans-12-03-26` as APP-BUG-PLAN finding 13, second bullet, in that plan's commit on this branch. Should-fix 1, 2, and 3 are bug findings 4, 3, and 2 in the same commit.

## Merge recommendation

**Merge, with the four should-fix items as a fast follow.** No blockers found. The sports split is clean and self-consistent; the intelligence backend is solid on SSRF, gates, slip words, store isolation, and routes; the mobile layout pass is reasonable and verified green. The should-fix items are all in the resolver/fake layer (sparse-index pairing, one-word player props, BetMGM/Hard Rock dropping editable rows, fake Hard Rock ignoring link ids) and none affect the 0.60/0.80 gates, slip words, or the slate pipeline. Fix them in this PR if convenient, otherwise track them as a fast follow.

