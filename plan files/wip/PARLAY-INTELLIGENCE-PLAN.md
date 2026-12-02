# Parlay Intelligence Plan

Prepared December 1, 2026, for `parlay-slate`.

Status: **Implemented on `college-update`.** Load slip is free. Analyze parlay is the Jev call. The slate gates are unchanged. The page is in the app, and the pull does not read a real slip. The repair list is [`PARLAY-INTELLIGENCE-FIX-PLAN.md`](PARLAY-INTELLIGENCE-FIX-PLAN.md).

## 1. Goal & Product Summary

Add a **Parlay Intelligence** tab (`/parlay-intelligence`) to the local React web app where a user can paste a bet-slip share link from **DraftKings**, **Hard Rock Bet**, **BetMGM**, or **FanDuel**, immediately inspect the extracted parlay and all of its legs/lines in the web view, and run **Jev** (`jev` via TypeSafe or `tail-jev` via Autojev) to evaluate:

1. **Extracted slip & lines first:** Show the sportsbook, leg count, combined parlay price, and every individual leg (matchup, kickoff, player/team, market, line, and odds) as soon as the link is resolved — before spending model tokens.
2. **Is each leg a good pick?** Grade every leg (`Good pick / Take`, `Borderline / Lean`, `Unproven / Pass`, or `Against the numbers / Fade`) using real ESPN / FotMob evidence and Jev's structured `systemOne` verification.
3. **Odds for each leg winning:** Show the posted American price, raw implied probability (with vig), **fair no-vig win probability** when a two-way/three-way market is available, and live best-price comparison across books.
4. **Odds for the overall parlay to win:** Show the combined parlay odds, **$10 / $100** sample payout, combined **fair hit probability** (`1 in N` + percentage), book hold/vig cost, **Same-Game Parlay (SGP) correlation/conflict warnings**, and a **"Weakest Link"** drop-one impact preview.
5. **Clear, human-readable reasoning:** Replace dense engine telemetry (`Rerank 0.63 / Verify Ready 0.84`) on the main card with plain-English takeaways and `+ / ~ / −` factor bullets driven by Jev's factor-level decisions plus exact recent stats, keeping raw model confidence and briefs in an optional expandable drawer.

---

## 2. Rules & Relationship to Existing Slate Behavior

Read [`AGENTS.md`](../../AGENTS.md) before implementing. Parlay Intelligence is an **additive user-slip analyzer** and must leave the existing automated Slate engine untouched:

- **Do not change Slate rules:** `slate/board.ts` keeps the `0.60` moneyline favorite gate, `0.60` rerank gate, `topK: 8`, `0.80` verify gate, 2- and 3-leg moneyline-only auto-tickets, book order, and existing slip copy.
- **Evaluate every leg on a pasted slip:** Real shared parlays routinely contain 4+ legs, spreads, totals, player props, underdogs (`< 0.60` implied), and Same-Game Parlays. Parlay Intelligence **must not drop** underdog or prop legs before checking them. Instead, it evaluates every pasted leg with Jev while explicitly flagging longshot prices (`< 60%` implied) and maintaining the `0.80` Jev support threshold for a top-tier `Take` / **Good Pick** badge.
- **Browser boundary stays strict:** Per [`docs/web-app.md`](../../docs/web-app.md), the browser never calls DraftKings, Hard Rock Bet, BetMGM, FanDuel, ESPN, FotMob, Jev, or Tail-Jev directly. All link unwrapping, sportsbook lookups, evidence reads, and Jev calls run on the local Fastify server (`127.0.0.1`).
- **Free preview vs. paid Jev call:** Resolving a link and viewing its lines spends **zero** Jev tokens. Running Jev analysis is an explicit button click (**Analyze Parlay**), matching the cost model in `NewRunForm.tsx`.
- **No secrets or raw URLs with tokens in logs/saves:** Scrub tracking parameters, cookies, session tokens, and private endpoints before persisting or logging anything. Update `changelog.md` only when implementation code lands.

---

## 3. Architecture Overview

```mermaid
flowchart LR
  Paste[User pastes share text or URL] --> Web[Web UI: Parlay Intelligence tab]
  Web -->|1. POST /api/v1/parlay-intelligence/resolve| API[Local Fastify API]
  API --> Guard[SSRF & Host Allowlist Guard]
  Guard --> Resolver[Book Link Resolver]
  Resolver -->|Tier 1: URL IDs + Direct Book JSON| Books[FD / DK / BetMGM / Hard Rock adapters]
  Resolver -->|Tier 2 fallback: Playwright XHR capture| PW[Isolated Headless Chromium]
  Books -->|Cross-book live line check| Cross[odds/fanduel, draftkings, betmgm, caesars]
  API -->|Extracted slip + live lines| Web
  Web -->|User confirms / edits legs & clicks Analyze| Analyze[2. POST /api/v1/parlay-intelligence/analyze]
  Analyze --> Evidence[ESPN + FotMob Evidence Builder]
  Evidence --> Jev[Jev / Tail-Jev Multi-Factor systemOne]
  Jev --> Reason[Plain-English Reasoning Assembler]
  Reason --> Store[runs/parlay-intelligence/ cache]
  Reason --> Web
```

### Why Separate from `runs/slate.lock`

A full slate run walks 6 sports / 13 leagues and holds `runs/slate.lock` while rewriting `runs/last-run.json` and `snapshots/<day>-<model>.json`. Analyzing one 2–10 leg shared parlay takes a few seconds and never touches `last-run.json` or `snapshots/`. Storing resolved/analyzed slips under gitignored `runs/parlay-intelligence/<slipId>.json` lets the user inspect a shared link even while a background slate run is active, and lets them reopen recently checked links without spending Jev tokens again.

---

## 4. Sportsbook Share-Link Resolution Design

Users often paste full share text copied from iMessage, Discord, X, or Reddit (for example, `"Check out this bet I placed on Hard Rock Bet! https://share.hardrock.bet/..."`). The parser first extracts the first `https://` URL from the pasted string, validates the host against a strict allowlist, and dispatches to the matching book resolver.

### 4.1 Supported Link Formats & Sample Analysis

| Book | Sample / Observed URL Shapes | What Is Inside the Link | Resolution Path |
| --- | --- | --- | --- |
| **Hard Rock Bet** | `https://share.hardrock.bet/Pt0T/bet?deep_link_value=hardrock://betslip/891421064219984292,8524803380690944416,2171092886297379214,1721086519627874728` and short `https://share.hardrock.bet/Pt0T/<slug>` | `deep_link_value` (in query or `Location` redirect header) contains `hardrock://betslip/<id1>,<id2>,...` — one 64-bit outcome/selection ID per leg (4 legs in the sample). | **1.** Parse comma-separated selection IDs directly from `deep_link_value` (or 1–3 manual redirect hops on `share.hardrock.bet`).<br>**2.** Query Hard Rock Bet's public sportsbook GraphQL/offer endpoint (`odds/hardrock.ts`), or fall back to **Tier 2** Playwright XHR capture on `app.hardrock.bet` because direct non-browser requests to `share.hardrock.bet` return Cloudflare/WAF `403`. |
| **DraftKings** | `https://sportsbook.draftkings.com/social/post/6f63ed06-4ea0-440c-a1d2-6f6c7115cef7?slipAdd`, `?addToBetSlipKey=<uuid>`, or `/event/...?outcomes=<id1>,<id2>` | Social share links carry a post UUID (`6f63ed06-4ea0-440c-a1d2-6f6c7115cef7`). Static HTML for `/social/post/<uuid>` is an empty SPA shell (`BET SLIP: Your picks will show up here`). | **1.** If `?outcomes=` is present, resolve directly via `sportsbook-nash.draftkings.com` (`odds/draftkings.ts`).<br>**2.** For `/social/post/<uuid>`, call DraftKings' public social post JSON endpoint using browser headers (`odds/http.ts`), falling back to **Tier 2** headless Playwright network-response capture on `/social/post/<uuid>` to read the structured shared bet payload (legs, market names, points, posted odds, and DK outcome IDs), then enrich current lines via `odds/draftkings.ts`. |
| **FanDuel** | `https://account.sportsbook.fanduel.com/sportsbook/addToBetslip?shareCode=QDqareU`, `https://sportsbook.fanduel.com/addToBetslip?shareCode=...`, or expanded `...?marketId[0]=42.534346077&selectionId[0]=237475&...` | Either explicit indexed `marketId[i]` + `selectionId[i]` pairs, or a short alphanumeric `shareCode` that redirects/expands to `marketId[i]` + `selectionId[i]`. | **1.** If `shareCode` is given, unwrap the redirect / shareCode endpoint with `redirect: 'manual'` (falling back to Tier 2 if gated) to obtain `(marketId, selectionId)` pairs.<br>**2.** Pass `marketId[]` directly to FanDuel's `getMarketPrices` and `facet/v1.0/search` endpoints already implemented in `odds/fanduel.ts` to get full event, player/team, line, and live price. |
| **BetMGM** | `https://sports.<state>.betmgm.com/en/sports?options=7453040-284980932-871949695,...` or `https://promo.<state>.betmgm.com/...` share links | Comma-separated `{fixtureId}-{marketId}-{optionId}` triplets (plus optional `type=combo`, `pickGroupId` for SGP, `stake`). | **1.** Follow `promo.*.betmgm.com` redirect if shortened, then parse each `{fixtureId}-{marketId}-{optionId}` triplet.<br>**2.** Fetch each unique `fixtureId` through the existing `curl --http1.1` `bettingoffer/fixture-view` client in `odds/betmgm.ts`, and match `marketId` + `optionId` to extract teams, player, line, and live price. |

### 4.2 Three-Tier Resolution & Graceful Degradation

Sportsbook share links can hit three real-world snags: WAF/SPA shells (seen on Hard Rock `403` and DraftKings `/social/post/`), state geo-routing, and expired markets (when a leg's line moved or a game already started). Handling this cleanly in three tiers ensures the user never hits a dead end:

1. **Tier 1 — Fast Direct Resolver (`intelligence/resolvers/*.ts`, ~200ms–1.5s):**
   - Unwraps shortlinks hop-by-hop (`maxRedirects = 5`) and queries the book's JSON API (`odds/fanduel.ts`, `odds/draftkings.ts`, `odds/betmgm.ts`, and new `odds/hardrock.ts`).
2. **Tier 2 — Headless Playwright Network Capture (`intelligence/browser-resolver.ts`, ~2–5s fallback):**
   - Triggered **only** when Tier 1 hits an SPA shell (DraftKings `/social/post/{uuid}`) or a `403` challenge (Hard Rock Bet `share.hardrock.bet`).
   - Reuses the already-installed `playwright` dependency (`package.json`) in a locked-down, ephemeral browser context (`acceptDownloads: false`, `serviceWorkers: 'block'`, allowlisted domains only, 12-second hard timeout).
   - Listens to `page.on('response')` to capture the sportsbook's own JSON payload first (not brittle CSS scraping), with rendered betslip text read only as a secondary fallback if JSON is encrypted/obfuscated.
   - Reports capability state in `/api/v1/bootstrap` (`playwright: 'present' | 'missing'`) the same way `curl` is reported today.
3. **Tier 3 — Cross-Book Live Price Lookup + Editable Slip Preview:**
   - Once leg identities `(sport, team/player, market, side, point)` are known, cross-check our four live books (`FanDuel`, `DraftKings`, `BetMGM`, `Caesars`).
   - If the originating link did not include current prices (for example, Hard Rock selection IDs whose market moved, or a DraftKings post showing historical odds at bet time), populate both **`sharedPrice`** (price when shared, if known) and **`livePrice`** (current live price + best book).
   - If a link is partially unreadable or expired, render whatever legs resolved and let the user **edit, add, or remove legs inline** in the preview card before running Jev.

### 4.3 SSRF & Input Safety Rules (`intelligence/url-guard.ts`)

Because the server fetches a user-supplied URL, every hop must pass `validateShareUrl(url)`:

- Protocol must be `https:` (except `hardrock://betslip/...`, which is parsed in-memory as a deep-link URI and never dialed over the network).
- Reject embedded usernames/passwords, non-443 ports, IPv4/IPv6 literals, `localhost`, `.local`, and private DNS resolutions (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `::1`, `fc00::/7`).
- Allowlist exact domain suffixes only: `hardrock.bet`, `draftkings.com`, `fanduel.com`, `betmgm.com` (plus AppsFlyer/Branch shortlink domains **only** if verified as an official redirector for one of those four books, re-validating every `Location` header before following).
- Cap response bodies at `2 MB` and total resolution timeout at `15s`.
- Strip affiliate/tracking parameters (`wm`, `tdpeh`, `af_*`, `pid`, `utm_*`) before storing slip metadata.

---

## 5. Odds Math: Per-Leg & Overall Parlay Win Probability

To answer *"the odds for each slip winning and the odds for the overall parlay to win"* accurately without conflating sportsbook vig or model confidence with true probability:

### 5.1 Per-Leg Probability Metrics

For each leg \(i\) with American price \(A_i\):

1. **Decimal Odds (\(d_i\)):** Reuse `toDecimal(A_i)` in `slate/board.ts` (`1 + 100 / |A_i|` for negative, `1 + A_i / 100` for positive).
2. **Raw Market Implied % (\(p_{\text{raw}, i}\)):** Reuse `implied(A_i)` in `slate/board.ts`. Includes bookmaker vig.
3. **Fair No-Vig Win % (\(p_{\text{fair}, i}\)):**
   - When all mutually exclusive outcomes of the market are available (2-way moneyline, spread, total `Over`/`Under`, two-sided player prop, or 3-way soccer `Home`/`Draw`/`Away`), remove the book's overround proportionally:
     \[
     p_{\text{fair}, i} = \frac{p_{\text{raw}, i}}{\sum_{k} p_{\text{raw}, k}}
     \]
   - Example: `-110 / -110` has \(p_{\text{raw}} = 52.4\%\), overround \(= 104.8\%\), and **fair win chance \(= 50.0\%\)**.
   - When only one side is posted (e.g., a one-sided `Yes` anytime-TD market with no `No` quote), set `fairWinProb: null` and fall back to `rawImpliedProb` with an explicit `"One-sided market (includes book hold)"` note rather than inventing a fake hold percentage.
4. **Line Shopping Delta:** Compare the slip's leg price against current quotes across `FanDuel`, `DraftKings`, `BetMGM`, and `Caesars` at the **exact same point/line**. If another book offers a better payout (e.g. `-105` vs `-120`), surface `"Better price: -105 at FanDuel"`.

### 5.2 Overall Parlay Win Odds & SGP Correlation

For an \(N\)-leg parlay:

1. **Quoted Parlay Odds:**
   - Use the sportsbook's shared parlay price if the share payload includes it (`sharedParlayPrice`), especially important for Same-Game Parlays where books apply custom SGP pricing.
   - Also compute the standard independent parlay decimal product \(D = \prod_{i=1}^{N} d_i\) and its American equivalent (`+628`, `$10 pays $72.80` total / `$62.80` profit).
2. **Overall Parlay Win Probability:**
   - **Independent Fair Hit %:**
     \[
     P_{\text{fair}} = \prod_{i=1}^{N} \left(p_{\text{fair}, i} ?? p_{\text{raw}, i}\right)
     \]
     Displayed both as a percentage (`6.3%`) and intuitive odds (`~1 in 16`), alongside the parlay's raw implied break-even rate \(1 / D\) (showing how much vig/hold is baked into the ticket).
   - **Same-Game Parlay (SGP) Correlation Detection:**
     - Group legs by normalized `(sport, Eastern date, awayTeam, homeTeam)` / `eventId`.
     - Whenever 2+ legs share the same game, display an **SGP Correlation Notice**: independent multiplication assumes unrelated games; correlated legs (e.g., `QB Over Pass Yards` + `WR Over Rec Yards`) increase true hit rate relative to \(\prod p_i\) (which books price in by lowering SGP payout), while **negatively correlated / conflicting legs** (e.g., `Game Under 38.5` + `QB Over 2.5 Pass TDs`, or opposing moneylines/spreads) crush the true hit rate.
3. **Weakest-Link & Drop-One Calculator:**
   - Identify the leg with the worst combination of Jev verdict (`Fade` / `Pass`) and lowest win probability, and compute what the parlay's fair hit % and payout become if that single leg is removed.

---

## 6. Using Jev for Pick Quality & Easy-to-Read Reasoning

### 6.1 How Jev (`@typesafe-ai/sdk` & `jev-recipes`) Fits Naturally

Yes — **Jev can power both the pick grade and the structured reasoning**, and both `model=jev` (`TypeSafeClient.systemOne` + `jev-recipes`) and `model=tail-jev` (`Autojev` `/v1/systemone`) use the exact same `{ state, questions }` request architecture!

Key design insight from inspecting `@typesafe-ai/sdk` (`0.6.0`), `jev-recipes` (`0.9.17`), and `R01` in [`PARLAY-SLATE-RELIABILITY-AND-DECISION-QUALITY-PLAN.md`](PARLAY-SLATE-RELIABILITY-AND-DECISION-QUALITY-PLAN.md):

1. **Jev is a calibrated System-1 structured decision engine, not a free-text chatbot.** `systemOne` accepts one `state` object and **multiple named `noul`, `choice`, and `score` questions in a single API call**, returning exact probability distributions for every question.
2. **Why this produces *better* reasoning than free-form LLM prose:** Free-form LLMs hallucinate player averages, invent injury designations, or write vague filler. Instead, we:
   - Gather **real, current factual evidence** from `espn/evidence.ts` (records, home/away splits, rest days, last-5 scoring & margins, injury report), `espn/players.ts` (last-5 game log values, season average, exact hit count vs. the posted prop line), and `sports/soccer/fotmob.ts` (league table, xG, unavailable players).
   - Keep **proposed pick text strictly out of `evidence`** (honoring `R01` so Jev never treats the claim text as self-confirming evidence).
   - Ask Jev **one multi-question `systemOne` call per leg** covering overall claim verification, evidence strength, and each concrete matchup factor.
   - Assemble **clean, plain-English bullet points** directly from the real stats + Jev's factor verdicts.

### 6.2 Multi-Question `systemOne` Schema Per Leg (`intelligence/judge.ts`)

For each resolved leg, pass neutral facts in `state = { claim, factualEvidence, marketType }` and ask:

| Question Key | Type | Options / Rubric | Purpose |
| --- | --- | --- | --- |
| `verdict` | `choice` | `supported`, `contradicted`, `unsupported` (exact `VERIFY_CRITERIA` from `decisions/judge.ts`) | Primary pick verdict. Preserves the `0.80` `supported` confidence bar (`Ready` / `Take`). |
| `strength` | `score` | `['none', 'weak', 'moderate', 'strong', 'conclusive']` (matches `jev-recipes/evidence-strength`) | Distinguishes thin early-season/missing-log briefs from rock-solid statistical backing. |
| `formFactor` | `choice` | `helps_pick`, `neutral`, `hurts_pick` | Does recent team record/margin (or player last-5 hit rate against this exact line) back the pick? |
| `matchupFactor` | `choice` | `helps_pick`, `neutral`, `hurts_pick` | Does opponent scoring defense / xG / pace / table standing favor this side? |
| `availabilityFactor` | `choice` | `helps_pick`, `neutral`, `hurts_pick` | Do injuries, scratches, or rest days help or threaten this leg? |

And when 2+ legs come from the **same game**, run one lightweight SGP pair check:

| Question Key | Type | Options | Purpose |
| --- | --- | --- | --- |
| `pairRelation` | `choice` | `correlated_boost`, `independent`, `conflicting_legs` | Detects SGP synergy vs. self-sabotaging leg combinations (e.g., RB Under Rush Yards + Team -10.5 blowout script, or Over TD + Game Under). |

*(Note: For `model=jev`, `TypeSafeClient.systemOne` answers all 5 questions for a leg in **one** HTTP call; for `model=tail-jev`, `Autojev` `/v1/systemone` also accepts a `questions` map, or falls back to sequential questions if the local Autojev server expects single-question maps — verify once against `decisions/judge.ts`.)*

### 6.3 Mapping Jev Outputs to Clear Pick Badges

Keep existing color tokens (`--take`, `--lean`, `--pass`, `--call`) from `web/src/styles/tokens.css`, paired with plain-English labels anyone can understand immediately:

| Badge Label | Action Token | Jev Condition | Meaning Shown to User |
| --- | --- | --- | --- |
| **Good pick (`Take`)** | `take` (mint) | `verdict === 'supported'` and `probabilities.supported >= 0.80` | Strong statistical backing that clears the 0.80 support bar. |
| **Lean (`Lean`)** | `lean` (amber) | `verdict === 'supported'` and `probabilities.supported < 0.80` | Evidence leans toward this side, short of the 0.80 bar. |
| **Coin flip / Unproven (`Pass`)** | `pass` (muted) | `verdict === 'unsupported'` | Recent stats and injuries do not clearly separate either side. |
| **Fade / Risky (`Fade`)** | `call` (coral) | `verdict === 'contradicted'` | Recent form, matchup, or injuries actively cut against this leg (names the opposite side for spreads/totals). |
| **Unverified (`No call`)** | `call` | League/sport outside ESPN coverage (e.g., niche tennis/table tennis leg on a mixed slip) | Odds math is still included in the parlay total, with a clear note that statistical verification is unavailable for that sport. |

In addition, add a subtle **Price Tag Pill** when `fairWinProb < 0.40` (**Longshot leg**, e.g. `+185`) so the user understands when even a reasonable underdog lowers overall parlay hit probability.

### 6.4 Readability Standard for Reasoning (`intelligence/reasoning.ts`)

Every leg card and the overall parlay summary must obey four readability rules:

1. **Headline takeaway in 1 plain sentence (no model jargon):**
   - *Instead of:* `"Price is -115 at DraftKings. Verify says the brief supports the over at 0.84, which clears 0.80."`
   - *Write:* **"Good pick — Jayson Tatum cleared 26.5 points in 4 of his last 5 games (avg 29.2) against a Wizards defense allowing 121.4 PPG."**
2. **2–4 Scannable Signal Bullets (`+` Helps / `~` Watch / `−` Hurts):**
   - `+ Recent form:` *"Hit Over 26.5 in 4/5 recent games (31, 28, 24, 30, 33)."*
   - `+ Matchup:` *"Washington allows 121.4 pts/game over its last 5 (-11.6 avg margin)."*
   - `~ Availability:` *"Jaylen Brown listed Questionable (ankle) on ESPN's report."*
   - `+ Odds value:` *"50.0% fair win chance (-110 posted; FanDuel has -106)."*
3. **Overall Parlay Verdict Banner at the Top:**
   - Summarizes the whole slip in plain language:
     - **Overall Rating:** `Solid Parlay` / `Mixed Bag (1 Weak Leg)` / `Longshot Ticket` / `Conflicting Legs`
     - **Hit Odds:** `11.8% fair chance (~1 in 8.5)` · `Posted +650 (13.3% break-even)`
     - **Actionable Tip:** *"3 of 4 legs grade out well, but Leg 3 (Bulls ML +195) is contradicted by Milwaukee's +9.4 recent margin and cuts your parlay's hit chance from 36.8% down to 11.8%."*
4. **Progressive Disclosure ("Model & Math Details" Accordion):**
   - Clicking **Show model details** reveals Jev's exact `supported / contradicted / unsupported` probabilities, `evidenceStrength` rubric score, raw ESPN/FotMob brief text, and devig math. Nothing is hidden, and nothing clutters the primary read.

---

## 7. Web UI Experience (`Parlay Intelligence` Tab)

### 7.1 Navigation & Routing

- **`web/src/app/AppShell.tsx`:** Add `{ to: '/parlay-intelligence', label: 'Parlay intelligence', end: false }` to `LINKS` right below `Slate` (so the two primary workflows — browsing today's slate and checking a shared slip — sit at the top of the left rail).
- **`web/src/app/App.tsx`:** Add `<Route path="/parlay-intelligence" element={<ParlayIntelligencePage />} />` and `<Route path="/parlay-intelligence/:slipId" element={<ParlayIntelligencePage />} />` so analyzed slips have bookmarkable local URLs.
- **`server/app.ts`:** SPA fallback already serves `index.html` for extensionless non-`/api/` paths, so refreshing `/parlay-intelligence` works automatically.

### 7.2 Screen Layout & User Flow

Use the existing glass surface tokens (`data-pane`, `data-glass="sunken"`, `--take`, `--lean`, `--pass`, `--call`, `Badge`, `Button`, `CrestMark`, `Skeleton`).

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ Parlay intelligence                                       Model: [Jev ▾]     │
│ Paste a share link from DraftKings, Hard Rock Bet, BetMGM, or FanDuel.       │
│ Previewing the slip is free. Analyzing picks uses Jev.                       │
├──────────────────────────────────────────────────────────────────────────────┤
│ [ Paste share link or message...                               ] [Load slip] │
│ Supported: DraftKings · Hard Rock Bet · BetMGM · FanDuel                     │
├──────────────────────────────────────────────────────────────────────────────┤
│ EXTRACTED SLIP PREVIEW · HARD ROCK BET · 4-LEG PARLAY            [Analyze ▸] │
│ Quoted / Combined Odds: +1140 (12.40x) · $10 pays $124.00                    │
│ Fair Hit Chance: 7.4% (~1 in 13.5) · Vig break-even: 8.1%                    │
│                                                                              │
│ ☑ Leg 1 · NFL · Sun 4:25 PM ET                                   Good pick   │
│   [KC] Kansas City Chiefs -3.5 (-110) vs Las Vegas Raiders       Fair: 50.0% │
│   "Good pick — KC's +8.4 recent margin and clean injury report               │
│    align strongly with covering -3.5."                                       │
│   + Form: 9-2 overall, +8.4 avg margin over last 5 games                     │
│   + Matchup: Raiders averaging 16.8 pts scored over last 5                   │
│   ~ Line check: -108 available at FanDuel                 [Model details ▾]  │
│                                                                              │
│ ☑ Leg 2 · NBA · Tue 7:30 PM ET                                   Fade        │
│   [CHI] Chicago Bulls ML (+195) at Milwaukee Bucks               Fair: 32.4% │
│   "Risky leg — Milwaukee's home form (+9.4 last 5) cuts directly             │
│    against a Bulls upset."                                                   │
│   − Form: Bulls 1-4 in last 5 (-7.8 margin) on 1 day rest                    │
│   − Impact: Unchecking this leg lifts parlay hit chance from 7.4% to 22.8%.  │
└──────────────────────────────────────────────────────────────────────────────┘
```

### 7.3 Interactive Slip Controls

1. **What-If Leg Checkboxes (Instant Client-Side Math):**
   - Each leg in the loaded slip has a checkbox (checked by default). Unchecking a weak leg immediately recalculates combined parlay odds, `$10` payout, and overall fair win % in the browser with zero extra network or Jev calls.
2. **Inline Leg Editor / Manual Fallback:**
   - If a link comes from a state-restricted page or has one expired selection ID that could not be resolved automatically, show a clear inline notice (`"3 of 4 legs loaded from link — complete or edit Leg 4 below"`) with a quick team/player + market + line + odds row editor so the user can still finish the check.
3. **Recent Slips Drawer / History Strip:**
   - List the last 10 resolved/analyzed slips stored locally in `runs/parlay-intelligence/` so switching tabs or reloading the browser brings back the slip without re-running Jev.

---

## 8. API Contracts (`shared/contracts.ts` & `server/app.ts`)

Add TypeBox schemas in `shared/contracts.ts` and seal responses with `seal()` in `server/app.ts`, protected by the existing `requireMutation` (origin + JSON + CSRF + rate limit) middleware:

### Endpoints

| Method & Path | Calls Jev? | Purpose |
| --- | --- | --- |
| `POST /api/v1/parlay-intelligence/resolve` | **No** | Accepts `{ text: string }` (raw URL or share text), validates host, unwraps link, resolves legs & live prices, saves a draft slip record, and returns `ParlaySlipDto`. |
| `POST /api/v1/parlay-intelligence/analyze` | **Yes** | Accepts `{ slipId: string, model: 'jev' \| 'tail-jev', legs?: EditableLegInput[] }`, fetches ESPN/FotMob briefs, runs Jev `systemOne` per leg (+ SGP pair checks), saves analysis to `runs/parlay-intelligence/<slipId>.json`, and returns `ParlayAnalysisDto`. |
| `GET /api/v1/parlay-intelligence` | **No** | Lists recent saved slips/analyses from `runs/parlay-intelligence/` (newest first, max 25). |
| `GET /api/v1/parlay-intelligence/:slipId` | **No** | Reads one saved slip + analysis from disk without network calls. |

### Core DTO Shape Sketch

```ts
type SlipBook = 'draftkings' | 'hardrock' | 'betmgm' | 'fanduel' | 'manual';

type ResolvedLegDto = {
  legId: string;
  selectionRef: string | null;          // Book outcome/selection ID if present
  sport: string | null;                 // e.g. 'Football', 'Basketball', null if unsupported
  league: string | null;                // e.g. 'NFL', 'NBA'
  oddsKey: string | null;               // e.g. 'americanfootball_nfl'
  eventId: string | null;
  matchup: string;                      // 'Las Vegas Raiders @ Kansas City Chiefs'
  homeTeam: string | null;
  awayTeam: string | null;
  kickoff: string | null;               // ISO UTC
  kickoffLabel: string | null;          // Formatted ET or local
  market: 'moneyline' | 'spread' | 'total' | 'prop' | 'other';
  statKey: string | null;               // e.g. 'player_points', 'player_anytime_td'
  selectionLabel: string;               // 'Jayson Tatum Over 26.5 Points'
  team: string | null;
  player: string | null;
  side: string | null;                  // Team name, 'Over', 'Under', 'Yes'
  point: number | null;
  sharedAmericanPrice: number | null;   // Price embedded in share slip, if any
  liveAmericanPrice: number | null;     // Current price on originating or fallback book
  effectiveAmericanPrice: number | null;
  effectiveBook: string | null;
  bestPrice: { american: number; book: string } | null;
  rawImpliedProb: number | null;        // With vig
  fairWinProb: number | null;           // Devigged when 2-way/3-way sides are known
  probMethod: 'devig-2way' | 'devig-3way' | 'raw-onesided' | 'unknown';
  status: 'resolved' | 'needs-edit' | 'expired';
  note: string | null;
};

type LegReasoningBullet = {
  tone: 'positive' | 'neutral' | 'negative';
  label: string;                        // 'Recent form', 'Matchup', 'Injuries', 'Odds value'
  text: string;                         // Plain-English sentence with concrete numbers
};

type AnalyzedLegDto = ResolvedLegDto & {
  grade: 'take' | 'lean' | 'pass' | 'fade' | 'no-call';
  gradeLabel: string;                   // 'Good pick', 'Lean', 'Coin flip', 'Fade', 'Unverified'
  headline: string;                     // One clear plain-English sentence
  bullets: LegReasoningBullet[];        // 2-4 easy-to-scan bullets
  verdict: 'supported' | 'contradicted' | 'unsupported' | null;
  confidence: number | null;            // Jev probability on chosen verdict
  probabilities: { supported: number; contradicted: number; unsupported: number } | null;
  evidenceStrength: 'none' | 'weak' | 'moderate' | 'strong' | 'conclusive' | null;
  rawEvidenceBrief: string | null;      // Shown inside expandable "Model details"
};

type ParlaySummaryDto = {
  legCount: number;
  activeLegCount: number;
  sharedParlayAmerican: number | null;
  calculatedAmerican: number | null;
  calculatedDecimal: number | null;
  rawCombinedImpliedProb: number | null;
  fairCombinedWinProb: number | null;   // Overall odds for the parlay to win
  oneInN: number | null;                // e.g. 13.5 -> "~1 in 13.5"
  estimatedHoldPct: number | null;      // Vig cost on the parlay
  sameGameGroups: {
    matchup: string;
    legIds: string[];
    relation: 'correlated_boost' | 'independent' | 'conflicting_legs' | 'unchecked';
    note: string;
  }[];
  overallRating: 'strong' | 'mixed' | 'longshot' | 'conflicting';
  overallHeadline: string;
  weakestLegId: string | null;
  dropWeakestPreview: {
    legLabel: string;
    newFairWinProb: number;
    newAmericanPrice: number;
  } | null;
};
```

---

## 9. Planned File Layout

| Path | Responsibility |
| --- | --- |
| `intelligence/url-guard.ts` | Extract URL from share text, validate HTTPS + allowlisted sportsbook hosts, block private IPs/redirects, strip tracking params. |
| `intelligence/math.ts` | Two-way and three-way devig math, combined parlay odds/decimal/American conversion, `1 in N`, hold %, and drop-one recalculation (shared with browser for instant checkbox toggles via `shared/parlay-math.ts`). |
| `intelligence/resolvers/index.ts` | Detect book (`draftkings`, `hardrock`, `betmgm`, `fanduel`) and run Tier 1 -> Tier 2 -> Tier 3 cross-book enrichment. |
| `intelligence/resolvers/hardrock.ts` + `odds/hardrock.ts` | Parse `hardrock://betslip/<selectionIds>` from `share.hardrock.bet` URLs/redirects; resolve selections via Hard Rock sportsbook JSON or Tier 2 capture. |
| `intelligence/resolvers/draftkings.ts` | Resolve `/social/post/<uuid>` (`?slipAdd` / `?addToBetSlipKey=`) and `?outcomes=` links; enrich live lines via `odds/draftkings.ts`. |
| `intelligence/resolvers/fanduel.ts` | Unwrap `addToBetslip?shareCode=...` and `marketId[i]`/`selectionId[i]` pairs; look up markets/prices via `odds/fanduel.ts`. |
| `intelligence/resolvers/betmgm.ts` | Parse `?options={fixtureId}-{marketId}-{optionId}` and short redirects; fetch fixtures via `odds/betmgm.ts`. |
| `intelligence/browser-resolver.ts` | Opt-in, locked-down headless Playwright XHR/response interceptor for SPA-only social links (`DraftKings` social posts, `Hard Rock` Cloudflare-gated share pages). |
| `intelligence/evidence.ts` | Map resolved legs (any sport/league, including spreads, totals, moneylines, underdogs, and player props) to neutral ESPN + FotMob factual briefs without embedding the pick text (`R01` safe). |
| `intelligence/judge.ts` | Multi-question `systemOne` evaluation for `jev` (`@typesafe-ai/sdk`) and `tail-jev` (`Autojev`), plus SGP pairwise conflict/correlation checks and token usage capture. |
| `intelligence/reasoning.ts` | Convert Jev factor verdicts + factual stats into plain-English `headline` + `+ / ~ / −` `bullets` + overall parlay summary. |
| `intelligence/store.ts` | Atomic read/write of recent slips under gitignored `runs/parlay-intelligence/`. |
| `shared/contracts.ts` & `shared/parlay-math.ts` | TypeBox schemas + shared pure parlay math helpers for server and browser. |
| `server/app.ts` & `server/fake-engine.ts` | Mount `/api/v1/parlay-intelligence/*` routes; add deterministic offline fake resolver/analyzer when `engine === 'fake'` for `test:api` and `test:e2e`. |
| `web/src/features/intelligence/ParlayIntelligenceView.tsx` | Paste bar, extracted slip preview card, inline leg editor, what-if checkboxes, per-leg reasoning cards, SGP banner, and expandable model details drawer. |
| `web/src/features/intelligence/intelligence.module.css` | Glass styling aligned with `tokens.css` and `ui.module.css` (desktop + 375px mobile responsive cards). |

---

## 10. Phased Implementation Plan

### Phase 1 — Shared Math, Contracts & Storage (`P0`)
1. Implement `shared/parlay-math.ts` (2-way/3-way devigging, American/decimal conversions, combined parlay probability, hold %, and drop-one impact) with full unit tests in `test/parlay-math.test.ts`.
2. Add TypeBox schemas (`ResolveSlipRequestSchema`, `ParlaySlipSchema`, `AnalyzeSlipRequestSchema`, `ParlayAnalysisSchema`) to `shared/contracts.ts`.
3. Implement `intelligence/url-guard.ts` (extract URL from noisy share copy, enforce host allowlist, block SSRF/private IPs on redirects, strip tracking query params) and test edge cases in `test/url-guard.test.ts`.
4. Add `intelligence/store.ts` and ensure `runs/parlay-intelligence/` stays inside the already-gitignored `runs/` directory.

### Phase 2 — Four-Book Share-Link Resolvers (`P0`)
1. **FanDuel (`intelligence/resolvers/fanduel.ts`):** Parse direct `marketId[i]`/`selectionId[i]` params and unwrap `shareCode` redirects; query existing `odds/fanduel.ts` market/facet helpers.
2. **BetMGM (`intelligence/resolvers/betmgm.ts`):** Parse `?options=fixtureId-marketId-optionId` triplets (and `promo.*.betmgm.com` redirects); resolve through `odds/betmgm.ts` `fixture-view`.
3. **DraftKings (`intelligence/resolvers/draftkings.ts`):** Parse `/social/post/<uuid>` (`?slipAdd`, `?addToBetSlipKey`) and `?outcomes=`; implement social-post JSON fetch + Tier 2 Playwright XHR capture fallback; link to `odds/draftkings.ts` for live odds and opposite-side devig prices.
4. **Hard Rock Bet (`intelligence/resolvers/hardrock.ts` + `odds/hardrock.ts`):** Extract comma-separated 64-bit selection IDs from `deep_link_value=hardrock://betslip/...` right out of the URL or redirect header; resolve selection metadata via Hard Rock's sportsbook offer API + Tier 2 Playwright XHR fallback; cross-match teams/players against `fanduel`/`draftkings`/`betmgm`/`caesars` for live market comparison and devigging when Hard Rock returns `403`.
5. Save sanitized real-shape fixtures under `test/fixtures/shares/` (`hardrock-4leg.json`, `draftkings-social-post.json`, `fanduel-sharecode.json`, `betmgm-options.json`) and test all four resolvers offline.

### Phase 3 — Evidence Builder, Jev Multi-Factor Judge & Plain-English Reasoning (`P0`)
1. Build `intelligence/evidence.ts` to resolve any leg's league + teams/player through `SPORTS`, `espn/evidence.ts`, `espn/players.ts`, and `sports/soccer/fotmob.ts` — including player prop last-5 game log clearance counts against the exact slip line (e.g., `cleared 26.5 in 4 of last 5`) and underdog/spread/total context, keeping claim strings strictly out of `evidence` (`R01`).
2. Build `intelligence/judge.ts` using `@typesafe-ai/sdk` (`TypeSafeClient.systemOne`) for `jev` and `Autojev` (`/v1/systemone`) for `tail-jev`, evaluating `verdict`, `strength`, `formFactor`, `matchupFactor`, `availabilityFactor`, and same-game `pairRelation`, while recording `input_tokens` and `output_tokens`.
3. Build `intelligence/reasoning.ts` to turn Jev's structured answers + real ESPN/FotMob numbers into a 1-sentence plain-English headline, 2–4 `+ / ~ / −` bullets per leg, SGP correlation notes, and the Weakest-Link summary.
4. Test `intelligence/reasoning.ts` and `intelligence/judge.ts` offline with stubbed `systemOne` responses covering `Take`, `Lean`, `Pass`, `Fade`, an SGP conflict, an underdog leg, and an unsupported sport (`No call`).

### Phase 4 — Fastify Endpoints & Web UI Tab (`P1`)
1. Mount the four `/api/v1/parlay-intelligence` endpoints in `server/app.ts` and add deterministic `fake` mode support in `server/fake-engine.ts`.
2. Add API client functions (`resolveParlayLink`, `analyzeParlaySlip`, `listParlaySlips`, `getParlaySlip`) to `web/src/app/api.ts`.
3. Build `web/src/features/intelligence/ParlayIntelligenceView.tsx` and wire `/parlay-intelligence` into `AppShell.tsx` and `App.tsx`:
   - Paste input (auto-detects book badge as user pastes).
   - Instant extracted-slip card showing every leg, line, price, and combined parlay math right after **Load slip**.
   - What-if leg checkboxes + inline leg editor for any unresolved/expired leg.
   - **Analyze Parlay** button with model selector (`Jev` / `Tail-Jev`), loading progress state, per-leg reasoning cards, SGP banner, Weakest-Link callout, and expandable **Model & math details** drawer.
4. Update `docs/web-app.md` to document what is free (loading/previewing a link, toggling legs, reopening saved slips) vs. what spends a model call (**Analyze Parlay**).

### Phase 5 — Offline Checks & E2E Verification (`P1`)
1. `npm test` — pure math, SSRF URL guard, 4 book resolvers from fixtures, evidence separation (`R01`), Jev question mapping, and plain-English reasoning formatting.
2. `npm run typecheck` — root engine, `server/tsconfig.json`, and `web/tsconfig.json`.
3. `npm run test:api` — CSRF/origin enforcement, SSRF rejection (`http://`, `127.0.0.1`, non-sportsbook hosts), resolve -> preview -> analyze lifecycle in fake engine mode, and saved-slip retrieval.
4. `npm run test:web` — component tests for pasting the Hard Rock and DraftKings sample links, viewing extracted lines before analysis, unchecking a leg to recompute parlay odds, and rendering Jev reasoning bullets + expandable details.
5. `npm run test:e2e` — Playwright flow navigating to **Parlay intelligence**, pasting a sample link, verifying extracted legs & lines appear, clicking **Analyze Parlay**, and checking mobile (`375px`) and desktop layouts.

---

## 11. Open Decisions / Risks to Keep Explicit

1. **Hard Rock Bet & DraftKings WAF / Geo-Blocks:** Because `share.hardrock.bet` returns `403` to plain HTTP clients and DraftKings `/social/post/<uuid>` hydrates via SPA XHR, Tier 2 (Playwright network capture) + Tier 3 (inline leg completion if geo-fenced outside an active state) are essential so the feature works reliably on a local Mac without adding any paid third-party scraping API.
2. **Same-Game Parlay True Probability:** Exact joint probability of correlated same-game props (e.g., `QB Pass Yards + WR Rec Yards`) requires play-by-play simulation copulas that sportsbooks guard closely. Showing the **quoted SGP price** (when on the slip), the **independent fair baseline**, and **Jev's qualitative SGP synergy/conflict flag** gives the user honest, transparent guidance without inventing fake precision.
3. **Unsupported Sports on Mixed Parlays:** If a user shares a 4-leg parlay with 3 NBA legs and 1 Table Tennis leg, keep all 4 legs in the parlay odds & payout math, grade the 3 NBA legs with Jev, and mark the Table Tennis leg `Unverified (sport not in ESPN evidence)` rather than failing the whole slip.
