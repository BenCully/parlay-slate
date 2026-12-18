# Decisions rules

The Jev/Tail-Jev contract in `decisions/judge.ts`. Gates come from
`shared/risk.ts` (root AGENTS.md, "Risk level").

## Models

- `model=jev` (default) uses jev-recipes on TypeSafe; `model=tail-jev`
  (alias `model=autojev`) posts one `noul` or `choice` per question to
  Autojev `systemone`. Both use the same gate numbers at a given risk
  level, and both gate on the chosen option's probability
  (`probabilities[verdict]`), never a separate provider confidence field.
- Relevance is the yes probability. A choice response's own confidence is
  stored (`providerConfidence`) and is not the gate.
- `AUTOJEV_URL` in `.env` is the `/v1` base; the bearer key is
  `AUTOJEV_API_KEY`. Tail-Jev never calls TypeSafe.
- Offline: client construction (`jevCall`, `jevClient`) and the Autojev
  fetch pass `core/network.ts` first; injected test clients bypass the
  gate by design.

## Tailnet guard

- `assertTailnetBase` accepts http/https with no username only when the
  host is loopback, link-local, RFC 1918, `100.64.0.0/10`, or unique-local
  IPv6. IPv4-mapped hosts count only when the embedded IPv4 qualifies.
  NAT64 and 6to4 are rejected, including when lookup returns them.
- A `.ts.net` name that does not resolve yet is kept. A name that resolves
  to any public address is rejected. The URL is never in the error.
- Never print a tailnet address or a key.

## Prompts and batching

- `DECISION_PROMPT_VERSION` bumps only for a question, criteria, evidence,
  or request-shape change, never for a level. Version 3 changed only the
  Games verify request shape; props keep version 2.
- `verify` rejects an empty `claims` array, more than 100 claims, and
  duplicate claim ids. Games verify sends one game per request; props
  chunk at 50. Run the game check before the prop check.
- A missing score or verify result is `No call`, not a failed gate. A
  failed decision call leaves the row `No call` with the error in the
  board note. Tail-Jev stops dispatching after three failures in a row.
- Slip text: supported and clearing the verify gate reads `Take`;
  supported under the gate reads `Lean`; a contradicted spread flips to
  the opponent's opposite number (`Take`/`Lean` by the same gate), saved
  as `derivedFrom: 'spread-flip'`. Anything else is `Pass`.
