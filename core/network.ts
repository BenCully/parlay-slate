import { envValue } from './env.js';
// Offline gate (Phase 1 of docs/plans/agent-friendly-repo-plan.md).
// When PARLAY_OFFLINE=1, paid calls (TypeSafe, Autojev, book/Odds reads)
// throw OfflineError before any network traffic. ESPN is free evidence and
// stays allowed unless PARLAY_OFFLINE_ESPN=1. Production never sets either
// variable, so production behavior is unchanged.
export type NetworkKind = 'typesafe' | 'autojev' | 'odds' | 'espn' | 'weather';

function offlineMessage(kind: NetworkKind) {
  if (kind === 'espn') return 'Offline: ESPN reads are disabled (PARLAY_OFFLINE_ESPN=1).';
  if (kind === 'weather') return 'Offline: weather reads are disabled (PARLAY_OFFLINE_WEATHER=1).';
  return 'Offline: paid calls are disabled (PARLAY_OFFLINE=1).';
}

export class OfflineError extends Error {
  constructor(kind: NetworkKind) {
    super(offlineMessage(kind));
    this.name = 'OfflineError';
  }
}

export function offlineMode(): boolean {
  return envValue('PARLAY_OFFLINE') === '1';
}

type FetchFn = typeof fetch & { __parlayOfflineTrap?: unknown };

/** Under the test preload (test/setup/offline.mjs), a test that replaces
 *  globalThis.fetch with its own stub has already taken the network off
 *  the real endpoints, so the gate lets the call reach that stub. The
 *  preload's own trap wrapper counts as the real network and stays
 *  blocked. Outside tests there is no preload flag and the gate is exact. */
function fetchIsTestStubbed(): boolean {
  const host = globalThis as { __parlayOfflinePreload?: unknown };
  if (!host.__parlayOfflinePreload) return false;
  return (globalThis.fetch as FetchFn).__parlayOfflineTrap !== true;
}

export function assertNetworkAllowed(kind: NetworkKind): void {
  if (kind === 'espn') {
    if (envValue('PARLAY_OFFLINE_ESPN') === '1') throw new OfflineError(kind);
    return;
  }
  if (kind === 'weather') {
    if (envValue('PARLAY_OFFLINE_WEATHER') === '1') throw new OfflineError(kind);
    return;
  }
  if (offlineMode() && !fetchIsTestStubbed()) throw new OfflineError(kind);
}
