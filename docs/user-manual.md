# Parlay Slate user manual

Parlay Slate finds 2-leg and 3-leg moneyline parlays for the NFL, NCAA football, seven soccer leagues, the NHL, NCAA men's and women's hockey, the NBA, NCAA men's and women's basketball, MLB, and Formula 1. Each league has a Games page and a Props page.

Prices come from FanDuel, DraftKings, BetMGM, and Caesars. The slate keeps a moneyline when the book already prices that side at 60% or better. It writes a short brief from ESPN, then asks a decision model whether the brief supports the pick. The default model is [jev-recipes](https://github.com/agencyenterprise/jev-recipes) on TypeSafe. `model=tail-jev` asks Autojev on the tailnet instead.

Every gate number in this manual (60%, 0.60, 0.80, the top 8, 2- and 3-leg tickets, the top 10) is the value at the default risk level, 50. A run can use another level; the Risk section explains how.

The pictures in this manual are saved slates, opened with `npm run view` and `npm run compare`. Those commands do not call a book, ESPN, or a decision model. A slate keeps the slip text it stored. Slips saved before the Lean wording still say `Take` for a supported pick under 0.80. A run today says `Lean` for that pick. Refreshing these screenshots is deferred (R26 in the [reliability plan](plans/PARLAY-SLATE-RELIABILITY-AND-DECISION-QUALITY-PLAN.md)); where a picture's stored wording differs from a current run, the text under it says so.

## Install

You need Node.js 26 or newer (`nvm use` reads `.nvmrc`).

```bash
cd parlay-slate
npm install
cp .env.example .env
cp .env.settings.example .env.settings
```

Put `TYPESAFE_API_KEY` in `.env` before a Jev run. Those calls send the pick and the brief to TypeSafe and use quota. For Tail-Jev, also put the Autojev `/v1` address in `AUTOJEV_URL` and its bearer token in `AUTOJEV_API_KEY`. Tail-Jev does not call TypeSafe.

Leave `ODDS_SOURCE` blank to read FanDuel, DraftKings, BetMGM, and Caesars together. Set it to `fanduel`, `draftkings`, `betmgm`, or `caesars` to read one book. `.env` and `.env.settings` are gitignored. A name in `.env` wins over the same name in `.env.settings`. A shell prefix wins over both.

Cache settings live in `.env.settings`:

- `ODDS_CACHE_HOURS` is how long a saved price response lasts. The default is 168 hours, which is 7 days.
- `ODDS_CACHE=0` ignores the cache.
- `ODDS_CACHE_DIR` changes the folder. The default is `odds-cache/`.

There is no odds key. ESPN's public site is the evidence source and does not need an account.

## Browser

`npm run dev:web` serves the same saved slates in a browser at http://127.0.0.1:5173. Browsing does not call a book or a model. A new analysis starts only from the New run form. The guide is [docs/web-app.md](web-app.md). The terminal launcher below is unchanged.

Analytics and Review are the Results pages. Analytics answers how graded picks did across runs. Review answers what happened on one run. Grading reads ESPN. It does not change a gate.

Read a sport row as a group, not as a single percentage. Hit is wins divided by wins plus losses. Pushes, voids, and games that have not finished sit in the record and are not in the percentage. The range beside the hit is a 95% Wilson interval. A small sample is marked Low n. Vs market is the beat-the-market delta: the hit ratio minus the average price of those same legs. Hitting 78% on short favorites can still be trailing the market. The verdict says "Ahead of the market", "Behind the market", or "No clear edge yet". The sports and runs tables scroll inside the pane when the row is wider than the window.

ROI is one unit flat on each Take. A win at plus money pays the plus price in units. A win at minus money pays 100 divided by the absolute price. A loss is minus one unit. Leans and passes are shadow results. They are not in the default ROI. Including them labels the units as shadow units.

Calibration draws verify confidence in buckets against how often those picks won. The market line does the same with the price. Verify confidence is the model's confidence in the verdict. It is not a win probability, and it is not a stake. The gate lens is a simulation and says so; its cutoff lens follows each run's saved verify gate, and its banner names those gates instead of claiming a fixed 0.80 gate. Analytics can filter and split by risk tier: Conservative (0–34), Balanced (35–64), Aggressive (65–100), and Pre-risk for runs saved before levels existed. Pre-risk stays apart from Balanced unless the merge toggle is turned on, and it is off by default. Derived spread flips are shown separately and stay out of ordinary Take counts.

## Open the launcher

In a terminal, `npm start` plays a short logo, then opens the options screen. Any key or a click skips the logo. `npm start -- --no-splash` skips it. `PARLAY_SLATE_NO_ANIM=1` holds a still logo. `npm run tui` opens the same screen. A pipe, or any run that is not a terminal, skips the launcher and prints the current slate as text.

![The Parlay Slate splash. The words Parlay Slate are drawn in large letters, with press any key underneath.](screenshots/splash.png)

![The Parlay Slate options screen. Start slate is selected, the date mode is Current slate, the model is Jev, and the odds source is All books.](screenshots/launcher.png)

Click a choice, or press Tab, Shift-Tab, and the arrow keys to move. Enter runs the focused action. The line under the form is the command that Run will use. `q`, Esc, Quit, or the x button leaves the launcher. Ctrl-C restores the terminal and exits.

The last options you run are kept in `runs/tui-settings.json`. The next launch opens on those choices, except Risk: the Risk row starts at `PARLAY_RISK_DEFAULT` each launch and is not saved.

### Actions

- **Start slate** prices the current slate, or one Eastern day, then opens the board. Current slate skips games that have already kicked off. Eastern day is one America/New_York calendar day for every league. Click the date to open a month grid. `[` and `]` step one day when the date field is focused. `,` and `.` change month inside the grid.
- **Replay saved odds** uses prices already stored for an Eastern day. It does not fetch. ESPN and the decision model still run, so you can compare Jev and Tail-Jev on the same prices. Do not combine a replay with Fresh.
- **View last run** opens `runs/last-run.json`. It does not call a book, ESPN, or a model.
- **View snapshot** opens one file in `snapshots/`. A path you passed on the command line, such as `npm run tui -- path.json`, is filled in here and is not written into the saved options.
- **Compare snapshots** opens the Jev and Tail-Jev boards for one day on one screen.
- **List saved odds** prints the Eastern days in `odds-cache/` and the replay command for each. `q` returns to the options.
- **Clear snapshots** asks before it deletes. The dialog opens on No. Type `yes`, or Tab to Yes, and then Enter. Enter on No closes the dialog and deletes nothing. `q` or Esc closes it. The delete removes every file in `snapshots/`, including `snapshots/archive/`, and leaves `runs/` and `odds-cache/`.

After a slate, a compare, or the saved-odds list closes, the options screen comes back. `q` on the board returns to the options. `q` on the options screen quits. A direct `npm run slate` or `npm run view` closes the screen and exits instead of returning to the options.

### Model and odds source

Jev is the TypeSafe model. Tail-Jev is Autojev. The header names the model and the odds source for Start and Replay. The other actions leave those spots as a dash.

All books reads FanDuel, DraftKings, BetMGM, and Caesars. The row still uses the first of those four that posted the market. One book reads only that book. The Odds API does not fetch. It only opens files saved before the live Odds API call was removed.

Fresh ignores `odds-cache/` and reads the books again. The box on the screen says "fetch new prices." That read is the sportsbooks, not The Odds API.

The form tells you when a key is missing. `Keys: TYPESAFE_API_KEY ok.` means the Jev key is set.

## Run from the command line

A date, `model=`, `odds=`, `risk=`, or `--fresh` skips the launcher. `model=` and `risk=` can sit before or after the date.

```bash
# Launcher.
npm start
npm start -- --no-splash
npm run tui

# Current slate. Games that have not kicked off. The model is Jev.
npm run slate

# One America/New_York day for every league.
npm run slate -- 2026-11-15
npm start -- 2026-11-15

# The same day, with Tail-Jev. model=autojev is the same choice.
npm start -- 2026-11-15 model=tail-jev

# The same day at a chosen risk level, 0 to 100. Default is 50.
npm run slate -- 2026-11-15 risk=75

# Replay prices saved that Eastern day. Does not fetch.
npm run slate -- odds=2026-11-15 model=jev
npm start -- odds=2026-11-15 model=tail-jev

# Read the books again and ignore the cache.
npm run slate -- --fresh

# One book for this command.
ODDS_SOURCE=fanduel npm run slate -- 2026-11-15

# List saved odds days. Does not call the network.
npm run odds

# Open both models for that day. Does not call an API.
npm run compare -- 2026-11-15

# Delete snapshot files. Leaves runs/ and odds-cache/.
npm run clear-snapshots

# Diagnose setup offline: Node, key presence, settings, lock, saves, sizes.
npm run doctor
npm run doctor -- --json
npm run doctor -- --network

# Reopen the last slate, or one snapshot.
npm run view
npm run view -- 2026-11-15-jev
```

`odds=` is the Eastern day the prices were saved, not the kickoff day. `npm run odds` lists those days. When the saved source is not the one in `.env`, the printed command starts with `ODDS_SOURCE=` so the value in `.env` does not hide that day. A replay still works after `ODDS_CACHE_HOURS`, and it keeps games that have since kicked off. If that day has no save for the source you asked for, the run stops and names the other source when the day was saved there. Do not combine `odds=` with a slate date or with `--fresh`.

### View, replay, and refresh are three different things

- **View is free and exact.** `npm run view` (and `npm run compare`) reopen the stored slate: frozen prices, frozen evidence text, and frozen decisions. Nothing is fetched and no model is called. This is the frozen replay.
- **`odds=` freezes prices only.** The prices are the saved response for that Eastern day, but ESPN evidence is gathered now and the model decides now (a Jev replay spends TypeSafe quota; a Tail-Jev replay asks Autojev). It is not a backtest: injuries and briefs are current, and games that have kicked off since are kept.
- **`--fresh` refreshes prices.** The books are read again, ignoring `odds-cache/`, and decisions are made on the new prices. `--fresh` cannot combine with `odds=`.
- **There is no decision-only refresh yet.** Re-deciding on unchanged prices without re-reading the books is R19 in the [reliability plan](plans/PARLAY-SLATE-RELIABILITY-AND-DECISION-QUALITY-PLAN.md); until it lands, use an `odds=` replay for fresh decisions on frozen prices.

## Diagnose with `npm run doctor`

`npm run doctor` is offline by default and changes nothing except creating a missing data folder and a write-probe it removes again. Run it before a long slate when something feels off.

- **Node:** the running version against `engines` in `package.json` and `.nvmrc` (26). Below the floor is a fail; a different major than `.nvmrc` warns.
- **Keys:** `TYPESAFE_API_KEY`, `AUTOJEV_URL`/`AUTOJEV_API_KEY`, and the hosted-web names (`PARLAY_PUBLIC_HOST`, `PARLAY_ACCOUNT_EMAIL`, `COGNITO_*`) are reported present or missing. Values and lengths never print. Local loopback mode needs none of them; each model needs only its own entries.
- **Settings:** `.env.settings` is parsed for malformed lines (reported by line number), keys the env registry does not know, and a non-numeric `ODDS_CACHE_HOURS`. A missing file is fine; defaults apply.
- **Data folders:** `runs/`, `snapshots/`, `odds-cache/`, and `espn-cache/` under the data root (`PARLAY_DATA_ROOT`, or the checkout) are created if needed and write-probed. An unwritable folder is a hard failure.
- **Lock:** `runs/slate.lock` is classified without touching it — absent, held by a live pid, dead pid, started over 12 hours ago, pid-less past the 2-second write grace, or still in that grace. The classifier mirrors the takeover rules in `scripts/lock.ts`.
- **Saves:** `runs/last-run.json` and every `snapshots/*.json` are loaded through the same loader `npm run view` uses. A corrupt `last-run.json` is a hard failure; files are named in the report, never a crash. The report also lists snapshot day/model pairs and the days with saved odds, so you know what `npm run view` and `odds=` can open.
- **Sizes:** per-folder file counts and bytes, the oldest file in `snapshots/archive/`, and — when a `grades/` folder exists — how many picks are still pending. This is a preview only: doctor deletes nothing, and there is no prune command. Clearing space is manual `rm` of gitignored folders you no longer need (or `npm run clear-snapshots` for all snapshots).
- **`--network`** opts into one bounded read: a single ESPN scoreboard request with a 5-second timeout, reporting only the status code and elapsed milliseconds. No body, no key, and no book or model call. Default is off.

`--json` prints the same report as JSON for scripts. `--root <dir>` points doctor at another data root. The exit code is non-zero only on the two hard failures above; every other finding is an `ok`, `warn`, or `fail` line.

Formula 1 prices come from FanDuel on every run, including when the odds source is another book or The Odds API.

A second slate exits while the first is still running, including while its screen is open. The message names the other process id. Sitting on the launcher does not hold that lock.

## Risk level

Weather is a per-run choice and it starts off. `weather=on` on the command line, the Weather row in the launcher, or the "Factor weather into decisions" box on New run asks the run to look up the venue and add one forecast sentence to the evidence Jev reads. The choice is not saved for the next run. Indoor and retractable-roof games are skipped. A missed lookup does not fail the run; that game is marked weather unavailable. A saved run shows a chip: Weather used, Weather used · partial, Weather unavailable, or Weather on · no outdoor games. Older saves, and any run that left the box unchecked, show Weather off. The Slate tab puts a short forecast on each matchup and the full block in the bet details. When a number on that screen comes from Open-Meteo, the slate shows [Weather data by Open-Meteo.com](https://open-meteo.com/) beside it, with the [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) licence. Those numbers are a summary of the hourly forecast for the game window. The National Weather Service and MET Norway are fallbacks, and the slate names them when a game used them.

Prop context is a separate per-run choice and it starts off. `propContext=on` on the command line, the Context row in the launcher, or the "Factor prop context into decisions" box on New run adds one factual sentence to each prop's evidence. The choice is not saved for the next run. The hit rates themselves (last 10, season, opponent, home, road, and minutes) are saved on the prop whether or not that sentence is added, and the bet detail shows the ones that have games. A missed log does not fail the run. Older saves, and any run that left the box unchecked, have no prop-context block.

Each run has a risk level, a whole number from 0 to 100. The default is 50. Only the level the user chooses moves a gate. `risk=` on the command line, the Risk row in the TUI, or the Risk field on the web New run form is the request. A run without a level uses `PARLAY_RISK_DEFAULT` (default 50). `PARLAY_RISK_MAX` is the highest level this machine accepts (default 100); a malformed value fails at server or launcher startup instead of silently lowering the ceiling. Both variables are read only by `core/risk-env.ts`, and neither the TUI nor the web form remembers a risk choice from an earlier run. The web form also offers Conservative 25, Balanced 50, and Aggressive 75 chips beside the number field, and a `?risk=` link does not prefill the field.

`shared/risk.ts` holds the gate numbers. It interpolates the anchors at levels 0, 50, and 100 and checks the fixed bounds: favorite and rerank floors 0.50 to 0.70, rerank top 6 to 12, verify gate 0.70 to 0.90, tickets of 2 to 4 legs (2 only below 20, 4 only from 70), 4 to 20 tickets, and a prop sample of 3 to 5 games. Every pick is still a market favorite.

| Level | Favorite | Rerank | Rerank top | Verify | Ticket legs | Tickets | Prop sample |
|---|---|---|---|---|---|---|---|
| 0 | 0.70 | 0.70 | 6 | 0.90 | 2 | 4 | 5 |
| 25 | 0.65 | 0.65 | 7 | 0.85 | 2-3 | 7 | 4 |
| 50 | 0.60 | 0.60 | 8 | 0.80 | 2-3 | 10 | 3 |
| 75 | 0.55 | 0.55 | 10 | 0.75 | 2-4 | 15 | 3 |
| 100 | 0.50 | 0.50 | 12 | 0.70 | 2-4 | 20 | 3 |

Every run records its level and resolved gates on the slate (`risk` block), in the manifest, and in each decision's `gates`. Review stores the level, policy version, gates, and derived-from value, and shows them on the run page. A slate with no `risk` block ran before levels existed, with the gates of level 50; Review records it as risk `null` and shows `Pre-risk`, and Analytics keeps it in its own pre-risk tier. A level changes gates only; it never changes the Jev questions, the evidence, or the meaning of `DECISION_PROMPT_VERSION`. Version 3 changed only the Games verify request shape; props keep prompt version 2. Intelligence keeps its own fixed 0.80 take bar.

## The slate screen

![NFL Games for the week of 2026-11-20. Football, NFL, and Games are selected. The odds source is FanDuel, DraftKings, BetMGM, and Caesars. The Bills are -1600, Review 0.38, and the stored slip still says Take.](screenshots/nfl-games.png)

The top row is the sport: Football, Soccer, Hockey, Basketball, Baseball, Formula 1. The model sits just left of the odds source. The odds source names the book or books that filled the slate. Just left of the x button, `Odds:` is the Eastern day those prices were saved. A replay shows the `odds=` day. An old save from The Odds API still says `Odds Source: The Odds API`. A save with no model or no odds source leaves that spot blank. The odds date drops when the sport names would not fit, and the model stays.

Football then shows NFL and NCAA. Soccer shows Premier League, Champions League, La Liga, Serie A, Bundesliga, Ligue 1, and MLS. Hockey shows NHL, NCAA Men, and NCAA Women. Basketball shows NBA, NCAA Men, and NCAA Women. Baseball shows MLB, and Formula 1 shows F1. A parent with one league still shows that league. Each league has Games and Props. Games stays first. The Games table adds a Date column after Team. Props adds Date after Team. That cell is the Eastern kickoff, with the weekday and the time. An older save without the cell keeps the columns it was stored with.

Click a tab, or use the keys:

- Tab, Shift-Tab, Left, Right, `1`, and `2` move between Games and Props.
- `[` and `]` change sport.
- `,` and `.` change league when that sport has more than one.
- The wheel scrolls three lines. A click or drag on the bar jumps.
- `g` goes to the top and `G` goes to the bottom.
- `q` and the x button close the screen. On a launcher run, `q` returns to the options. Ctrl-C restores the terminal.

When the sport names do not fit, they shorten to FB, Soc, Hockey, Bask, Base, and F1, and the tab row windows so the active sport/league stays visible. A narrow terminal stacks each row: the name, then the other fields, then the comment. The status line starts `q exits` (or `q returns to launcher` on a launcher run) and drops a hint when that row has only one choice. Press `/` to filter rows by text (Enter keeps the filter, Esc clears it; keys typed while the input is open go to the input), and `t` to show Take rows only.

Before the screen, the terminal prints each league, the board title, `Checking N of M claims...` while verify runs, `Odds cache hit` when prices were reused, and `Saved` plus the path of `runs/last-run.json`. A shell that is not a terminal prints every sport, league, and page as text, then exits. A league that throws shows the error on that league's Games and Props pages, and the other leagues still print.

## How a game row is decided

A moneyline stays on the board when its implied win probability is at least the favorite floor, 0.60 at the default risk level. That is about -150. The floor reads the posted price, vig included, so a closer price such as -148 stays off at the default.

The model then answers two questions.

1. Rerank keeps up to 8 favorites with relevance at least 0.60. The NFL asks which NFL team is very likely to win. NCAA asks the same about a college team. Soccer asks which team is very likely to win the match. The NHL, NBA, and MLB ask which team in that league is very likely to win the game. NCAA men's and women's basketball, and NCAA men's and women's hockey, ask the same about that college team. Formula 1 asks which driver is very likely to win the race, finish top 2, or finish on the podium. A favorite under that cutoff, or outside the top 8, is `Dropped`. The Decision cell includes the relevance.
2. Verify reads the brief. The leg is ready for a ticket when the verdict supports the pick and the confidence is at least the verify gate (0.80 at the default risk level). Both Jev and Tail-Jev gate on the probability of the chosen verdict, not a separate confidence field on the response.

A missing score or a missing verify result is `No call`. It is not a failed gate.

Each favorite is three rows inside one border.

- The moneyline names the team. Price is the American odds. Market is the implied win probability. Decision is `Take 0.82` when verify clears 0.80, `Lean 0.70` when the brief was checked and the confidence is under 0.80, or `Dropped` when rerank left it out. A save from before this wording can still store `Ready` and `Review`. The slate screen shows those as Take and Lean.
- Slip is `Take Rams -510` when verify supports the win at 0.80 or better. It is `Lean Rams -510` when verify supports the win under 0.80. Anything else is `Pass`. A Lean leg stays off the tickets, and the comment says so.
- The next row is the spread. Price is the point and Market is the juice. A supported spread is `Take` at 0.80 or better and `Lean` under 0.80. A contradicted spread flips to the other side's opposite number, as `Take` when that side clears 0.80 and `Lean` when it does not. A missing spread shows `n/a`, `No line`, and `Pass`.
- The third row is Over or Under, whichever side the evidence supports more. The number is points in football, the NBA, and college basketball, goals in soccer, the NHL, and college hockey, and runs in MLB.

On the 2026-11-20 NFL board the Bills are -1600, a 94.1% favorite, and verify leans toward the win at 0.38. That is short of 0.80, so the row says `Left out`. The slip in the picture still says `Take Bills -1600` because that file was saved before Lean. A run today says `Lean Bills -1600`. The Chiefs are `Pass` because verify did not establish the win. The Bears are `Dropped 0.61` because they missed the top 8. This page has no ticket.

The comment names the book, so a moneyline and a spread on the same game can come from different books. NCAA football, college basketball, college hockey, soccer, and MLB slips use the ESPN short name, so a slip can read `Take Man City -180` or `Take Red Sox -150`.

Soccer moneylines include the draw. The draw is not a leg. A team still has to be priced at 60% or better. Spreads and totals are goals. The brief adds the FotMob league table, the home or away place, expected goals per game, and players FotMob still lists as unavailable at kickoff. A FotMob miss leaves the ESPN brief.

NHL, NBA, and MLB moneylines are two-way. The NHL moneyline includes overtime. NHL spreads and totals are goals. NBA spreads and totals are points. MLB spreads and totals are runs.

![La Liga Games for 2026-11-20. Real Madrid is Ready 0.88, Take Real Madrid -650. Barcelona is Review 0.70, and the stored slip still says Take.](screenshots/la-liga-games.png)

La Liga on 2026-11-20 has five favorites at 60% or better. Real Madrid is Ready 0.88, so the slip is `Take Real Madrid -650` and the comment says the leg is eligible for a parlay. Barcelona is Review 0.70. The brief supports the win, but 0.70 is short of 0.80, so a run today says `Lean Barcelona -650` and leaves it off the ticket. The spread and the total on Real Madrid are Pass.

## Tickets

Scroll to the bottom of a Games page. When at least two moneylines cleared the verify gate, a second table lists the tickets.

![The La Liga ticket table for 2026-11-15. Hit 74.3%, payout 1.35x, ticket Real Madrid -600 plus Barcelona -650.](screenshots/la-liga-ticket.png)

Hit is the product of the moneyline implied probabilities. Payout is the decimal-odds product. This slate has one ticket, `Real Madrid -600 + Barcelona -650`, at 74.3% and 1.35x. The comment names the teams that cleared the verify gate (0.80 at the default risk level). Legs never share a game. The table keeps the run's ticket sizes (2- and 3-leg parlays at the default) and its top count (top 10 at the default) by hit rate. Spreads, totals, and props are not legs.

Fewer than two cleared legs prints `No parlay. A ticket needs two legs the brief supports at 0.80 or better.` at the default risk level; at another level the run's own verify gate replaces 0.80. No favorite at the favorite floor (60% by default) prints `No qualifying legs.`

The note under the 2026-11-15 board says the prices came from the odds cache and that the replay kept games that have since kicked off. That save has five soccer leagues. A current run adds Ligue 1 after Bundesliga, as the 2026-11-20 La Liga picture shows, and MLS after Ligue 1.

## Props

Props is the other page under the league. The columns are Team, Player, Line, Decision, Slip, and Comment. Each team still to play is one group. Decision is `Take 0.82`, `Lean 0.70`, or `Pass 0.61`. A missing market is `No line` and the screen groups it with No call. A check that did not come back is `No call`. A supported prop whose ESPN log has fewer than the prop sample gate (3 games at the default risk level) stays a Lean even when verify clears the verify gate. The verdict and the confidence stay what verify returned, and the eligibility says why it is a lean. Older screenshots can still show `Ready` and `Review`.

Slip is `Take` when the player's ESPN game log supports the side at 0.80 or better, and `Lean` when it supports the side under 0.80. Those rows stay off the tickets.

![NFL Props for 2026-11-15. The Rams block lists anytime touchdown, passing yards, receiving yards, and rushing yards. Tyler Higbee receiving yards is Ready 0.85, Take Higbee under 36.5 rec yds.](screenshots/nfl-props.png)

Football, for the NFL and NCAA, shows an anytime touchdown, passing yards, receiving yards, rushing yards, and one extra. The extra comes from receptions, passing touchdowns, completions, rush attempts, kicking points, and field goals. It stays on a player already in that group, or the kicker. It prefers a price of 0.60 or better and can be lower when none is. It skips a tiny under, such as a backup under 1.5 receptions. On this Rams block, Kyren Williams's anytime touchdown is Pass at 0.96. Tyler Higbee's receiving yards are Ready 0.85 in that saved picture, so the slip reads `Take Higbee under 36.5 rec yds`. A run today prints `Take 0.85` in the Decision cell for that same verify result.

Soccer shows an anytime goal, shots, shots on target, assists, and a card. A line posted on only one side is shown. The Champions League page says US books do not post player props for that competition, and it does not request them.

The NHL shows an anytime goal, points, shots on goal, assists, and one extra of goalie saves or power-play points. NCAA men's and women's hockey say US books are not posting college hockey player props, and those tabs do not request them. The NBA, and NCAA men's and women's basketball, show points, rebounds, assists, threes, and one extra of blocks or steals. College slips use the ESPN short name. MLB shows hits, home runs, RBIs, pitcher strikeouts, and one extra of total bases or stolen bases. The extra follows the same featured-player rule as football. Player props come from the same books as the game lines.

## Formula 1

Formula 1 is FanDuel only. Each driver priced at the favorite floor (60% at the default risk level) is one moneyline. The bet is the race win when that price clears the favorite floor, otherwise a top-2 finish, otherwise a podium. A driver keeps only that one bet. Two drivers from the same race can share a ticket. The Games page has no spread and no total. A slip reads `Take Verstappen to finish top 2 -195`. The brief is the ESPN championship standing and the points from the last five races. The Props tab is a note. Qualifying, fastest lap, top 10, and team markets stay off the slate.

![Formula 1 Games for 2026-11-20. The tab is F1, and the board says no driver was priced at 60% or better.](screenshots/formula1.png)

This saved day has no driver at 60% or better, so the page says `No qualifying legs` and names FanDuel. A race week with a short-priced driver shows that driver on Games the same way a team shows on the NFL page.

## Compare two models

`npm run compare -- 2026-11-15` opens the Jev and Tail-Jev snapshots for that day. Both models saw the same saved prices. The header reads `Model: Jev · Tail-Jev`, then the odds source. When the two saves came from different sources, both source names are shown.

![Compare for the NFL on 2026-11-15. The header reads Model: Jev · Tail-Jev. The Bills moneyline is Disagreed: jev Pass, tail-jev Take Bills -15000.](screenshots/compare-nfl.png)

Decision columns sit side by side, then Agree and Slips. Agree is Agreed when both slip strings match, including when both say Pass. It is Disagreed when the slips differ or one side has no row. On this page, 21 rows agree and 9 disagree. The Bills moneyline is one disagreement: Jev is Review 0.37 and Pass, and Tail-Jev is Review 0.65 and `Take Bills -15000`. The Jaguars moneyline agrees, so the slip is shown once. The same Agree column is on Props and on the ticket table. A ticket row agrees when both models include that ticket.

Both models use the same gates at the same risk level: 0.60 rerank and 0.80 verify at the default. The `Take` slips in this picture are the text stored on that day. A run today says `Lean` when the support is under the verify gate.

## Which games are included

With no date, the NFL and NCAA use the current ESPN week and skip games that have already kicked off. A finished game does not set that window. Each soccer league uses its ESPN scoreboard, from one hour before the first game still ahead to four days past the last of those, so the rest of that matchweek is included. A soccer scoreboard with nothing still ahead uses four Eastern days.

The NHL, NCAA men's and women's hockey, the NBA, NCAA men's and women's basketball, MLB, and Formula 1 use the ESPN scoreboard, from one hour before the first game still ahead to six hours after the last. A finished game does not set that window. A scoreboard with nothing still ahead uses one Eastern day.

A `YYYY-MM-DD` argument is one America/New_York calendar day for every league. Sunday night is included and Monday night is not.

## Prices and the cache

The first time a slate reads a book, the response is saved in `odds-cache/`. A later run reuses that save while it is inside `ODDS_CACHE_HOURS`, for the games whose kickoff falls in the new window. The saved window has to cover the request. A cached board says when those prices were saved. Game lines and player props both go through that cache. `--fresh` reads the books again.

One book's file does not replace another's. An old Odds API file keeps the hash name it already had. To replay one of those days, prefix the command with `ODDS_SOURCE=the-odds-api`. That replay does not call The Odds API.

A book that does not post a market leaves `No line`. A BetMGM soccer game with no plain 3-way moneyline has no BetMGM moneyline. MLB stays empty while that season is off.

### Source health, and an empty slate is not a failure

Each saved board records source coverage: which books were configured, attempted, answered, came back empty, are unsupported for that league, or failed, with the first useful reason and the Eastern read time. A save from before that recording says the coverage was not recorded instead of guessing. Use it before blaming a parser — a book that has not posted its market yet reads as empty, and an unsupported league reads as unsupported, not as zero games. `npm run doctor` separates the neighboring cases at setup time: a missing key, a malformed `.env.settings` line, an unwritable cache folder, a lock a dead process left behind, and a corrupt save are each named on their own line.

A league with games but no favorite at the floor prints `No qualifying legs.`; favorites checked but fewer than the ticket minimum cleared prints `No parlay` with its reason. Both are successful runs with an empty answer. A failure looks different: that league's pages show the error (for example a book answering 403, or a changed payload), the other leagues still build, and the run note names what happened. A model call that never came back leaves its row `No call`, which is also not a failed gate.

A slate run rewrites `runs/last-run.json` after each sport once a board exists, then writes `snapshots/<day>-<model>.json` when the run finishes. The day is the `odds=` day, the slate date, or today's Eastern date. The next run of that same day and model copies the previous file into `snapshots/archive/` and then replaces the snapshot, so compare still opens the current name. An identical rewrite does not add another archive file. A kill mid-run keeps the finished sports in `runs/last-run.json` and leaves the previous snapshot in place.

`runs/`, `snapshots/`, `odds-cache/`, and `espn-cache/` are gitignored. Team pages, schedules, rosters, and gamelogs from ESPN are reused for 18 hours on the same Eastern day. Injury reports are reused for 3 hours. The scoreboard is read on every run.

The snapshot is the finished screen, not the raw book response. Each table cell is already decided. It stores:

- `savedAt`, the UTC time of that run.
- `model`, `jev` or `tail-jev`. Older files omit it.
- `oddsSource`, `fanduel`, `draftkings`, `betmgm`, `caesars`, `books`, or `the-odds-api`. Older files omit it.
- `oddsDay`, the Eastern day whose saved odds were replayed. A live run omits it.
- `title`, the week or Eastern day and how many favorites qualified.
- `groups`, the Games rows.
- `note`, when there is no parlay or no qualifying favorite.
- `ticketGroups`, the moneyline tickets, only when at least two wins cleared 0.80.
- `props`, the Props tab.

`npm run view -- 2026-11-15-jev` opens `snapshots/2026-11-15-jev.json`. Prices and decisions stay as they were on that run. If the file is missing, the command says so and exits.

## Where the brief comes from

The brief is built once per team from ESPN:

- Season record and the last five regular-season or playoff results.
- Days of rest, including a bye when the gap is 12 days or more.
- The injury report. Active players are skipped. Quarterbacks sort first, then Out, Doubtful, injured reserve, and Questionable. The brief keeps six listings per team.

The model judges only that text. It does not look up the game itself. If ESPN does not answer for a team, that side of the brief says there are no recent games and no significant injuries listed. The league still gets a board. A failed decision call leaves that row as `No call` and keeps the board. The error is in the board note. Tail-Jev stops after three failures in a row.

## Checks

```bash
npm run check
npm run doctor
```

`npm run check` runs the typecheck, the offline unit and API tests, lint, and the size budgets. `npm test` on its own does not call a book, ESPN, TypeSafe, or Autojev, and `npm run typecheck` checks the TypeScript without emitting JavaScript. `npm run doctor` is the setup diagnostic described above; it is offline unless you pass `--network`. CI runs the same offline checks on Node 26 from `.nvmrc` — it never reads a live book.

Refreshing the book fixtures in `test/fixtures/books/` is a manual step, never part of a check: `npm run capture -- <book> <sport>` reads one slate and one props response straight from that book's client (the odds cache is bypassed, so it does fetch), sanitizes the raw bodies into a temp folder, trims them to three events, strips query strings, URLs, headers, and every token/access/session/cookie/account field, writes `test/fixtures/books/<book>-<sport>-<kind>.json`, and prints which keys were added or removed against the existing fixture. Run it only when you mean to talk to the books, unset `PARLAY_OFFLINE` first, and read each written file before committing it. The fixtures committed today are hand-authored and synthetic; tests run the DraftKings, BetMGM, and Caesars normalizers on them and drive the FanDuel soccer layout through `fanduelSlate` stubs, so a dropped draw or an unpaired line fails offline.
