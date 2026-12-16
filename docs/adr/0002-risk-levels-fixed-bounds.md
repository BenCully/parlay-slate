# 2. Risk levels with fixed bounds in `shared/risk.ts`

Date: 2026-12-15 · Status: accepted

## Context and problem statement

The original gates (favorite floor, rerank floor/top, verify gate, ticket
sizes) were constants tuned for one risk appetite. Ben wants stricter and
looser runs without forking the numbers per call site or letting an agent
nudge a gate to manufacture a ticket.

## Decision drivers

- One auditable place for every gate number; the gate-guard test fails on
  literals elsewhere.
- The level must come from the user's run request only.
- Level 50 must reproduce the pre-level behavior byte-for-byte (goldens).

## Decision outcome

Chosen option: "One `resolveRiskPolicy(level)` in `shared/risk.ts` with
fixed bounds (floors 0.50-0.70, rerank top 6-12, verify 0.70-0.90, tickets
2-4 legs with edge rules, 4-20 tickets, prop sample 3-5)", because bounds
make the whole space reviewable and testable.

### Consequences

- Good: golden parity at risk 50 pins no behavior change; the risk table
  fixture (`test/fixtures/risk-table.json`) pins every anchor.
- Bad: changing the table or bounds is a deliberate, versioned change
  (`RISK_POLICY_VERSION` bump + fixture + docs in one change).
- Follow-up: every run records level, policy version, and resolved gates;
  pre-risk slates keep their own Review tier (see ADR 0001 follow-ups in
  `review/AGENTS.md`).
