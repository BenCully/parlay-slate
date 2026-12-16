# NFL quarter pace

A pricing check for NFL full-game totals, moneylines, and parlay cost. It lives in parlay-slate, which is the engine for the terminal slate and for the signed-in app at parlay.bencully.com. Quarter scoring is the evidence. The bets being judged are the full-game total, the full-game moneyline, and a 2- or 3-leg moneyline parlay.

This file is the spec. Implement these formulas. Do not invent a second definition of confidence, edge, or "overpriced."

Not part of `FINISH-OPEN-PLANS.md`. Do not start it from that queue.

## What the request asked for

1. Average points per NFL game per quarter.
2. Compare that average with each team's own season average.
3. Ask whether the last four seasons make the current season look normal, and report a confidence percentage.
4. Use that, conditional on the current game state, on a live price.
5. Decide whether the over/under is overpriced, whether the moneyline price is worth a look, and whether a parlay is the better cost.

## Do not

- Do not lower the 0.60 favorite gate, the 0.60 rerank gate, or the 0.80 verify gate. Pace never writes Take, Ready, Lean, or Pass. Those words stay on the verify verdict.
- Do not add or remove a ticket because of pace. Tickets stay 2- and 3-leg moneylines, one leg per game, and they still require two legs the brief supports at 0.80.
- Do not put pace text into the evidence string, the claim, or `factsText`. Those strings go to Jev or Tail-Jev. A model that is handed its own answer will echo it. Pace is a sentence the app writes after the model returns.
- Do not replace `fairWinProb` or the no-vig math in `shared/parlay-math.ts`. That number is the book's price with the vig removed. The pace probability is a second number beside it.
- Do not price quarters, halves, props, spreads, NCAA, or any other sport. Quarter lines that the books post stay ignored, as they are today.
- Do not keep kicked-off games on the slate. `getLegs` still drops `commence_time <= now`. In-play conditioning is only for a pasted intelligence slip.
- Do not add a paid source, a new key, or a network call inside `npm test`.
- Do not place a bet or change a stake.
- Do not start `npm start` to check this. A live slate spends book and model calls.

## Where it shows in the app

One pure module, three call sites. The web slate and the terminal both render the comment that is already on the row, so a new sentence does not need a new component.

| Surface | File | What the user sees |
| --- | --- | --- |
| NFL Games total and moneyline | `slate/board.ts` comment builders, fed by an optional hook on `BoardSource` | One pace sentence in the existing comment. The web shows it in `DecisionDetail`. The terminal shows it in the comment column. |
| NFL ticket | `slate/board.ts` ticket comment, plus one assumption line | One cost sentence. `TicketPanel` already prints `comment` and `assumptions`. |
| Pasted slip | `intelligence/reasoning.ts` | A Pace bullet on an NFL moneyline or total, and one cost sentence on the slip when every included leg is an NFL moneyline with a pace result. |

`sports/football/nfl.ts` is the only board that sets the hook. NCAA leaves it unset. Do not branch on the sport name inside `espn/evidence.ts` or `slate/board.ts`. Copy `getBrief`: the source owns the call. The hook returns one season table for the whole board, not a fetch per game. `buildBoard` calls it only when the source set it.

`explainLeg` keeps its current bullets and may add a fifth, labeled Pace, only when a pace result exists. Do not drop form or injuries to stay at four bullets. The result is an argument beside `LegFacts`. It is not a field on `LegFacts`, and it is not part of `factsText`. `intelligence/service.ts` loads it next to the evidence call. The fake engine and the unit tests pass a null loader, so they do not call ESPN.

A missing history, a failed ESPN read, or a non-NFL leg leaves the row as it is today. Pace is an annotation. It is not a reason to fail the board or the slip.

## Data

Public ESPN only. The loader is a new file, `espn/nfl-quarters.ts`, called only from the NFL hook.

Team schedule (confirm the query on the first live read, then freeze the parser against a saved fixture):

`/apis/site/v2/sports/football/nfl/teams/{abbr}/schedule?season={year}`

Use season type 2 only (regular season). Type 1 is preseason and is dropped. Type 3 is the playoffs and is not part of the rate. If the game being priced is a playoff game, still use the regular-season rate and say so in the sentence.

For each completed game store:

- season year, date, home and away abbreviations
- final points for each side, overtime included (`score.value`)
- four regulation quarter points from `linescores`, in order
- skip a completed game that does not have four numeric quarter values

Overtime points stay out of the four quarters. The season scoring rate uses the final score, so the average already contains the rare overtime points. Do not add an overtime bonus on top of that rate.

The four history seasons are the four NFL season years before the season of the kickoff. On 2026-12-03 that is 2022, 2023, 2024, and 2025, with 2026 as the current season. All four are 17-game regular seasons. Do not reach back to 2020.

The game being priced is not part of its own average.

Cache past seasons in gitignored `runs/nfl-pace-seasons.json`. Do not commit that file. The ESPN file cache drops a page from a previous Eastern day, so it is the wrong place for a finished season. The current season may use the existing ESPN client. One request per team per season, at most four at a time. A team that fails is missing from the table. The board still builds. Tests load a fixture and do not call ESPN. The loader is injectable so the fake engine stays offline.

If `linescores` is absent on the schedule payload, read the weekly scoreboard for those dates instead. Skip the game if both are missing. Do not scrape a book.

## Rates

Let a fit game be a regular-season game in the three older history seasons. The newest history season is held out for the error bars. The current season is neither the fit nor the holdout.

**League quarter average.** For each quarter q, `L_q` is the mean, over fit games, of both teams' points in that quarter. `L_q` is combined points per game in that quarter. Store `L_q` on the result. The league share is `share_q = L_q / (L_1 + L_2 + L_3 + L_4)`. Do not also build a confidence percentage per quarter. A team's quarter counts are too small, and that second percentage would sit under the floor all season.

**Team season rate.** For a team and a season, `scored` is the mean final points scored per completed regular-season game, and `allowed` is the mean final points allowed. These are full-game numbers. Quarter cells are too noisy to carry the confidence percentage. The check below is on `scored` and on `allowed` separately, then the matchup uses both.

**Index.** `μ` is the fit-set mean of team final points per game (the same number from either side). After the shrinkage in the next section:

`off = scored_hat / μ`

`def = allowed_hat / μ`

`def` above 1 means the team allows more than the league. Clamp each index to [0.5, 1.8] after shrinkage. If a team has no history, do not invent an index and do not price that side.

The user's "divide the average by the team's average" is this ratio, stored as team divided by league. Do not store league divided by team. That flips a high-scoring team into a small number and reverses every call.

**Matchup, before the home edge.**

`home_points = μ * sqrt(off_home * def_away)`

`away_points = μ * sqrt(off_away * def_home)`

The square root is required. Multiplying the two indexes treats a 20% offense and a 20% defense as a 44% game, which overstates the total. Both teams at 1 gives `μ` each and a league-average total.

**Home edge.** On the fit set, `home_edge` is the mean of home final points minus away final points. Add `home_edge / 2` to `home_points` and subtract it from `away_points`. The total does not change. The margin does. Do not hardcode three points. If the fit set is empty, omit the moneyline sentence and still allow the total sentence.

**Quarter split.** Used only to say what is left in a game that has started. A team's regulation share in quarter q, shrunk toward the league:

`team_share_q = (n * raw_share_q + 8 * share_q) / (n + 8)`

`raw_share_q` is that team's regulation points in q divided by its regulation points, over the current season when `n >= 4`, otherwise over the current season plus history. The share then allocates the projected final points (overtime already inside the rate). Scale the four shares so they sum to 1. This split does not change the pregame total.

## Does this season agree with the last four?

Run this once for points scored and once for points allowed.

A team needs four history season means or the price is omitted (`thin-history`). Do not fill a missing season with the league mean.

`s2` is the pooled within-season variance: the sum of squared deviations of each history game from its own season mean, divided by `N - k`. `N` is the number of history games and `k` is the number of seasons. `b2` is the sample variance of the `k` season means, divided by `k - 1`. With four seasons that divisor is 3. Floor `b2` at `s2 / 17` so a team that never moved still has a finite prior. The floor does not bind in the worked case, because `8 / 3` is greater than `36 / 17`. `m_hist` is the game-weighted mean of the season means.

Current season: `n` completed games, mean `m`.

`n0 = s2 / b2`

`w = n / (n + n0)`

`shrunk = w * m + (1 - w) * m_hist`

`z = (m - m_hist) / sqrt(s2 / n + b2)` when `n > 0`. If `n` is 0, there is no current mean: confidence is 0, the estimate is `m_hist`, and the label is `no-games`.

`sample = n / (n + 6)`

`agreement = exp(-0.5 * z * z)`

The displayed percentage is not `w`. A quarter or a team total is noisy, so `w` stays small for a whole season and a `w`-based percentage would never clear the floor. `sample` is the amount of the current season we are willing to show. `agreement` is whether that season sits on the four-year record.

Three paths:

| Path | When | Estimate used for the index | Confidence |
| --- | --- | --- | --- |
| `stable` | `n > 0` and `|z| < 2` | `shrunk` | `round(100 * sample * agreement)` |
| `unstable` | `n < 10` and `|z| >= 2` | `shrunk` (do not chase a short hot streak) | `round(100 * sample * agreement)` |
| `shifted` | `n >= 10` and `|z| >= 2` | `m`, the current season, not `shrunk` | `round(100 * sample)` |

Each of the four rates (each team, scored and allowed) keeps its own estimate. A shifted offense uses this season's points scored. A stable defense still uses its shrunk points allowed. The confidence on the game is the minimum of those four. The path named in the sentence is the worst of the four, in this order: `no-games`, then `unstable`, then `shifted`, then `stable`. A ticket confidence is the minimum of its legs.

`CONFIDENCE_FLOOR` is 60. It is not the verify gate.

## Conditional interval

This is a predictive interval for the final total or the margin, given what has already been scored. It is not a confidence interval for the mean. An interval around the mean is much too narrow and would call a normal line extreme.

Fit `σ_total` on the held-out season only. For that pass, each team's rate is the game-weighted mean of its other three history seasons, with no use of the held-out games and no use of the current season. `μ` and `home_edge` for that pass also come from those three seasons. The residual is the actual final total minus that prediction. `σ_margin` uses the home margin the same way. This is the error of a forecast that had not seen that season. Fitting the rates on all four seasons and then scoring the newest one makes `σ` too small. Need at least 64 held-out games. Otherwise omit the pace sentences (`no-holdout`) rather than inserting a guessed standard deviation.

When any of the four rates on the game is `shifted`, multiply both sigmas by 1.25 before the band and the win probability. The holdout error was measured on seasons that had not moved.

Pregame, game not started:

`total_mean = home_points + away_points`

`margin_mean = home_points - away_points` (home edge already inside the two point totals)

`P(home wins) = Φ(margin_mean / σ_margin)`. The continuous model has no tie mass. The sentence says the win chance is a margin model. The season rate already includes overtime points, so this is not a regulation-only total with overtime added again.

80% band for the total: `total_mean ± 1.28155156554 * σ_total`.

In-play, intelligence slip only, when the ESPN scoreboard has a quarter and a score:

- Bank the points already scored. They are not random.
- The quarter shares allocate the projected final points, overtime included. They are a split of that total, not a second regulation model, and they are not an extra overtime add-on.
- Remaining mean is the sum of the projected points in the unfinished quarters. Inside the current quarter, multiply that quarter's projected points by `secondsLeft / 900`.
- `remaining_share` uses that same clock fraction on the current quarter, then adds the later quarters' shares. Remaining standard deviation is `σ_total * sqrt(remaining_share)`. At the end of a quarter the clock fraction is 0, so the current quarter drops out. Prefer the held-out residual standard deviation of points scored after that break when that break has at least 64 games.
- The 80% band is `points_so_far + remaining_mean ± 1.28155156554 * σ_remaining`.
- Confidence stays the pregame team confidence. Seeing a quarter narrows the band. It does not move the percentage to 100.
- Overtime, or a missing clock, or a missing linescore: do not build a remaining-points mean. Use the pregame band and add `Game state was not applied.` If the pregame pace is also missing, omit the sentence.

The slate never takes this branch.

**Over and under probabilities.** Let `T` be the conditional mean and `σ` the conditional standard deviation. For a line `L`:

Scores are whole points. The continuity correction is the boundary between those integers, and a half-point line already sits on that boundary.

- Half-point line `L` (the usual 47.5): over wins on 48 or more. `P(over) = 1 - Φ((L - T) / σ)`. Do not add another 0.5. Adding it prices 48.5 instead of 47.5.
- Integer line `L`: over wins on `L + 1` or more, under wins on `L - 1` or fewer. `P(over) = 1 - Φ((L + 0.5 - T) / σ)`. `P(under) = Φ((L - 0.5 - T) / σ)`. `P(push)` is the gap. Edge uses `P(over | no push)` and `P(under | no push)`, because a push returns the stake and the book's two prices are that conditional market.

`Φ` is the standard normal cdf. Implement it with a tested approximation or `erfc`. Do not add a dependency.

## Overpriced, worth a look, parlay cost

`PACE_EDGE` is 0.03. It is not a gate.

No-vig price comes from the existing `devig` / `fairFromSides` on the two posted sides. A one-sided price has no no-vig number: omit the price verdict and still allow the band sentence.

**Total.** Compare the model probability of a side, conditional on no push, with that side's no-vig probability.

- Confidence under 60, or path `no-games`, `thin-history`, or `no-holdout`: `Too thin to price the total.` Do not say overpriced.
- Model probability is at least 0.03 below the no-vig price: that side is overpriced.
- The other side is not automatically a bet. Say it is overpriced only. Do not say Take.
- Also say whether `L` is above, inside, or below the 80% band. Above the band, the number is high. Below the band, the number is low. Inside the band, only the juice can be overpriced.

**Moneyline.** Edge is the model win probability minus the no-vig win probability of that posted side.

- Under the floor: `Too thin to price the moneyline.`
- Edge at least 0.03: `The price is worth a look.`
- Edge at most -0.03: `The moneyline is expensive.`
- Otherwise: `The moneyline is close to the pace price.`

Worth a look does not clear 0.60 and does not clear 0.80. A favorite the market prices under 0.60 still cannot be a ticket leg.

**Parlay cost.** Independence across games is assumed and must be added to the ticket assumptions: `Pace treats these games as independent. It is not a book parlay quote.`

A slate ticket has no separate parlay price. `decimalProduct` is the product of the leg prices and already stacks the vig. On a slate ticket the only cost verdicts are:

- Ticket confidence under 60, or any leg missing pace: omit the sentence.
- Any leg's moneyline edge at most -0.03: `Pace parlay is not optimal for cost: one leg is expensive, and a parlay multiplies that price.`
- Every leg's edge at least 0.03 and ticket confidence at least 60: `Pace does not see a separate parlay price. Each leg clears the pace edge, and combining them stacks each price.`
- Otherwise omit. Do not call the slate product a boost.

A pasted slip with `sharedParlayAmerican` has a real parlay price. If any included leg is not an NFL moneyline, omit the cost sentence. Do not call a mixed slip not optimal. Compare the posted decimal with the product of the no-vig leg decimals (`1 / fairWinProb` per included leg) and with the product of the raw single decimals. A gap of 0.01 or less is a tie: posted is "below" the raw product only when the raw product exceeds it by more than 0.01, and posted "clears" the no-vig product when `posted + 0.01` is at least that product.

- Any included leg with moneyline edge at most -0.03: `Pace parlay is not optimal for cost: one leg is expensive, and a parlay multiplies that price.` A boost does not repair that.
- Posted decimal is below the raw singles product: `Pace parlay is not optimal for cost: the singles product pays more than the posted parlay.`
- Posted decimal clears the no-vig product, every leg's edge is at least 0.03, and the minimum confidence is at least 60: `Pace parlay is optimal for cost.` Include the posted American price and the no-vig product as an American price, using `formatAmerican`.
- Otherwise: `Pace parlay is close on cost.` Do not call it optimal.

Same-game parlays stay out. One leg per game stays.

## Copy

One sentence, after the existing comment text. Bands and point totals use one decimal. Confidence and the model and no-vig percents are integers (`74%`, `46%`), from `Math.round(100 * p)`. Do not pass those through `formatPercent`. That helper writes one decimal (`74.0%`) and takes a probability in 0–1. Never print Take, Ready, Lean, or Pass in the pace sentence. A playoff game adds `Regular-season rate on a playoff game.`

Examples of the shape, not a second spec. The predicates above win if an example drifts.

- `Pace 74% stable. 80% band 43.2–52.8. Posted 47.5 is inside. Over is overpriced: model 46%, no-vig price 54%.`
- `Pace 40% stable. Too thin to price the total.`
- `Pace 70% shifted. This season is outside the prior four, so the price uses this season. Win model 62% against no-vig 55%. The price is worth a look.`
- `Pace 3% unstable. Too thin to price the moneyline.`
- `Pace does not see a separate parlay price. Each leg clears the pace edge, and combining them stacks each price.`
- `Pace parlay is optimal for cost: posted +210 against a no-vig leg product of +203.`

`shifted` uses the current-season estimate for that rate and the sentence must say that the season left the prior four. The 1.25 sigma multiplier is defined with the interval above.

## Worked cases

The tests lock these. History season means for one side's points: 20, 22, 24, 22, with equal games per season, so `m_hist = 22`. Within variance `s2 = 36`. Then `b2 = 8 / 3`, `n0 = 13.5`.

| Case | n | m | Path | Estimate | Confidence |
| --- | --- | --- | --- | --- | --- |
| Full season, on the record | 17 | 22 | stable | 22 | 74 |
| Four games, on the record | 4 | 22 | stable | 22 | 40 |
| Twelve games, slightly above | 12 | 23 | stable | 22.4706 | 61 |
| Fourteen games, well above | 14 | 30 | shifted | 30, not the shrunk 26.0727 | 70 |
| Four games at 30 | 4 | 30 | unstable | 23.8286 | 3 |

`z` for the fourteen-game case is about 3.50. `z` for the four-game hot start is about 2.34. The tests compute `z` from the formula and assert the path, the estimate rule, and the integer confidence.

Matchup check, no home edge: `μ = 22`, both indexes 1.1 on one side and 0.9 on the other.

`home = 22 * sqrt(1.1 * 1.1) = 24.2`

`away = 22 * sqrt(0.9 * 0.9) = 19.8`

Total 44. A measured `home_edge` of 1.2 moves the split to 24.8 and 19.2 and leaves the total at 44.

Product of the indexes instead of the square root would make the home side `22 * 1.21 = 26.62`. The test asserts 24.2 so that mistake fails.

## Files

- `sports/football/pace.ts` — pure functions: shrinkage, path, index, matchup, normal cdf, interval, side verdict, parlay cost. No I/O.
- `sports/football/pace-copy.ts` — the one sentence, given a result and a price. Shared by the slate and intelligence.
- `espn/nfl-quarters.ts` — fetch and parse, or read the gitignored season file. Returns plain game rows. No verdicts.
- `sports/types.ts` — optional `pace` hook on `BoardSource`, same idea as `getBrief`.
- `sports/football/nfl.ts` — set the hook.
- `slate/board.ts` — after verify, append the sentence to the NFL total and moneyline comments, and append the ticket sentence. Do not change who qualifies.
- `intelligence/service.ts` — load the NFL note beside evidence. Null loader in tests and in the fake engine.
- `intelligence/reasoning.ts` — Pace bullet and slip sentence. Do not change `grade`.
- `test/pace.test.ts` — the worked cases, the copy predicates, and a board fixture that is not NFL and has no pace sentence.

`espn/evidence.ts` keeps storing final points only. Do not thread linescores through `Played` for every sport.

## Steps

1. Read `AGENTS.md` and this file. Implement the formulas here.
2. Write `test/pace.test.ts` first, from the worked cases, including the 24.2 matchup and the shifted estimate of 30.
3. Make `pace.ts` pass those tests with no network.
4. Add the loader and a fixture shaped like the ESPN schedule response. Parser tests read the fixture. A past season with a missing `linescores` entry is skipped, not guessed.
5. Wire the NFL hook, the two comments, the ticket assumption, and the intelligence bullet.
6. Run `npm test` and `npm run typecheck` from `parlay-slate`. Do not edit the web components. `DecisionDetail` and `TicketPanel` already render the comment. Do not start the dev server or a live slate.
7. Add a `changelog.md` entry when the behavior lands. A spec-only edit does not get one.

## Done when

- The five worked rows match path, estimate, and confidence.
- The matchup total is 44 and the home side is 24.2 before home edge.
- An NFL total comment can say overpriced, and only when the side is at least 0.03 worse than the no-vig price and confidence is at least 60.
- A moneyline comment can say worth a look, and the slip word is still the verify word.
- A slate ticket never says the parlay is optimal for cost. A slip with a separate parlay price can.
- A four-game hot start stays under the floor and uses the shrunk estimate.
- NCAA and a failed load produce no pace sentence and no thrown board.
- `npm test` does not open a socket.
- The 0.60 and 0.80 gates are unchanged, and pace text is absent from the verify claim and from `factsText`.

## Out of scope

Opponent-adjusted history beyond the geometric matchup, weather, injuries inside the rate (injuries stay in the existing brief), same-game parlays, live odds polling, quarter wagers, and using this model for any sport but the NFL.

## Review

Checked against the worked arithmetic and against the slate, ticket, and intelligence code. The five confidence rows were recomputed: 74, 40, 61, 70, and 3. The shifted row uses the current mean 30, not the shrunk 26.0727. The matchup row stays 24.2 and 44.

Changes made in that pass:

- The confidence percentage is `sample * agreement`, not the shrinkage weight. The shrinkage weight stays small for a whole season because game points are noisy, so a weight-based percent would never clear 60 and the feature would never speak.
- Quarter averages are stored as `L_q` and used only to split a game that has started. The percentage is on the full-game rate.
- The ratio is team divided by league. The matchup uses a square root, not the product of the indexes.
- A half-point total uses `Φ((L - T) / σ)`. Adding an extra 0.5 would price the next point.
- Holdout error is scored with rates that have not seen the holdout season.
- A mixed slip omits the cost sentence. A slate ticket never says the parlay is optimal for cost, because it has no separate parlay price.
- Pace stays out of `factsText` and out of `fairWinProb`. The loader is injectable so tests stay offline.
- The path and the sigma multiplier look at all four rates, and each rate keeps its own estimate.

Left as written on purpose: the 0.60 and 0.80 gates, tickets still moneyline-only, in-play only on a pasted slip, and no price when history or the holdout is short.

## Progress

Not started. An agent checks a row when that step is done and names the test that shows it.

- [x] Pure pace tests — `test/pace.test.ts` locks the five worked shrinkage rows, `normalCdf`, `matchupPoints`, and the ticket/slip cost predicates.
- [x] ESPN fixture parser — `test/pace.test.ts`, "the schedule parser keeps regular-season rows and holds broken ones" and "the scoreboard fallback reads quarter values and the live state".
- [x] NFL comment and ticket sentence — `test/pace.test.ts`, "an NFL board carries the pace sentence, and a board without the hook stays silent".
- [x] Intelligence bullet and slip cost — the fifth Pace bullet through `explainLeg` and the slip cost sentence through `explainSlip`; wired in `intelligence/service.ts` with a null loader in the fake engine.
- [x] `npm test` and `npm run typecheck` — 213 tests pass, all three tsconfig projects clean.
