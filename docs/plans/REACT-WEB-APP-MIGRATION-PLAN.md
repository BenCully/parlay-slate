# React Web App Migration Plan

Prepared November 22, 2026 (America/Chicago), for `parlay-slate` on `main` at `07f577d8dd9075f68096b2a88b10c75b7cf1423c`.

Status: **W01–W17 implemented locally on 2026-11-22.** W18 stays deferred. This is a separate implementation plan for using the app in a browser. It complements the [Reliability and Decision Quality Plan](PARLAY-SLATE-RELIABILITY-AND-DECISION-QUALITY-PLAN.md), which remains the source for the underlying decision-quality findings.

## 1. Recommended outcome

Build a **React + TypeScript frontend using Vite**, backed by a **local Node.js/Fastify API** and an isolated slate worker. Keep the existing CLI working and reuse its sport definitions, book adapters, evidence clients, decision providers, caches, and saved output. React supplies the browser interface; TypeScript fits the existing repository and shares API types. The browser should never call a sportsbook, Jev, or Tail-Jev directly.

The first working browser version should open the last slate, navigate every sport/league, inspect Games/Props/tickets, search/filter, and browse history without making a model call. The next milestone adds an explicit New run form, live progress, cancellation, and model comparison. Both development and the built app should have one documented launch command.

**Deployment assumption:** a personal app running on the user's machine, opened in a local browser. Later, support private access from another device through an authenticated connection to that same backend. Public hosting and multiple users are separate phases. The current code depends on local files, a private Tail-Jev connection, and direct Illinois book access; a frontend deployment alone does not move those capabilities into a browser.

This is an architectural recommendation based on the existing workload. React documents a Vite-based setup for a custom app; its broader guidance also recommends considering frameworks. This project already has a Node decision engine and does not currently need server-rendered public pages, so a Vite SPA plus a persistent backend is a practical fit. [React setup guidance](https://react.dev/learn/build-a-react-app-from-scratch), [React framework guidance](https://react.dev/learn/creating-a-react-app).

### Success criteria

- Open a local URL and use the app without interacting with a terminal UI after startup.
- View saved output, change tabs, filter/search, inspect details, and navigate history **without book/model requests**.
- Start a run intentionally; see its scope, provider, source, progress, errors, quote age, and measured usage when available.
- Refresh the browser or open another tab and reattach to the same run without repeating paid work.
- A provider or league failure leaves usable completed results and an accurate partial/failure state.
- Use the main workflows on a desktop and a phone-sized viewport with readable labels and keyboard-accessible controls.
- No API keys, private Tail-Jev address, raw environment, or local filesystem paths appear in the client bundle/API output.
- Existing CLI commands, snapshots, replay source isolation, and protected gates keep working.

### Deliberate scope limits for version 1

No bet placement, accounts/billing, public sharing links, sportsbook login integration, new paid feeds, new prop markets, scheduled runs, or automatic gate changes. Do not require a database server. Do not build a browser terminal emulator or parse ANSI output as the application API. The browser migration is an interface and orchestration change, not permission to alter betting logic.

## 2. Current code constraints that shape the design

Read [AGENTS.md](../../AGENTS.md) before implementation. Preserve its rules and update the changelog after implementation changes.

| Existing area | Current behavior | Required browser adaptation |
| --- | --- | --- |
| `scripts/parlays.ts` | Walks sports, mutates process state, installs signals, saves output, then calls `showSlate`; holds lock through the terminal screen | Extract headless execution and let adapters own presentation/lifecycle. |
| `slate/board.ts`, `props/board.ts` | Reusable board logic, but console progress and decision globals | Add typed progress/cancellation/context; keep all betting decisions on the server. |
| `decisions/judge.ts` | Global selected model; reads server env; uses live Jev or Tail-Jev | Never import into React; execute one isolated worker per run. |
| `odds/cache.ts` | Global replay/fresh state, source from env/argv, disk caches | Resolve immutable run options in the worker; server request handlers must not mutate shared env. |
| `espn/*`, FotMob/F1 evidence | In-process promises plus disk cache | Fresh worker per run prevents cross-run promise reuse; fix evidence correctness through the reliability work. |
| `odds/betmgm.ts` | Uses `execFile('curl', ...)` for some reads | Backend needs Node, installed curl, and compatible network access. This cannot move into browser code. |
| `ui/screen.ts` | Saved types and terminal rendering are mixed; values mainly stored as string cells | Move browser-safe contracts to a shared module; add structured data without breaking old saves. |
| `scripts/view.ts` | Accepts a local file path or snapshot name | HTTP API must expose opaque catalog IDs, never arbitrary path access. |
| `ui/compare.ts` | Compare joins rendered text and can misalign events | Share a structured comparison service; preserve an explicitly limited legacy fallback. |
| `scripts/lock.ts` | One slate at a time; malformed lock recovery needs work | One cross-interface writer, with safe admission, ownership, and cancellation. |
| Root `tsconfig.json` | NodeNext, Node-only libraries, no JSX, includes every `.ts` | Add separate browser/server compiler configurations and explicit include boundaries. |
| `runs/`, `snapshots/` | Files at repository-relative locations, atomic saves/archive | Centralize configured data paths so compiled code does not start writing under the build directory. |

The earlier live review exercised 44 favorite groups and 480 prop rows. That is a useful realistic UI fixture scale, not a guaranteed daily count. Do not infer a need for a distributed backend or virtualized everything from those numbers.

## 3. Architecture

```mermaid
flowchart LR
  Browser[React browser app] -->|same-origin JSON API| API[Node API and job manager]
  API -->|read saved data| Store[Local run and snapshot store]
  API -->|start or cancel via IPC| Worker[Isolated Node slate worker]
  Worker --> Engine[Shared slate engine]
  Engine --> Sources[Book and evidence adapters]
  Engine --> Models[Jev or Tail-Jev]
  Worker -->|atomic checkpoints| Store
  Worker -->|typed progress via IPC| API
  API -->|SSE progress| Browser
  CLI[Existing CLI adapter] --> Engine
```

### Boundaries

**Frontend:** routing, forms, responsive views, sorting/filtering, details, progress display. It receives finished decisions and safe status metadata. It does not recompute eligibility, regenerate claims, select books, or expose provider secrets.

**API:** validates requests, catalogs files, returns DTOs, admits jobs, persists job state/events, serves the built frontend, and controls the worker. Reads remain responsive during a run.

**Worker:** one child process per admitted run. It receives validated options, holds the shared writer lock, invokes the headless engine, checkpoints results, emits progress, and exits. Private configuration is inherited only by server-side processes. Fork/IPC is supported by Node's child-process API. [Node child process documentation](https://nodejs.org/api/child_process.html).

**Shared core:** existing sport/market/decision behavior plus explicit context, progress, cancellation, storage paths, and browser-safe saved contracts. No React dependency and no terminal requirement.

**Store:** existing JSON saves and caches, extended with immutable run manifests and job metadata. Keep one host and one active writer initially. Use atomic files and bounded indexes. SQLite can follow later if history queries warrant it; it is not a prerequisite for a browser UI.

### Stack decisions

| Concern | Proposed choice | Reason / constraint |
| --- | --- | --- |
| UI | React, TypeScript, Vite | Fits the requested React interface and existing TS code. |
| Routing | React Router in declarative mode | Deep links and browser Back/Forward; keep server execution in the separate API. |
| Server state | TanStack Query | Cache read responses and invalidate on run updates; paid mutations have explicit behavior. |
| HTTP server | Fastify | Request/response schemas, typed routes, testable API, static serving. |
| Contracts | Shared JSON Schema through TypeBox and the compatible Fastify type provider | Runtime validation and inferred TS types from one definition; select compatible direct dependencies when implementing. |
| Styling | CSS modules plus a small CSS variable token file | A polished dark interface without a separate design-system project. |
| Progress | Server-sent events, with read-only polling fallback | Server-to-browser progress fits a one-way stream. |
| Worker | Node child process with typed IPC | Isolates current module globals and env per run; keeps API alive during errors. |
| Persistence | Gitignored JSON files plus manifest/catalog indexes | Reuse existing data and atomic writes. |
| Tests | Existing node:test; browser component tests; Playwright E2E | Preserve engine tests and add actual browser verification. |

Fastify documents validation/serialization and TypeBox-based type providers. Verify package compatibility rather than copying unrelated latest major versions into this older TS repo. [Validation and serialization](https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/), [type providers](https://fastify.dev/docs/latest/Reference/Type-Providers/). Routing and server-state integration should follow the selected installed versions. [React Router](https://reactrouter.com/start/declarative/installation), [TanStack mutations](https://tanstack.com/query/latest/docs/framework/react/guides/mutations).

### Why a persistent local backend first

The engine has long-running model work, curl subprocesses, local caches, and a tailnet provider. A single persistent Node process supervising isolated jobs is the smallest deployment that fits those requirements. A static host only serves the browser assets. A serverless migration would need deliberate storage, job durability, network, binary, and provider-access changes; this plan does not assume those are solved by selecting a React framework.

## 4. Browser experience and screen specification

### 4.1 Application shell

Use a near-black background, readable neutral surfaces, strong text contrast, restrained accent color, and text labels alongside status colors. Preserve the current sport ordering and parent/league hierarchy. The web interface can use cards, drawers, and full-width tables; it need not reproduce terminal boxes.

Desktop layout:

- Left rail: Slate, Runs, Compare, Saved odds, Settings/status.
- Main header: selected run label, explicit status, model, source summary, saved/quote time, New run button.
- Sport tabs, league tabs, then Games and Props. Add a Tickets section/link without changing what qualifies as a ticket.
- Compact counts: favorites shown, Ready/Lean/Pass/No call, tickets, and source/evidence warnings. These are derived from structured server fields; unknown legacy counts remain unknown.
- Filter bar: team/player search, decision/action filters, market, book, date, and warning status. Show result counts and a clear reset.

A selected tab must remain visible. On small screens use a sport/league picker and sticky active breadcrumb instead of clipping off the active tab.

### 4.2 Default landing page

Open the last viewable run. Loading the page performs only local reads. If there is no save, show setup status plus New run and explain which model credentials are missing by variable name only. If a run is active, show an Attach to run banner; do not start another automatically.

Distinguish:

- no run has been saved;
- a valid slate has no qualifying favorites or no tickets;
- a league/market is unavailable;
- data is still loading;
- the API is disconnected;
- a saved file is corrupt;
- a run is partial, cancelled, interrupted, or failed.

A zero-ticket result is a normal outcome with an explanation of the gate, not a red failure screen.

### 4.3 Games

Group by actual event. Display full matchup, Eastern kickoff, chosen book, American price, market implied percentage, verdict/action, and a compact reason. Spread and total remain decisions under the game, not selectable parlay legs.

Keep critical text readable at 375 CSS pixels: matchup, kickoff, action, side/line, and price. On desktop use a semantic table or grouped rows; on mobile use event cards with expandable markets. Long comments belong in details rather than forcing one row to fill the viewport.

Click a decision to open a detail drawer containing:

- matchup/market and posted quote with book and observation time;
- Take/Lean/Pass/No call and the precise eligibility reason;
- rerank relevance, gate/cap reason, verification verdict, and correctly labeled confidence;
- factual evidence, observation/cutoff timestamps, availability warnings, and provider/model version where recorded;
- cached versus fresh status and a text explanation of each gate;
- other book quotes if structured data contains them, without altering the preferred quote used by the engine.

Do not label verification confidence as win probability. Clearly distinguish stored legacy text from newly structured decisions.

### 4.4 Props

Use team/player groups and filters by stat, player, action, and book. Display point/side, price, confidence meaning, injury/evidence availability, and game time. Missing rows should explain whether the issue is no posted market, unavailable roster, unmatched player, or book failure when that information exists.

Keep current markets and extra-player rules. F1 and Champions League retain their intentional Props notes and make no prop request. Do not add more markets as part of this migration.

### 4.5 Tickets

Render each generated ticket as a card with its legs, full names, per-leg price/book/time, market product, and quoted decimal-price product. Explain mixed-book and shared-race assumptions from the reliability plan. Copy ticket text is allowed; no Submit bet flow.

Read-only filters must not re-run ticket construction with different eligibility. If the user hides a leg in the view, the saved generated ticket remains the same; say so where needed.

### 4.6 New run form

Fields:

| Field | Behavior |
| --- | --- |
| Mode | Current slate, one Eastern calendar day, or odds-only replay. Viewing a snapshot is a separate free action. |
| Date / saved odds day | Calendar-valid date; replay options include source and saved coverage. Explain save day versus kickoff day. |
| Model | Jev or Tail-Jev; display configuration availability, never key values. |
| Source | All books or the existing named sources. Legacy Odds API is replay-only; F1's effective source remains FanDuel. |
| Scope | All sports by default; optional sport/league selection once scoped execution exists. |
| Include Props | On by default to preserve existing full-run behavior; support Games-only when the engine can genuinely skip Props work. |
| Price refresh | Reuse cache by default; explicit Read books again maps to the existing fresh behavior. |
| Decision behavior | Explain that a new run evaluates with the selected model; expose decision-cache/force options only if implemented. |

Submit text should make cost concrete: **Start analysis**, with a nearby note that it can use Jev tokens. Show the request scope and any available usage estimate. Do not add an extra confirmation click for every ordinary run; the explicit form submission is the intentional action. Automatically opening a page, changing a date, or selecting a tab never starts work.

Re-run pre-fills the form and waits for submission. Opening an odds-only replay explains that prices are saved while evidence may be current; do not advertise it as a backtest. Historical frozen-evidence mode stays unavailable until actually supported.

### 4.7 Active run

Show stage, current sport/league, completed versus scheduled claim counts, elapsed time, successful partial boards, safe source warnings, and known token usage. Unknown total work gets an indeterminate indicator, not a fabricated percentage or ETA.

Actions: View completed results, Cancel run, return to browsing. Changing tabs or closing the page does not cancel the job. A clear disconnected banner means progress connection lost, not worker stopped. Reattach after refresh using the server's run ID.

Cancellation may not undo an already accepted model request or its charge. Preserve completed results and show cancellation only after the worker has stopped/acknowledged it. Never turn a partial snapshot into a complete one.

### 4.8 Runs, saved odds, and compare

Runs list: date, model, mode, scope, status, duration, quote age, warnings, and usage when known. Distinguish immutable run IDs from the current same-day snapshot alias. Expose archived snapshots in the browser without spending tokens.

Saved odds: list save day/source/league coverage from the existing catalog. Open replay form with those values. Do not fetch books just to populate this screen.

Compare: choose two saved runs, prefer the same day/scope/odds/evidence, and explain when inputs differ. Show per-row prices/lines and missing/incomparable states. Use canonical event IDs and the corrected comparison logic in R14; do not port the current text-join defect. Comparing saved runs is free.

### 4.9 Settings/status

Show server version, configured model names, storage health, active job, known source coverage, and display preferences. Keep credentials in the existing server `.env`; version 1 needs no browser key-entry form. Changes to display timezone/filters can stay in browser storage. Do not overwrite `runs/tui-settings.json` from web preferences.

A status read must not perform paid model tests. An optional explicit connectivity check should disclose its effects and use bounded safe probes. Hide unsupported settings instead of presenting controls that do nothing.

### 4.10 URLs and state

Proposed frontend routes:

- `/` — latest viewable slate or first-run state.
- `/runs/new` — run form; opening it is read-only.
- `/runs` — history.
- `/runs/:runId` — saved/active run, with `sport`, `league`, `view`, `q`, and filters in query parameters.
- `/compare?left=:id&right=:id` — saved comparison.
- `/saved-odds` — local odds catalog.
- `/settings` — preferences and safe status.

Use stable catalog IDs, not filenames, in URLs. Browser Back/Forward restores selection and filters. Shareable local links refer to a run on the same backend, not a public share service. Keep only temporary UI state, such as an open drawer, in component state. React Router supplies navigation; TanStack Query owns fetched server state; form state is local. Redux is unnecessary for version 1.

## 5. Shared data contract and legacy compatibility

Implement the structured records proposed by reliability R13 once. Place browser-safe types/schemas in `shared/`; move the persistence contract out of terminal rendering. Shared modules must not import `node:*`, dotenv loading, provider SDKs, or terminal modules.

Minimum DTOs:

| DTO | Required content |
| --- | --- |
| `CapabilitiesDto` | Supported sports/leagues/models/sources, configuration booleans, supported actions, app/schema version, server time for submission expiry. |
| `RunSummaryDto` | Opaque run ID, status, mode/model/scope, started/completed times, warning/count/usage summary and data version. |
| `RunRequestDto` | Validated discriminated mode, model/source, scope, includeProps, fresh flag; never keys, URLs, paths, or shell args. |
| `SlateDto` | Sport/league metadata, board states, structured game/prop decisions, tickets, availability/provenance. |
| `DecisionDto` | Canonical event/selection IDs, quote/book/time, verdict/action/eligibility reason, relevance, properly named confidence/probabilities and evidence availability. |
| `LegacyBoardDto` | Validated six/seven-cell rows with explicit column labels and `legacy: true`; no fabricated structured values. |
| `RunProgressDto` | Run ID, monotonically increasing sequence, stage, league, completed/total work if known, warnings and revision pointers. |
| `ApiErrorDto` | Stable error code, safe message, request ID, retryability; optional busy run ID, no stack/env/path. |

Keep UTC ISO timestamps in the API and explicitly label kickoff/date selection as America/New_York. Default slate times to ET; offer local display time as a clearly labeled preference. A timezone preference never changes the engine's day/window semantics.

### Legacy adapter

Read old top-level NFL saves and nested sport saves, preserving six-cell and seven-cell forms. Adapt data for display only. Do not parse `Take Chiefs -150` into an invented event ID or model probability, and do not manufacture source health from `oddsSource: books`. Unknown provenance is `not recorded`.

Legacy boards can be read and compared conservatively, with ambiguous matches marked unavailable. Full numeric sorting/filtering and canonical comparisons require structured records. Show stored Decision and Slip as legacy text rather than styling a known misleading Ready label as newly verified eligibility. Corrupt JSON/schema has its own error state.

### Persistence additions

Suggested gitignored paths:

```text
runs/web/jobs/<runId>.json
runs/web/events/<runId>.jsonl
runs/web/idempotency/<requestKeyHash>.json
runs/history/<runId>/manifest.json
runs/history/<runId>/slate.json
```

Keep existing `runs/last-run.json`, `snapshots/<day>-<model>.json`, and archive behavior compatible. New immutable run records are the browser's history source; current snapshot aliases remain for CLI compatibility. Imports of old files get stable catalog IDs based on retained file identity/content and recorded import metadata, not just an array index. Do not rewrite old files merely to view them.

Centralize `DataPaths`, resolved from an explicit server data root (default repository root). Inject these paths through storage/cache configuration as needed. Development and compiled builds must read the same intended directories; do not rely on `import.meta.url` moving from source into `build/` without changing its relative meaning. Constrain catalog IDs to known files and resolve real paths to prevent traversal or symlink escapes.

Use bounded event journals and metadata indexes; close files and prune only according to an explicit retention policy. Keep referenced evidence with retained runs. A database migration or deletion UI is not needed to ship the first browser version.

## 6. API contract

All routes below are **proposed**, not currently implemented. Prefix with `/api/v1`. GET requests are read-only local operations; refreshing any query cannot call providers.

| Method / path | Purpose | Expected behavior |
| --- | --- | --- |
| `GET /bootstrap` | Safe capabilities, latest run, active job, session-bound CSRF metadata | Configuration presence only; no external health/model test. |
| `GET /runs?cursor=&limit=&model=&status=` | Paginated history | Bounded validated limit and opaque cursor; local catalog reads. |
| `GET /runs/:runId` | Status, options, counters, checkpoints | Works while active and after restart. |
| `GET /runs/:runId/slate?sport=&league=&view=` | Saved/partial slate | Return actual available data and revision, not placeholder success. |
| `POST /runs` | Start one analysis job | Validated JSON + idempotency key; `202` with run ID/status/event URLs after admission. |
| `POST /runs/:runId/cancel` | Request cancellation | Idempotent; `202` while stopping or current terminal state if already finished. |
| `GET /runs/:runId/events` | SSE progress stream | Replay from cursor/Last-Event-ID, then live updates; never starts/resumes work. |
| `GET /saved-odds` | Saved day/source coverage | Uses local catalog; include intentional F1 source exception. |
| `GET /compare?left=&right=` | Structured saved comparison | Local-only; input mismatch and legacy ambiguity explicit. |
| `GET /runs/:runId/export?format=json` | Download safe saved output | Version 1 JSON; text/CSV can follow structured export work. |
| `GET /health` | Process/storage readiness | No credentials, endpoint addresses, local paths, or provider calls. |

No arbitrary file upload, delete-all-snapshots, filesystem browser, environment editor, URL proxy, or provider-key endpoint in version 1. These are not needed for normal browser use.

### Start request

Illustrative request contract; final schemas should use a discriminated union so incompatible fields cannot coexist:

```json
{
  "mode": "day",
  "day": "2026-11-22",
  "model": "jev",
  "source": "books",
  "scope": { "type": "all" },
  "includeProps": true,
  "fresh": false
}
```

Other modes: `current` has no `day`/`oddsDay`; `odds-replay` requires `oddsDay` and disallows fresh prices and a slate day. Only enable a selected-league scope after the engine supports it. `autojev` may be normalized to Tail-Jev at the server boundary for compatibility, but expose one Tail-Jev choice in the UI.

Validate dates, enums, known sports/leagues, option combinations, body size, and field count. Reject unknown fields; do not pass user JSON through to process env/argv. Return actionable codes such as `INVALID_OPTIONS`, `MODEL_NOT_CONFIGURED`, `RUN_BUSY`, `RUN_NOT_FOUND`, `SAVED_DATA_INVALID`, and `STORAGE_UNAVAILABLE`. Validation failures make zero external calls.

### Admission and idempotency

- Generate a request idempotency key for a deliberate form submission, retain it until resolved, and reuse it after an uncertain network response. Do not generate a new key on every retry/render.
- Persist key + normalized request hash + run ID before committing paid work. Same key/same body returns the original job; same key/different body returns `409`. Use a timestamped random key with a defined maximum submission age and bounded clock-skew allowance (bootstrap includes server time). Retain admitted mappings for at least that acceptance window, and never expire an active mapping. Once a key is too old, return an explicit expired-request error rather than silently treating an ambiguous retry as new work. The UI requires an intentional new submission to get a fresh key.
- Admit **one job globally across web and CLI**, not one per tab. No background queue initially. A different request while busy gets `409 RUN_BUSY` and the active ID where known.
- Use a supervisor admission guard while the child starts. Worker acquires the existing shared slate lock and reports ready **before any external call**. Persist admitted job state and send a go message, then return `202`. If the CLI owns the lock, return busy and exit the child without fetching. The worker must time out/release if its parent disappears while awaiting go.
- Admission/response failure after go must still be discoverable using the original idempotency key. Browsers losing the POST response must not create a second run.
- Lock ownership uses a run token/PID and conditional release; cancellation never removes someone else's lock. Coordinate this work with reliability R21.

## 7. Worker lifecycle, progress, and failure behavior

### Extract a headless engine

Proposed signature:

```ts
type ExecuteSlate = (
  options: ValidatedRunOptions,
  context: RunContext,
) => Promise<RunOutcome>;
```

`RunContext` includes storage paths, run ID, provider context, abort signal, progress sink, and checkpoint writer. `RunOutcome` includes status, available saved result, per-league outcomes, sanitized problems, and usage. The engine must not call `showSlate`, enter raw mode, set `process.exitCode`, register process-global signal handlers, or exit the host process.

The CLI adapter loads env/options, acquires/releases its lease, wires signals, executes, then opens the terminal screen using the result. Preserve the CLI's current lock-through-screen behavior unless intentionally changed. The web worker holds its lease for execution only and exits after final persistence; browsing a result holds no run lock.

Use the child process as an isolation boundary for current globals. Later refactors can pass more state explicitly, but do not import global-mutating `runSlate` directly into concurrent Fastify handlers. Avoid shell commands such as concatenated `npm start -- ${userInput}`. Spawn a fixed worker entry with validated IPC data and an explicit environment.

### Job state machine

```text
starting -> running -> succeeded
                   -> partial
                   -> failed
                   -> cancelling -> cancelled
starting/running/cancelling -> interrupted (unexpected worker/server loss)
```

If completion wins a cancellation race, report the actual completed outcome. Terminal transitions are written once and cannot be overwritten by a late progress message. `partial` means execution finished with usable output and some failed/unavailable work; `failed` means no useful board or an unrecoverable error. `interrupted` is not silently retried. Expected empty leagues/no tickets do not themselves mean partial failure.

Persist status before advertising it. Checkpoint individual completed leagues without re-dating older data. Keep the last complete snapshot intact until the existing completion policy writes a replacement; partial results have their own immutable run identity and explicit status.

### Progress transport

Use typed worker events such as `run.started`, `league.started`, `odds.loaded`, `evidence.loaded`, `verify.progress`, `league.checkpoint`, `warning`, `usage.updated`, and `run.finished`. Carry IDs, stage counters, safe codes, timestamps, and checkpoint revisions. Do not stream raw provider request/response bodies or unsanitized stdout.

The API appends bounded event records and streams SSE with event IDs/sequence numbers. Accept a validated `after` query cursor for the initial/recreated stream and Last-Event-ID for native reconnects; define precedence and reject malformed cursors. Send heartbeat comments, close on terminal state, detach listeners on disconnect, and cap per-client buffers. A slow browser must not block the worker. Reconnection replays missed events; if a cursor was pruned, send a reset event and have the client fetch canonical state. Polling fallback reads the same status/slate endpoints and cannot resume or resubmit analysis. [SSE event format and reconnection](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events).

Use one active-run stream per page, not one per visible row. Coalesce frequent counter updates before invalidating queries. Render available results by run/revision, and ignore late events from a previously selected run. Keep prior slate content clearly labeled while a new run starts.

### Recovery and cancellation

On API shutdown, stop admitting new runs, request worker cancellation, checkpoint, and await a bounded grace period before terminating. A worker handles IPC disconnect and does not continue orphaned indefinitely. Abort signals must reach book/evidence/model requests and stop new jobs; terminate owned curl subprocesses as needed. Cancellation requests should be checked at stage/chunk boundaries, with a fallback kill of only the owned child after the grace period.

On startup reconcile persisted nonterminal jobs with verified live ownership. Mark abandoned work interrupted, preserve checkpoints, and recover only the dead owner's lease. Never trust an old PID alone if it may have been reused. Do not automatically restart a paid stage after a crash; a deliberate rerun is a new request. Reconnect/refresh is not a rerun.

## 8. Browser/server security and spend boundaries

These controls follow directly from exposing local paid-run actions over HTTP; they are implementation requirements, not a new approval workflow.

- Bind to `127.0.0.1` by default. Validate Host against the configured local origin; do not accept arbitrary forwarded hosts. Non-loopback binding requires explicit private-access configuration, not an accidental `0.0.0.0` default.
- Serve production UI and API from the same origin. In development proxy `/api` through Vite to the local API. Allow only the known dev origin if cross-origin development is necessary; no wildcard CORS with credentials.
- Require expected Origin, JSON content type, and a session-bound CSRF token on mutations. Use an HttpOnly SameSite cookie for the local session; apply Secure when using HTTPS. Bootstrap is same-origin readable only. Include local Host/DNS-rebinding and cross-site mutation tests. Loopback binding alone is not the mutation policy.
- All provider keys and the private endpoint stay in server env. Do not rename them to `VITE_*`, use broad env injection, or expose a raw configuration object. Vite embeds exposed environment variables into browser assets. [Vite environment guidance](https://vite.dev/guide/env-and-mode).
- Build the frontend from `web/` with its own public env boundary; do not point Vite's public directory or static server at the repo root. Serve only the generated browser asset directory. Deny `.env`, caches, snapshots, server output, and source paths as static resources.
- API serializers allowlist response fields; redact errors before logs, events, storage, and HTTP responses. Browser evidence is plain text, never arbitrary HTML. Do not use `dangerouslySetInnerHTML` for book/provider content.
- Treat HTTP input as enum/ID data, never a filename, command fragment, URL, PID, or env variable. File resolution stays in the repository layer, with path containment and symlink checks.
- Start/cancel have bounded rate limits and one-active-run enforcement. The browser disables double-submit, but the server idempotency/lock is authoritative.
- Paid mutations occur only in event handlers after explicit form submission. Never start runs in a mount effect, route loader, GET handler, visibility callback, or automatic retry. React Strict Mode intentionally exercises effects again in development; this must not duplicate a chargeable action. [React Strict Mode](https://react.dev/reference/react/StrictMode).
- Configure mutations with automatic retry off; safe GET retries are bounded. Refetch-on-focus may refresh saved status, but never calls model execution. Native EventSource uses same-origin session cookies; do not put provider tokens or private addresses in event URLs.

For private remote access later, use authenticated HTTPS at the entry point, validate identity on all reads/mutations/streams, preserve CSRF protection, and keep the backend/provider network private. A tailnet-only link is a deployment option, not permission to expose an unauthenticated public server.

## 9. Repository and build layout

Keep one npm project/lockfile initially. Avoid moving the existing sport/adapters merely to create a monorepo.

```text
core/
  run.ts                   headless orchestration
  context.ts               run options, progress, cancellation
  paths.ts                 explicit data/storage roots
shared/
  contracts.ts             browser-safe DTO schemas/types
  saved-slate.ts           versioned persistence contracts
server/
  index.ts                 bootstrap and static serving
  app.ts                   construct API for tests
  routes/                  runs, catalog, compare, events, status
  jobs/                    admission, idempotency, worker supervisor
  repository/              safe file catalog/load/checkpoint operations
  worker.ts                fixed child-process entry
  tsconfig.json
  tsconfig.build.json
web/
  index.html
  vite.config.ts
  tsconfig.json
  src/
    app/                   providers, routes, shell
    features/slate/        games, props, tickets, details, filters
    features/runs/         new run, progress, history
    features/compare/
    features/status/
    components/            reusable accessible controls
    lib/                   API client, SSE hook, formatting
    styles/                tokens and base styles
    test/                  component tests and fixtures
scripts/
  web-dev.ts               supervised dev processes
  ...existing CLI entries
build/                     ignored generated Node and browser output
```

New paths are proposed. Existing helpers should move only when it removes a real dependency boundary; update imports and compatibility wrappers in the same change. Keep source imports compatible with the existing `.js`/NodeNext convention on the server. The browser has DOM/JSX/bundler resolution in its separate config. Root Node typechecking must stop implicitly absorbing browser `.ts` files, while the main `typecheck` command checks core, server, and web projects.

Suggested scripts to implement, without changing `npm start`:

| Command | Intended behavior |
| --- | --- |
| `npm run dev:web` | Start API + Vite, print/open one local browser URL, supervise cleanup. No automatic slate run. |
| `npm run build:web` | Typecheck and build frontend plus runnable Node backend/worker. |
| `npm run web` | Load server env with existing precedence and serve the built UI/API on one loopback port. |
| `npm run test:api` | Offline request/worker lifecycle tests. |
| `npm run test:web` | Browser component tests with deterministic DTO fixtures. |
| `npm run test:e2e` | Playwright against real local API plus fake external providers. |
| `npm run typecheck` | Existing engine checks plus new browser/server projects. |

Use Node 24 matching current `.nvmrc` for implementation/CI, and verify chosen dependency engines against the documented minimum before selecting versions. Preserve the current floor unless deliberately updating it and the docs. Explicitly add new packages as direct dependencies; do not rely on `jev-recipes`' transitive packages.

Compiled server/worker code and its core imports must keep a valid emitted directory structure and use the configured data root. Production serves generated browser assets with SPA fallback for UI routes only. `/api/*` errors and missing assets must not return `index.html`. Use fingerprinted static asset caching; API/run state should not be cached as immutable content. Test direct navigation and reload on every route.

## 10. Coordination with the reliability plan

Do not require completing all 26 reliability items before starting the UI. Divide delivery deliberately:

| Browser milestone | Dependencies / policy |
| --- | --- |
| Read-only saved-slate browser | W01/W02/W05/W08/W09/W14; validated legacy adapter and safe storage boundary. Shows existing saved decisions as stored, with provenance limitations. No paid API routes needed. |
| Structured new-run browser | Headless execution, isolated jobs, typed progress, admission/idempotency, shared saved contract; resolve R01/R02/R05/R09/R10/R11/R16 before presenting fresh analysis as the improved product. |
| Reliable long-running operation | Apply R12/R15/R21 behaviors and run-scoped cache handling from R04; worker isolation supplies the process boundary but does not fix incorrect evidence itself. |
| Historical replay | Label odds-only/current-evidence truthfully from R03. A true frozen-evidence backtest is deferred until its data exists. |
| Accurate comparison | R07/R13/R14 stable records and input provenance. Limited legacy comparisons remain explicitly marked. |
| Optional scope/usage/cache improvements | Share R18/R19/R20 implementation; do not create a second set of web-only decision rules. |

Preserve protected rules: all gates/top-K, markets, book ordering, one-game ticket uniqueness, F1 rules, and Games-before-Props verification. Changing forecasting criteria, default cache lifetime, confidence semantics, contradicted-spread flips, or ticket eligibility remains a separate product decision. This plan does not grant approval to deploy publicly, schedule jobs, or migrate credentials.

## 11. Implementation tracker

Each item needs code changes, tests, and a short work-log entry. Statuses: `Open`, `In progress`, `Done`, `Partial`, `Blocked`, `Deferred`. Set status before work and record actual verification, not an assumed pass.

| ID | Phase | Work | Dependencies | Status | Change / verification |
| --- | --- | --- | --- | --- | --- |
| W01 | Foundation | Frontend/server build and typecheck boundaries | None | Done | |
| W02 | Foundation | Shared DTO/saved schema and legacy adapter | W01; R13 design | Done | |
| W03 | Engine | Extract headless execution and CLI adapter | W02 | Done | |
| W04 | Engine | Isolated worker, shared lease, job persistence | W03; R21 | Done | |
| W05 | API | Read-only catalog/slate/status/export API | W02 | Done | |
| W06 | API | Validated run/cancel API and idempotency | W04/W05 | Done | |
| W07 | API | Progress event journal, SSE, reconnect | W04/W05 | Done | |
| W08 | UI | React shell, routes, API state, design tokens | W01/W05 | Done | |
| W09 | UI | Games/Props/tickets/detail/filter views | W02/W08 | Done | |
| W10 | UI | Run form and explicit paid-action behavior | W06/W08 | Done | |
| W11 | UI | Active-run progress/cancel/reattach | W07/W10 | Done | |
| W12 | UI | History, saved odds, comparison | W05/W09; R14 | Done | |
| W13 | UI | Safe settings, source age, usage/status | W05/W09; R15/R18 | Done | |
| W14 | Boundary | Loopback/origin/CSRF/secrets/path controls | W01/W02, before serving API | Done | |
| W15 | Quality | Engine/API/browser regression matrix | Starts W01, completes after W13/W14 | Done | |
| W16 | Delivery | Built app, startup/shutdown, clean data paths | W03/W08/W14 | Done | |
| W17 | Delivery | End-to-end walkthrough, docs, release gates | W15/W16 | Done | |
| W18 | Later | Authenticated private remote or hosted access | W17, explicit deployment scope | Done 2026-12-16 | Shipped Cognito setup already is the private access W18 describes: fail-closed public bind (`server/exposure.ts`, `server/app.ts`), JWKS id-token verify + email allowlist + 8h `__Host-` session (`server/auth.ts`, `server/id-token.ts`), logout POST+CSRF, mutation Origin/JSON/CSRF gate, SSE replay/reconnect (`server/routes/runs.ts`); unauthenticated reads, mutations, and streams denied (401) and wrong/missing CSRF denied (403) — `test/api/public-host.test.ts`, `exposure.test.ts`, `id-token.test.ts` (targeted 11/11 pass; public-host file 4/4 after the W18 assertions were added). Restart reconciles persisted jobs (`server/jobs.ts`, `test/api/interrupted-job.test.ts`); backup/restore documented (`docs/web-app.md`, `review/backup.ts`). Live read-only checks 2026-12-16 (SECURITY-PLAN progress): SG exposes 80 (Caddy redirect/challenge) + 443 only, 8787 loopback-only; `parlay-deploy` not privileged, no Docker socket, env never printed; Cognito confidential client, admin-only user creation. Not re-checked (Ben-only, per FINISH §7): sign-in on a second device, live proxy streaming/restore, cloud-region book/Tail-Jev reachability, and actual operating costs (no figures in repo). Public/multi-user hosting stays out of scope. |

### W01 — Scaffold without breaking the Node CLI

**Files:** root package/lockfile, root compiler config, proposed `web/` and `server/` configs, `scripts/web-dev.ts`, `.gitignore`.

Build the minimum React page and API health route, with separate compiler libraries and env boundaries. Add scripts from section 9. Use a real supervisor that exits both dev processes on Ctrl-C and fails visibly if either process cannot start. No fake betting data should be presented as a real slate.

**Done when:** clean install, existing tests/typecheck, browser/server typechecks, dev startup and build succeed; CLI commands still launch as before; no paid/provider calls occur at startup.

### W02 — Define the API and saved-data contract

**Files:** `shared/*`, `ui/screen.ts` type imports, server repository schemas, structured board output shared with R13.

Implement schemas/DTOs in section 5, legacy normalization, explicit null/unknown fields, and data versioning. Define canonical IDs and timestamp/enum semantics. Create test fixtures for new, legacy top-level NFL, nested sports, empty, partial, corrupt, and missing-provenance data.

**Done when:** old fixtures load without edits; new records round-trip; all browser DTOs validate; shared imports contain no server/runtime side effects; old files remain untouched.

### W03 — Separate execution from terminal presentation

**Files:** `core/run.ts`, `core/context.ts`, `core/paths.ts`, `scripts/parlays.ts`, `slate/board.ts`, `props/board.ts`, provider/cache interfaces as needed.

Move orchestration into a headless engine, replace console progress with a sink plus CLI logger adapter, and propagate cancellation. Keep betting behavior and per-sport checkpoints. CLI owns terminal opening, signals, and exit code. Worker owns its process lifecycle. Store paths are injected/resolved centrally.

**Done when:** a fake-provider run produces equivalent core decisions through CLI and headless adapters; the headless path never opens a TTY, exits the parent, or writes under a compiled code folder. Existing PTY tests pass. Check all protected gate values and verification ordering.

### W04 — Implement isolated jobs and safe ownership

**Files:** `server/jobs/*`, `server/worker.ts`, `scripts/lock.ts`, repository job store.

Implement the section 6 admission handshake, persisted request identity, isolated env, and section 7 state machine. Enforce one writer with the CLI. Preserve partial results and reconcile worker/server death on startup. Cancellation targets the owned job only.

**Done when:** concurrent tabs produce one admitted run, CLI/web conflict returns busy with no external work, worker crash does not take down reads, orphan/reused-PID handling is safe, and cancellation releases only the correct lease. No automatic paid replay after restart.

### W05 — Build the free browsing API

**Files:** `server/routes/*`, `server/repository/*`, safe shared serializers.

Implement reads using stored files and bounded metadata indexes. Return opaque IDs; translate corruption/missing data accurately. Preserve archives and expose latest/current aliases without confusing them with immutable run IDs. JSON export excludes private/server fields.

**Done when:** browsing every endpoint under a fetch spy makes zero book/evidence/model calls; traversal/symlink/corrupt-file cases fail safely; a running job can be browsed while writes remain atomic; pagination has stable cursor behavior.

### W06 — Add explicit start/cancel mutations

**Files:** run routes, shared option schemas, jobs service.

Validate discriminated modes and capabilities server-side. Implement persisted idempotency and busy behavior, then cancellation. Reject missing keys or invalid source/date/scope before external calls. Browser request bodies cannot specify URLs, filenames, env, or raw CLI arguments.

**Done when:** repeated same-key submission and a lost-202 retry resolve to the same job; same-key/different-body fails; invalid inputs produce no spend; cancel is safe when repeated or racing completion.

### W07 — Stream progress without tying work to a tab

**Files:** event repository, SSE route, worker IPC/event schemas.

Emit and persist typed progress, checkpoints, warnings, and usage; implement ordered SSE replay, heartbeats, subscriber cleanup, backpressure caps, and reset behavior. Progress is truthful about completed work. Opening the stream does not start work.

**Done when:** reload and reconnect lose no essential canonical state, duplicate/out-of-order messages cannot regress UI state, slow/disconnected clients do not block execution, terminal events close the stream, and an old/pruned cursor recovers through a read.

### W08 — Build the browser shell and navigation

**Files:** `web/src/app/*`, shared controls, tokens, API client and query hooks.

Implement sidebar/navigation, sport/league/view selection, error boundaries, read states, URL state, and responsive layout. Keep model/status/time labels legible and active tabs visible. Read queries have bounded retries; mutations cannot be triggered by effects/loaders.

**Done when:** deep links, reload, Back/Forward, keyboard navigation, focus indicators, and 375/768/1440-pixel layouts work against the actual read API. Missing server/no data states are actionable.

### W09 — Implement slate and decision detail views

**Files:** `web/src/features/slate/*`, components/formatters/tests.

Implement Games/Props/tickets/legacy views from section 4. Add search and filters that operate only on received data. Keep comments in a drawer/expandable area, display confidence meaning, and label unknown provenance. Copy ticket text includes the book/quote assumptions when recorded.

**Done when:** a realistic fixture of at least 44 favorite groups and 480 prop rows remains usable; long names and comments do not squeeze key data; no-ticket/no-line/error states differ; filtering/navigation makes no provider request. Legacy display does not fabricate numerical fields.

### W10 — Implement the run form

**Files:** `web/src/features/runs/new/*`, form validation and mutation hook.

Use bootstrap capabilities, share server validations where practical, prefill reruns/replays, and implement one explicit submission. Preserve the idempotency key across ambiguous failures. Keep options with no backend support unavailable and explain missing keys by name.

**Done when:** form submission starts exactly one job even under double-click/Strict Mode/network retry tests; calendar/mode errors are caught on both sides; a busy run offers Attach instead of duplicate work; simply opening or editing the form spends nothing.

### W11 — Implement progress, partial results, and cancellation

**Files:** `web/src/features/runs/progress/*`, SSE hook, query invalidation.

Attach by run ID, coalesce progress, fetch checkpoint revisions, show disconnection separately from failure, and provide Cancel. Users can navigate away and return. Terminal state is authoritative from the server.

**Done when:** start, reload mid-run, detach, reattach, provider failure, cancel, crash, and completion-race scenarios show accurate results with no duplicate POST. A completed empty slate is success, not failure.

### W12 — Implement history, saved odds, and comparison

**Files:** browser history/compare/saved-odds features; server comparison service shared with reliability R14.

Show current plus archive/imported run identities, model/source/scope/status filters, replay-prefill links, and comparable/incomparable saved rows. Correct identity and evidence matching before showing an agreement percentage.

**Done when:** two same-team events on different dates do not misjoin; missing model results, differing lines/evidence, and legacy ambiguity are explicit; browsing/compare never calls providers; archive records do not disappear when same-day aliases are replaced.

### W13 — Add operational context where it helps decisions

**Files:** settings/status feature, board headers/detail, usage/source DTOs.

Show quote age by active board, actual recorded source health, partial status, model/version, and usage when available. Keep configured source separate from answered/used source. Local timezone preferences affect display only. No browser editing of provider keys or server env.

**Done when:** fresh/old/mixed-age/unknown-provenance fixtures tell the truth; a legacy merged save does not claim all four books answered; cost labels distinguish known from unknown usage and never equate confidence with win odds.

### W14 — Enforce the HTTP trust boundary

**Files:** server bootstrap/hooks, DTO serializers, file repository, worker invocation, frontend build config.

Implement section 8 before API use, including localhost mutation protections. Add secret leakage scans over built assets and captured API/SSE/log outputs using synthetic values. Ensure static serving cannot reach repository data. Include request-size/validation failures and no-shell execution assertions.

**Done when:** hostile Origin/Host, missing CSRF, traversal/symlink, unknown field, fake HTML evidence, and attempted arbitrary URL/command tests fail safely. Browser network calls target only the local API/assets. Real credentials are not used as test fixtures.

### W15 — Verify the whole browser workflow

**Files:** API/lifecycle tests, browser component tests, Playwright config/E2E fixtures, CI updates.

Keep all ordinary tests offline. Use the real API and headless engine with fake external providers for the primary E2E test, rather than stubbing every browser fetch. Add browser-only stubs for focused loading/error/visual tests. Use stable accessible locators and web-first assertions. [Playwright assertions](https://playwright.dev/docs/test-assertions).

**Done when:** section 12's matrix passes, existing engine/PTY coverage remains green, browser console has no unexplained errors, and critical screenshots have been visually inspected. Paid smoke testing is separate and intentional.

### W16 — Package a working built app

**Files:** build configs, static plugin/bootstrap, scripts, data-path resolver, ignore rules.

Make `npm run build:web` and `npm run web` work from a clean checkout with documented local setup. The server must locate assets and the worker reliably, load the existing env precedence, retain data across restart, and shut down children cleanly. Validate curl availability for current MGM integration. Avoid absolute development-machine paths in emitted code.

**Done when:** the built app works with Vite stopped, route reload works, data stays in configured storage, missing assets return correct errors, and stopping/restarting the server preserves history and reconciles active jobs.

### W17 — Document and hand off the browser version

**Files:** README, user manual, proposed `docs/web-app.md`, relevant AGENTS sections, changelog, this tracker.

Document exact supported Node/setup/start/build/test commands, browser URL, free reads versus paid analysis, current/dated/replay semantics, missing-provider handling, cancellation, backups, and the local-only deployment boundary. Capture screenshots from real saved data with secrets redacted. Explain remaining reliability items rather than implying the web UI fixed the model itself.

**Done when:** a fresh session can follow the guide to browse saved output and intentionally run one narrow smoke. Record commands/results, inspect desktop/mobile views, and leave any unavailable provider/seasonal verification explicitly noted.

### W18 — Optional remote access, after local completion

**Files:** only when deployment scope is requested; likely auth/reverse-proxy/runtime config and operational docs.

First offer private authenticated access to the existing persistent host, preserving its file store, curl, and Tail-Jev route. For a cloud host, explicitly verify book access from that region/runtime, private-network connectivity, credential storage, persistent volumes, worker lifetime, streaming proxy behavior, backup/restore, and cost limits. Add authentication before nonlocal exposure.

Public/multi-user service is a further design: tenant ownership on all records/streams, per-user authorization/quotas, a real job queue and transactional store, concurrency isolation, and a hosting choice that supports the workload. Do not assume a static React deployment or a temporary filesystem can replace this backend. No deployment action is authorized by this planning request.

**Done when:** if this phase is requested, authenticated private access works on the intended second device; unauthenticated reads, mutations, and streams are denied; provider access and persisted jobs survive the documented restart/backup flow; proxy streaming/reconnection and CSRF checks pass; and actual operating costs and remaining public/multi-user limitations are documented. Until then this task stays Deferred.

## 12. Test and release matrix

| Area | Required verification |
| --- | --- |
| Core preservation | All existing tests/typecheck; fixed gates/top-K, market restrictions, book ordering, legacy saved schemas and source-aware replay. |
| Read-only browser | Load latest/history/compare/details/filters/saved odds; instrumented zero external book/evidence/model requests. |
| Paid-action safety | Explicit submit only; double-click, Strict Mode, lost POST response, retry, same-key conflict, busy CLI/web. |
| Lifecycle | Worker failure, provider breaker, per-league error, cancellation, parent disconnect, server restart, lock ownership/recovery. |
| Progress | Event replay, pruned cursor, sequence dedupe, disconnect/reconnect, polling fallback, slow client, no listener leaks. |
| Persistence | Atomic checkpoints, partial/complete status, immutable history, alias replacement, corrupt file, stable IDs, restart persistence. |
| Security | Synthetic secret/endpoint scan in bundle/API/events/logs, Host/Origin/CSRF, bounded inputs, static data denial, path/symlink containment, no shell interpolation. |
| Data truth | Unknown injury/quote provenance shown as unknown; timestamps/timezone explicit; no copied confidence-as-win-probability; correct compare identity. |
| UX/accessibility | 375/768/1440 px; keyboard-only flow, semantic controls/tables, labeled inputs, focus trapping/return in drawer, non-color status labels, readable zoom, reduced motion. |
| Performance | Large realistic fixtures; fast local filtering and route changes; API reads stay responsive during worker activity; no huge event-triggered re-render loop. |
| Built app | Vite off, direct-route reload, static/API distinction, no emitted absolute dev paths, correct data root, child cleanup, clean install. |
| Opt-in live smoke | One narrow actual run, recorded source/model status and known usage, browser reattach, persisted result in browser and CLI; use isolated data if another real session is open. |

Required completion commands after implementation, once the scripts exist:

```sh
npm test
npm run typecheck
npm run test:api
npm run test:web
npm run test:e2e
npm run build:web
```

Those new commands are acceptance targets, not commands this plan claims are available or already passed. Build/UI documentation changes here do not require rerunning paid analysis. Do not call `npm start` simply to verify this Markdown plan.

### Release gates

**Gate A — Read-only beta:** browse last and historical saves; safe DTO/file boundary; mobile/desktop and legacy/error states verified; no provider calls from reads.

**Gate B — Live analysis:** shared engine, run contract, correctness prerequisites, worker ownership/idempotency/cancellation, partial-state behavior, HTTP mutation protection, usage/progress disclosure, and an opt-in live end-to-end walkthrough pass.

**Gate C — Private remote:** explicit requested deployment scope, authenticated HTTPS, persistent host/network/provider checks, stream/restart/backups tested. Public hosting remains a separate scope.

Do not block Gate A on advanced grading, closing-line analysis, decision caching, a database migration, or public hosting. Do not ship Gate B by placing the current terminal command behind a single long HTTP request.

## 13. Decisions made by this plan and deferred choices

**Default choices:** React with TypeScript; Vite SPA; Fastify API; isolated Node worker; JSON store initially; one active writer; SSE; local-first; dark responsive interface; existing CLI preserved; read-only milestone before live mutations; no credential entry UI or new markets.

**Not a blocker for implementation:** exact compatible dependency versions, CSS spacing/icon choice, and internal filenames can be resolved by the implementing agent using the current repository and verified docs. Record changes to the proposed structure if they materially affect the handoff.

**Separate decisions:** public or multi-user hosting; any new paid account/service; changes to protected betting rules; historical forecasting/evaluation policy; default price TTL; automatic background runs; snapshot deletion/retention policy. Leave these out of the initial implementation unless separately requested.

## 14. Verification record for this planning deliverable

This plan is based on reading the current repo and the previous live review, plus official React/Vite/Fastify/Node/browser-library documentation linked next to the relevant decisions. No framework was installed, no application code changed, and no new Jev/book request was needed for this planning turn. A browser implementation is not being claimed.

Post-write verification completed: all 18 unique W01–W18 tracker entries match implementation sections with acceptance criteria; local Markdown links resolve; all code/diagram fences balance; whitespace and configured secret-value scans pass. The architecture was rechecked for CLI lock ownership, paid-request idempotency/expiry, reconnect behavior, browser/server type boundaries, and compiled data paths. Routes/scripts are explicitly proposed future work. Only this new plan was added in this turn; the original reliability plan remains unchanged. No build, test suite, browser implementation test, or new live analysis was claimed for this documentation-only deliverable.

Implementation work log:

| UTC time | ID | Status | Files / checks / remaining work |
| --- | --- | --- | --- |
| 2026-11-22T07:18:23Z | W01–W17 | Done | Local React/Vite app, Fastify API, isolated worker, shared contracts, and legacy adapter. `npm test`, `npm run typecheck`, `npm run test:api`, `npm run test:web`, `npm run test:e2e`, and `npm run build:web` passed. Built server smoke-tested on 127.0.0.1 with Vite stopped. W18 remains deferred. No live book or model call was made for this implementation. |
| 2026-12-16 | W18 | Done | Evaluated against the shipped Cognito setup (no second login built, nothing deployed). Code+tests already deny unauthenticated reads/mutations/streams and enforce CSRF; added the missing public-host assertions (unauth events/mutation 401, wrong/missing CSRF 403) in `test/api/public-host.test.ts`, 4/4 pass. Live read-only checks recorded in SECURITY-PLAN. Second-device sign-in, live proxy/restore, cloud-region reachability, and operating costs were not re-checked (Ben-only); public/multi-user remains out of scope. |
