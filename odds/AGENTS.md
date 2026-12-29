# Odds rules

Books, cache, credits, and replay. Decision gates live in
`shared/risk.ts`; board construction in `slate/board.ts` / `props/board.ts`.

## Books and order

- Book order: FanDuel, DraftKings, BetMGM, Caesars (`williamhill_us`), then
  the first book that posted the market. Comments name the book that
  posted each line. `odds/books.ts` holds the order.
- An unset `ODDS_SOURCE` is the merged direct read of those four books.
  The live Odds API call is gone; `ODDS_SOURCE=the-odds-api` only replays
  saved files and throws (no fetch) on a day with no save.
- Formula 1 (`motorsport_f1`) is FanDuel only, even under `books` or
  `the-odds-api`; its cache file stays a FanDuel file.
- Direct-book build spec: `docs/plans/DIRECT-BOOKS.md`.

## Cache (`odds/cache.ts`)

- Successful responses land in gitignored `odds-cache/` at the package
  root. Key is path+query with `apiKey` removed: Odds API files are the
  bare hash; FanDuel/DraftKings/BetMGM/Caesars/merged use `fanduel-`,
  `draftkings-`, `betmgm-`, `caesars-`, `books-` prefixes.
- A successful live store also appends compact rows to
  `odds-cache/history/<sport>-<easternDay>.jsonl` (saved time, event key,
  book, market, side, point, price). A cache hit and an `odds=` replay do
  not write that log, and they still read the last stored body.
  `ODDS_HISTORY_DAYS` (default 14) drops older day files on the next live
  store. The history file is not the body a run uses.
- Lifetime is `ODDS_CACHE_HOURS` (default 168). `--fresh` or
  `ODDS_CACHE=0` refetches. A same sport+markets slate is reused until the
  lifetime ends when the saved window covers the request (only games in
  the new window); an empty slate loses to a fresh non-empty sibling; an
  exact-hash hit always wins.
- `oddsGet` parses before returning: a slate is an array of events, a prop
  response one event, each with `id`, `commence_time`, `home_team`,
  `away_team`, `bookmakers`. A different shape throws; the raw body is
  still stored. A corrupt saved body reads as corrupt cache, not network.
- Live reads pass the offline gate in `odds/http.ts` (`fetchJson`);
  `PARLAY_OFFLINE=1` blocks them before any request.
- Each response appends one JSON line to `runs/quota.jsonl` (Eastern time,
  sport, event id for props, `cached`/`live`, credits remaining; no URL,
  no key). `QUOTA_LOG=0` disables; `QUOTA_LOG_PATH` chooses the file.

## Replay and costs

- `odds=YYYY-MM-DD` reads that Eastern day's saves after the lifetime and
  does not fetch; it keeps games that have since kicked off. The miss
  error names the active source, and the other source when the day was
  saved there. `npm run odds` prints `ODDS_SOURCE=` when the saved source
  differs from the active one.
- Props are one request per game on `/events/{id}/odds`, at one credit per
  market returned. Ask before adding markets; no new paid source or key.
- Repeat runs reuse `odds/cache.ts`; do not call a book again for a slate
  the cache already holds.
- Timestamps are `YYYY-MM-DDTHH:MM:SSZ` with no milliseconds (`oddsStamp`).

## Names

- `norm` folds accents before matching (Odds API "Montréal Canadiens" vs
  ESPN "Montreal"). Aliases live with the other team-name aliases:
  Los Angeles Clippers = LA Clippers; Los Angeles FC = LAFC; New York Red
  Bulls = Red Bull New York; DC United = D.C. United.
