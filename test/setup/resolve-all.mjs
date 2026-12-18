// Simulates a machine resolver that resolves every hostname to a public
// address (finding F4 in docs/plans/agent-friendly-repo-plan.md). Loaded
// BEFORE test/setup/offline.mjs: the offline preload captures this lookup
// as its fallback for dotted names, but still resolves single-label test
// names (such as the Autojev `stub` base) to loopback. Used by one CI
// step and by hand to prove the suite does not depend on DNS behavior.
import dns from 'node:dns';
import dnsPromises from 'node:dns/promises';

const PUBLIC = [{ address: '8.8.4.4', family: 4 }];
dnsPromises.lookup = async () => PUBLIC;
dns.lookup = (hostname, options, callback) => {
  const cb = typeof options === 'function' ? options : callback;
  const opts = typeof options === 'function' ? {} : options;
  if (opts?.all) cb(null, PUBLIC);
  else cb(null, PUBLIC[0].address, 4);
};
