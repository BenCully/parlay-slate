export const SHARED_KEYS = ['from', 'to', 'model', 'sport'] as const;

/**
 * Only the shared filter keys, plus the extras a destination allows.
 * Never pass the whole query through: destinations 400 on unknown keys
 * (for example the analytics sport page rejects `league`).
 */
export function sharedSearch(params: URLSearchParams, extras: readonly string[] = []): URLSearchParams {
  const next = new URLSearchParams();
  for (const key of [...SHARED_KEYS, ...extras]) {
    if (next.has(key)) continue;
    const value = params.get(key);
    if (value) next.set(key, value);
  }
  return next;
}
