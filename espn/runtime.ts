// Run-scoped evidence memoization (R04). Evidence clients memoize promises so
// concurrent requests within one board build dedupe, but a memoized promise
// bypasses the disk cache's expiry, the Eastern-day rollover, and failure
// eviction. Each run resets the registered clients once, before any board is
// built, so every run rechecks the disk cache and prior failures stay gone.

const resets = new Set<() => void>();

/** Register a reset for one evidence client's in-memory promises. */
export function registerEvidenceReset(reset: () => void) {
  resets.add(reset);
}

/** Clear every registered evidence memoization. Once per run, before boards. */
export function resetEvidenceCaches() {
  for (const reset of [...resets]) reset();
}
