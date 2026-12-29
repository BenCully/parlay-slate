# Browser app

Parlay Slate can run in a local browser. The terminal launcher still works. The browser never calls a sportsbook, Jev, or Tail-Jev itself. Those calls stay in the local API's worker.

## Start

From the repository, with Node 26 or newer (`nvm use` reads `.nvmrc`):

```bash
npm install
cp .env.example .env
cp .env.settings.example .env.settings
npm run dev:web
```

Open http://127.0.0.1:5173. That command does not start a slate. Ctrl-C stops both the API and the Vite process.

`ngrok http 5173` opens that dev app on an ngrok host. Vite accepts `*.ngrok-free.app`, `*.ngrok-free.dev`, `*.ngrok.app`, `*.ngrok.io`, and `*.ngrok.dev`. The page's `/api` calls stay on that same host and are proxied to the local API. Set `PARLAY_TUNNEL=1` for that proxy, because the API only accepts an ngrok host when the flag is set, Cognito is unset, and the API is bound to loopback. Nothing listens on 5137. `ngrok http 8787` is for the built server from `npm run web`, with the same flag.

The built app does not need Vite:

```bash
npm run build:web
npm run web
```

Open http://127.0.0.1:8787. The server listens on 127.0.0.1 only. Refreshing `/`, `/parlay-intelligence`, `/runs`, `/runs/new`, `/compare`, `/saved-odds`, `/settings`, `/review`, `/review/runs/<runId>`, `/analytics`, or `/analytics/<sport>` returns the app. The sport is `football`, `soccer`, `hockey`, `basketball`, `baseball`, or `f1`. `/api/...` does not return the HTML page. `/api/v1/review/...` and `/api/v1/analytics/...` are JSON. On a public host they sit behind the same sign-in check as the rest of `/api/v1`.

When Cognito is configured, sign-in is our own pages: `/login`, `/register`, `/confirm-email`, `/forgot-password`, and `/reset-password` are public, and an unauthenticated page load redirects to `/login?next=…`. `/login` links to confirm-email and forgot-password so a new account can finish those steps without a special error. The pages call same-origin `/auth/api/*` endpoints; the server talks to Cognito and keeps every token server-side. New registrations land in the SQLite user store (`<data root>/users.sqlite`, override with `PARLAY_USERS_DB`) keyed by a generated UUID. `PARLAY_REGISTRATION_MODE` is `approval` (default: a confirmed account stays `pending` and cannot sign in until `npm run auth -- activate <email>` runs, on the host as `docker exec parlay node build/scripts/auth-admin.js activate <email>`), `open`, or `closed` (the register endpoint refuses before it calls Cognito). Addresses in the transitional `PARLAY_ACCOUNT_EMAIL` list become active admins on first sign-in. A pending or disabled account loses its session on the next request. The Account page (`/account`) edits the display name, sets a JPEG, PNG, or WebP profile picture (also shown in the sidebar), changes the password, and enrolls a TOTP authenticator app from a QR code, with the setup key shown for manual entry. Turning that app off requires the current password. MFA is optional per account. Password change and password reset drop other sessions for that account. The sidebar shows the display name (or email), an Account link, and Sign out. A run started while signed in keeps that account, and each Runs card shows a chip with that person's profile picture and display name, or the user id when the account has no display name. The picture falls back to the first letter of that label when the account has no photo. The name is read from the account when the list loads, so a later rename shows up. Older saves and command-line runs have no name on the card. Sign out posts to the server with the session token, drops every session for that account, then sends the browser to Cognito. A cross-site visit cannot log the browser out. `GET /api/v1/health` stays open so the host restore script can see that the process is up. A local server without Cognito leaves the button off and the auth pages show a not-configured notice. A public bind, or `PARLAY_PUBLIC_HOST`, refuses to start until `COGNITO_DOMAIN`, `COGNITO_CLIENT_ID`, `COGNITO_CLIENT_SECRET`, `COGNITO_REDIRECT_URI`, and `PARLAY_ACCOUNT_EMAIL` are all set. `COGNITO_USER_POOL_ID` is optional; when it is set, id tokens have to come from that pool. The domain has to be one tenant under `amazoncognito.com`. A session lasts eight hours. Behind the public host, the server trusts `X-Forwarded-For` only from loopback and the Docker bridge gateway, which is how Caddy's proxy arrives.

`PARLAY_DATA_ROOT` can point the saved files somewhere else. When it is unset, the server uses the repository: `runs/`, `snapshots/`, `odds-cache/`, and `espn-cache/`. A compiled build uses that same root. It does not write caches under `build/`.

## What is free

Opening the app, changing sport, league, Games, Props, or Tickets, searching, comparing two saved runs, and listing saved odds only read local files. None of those call a book, ESPN, Jev, or Tail-Jev.

Parlay intelligence is the other free preview. Pasting a DraftKings, Hard Rock Bet, BetMGM, or FanDuel share link and pressing **Load slip** reads that link on the local server and shows the legs, prices, and parlay math. Unchecking a leg recalculates the payout in the browser. Reopening a slip from Recent slips reads the saved file. None of that calls Jev or Tail-Jev.

A save from before this version is shown as stored text. `Take Chiefs -150` stays that sentence. The page does not invent an event id, a price, or a win probability from it. Counts that were not stored stay unknown.

A slate with no ticket is a normal result. The 0.60 price gate and the 0.80 support gate are the defaults at risk 50. The Risk field on New run is the only way to move them, and it never moves a gate to make a ticket.

Review and Analytics read the local review database. Grading a finished game and fetching outcomes read ESPN only. That does not call a book, Jev, or Tail-Jev. The template critique is free. A Jev or Tail-Jev critique would spend a model call, but those providers are not configured: the buttons say "Uses tokens" and the API returns `PROVIDER_NOT_CONFIGURED` without a network call.

## What spends a model call

The New run page is read-only until you press **Start analysis**. That can use Jev tokens. The form shows the mode, model, source, and scope first. There is no second confirmation click.

**Analyze parlay** on Parlay intelligence is the other model call. It grades the loaded legs with Jev or Tail-Jev and spends tokens. Load slip does not. The page names a missing `TYPESAFE_API_KEY`, `AUTOJEV_URL`, or `AUTOJEV_API_KEY` the same way New run does. A saved slip stays under `runs/parlay-intelligence/` and does not take `runs/slate.lock` or rewrite `runs/last-run.json`.

A Jev or Tail-Jev post-mortem would also spend a model call. Those adapters are not configured. Template critique does not.

Modes:

- Current slate uses each sport's normal window.
- One Eastern day is midnight to the next midnight in America/New_York.
- Saved odds replay reads prices saved on that Eastern day. The save day is not the kickoff day. Evidence may be current. This is not a frozen backtest.

Risk is a whole-number field on New run from 0 to the server's `PARLAY_RISK_MAX` (default 100), starting at `PARLAY_RISK_DEFAULT` (default 50), with Conservative 25, Balanced 50, and Aggressive 75 chips beside it. The run request carries the chosen level; the engine turns it into gates through `shared/risk.ts` and records the level and gates on the slate and manifest. The browser form does not remember a risk value between visits, does not prefill risk from a `?risk=` link, and an omitted risk uses the server default. The server validates the default and ceiling once at startup. A level never changes the Jev questions or the evidence.

The Odds API source is replay-only. Formula 1 prices stay on FanDuel. Include props is on by default. Clearing it skips prop requests. Read books again is the existing fresh read. A replay cannot refresh prices. Factor weather into decisions starts off and is not remembered. With it on, outdoor games add a forecast sentence to the evidence. Factor prop context into decisions starts off and is not remembered. With it on, prop evidence gains one factual hit-rate sentence. The prop detail shows the log splits whenever they were saved. The saved slate shows a weather chip, a short line on each matchup, and the full forecast in the bet details. Open-Meteo numbers carry a "Weather data by Open-Meteo.com" link and the CC BY 4.0 licence.

If Jev or Tail-Jev is not configured, the form names the missing variable (`TYPESAFE_API_KEY`, `AUTOJEV_URL`, or `AUTOJEV_API_KEY`). It does not show the value. There is no key form in the browser. Edit `.env` and restart the server.

One run can be active. A second browser, or a CLI `npm start` that is already walking sports, gets a busy response and a link to the active run. Starting the same submission again, including after a lost response, returns the original run. Changing the form and submitting is a new submission.

Closing the page does not cancel the run. Cancel run asks the worker to stop. A model request that already started can still be charged. Completed boards stay. A cancelled run does not replace `snapshots/<day>-<model>.json`.

A disconnected progress banner means the browser lost the event stream. It does not mean the worker stopped. Reload the run page to attach again.

Start analysis opens the run page. Until the first board is saved, that page shows the run progress and a loading field. A missing board is not a read failure. If the run finishes without a board, the page says so.

## History and compare

Each admitted run is `runs/history/<runId>/`. The runs list keeps that id after a later run replaces the same-day snapshot. Archived snapshots stay in the list. Compare joins structured rows on the event and the selection. The same team on two dates is not one row. Legacy rows are marked incomparable instead of forced together. Agreement is omitted when evidence identity was not stored.

Saved odds lists the local cache. Opening a day fills the replay form. It does not fetch prices. Runs and saved odds pack into a masonry grid on a wide window and one column on a narrow one. A short card does not hold the next row open. A run id that does not fit the card stays one line. Copy id still copies the whole id.

## Display

The web app is dark-only (the night desk): there is no light theme. Transparency, density, motion, and time-zone preferences adapt the display instead.

Times default to Eastern. Settings can show local time. That preference is in the browser only. It does not change the slate day, and it does not write `runs/tui-settings.json`.

Settings stores one browser-only motion choice. Motion is System, Reduced, or Full (`parlay-motion`). System follows the operating system. Reduced keeps short fades and turns off spatial page motion. Full plays the short entrances. Pause, on the Settings page, stops the moving highlights for this visit. It does not stop a run, and it is not stored. Press it again to turn them back on.

From 800px wide, the sidebar shows a clock under the title and above the tabs. The time is the viewer's local time, to the second. A still glass orb sits above the time. Touching it steps the tint through a neon rainbow and then back to clear glass. The phone bar does not show this block.

The slate summary does not show a sport drawing. On a wide window the run-wide counts, All runs, and New run sit at the top right, beside the title. On a narrow window they stack under the title. Tickets on a wide window still show a static ticket or empty illustration. There is no 3D preview and no WebGL scene. A phone uses a Menu button for eight destinations in two groups (Slate, Results) plus Settings. The footer of that menu is Settings, the account email, and Sign out. Results is Analytics and Review. Analytics is hit ratio by sport. Review grades a saved run and keeps the lesson playbook. The switch above those pages keeps the date, model, and sport filters.

## Backup and restore

The review database is the only copy of grades, notes, and lessons. The app can write a local backup with `npm run review -- backup --gzip`. On the hosted box the host timer uploads that file. Nothing here prints a key.

To roll back the database on the running box, start a session and restore:

```bash
export AWS_PROFILE=bensaws
id=$(aws ec2 describe-instances --region us-east-1 \
  --filters Name=tag:Name,Values=parlay-bencully Name=instance-state-name,Values=running \
  --query 'Reservations[0].Instances[0].InstanceId' --output text)
aws ssm start-session --target "$id" --region us-east-1
```

On the host, list recent copies and restore the newest, or name one object:

```bash
sudo aws s3 ls s3://parlay-slate-backups-147630197635/parlay-review/daily/ --recursive | tail -n 5
sudo parlay-restore
# sudo parlay-restore parlay-review/daily/2026/12/12/parlay-review-20261212T093112Z.sqlite.gz
```

If the instance was replaced, its user data runs `parlay-deploy`, and the backup association installs the restore script on the new id. Start a session and run `sudo parlay-restore --with-slates`. That restores the slates and the database, restarts the container, and checks health. Open `/analytics` and `/review` and compare the totals with the backup date.

To restore the whole disk from a snapshot, open EC2 Snapshots, filter `SnapshotCreator = dlm-parlay-daily`, and create a gp3 volume in `us-east-1a` from the newest snapshot. Stop the instance, detach the root volume, attach the new one as the root device, and start. `terraform plan` for `stacks/parlays` should show no changes. EBS snapshots from DLM are crash-consistent only (`no_reboot`, live SQLite). The S3 `VACUUM INTO` gzip is the authoritative database copy. Whole-box recovery uses the snapshot.

Weekly, on the host, check `systemctl list-timers parlay-backup.timer` and `journalctl -u parlay-backup --since -7d` for `parlay-backup ok`. Monthly, restore a copy into a temp path and run `PRAGMA integrity_check`.

Verification confidence is the model's confidence in the verdict. It is not a win probability. The market percentage is the posted price with vig. Usage is shown only when the run recorded tokens. A missing total is not zero.

## Checks

```bash
npm test
npm run typecheck
npm run test:api
npm run test:web
npm run test:e2e
npm run build:web
```

`npm test`, `test:api`, and `test:web` stay offline. `test:e2e` uses a fake engine so it does not call a book or a model. Playwright needs Chromium: `npx playwright install chromium`.

The look is frozen by `web/e2e/visual.spec.ts` (tag `[visual]`): the clock is frozen with `page.clock.setFixedTime`, the caret is hidden, animations are disabled, and 12 views are shot at 1440 and 390. Baselines live next to the spec with a platform suffix (`-darwin`, `-linux`) because Chromium renders fonts differently per OS; each platform keeps its own set and CI compares against the `-linux` set. Server-computed text that advances with the real clock (the settings "Checked …" line, the runs card quote age, the slate context bar's "Odds captured: …" bit) cannot be frozen client-side, so those shots mask it instead.

- `npm run test:e2e` runs everything. The `[visual]` tag keeps the freeze in its own second Playwright invocation: `run.spec.ts` starts fake runs and home always shows the latest run, so the freeze needs a freshly seeded server.
- `npm run test:e2e:visual` runs the freeze alone.
- A deliberate visual change re-baselines on the platform it was made on with `npm run test:e2e:visual:update` before the PR. The `-linux` set is regenerated on a real `ubuntu-latest` runner instead: run the **Visual baselines** workflow (`.github/workflows/visual-baselines.yml`, `workflow_dispatch`), download the `linux-baselines` artifact, and commit its `*-linux.png` files. The runner image (currently Ubuntu 26.04) resolves generic font families differently from the Playwright noble image, so baselines adopted in `mcr.microsoft.com/playwright:v1.66.0-noble` do not match CI; re-run the workflow after a runner image change too.
- A freeze failure with no deliberate change is a regression: diff the `*-actual.png` in `test-results/` against the baseline (the e2e job uploads them on failure), find the cause in the code, and fix the code, not the baseline. The one exception is a runner image change shifting font resolution; re-adopt the `-linux` set with the Visual baselines workflow then.

`web/e2e/a11y.spec.ts` runs axe over every route × both widths (including a filtered analytics route, so the active-filter chips are scanned) plus the open decision dialog and fails on serious/critical violations. The only known exemptions (decision-row aria-hidden crest initials and the grouped threshold-meter widget) are documented in that file; each is audited in-page before it is forgiven — the row's accessible name must cover every visible text chunk except those two shapes — and every forgiveness is echoed to the test log.

The web UI does not set the decision gates, the markets, the book order, or the ticket rules. The engine does. The one input the UI passes is the risk field value, which the engine turns into gates through `shared/risk.ts`. A browser run uses the same engine as `npm run slate`.
