---
name: risk-parity-check
description: Verify risk-50 (and other risk level) parity after engine changes — golden fixtures, risk-parity tests, and the bounds in shared/risk.ts. Use after touching slate/props/decisions code or whenever gate numbers come up.
---

# Risk parity check

1. Run the goldens and parity suites:
   `node --import tsx --test test/golden-board.test.ts test/risk-parity.test.ts`
   (or just `npm test`, which includes them).
2. Risk-50 output must match `test/fixtures/golden/` from `cc48944`,
   modulo the explicit intended differences the golden test normalizes
   (see the test for the list). A mismatch means behavior changed.
3. Cross-level behavior is pinned by `test/risk-parity.test.ts` and
   `test/fixtures/risk-table.json` against `resolveRiskPolicy` in
   `shared/risk.ts` — the only place gate numbers may live.
4. `test/gate-guard.test.ts` fails if gate literals leak outside
   `shared/risk.ts` (allow-list: `test/fixtures/gate-literals.allow`).

Rules that do not bend:

- Never move a gate, bound, level, or the table to force a ticket or pass
  a check. Only the user's chosen level (CLI `risk=`, TUI Risk row, web
  form) may move a gate.
- Changing the table/bounds/default needs the user's approval plus a
  `RISK_POLICY_VERSION` bump and fixture update in the same change.
- A level never changes questions, evidence, or prompt-version meaning.
