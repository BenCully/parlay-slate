// Test preload (Phase 1 of docs/plans/agent-friendly-repo-plan.md).
// Loaded by the `test` and `test:api` scripts before any test module:
// - PARLAY_OFFLINE=1, so the core/network.ts gate blocks paid call sites
//   unless a test injects its own client/fetch stub (which replaces the
//   wrapped fetch below before calling production code).
// - dns.lookup resolves single-label hostnames (e.g. the Autojev test
//   base `http://stub/v1`) to loopback, so tests do not depend on the
//   machine resolver resolving or rejecting stray names (finding F4).
// - globalThis.fetch throws for any unstubbed non-loopback URL. Tests
//   that stub fetch assign their stub first; loopback URLs (local API
//   tests) pass through to the real fetch.
// The trap wraps fetch only: curl subprocesses, https.request, and
// browser capture are gated in code (core/network.ts call sites) and
// pinned by test/network-gate.test.ts.
import dns from 'node:dns';
import dnsPromises from 'node:dns/promises';

process.env.PARLAY_OFFLINE = '1';

const LOOPBACK = '127.0.0.1';
function isIp(host) {
  return /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':');
}
function isSingleLabel(host) {
  const name = String(host).replace(/^\[|\]$/g, '');
  return name !== 'localhost' && !isIp(name) && !name.includes('.');
}

const originalPromisesLookup = dnsPromises.lookup.bind(dnsPromises);
dnsPromises.lookup = async (hostname, options) => {
  if (isSingleLabel(hostname)) {
    return options?.all ? [{ address: LOOPBACK, family: 4 }] : { address: LOOPBACK, family: 4 };
  }
  return originalPromisesLookup(hostname, options);
};

const originalLookup = dns.lookup.bind(dns);
dns.lookup = (hostname, options, callback) => {
  const cb = typeof options === 'function' ? options : callback;
  const opts = typeof options === 'function' ? undefined : options;
  if (isSingleLabel(hostname)) {
    if (opts?.all) cb(null, [{ address: LOOPBACK, family: 4 }]);
    else cb(null, LOOPBACK, 4);
    return;
  }
  originalLookup(hostname, opts, cb);
};

const realFetch = globalThis.fetch;
function fetchUrl(input) {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input?.url ?? '';
}
function isLoopbackHost(host) {
  return host === 'localhost' || host === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);
}
async function trappedFetch(input, init) {
  let host = '';
  try { host = new URL(fetchUrl(input)).hostname.replace(/^\[|\]$/g, ''); } catch { host = ''; }
  if (host && !isLoopbackHost(host)) {
    throw new Error(`Offline test preload: blocked unstubbed fetch to ${host}. Stub globalThis.fetch in the test, or use a loopback URL.`);
  }
  return realFetch(input, init);
}
Object.defineProperty(trappedFetch, '__parlayOfflineTrap', { value: true });
globalThis.fetch = trappedFetch;
// core/network.ts reads this flag: with the preload active, a fetch the
// test replaced with its own stub is allowed through the offline gate
// (it never reaches a real endpoint); the trap above does not.
globalThis.__parlayOfflinePreload = true;
