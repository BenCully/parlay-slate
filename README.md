# Parlays

Finds 2- and 3-leg moneyline parlays for the NFL, NCAA football, seven soccer leagues, the NHL, NCAA men's and women's hockey, the NBA, NCAA men's and women's basketball, MLB, and Formula 1. Prices come from FanDuel, DraftKings, BetMGM, and Caesars. A decision model keeps a favorite only when the brief supports it.

The same boards open in the terminal and in the browser. At the default risk level, 50, a moneyline has to be priced at 60% or better, and a ticket leg has to clear a 0.80 check. Another risk level moves those gates. It does not change the questions or the evidence. One supported leg is a normal result: there is no parlay until two legs clear.

The [user manual](docs/user-manual.md) covers setup, the launcher, the slate, tickets, props, and compare. The [browser guide](docs/web-app.md) covers New run, Review, and Analytics.

![Soccer, La Liga, Games, filtered to Take. A saved 2026-12-01 board. Barcelona is -800 at DraftKings, price chance 89%, check 0.97, action Take. The note says only Barcelona cleared 0.80, so there is no parlay.](docs/screenshots/web-la-liga.png)

![Basketball, NBA, Games, filtered to Take. The same saved board. The Knicks are -330 at FanDuel, check 0.82, action Take. The note says only the Knicks cleared 0.80.](docs/screenshots/web-nba.png)

These two pictures are one saved run for 2026-12-01 Eastern, opened in the browser on 2026-12-28 and filtered to Take. The "27 days old" and "saved 7m ago" lines are from that viewing. The terminal pictures in the manual are older saves. A slip stored before the Lean wording can still say Take for a pick the model supported under 0.80. A run today says Lean for that pick, and Take only when the check clears 0.80.

```bash
npm install
cp .env.example .env
cp .env.settings.example .env.settings
npm start
```

Put `TYPESAFE_API_KEY` in `.env` before a Jev run. `npm start` opens the launcher. You need Node 26 or newer (`nvm use` reads `.nvmrc`). CI installs the same version.

`npm run dev:web` opens the browser app at http://127.0.0.1:5173. Browsing a saved slate does not call a book or a model. A new analysis starts only from New run.

Before a long run, `npm run doctor` checks the Node version, which env keys are present (never their values), `.env.settings`, the data folders, the run lock, and that saved slates still load. It is offline by default. The manual's [doctor section](docs/user-manual.md#diagnose-with-npm-run-doctor) lists each check.

Three ways to look again without treating it as a new slate: `npm run view` reopens the stored slate for free. `npm start -- odds=YYYY-MM-DD` reuses that Eastern day's frozen prices, gathers fresh evidence, and makes fresh model calls. `decisions=fresh` asks the model again when the price and the brief match a cached decision. `--fresh` re-reads the books, then decides again.

Weather stays off unless that run asks for it (`weather=on`, the launcher Weather row, or "Factor weather into decisions" on New run). It is not remembered. With it on, outdoor games add one forecast sentence. The slate credits Open-Meteo when those numbers are shown.

Prop context stays off unless that run asks for it (`propContext=on`, the launcher Context row, or "Factor prop context into decisions" on New run). It is not remembered. The prop detail always shows the log splits when a gamelog exists. With the toggle on, one factual sentence is added to the prop evidence. A missed log does not fail the run.

Book fixtures under `test/fixtures/books/` are hand-authored and synthetic. Refreshing them from live books is a manual step (`npm run capture -- <book> <sport>`, never run by CI). Read every sanitized file before committing it.
