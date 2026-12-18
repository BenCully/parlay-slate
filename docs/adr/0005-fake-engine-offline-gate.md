# 5. Fake engine for UI/e2e; `PARLAY_OFFLINE` gate for agents

Date: 2026-12-15 · Status: accepted (fake engine since 2026-11-22)

## Context and problem statement

Agents must never spend money to look at the UI or verify a change, but
prose rules ("don't run a paid command") are not enforced by anything.
The web worker already had a fake engine for Playwright; the CLI paths
had no equivalent switch.

## Decision drivers

- Deterministic enforcement beats instructions (plan P2/P4).
- Production must be untouched when the switch is off.
- Tests stub fetch at many layers; the gate must not fight those stubs.

## Decision outcome

Chosen option: "`PARLAY_ENGINE=fake` serves seeded runs for UI work
(`npm run demo`), and `core/network.ts` throws `OfflineError` before any
paid call when `PARLAY_OFFLINE=1` (ESPN only under
`PARLAY_OFFLINE_ESPN=1`)", because one env-gated choke point covers CLI,
worker, and tests.

### Consequences

- Good: `PARLAY_OFFLINE=1 npm run slate -- <date>` exits non-zero before
  network; `test/network-gate.test.ts` greps for ungated paid endpoints.
- Bad: under the test preload the gate must recognize a test's own fetch
  stub (preload trap vs replaced fetch), a special case documented in
  `core/network.ts` and `test/setup/offline.mjs`.
- Follow-up: `check`, `check:full`, `demo`, and the test preload set the
  flag; production scripts do not. Cache hits and `odds=` replays still
  read saved prices offline.
