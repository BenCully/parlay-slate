# Web UI rules

Browser app only (Vite + React in this folder). Terminal screen rules live
in `ui/AGENTS.md`; architecture in `docs/ARCHITECTURE.md`.

## Looking at the UI

- Look with fixtures only: `npm run demo` (fake engine, seeded runs) or the
  Playwright e2e server. Never start a real run to check a look.
- `PARLAY_E2E_PORT` / `PARLAY_E2E_API_PORT` move demo/e2e off the default
  5173/8787 when another checkout's dev server holds them.
- For a layout change, screenshot at a few widths (phone and desktop) and
  confirm no horizontal overflow and no clipped 44px targets.

## Polish plan

- `docs/plans/UI-POLISH-PASS-PLAN.md` is the active list (December 2026
  pass: touch targets, motion and long-list perf, the visual freeze, docs).
  Update its §6 tracker in the same turn as the work.
- When working the plan, mark the touched row `In progress` (naming what is
  left) or `Done` (date + what landed) in the same turn. Leave the next open
  row clear; do not delete an open note. A status edit gets no changelog
  entry; a visual change does.
- Standard: `docs/plans/UI-POLISH-PASS-PLAN.md` §5. A row is done when the
  probe and the stills show it, not when the CSS exists.
- `docs/plans/ui-polish-plan.md` (room light, specular rim, shorter hover)
  and `docs/plans/ui-improvements-plan.md` (the glass pass) are finished —
  history only.
- The look is frozen by `web/e2e/visual.spec.ts`: `npm run test:e2e` covers
  it, `npm run test:e2e:visual` runs it alone, and a deliberate visual change
  re-baselines with `npm run test:e2e:visual:update`. Baselines carry a
  platform suffix; see `docs/web-app.md` §Checks.

## Fixed choices

- Keep decision colors, default-risk gate values (read from recorded run
  gates, never hard-coded), and slip words (`Take`, `Lean`, `Pass`).
- Styles are CSS modules beside components. No UI redesign outside the
  polish plan; behavior comes from `shared/contracts.ts` and
  `shared/saved-slate.ts`.

## Budgets and checks

- Gzip budgets live in `scripts/ci/gzip-budget.mjs` (main, analytics,
  review, compare chunks) and run inside `npm run check:full`.
- Biome lint runs in `npm run check`. Web a11y/effect-dep/index-key rules
  are downgraded to warn for `web/**` in `biome.json` overrides (findings
  stay visible; semantics belong to the polish plan above). Test files
  may use non-null assertions and stub factories.
- `npm run test:web` (Vitest + Testing Library), `npm run test:e2e`
  (Playwright against the demo/fake server), `npm run build:web`.
- Accessibility: dialogs trap focus and return it; errors use
  `role="alert"`; touch targets stay at least 44px.
