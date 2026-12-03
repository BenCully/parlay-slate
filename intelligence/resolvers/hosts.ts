// Hosts a pasted share may name. The list lives in shared/share-link.ts so the
// browser paste check and these resolvers stay on the same hosts.
export { bookFromHostname as fetchHostBook } from '../../shared/share-link.js';
