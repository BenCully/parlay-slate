# 4. Per-game verify requests (prompt version 3); props stay version 2

Date: 2026-12-15 · Status: accepted

## Context and problem statement

Games verify once sent many claims in one request; a single bad claim or
a provider size limit could sink a whole board's checks. Props already
chunk at 50 and work. Live Jev answers may legitimately differ when the
request shape changes, so the shape needs a version.

## Decision drivers

- One game's failure must not lose other games' checks.
- Concurrency is bounded per model (Jev 2, Tail-Jev 1) and the breaker
  stops new dispatch after three failures in a row.
- The prompt-version meaning is an audit contract for saved decisions.

## Decision outcome

Chosen option: "Games verify sends one game per request
(`DECISION_PROMPT_VERSION` 3); props keep serial chunks of 50
(`PROPS_PROMPT_VERSION` 2)", because isolation beats batch size at this
slate scale and the unchanged props shape keeps its version.

### Consequences

- Good: partial boards keep finished checks; cancel/breaker semantics are
  per-game and testable.
- Bad: more requests per run than one batched call. Accepted cost.
- Follow-up: bump a prompt version only for a question, criteria,
  evidence, or request-shape change, never for a risk level (ADR 0002).
- Follow-up: verify still rejects empty, >100-claim, and duplicate-id
  claim sets; the game check runs before the prop check.
