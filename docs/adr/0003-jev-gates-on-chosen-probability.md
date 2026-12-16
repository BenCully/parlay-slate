# 3. Jev gates read `probabilities[verdict]`, not provider confidence

Date: 2026-12-15 · Status: accepted

## Context and problem statement

jev-recipes stores the provider's own confidence on each check and derives
status from it. TypeSafe (jev) and Autojev (tail-jev) answer the same
questions, but Autojev returns no comparable confidence field, so gating
on provider confidence would make the two models incomparable.

## Decision drivers

- Both models must gate identically at a given risk level.
- The chosen option's probability is the one number both return.
- Relevance (rerank) is the yes probability; keep one semantics.

## Decision outcome

Chosen option: "Gate verify on `probabilities[verdict]` for the returned
verdict; store any provider confidence separately as
`providerConfidence`", because it is the only field with identical
meaning on both providers.

### Consequences

- Good: one gate path for jev and tail-jev; breaker/guard tests port
  across models; slip `Take`/`Lean` means the same thing either way.
- Bad: a confident-sounding provider answer can still read `Lean` when
  its chosen probability is under the gate. That is intended.
- Follow-up: never gate on a response's `confidence` field; the
  golden-board fixtures pin the chosen probabilities.
