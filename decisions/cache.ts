// Exact decision cache (R19).
//
// Entries live in runs/decision-cache/<sha256>.json (gitignored with runs/).
// The key is a canonical string built only from texts and versions: provider
// kind, prompt version, request kind, exact question and criteria, the
// normalized state (for jev rerank the full candidate id+text list in order;
// for verify the claims id+text in order — evidence rides inside those texts
// because the board builds claim text from the brief), the claim/item id when
// the caller has one, and the options that affect interpretation
// (minConfidence, topK, minRelevance). No endpoint and no key ever enters a
// key or an entry file; the entry records the provider model the provider
// actually returned.
//
// Callers store the RAW validated provider payload and reapply their own
// post-processing and gates fresh on a hit, so verdicts and probabilities are
// identical to a live call. Only usage and executionMs differ on a hit (null
// and 0 downstream): the hit is traceable through telemetry cacheState, not
// presented as a fresh chargeable request. Failures and invalid results are
// never written by callers — this module only stores what it is given.
//
// Provider aliases can resolve to a mutable model server-side, so entries
// carry a bounded lifetime: ENTRIES_TTL_MS. An expired entry is a miss and is
// overwritten by the next successful call. A refresh (decisions=fresh, see
// setDecisionRefresh) bypasses reads and overwrites entries.
//
// PARLAY_OFFLINE=1 is the test/demo gate: injected fakes there must stay
// hermetic and order-independent, so an unpinned cache stays out of the way
// offline. Pinning a directory with setDecisionCacheDir opts back in (the
// seam tests use). Production runs never set PARLAY_OFFLINE.
import { createHash } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { envValue } from '../core/env.js';
import { offlineMode } from '../core/network.js';
import { writeAtomic } from '../scripts/snapshot.js';

/** Entry shape version. Bump when the entry fields or key shape change. */
export const DECISION_CACHE_KEY_VERSION = '1';

/** Bounded entry lifetime (24h): the guard against a provider alias that
 *  silently resolves to a different model than the one that answered. */
export const ENTRIES_TTL_MS = 24 * 60 * 60 * 1000;

export type DecisionCacheParts = {
  provider: string;
  promptVersion: string;
  kind: string;
  question: string;
  criteria?: Record<string, string> | null;
  options?: readonly string[] | null;
  state: unknown;
  /** Claim or item id when the caller has one. The jev batch paths carry ids
   *  inside `state`; the per-question tail path passes the id here. */
  id?: string | null;
  minConfidence?: number | null;
  topK?: number | null;
  minRelevance?: number | null;
};

export type DecisionCacheKey = {
  canonical: string;
  hash: string;
  fileName: string;
};

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const item = (value as Record<string, unknown>)[key];
      if (item === undefined) continue;
      out[key] = canonicalValue(item);
    }
    return out;
  }
  return value;
}

function canonicalStringify(value: unknown): string {
  return JSON.stringify(canonicalValue(value)) ?? 'null';
}

/**
 * Pure key derivation: the same parts always give the same canonical string,
 * hash, and file name, in any process. Object key order inside state and
 * criteria is normalized away; array order (candidates, claims) is kept,
 * because order is part of the request.
 */
export function decisionCacheKey(parts: DecisionCacheParts): DecisionCacheKey {
  const canonical = canonicalStringify({
    v: DECISION_CACHE_KEY_VERSION,
    provider: parts.provider,
    promptVersion: parts.promptVersion,
    kind: parts.kind,
    question: parts.question,
    criteria: parts.criteria ?? null,
    options: parts.options ? [...parts.options] : null,
    state: parts.state,
    id: parts.id ?? null,
    minConfidence: parts.minConfidence ?? null,
    topK: parts.topK ?? null,
    minRelevance: parts.minRelevance ?? null,
  });
  const hash = createHash('sha256').update(canonical).digest('hex');
  return { canonical, hash, fileName: `${hash}.json` };
}

// Refresh flag, module state like setOddsFresh in odds/cache.ts. executeSlate
// sets it from the run request (decisionsFresh) and resets it per run, so a
// CLI decisions=fresh cannot leak into a later web-worker run in one process.
let refresh = false;

export function setDecisionRefresh(value: boolean) {
  refresh = value;
}

export function decisionRefresh() {
  return refresh;
}

export function resetDecisionCacheRefresh() {
  refresh = false;
}

// Directory resolution. A pinned directory (tests, embedded hosts) wins;
// otherwise the data root decides, and offline mode disables the cache.
let pinnedDir: string | null = null;

export function setDecisionCacheDir(dir: string | null) {
  pinnedDir = dir;
}

function decisionCacheDir(): string | null {
  if (pinnedDir) return pinnedDir;
  if (offlineMode()) return null;
  const root = envValue('PARLAY_DATA_ROOT');
  if (root) return join(root, 'runs', 'decision-cache');
  return fileURLToPath(new URL('../runs/decision-cache/', import.meta.url));
}

export type DecisionCacheRead<T> =
  { state: 'hit'; payload: T; providerModel: string | null } | { state: 'miss' | 'bypass' | 'disabled' };

type DecisionCacheEntry = {
  keyVersion: string;
  createdAt: string;
  provider: string;
  kind: string;
  promptVersion: string;
  requestFingerprint: string;
  providerModel: string | null;
  payload: unknown;
};

function providerModelOf(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * Read one entry. Missing, corrupt, mismatched-version, mismatched-key, and
 * expired entries are all a miss; the next successful call overwrites them.
 * With refresh set, reads are bypassed outright ('bypass' — the caller still
 * makes its provider request and records it as a bypass).
 */
export async function readDecisionCache<T>(
  parts: DecisionCacheParts,
  opts?: { now?: number },
): Promise<DecisionCacheRead<T>> {
  const dir = decisionCacheDir();
  if (!dir) return { state: 'disabled' };
  if (refresh) return { state: 'bypass' };
  const key = decisionCacheKey(parts);
  let entry: DecisionCacheEntry;
  try {
    entry = JSON.parse(await readFile(join(dir, key.fileName), 'utf8')) as DecisionCacheEntry;
  } catch {
    return { state: 'miss' };
  }
  if (!entry || typeof entry !== 'object') return { state: 'miss' };
  if (entry.keyVersion !== DECISION_CACHE_KEY_VERSION) return { state: 'miss' };
  if (entry.requestFingerprint !== key.hash) return { state: 'miss' };
  if (entry.provider !== parts.provider || entry.kind !== parts.kind || entry.promptVersion !== parts.promptVersion) {
    return { state: 'miss' };
  }
  const created = Date.parse(entry.createdAt ?? '');
  const now = opts?.now ?? Date.now();
  if (!Number.isFinite(created) || created > now || now - created > ENTRIES_TTL_MS) return { state: 'miss' };
  if (entry.payload === undefined) return { state: 'miss' };
  return { state: 'hit', payload: entry.payload as T, providerModel: providerModelOf(entry.providerModel) };
}

/**
 * Store one raw validated payload through writeAtomic, so a cancelled or
 * crashed run can never leave a partial-looking entry behind. A cache write
 * failure never fails the decision that produced the payload.
 */
export async function writeDecisionCache(
  parts: DecisionCacheParts,
  payload: unknown,
  providerModel: string | null,
  opts?: { now?: number },
): Promise<void> {
  const dir = decisionCacheDir();
  if (!dir) return;
  const key = decisionCacheKey(parts);
  const entry: DecisionCacheEntry = {
    keyVersion: DECISION_CACHE_KEY_VERSION,
    createdAt: new Date(opts?.now ?? Date.now()).toISOString(),
    provider: parts.provider,
    kind: parts.kind,
    promptVersion: parts.promptVersion,
    requestFingerprint: key.hash,
    providerModel: providerModelOf(providerModel),
    payload,
  };
  try {
    await mkdir(dir, { recursive: true });
    await writeAtomic(join(dir, key.fileName), `${JSON.stringify(entry, null, 2)}\n`);
  } catch {
    // A full or read-only cache disk must not turn a good decision into No call.
  }
}

/** The raw validated per-question response stored for a tail-jev decide. */
export type StoredDecideResponse = {
  options: string[];
  probabilities: number[];
  choice: string;
  providerModel: string | null;
  usage: { inputTokens: number | null; outputTokens: number | null } | null;
  providerConfidence: number | null;
};

/**
 * Validate a stored decide payload against the options this request sent.
 * Anything off-shape is null, which the caller treats as a miss.
 */
export function validDecideResponse(payload: unknown, wantOptions: readonly string[]): StoredDecideResponse | null {
  if (!payload || typeof payload !== 'object') return null;
  const row = payload as {
    options?: unknown;
    probabilities?: unknown;
    choice?: unknown;
    providerModel?: unknown;
    usage?: unknown;
    providerConfidence?: unknown;
  };
  if (!Array.isArray(row.options) || row.options.length !== wantOptions.length) return null;
  if (row.options.some((option, index) => option !== wantOptions[index])) return null;
  if (!Array.isArray(row.probabilities) || row.probabilities.length !== wantOptions.length) return null;
  const probabilities: number[] = [];
  for (const value of row.probabilities) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) return null;
    probabilities.push(value);
  }
  if (typeof row.choice !== 'string' || !wantOptions.includes(row.choice)) return null;
  if (row.providerModel != null && typeof row.providerModel !== 'string') return null;
  let usage: StoredDecideResponse['usage'] = null;
  if (row.usage != null) {
    if (typeof row.usage !== 'object' || Array.isArray(row.usage)) return null;
    const stored = row.usage as { inputTokens?: unknown; outputTokens?: unknown };
    const tokens = (value: unknown) =>
      value == null ? null : typeof value === 'number' && Number.isFinite(value) ? value : undefined;
    const inputTokens = tokens(stored.inputTokens);
    const outputTokens = tokens(stored.outputTokens);
    if (inputTokens === undefined || outputTokens === undefined) return null;
    usage = { inputTokens, outputTokens };
  }
  if (
    row.providerConfidence != null &&
    (typeof row.providerConfidence !== 'number' || !Number.isFinite(row.providerConfidence))
  ) {
    return null;
  }
  return {
    options: [...wantOptions],
    probabilities,
    choice: row.choice,
    providerModel: typeof row.providerModel === 'string' ? row.providerModel : null,
    usage,
    providerConfidence: typeof row.providerConfidence === 'number' ? row.providerConfidence : null,
  };
}
