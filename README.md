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

Put `TYPESAFE_API_KEY` in `.env` before a Jev run. `npm start` opens the launcher.

The browser app is separate from the launcher. `npm run dev:web` opens http://127.0.0.1:5173. It can show a saved slate without a model call. Starting an analysis is a button on the New run page. See [the web guide](docs/web-app.md).
