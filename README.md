# Parlays

Finds 2- and 3-leg moneyline parlays for the NFL, NCAA football, seven soccer leagues, the NHL, NCAA men's and women's hockey, the NBA, NCAA men's and women's basketball, MLB, and Formula 1. Prices come from FanDuel, DraftKings, BetMGM, and Caesars. A decision model keeps a favorite only when the ESPN brief supports it.

The [user manual](docs/user-manual.md) covers setup, the launcher, the slate screen, tickets, props, and compare.

![NFL Games for the week of 2026-11-20. Football, NFL, and Games are selected. The odds source is FanDuel, DraftKings, BetMGM, and Caesars. The Bills are -1600, Review 0.38.](docs/screenshots/nfl-games.png)

```bash
npm install
cp .env.example .env
cp .env.settings.example .env.settings
npm start
```

Put `TYPESAFE_API_KEY` in `.env` before a Jev run. `npm start` opens the launcher. You need Node 26 or newer (`nvm use` reads `.nvmrc`); CI installs the same version from `.nvmrc`.

Before a long run, `npm run doctor` checks the Node version, which env keys are present (never their values), `.env.settings`, the data folders, the run lock, and that saved slates still load. It is offline by default and exits non-zero only when a data folder is unwritable or `runs/last-run.json` is corrupt. `--json` prints a machine-readable report, `--root <dir>` points it at another data root, and `--network` opts into one bounded ESPN read. The manual's [doctor section](docs/user-manual.md#diagnose-with-npm-run-doctor) details each check, including the preview-only size report.

Three ways to look at prices again: `npm run view` reopens the exact stored slate for free (frozen prices and decisions). `npm start -- odds=YYYY-MM-DD` reuses that Eastern day's frozen prices but gathers fresh ESPN evidence and makes fresh model calls. `--fresh` does the opposite direction: it re-reads the books, then re-decides. There is no decision-only refresh yet; that is R19 in the [reliability plan](docs/plans/PARLAY-SLATE-RELIABILITY-AND-DECISION-QUALITY-PLAN.md).

The browser app is separate from the launcher. `npm run dev:web` opens http://127.0.0.1:5173. It can show a saved slate without a model call. Starting an analysis is a button on the New run page. See [the web guide](docs/web-app.md).

Weather is off unless a run asks for it (`weather=on` on the command line, the Weather row in the launcher, or "Factor weather into decisions" on New run). It is not remembered. With it off, the evidence and the decisions match a run that has no weather. When it is on, outdoor games add a forecast sentence from Open-Meteo. The slate shows "Weather data by Open-Meteo.com" next to those numbers, with the CC BY 4.0 licence. A saved run shows whether weather was used.

Book fixtures under `test/fixtures/books/` are hand-authored and synthetic. Refreshing them from live books is a manual step (`npm run capture -- <book> <sport>`, never run by CI); read every sanitized file before committing it. A screenshot refresh is deferred (R26) — the picture above is a saved slate whose stored slips use the older wording the manual calls out.
