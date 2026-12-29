// Folder for saved odds responses. History rows live under history/ inside it.
import { fileURLToPath } from 'node:url';
import { envValue } from '../core/env.js';

/** Odds cache directory. ODDS_CACHE_DIR wins, then PARLAY_DATA_ROOT, then ./odds-cache. */
export function oddsCacheDir() {
  const cachedDir = envValue('ODDS_CACHE_DIR');
  if (cachedDir) return cachedDir;
  const root = envValue('PARLAY_DATA_ROOT');
  if (root) return `${root.replace(/\/$/, '')}/odds-cache`;
  return fileURLToPath(new URL('../odds-cache/', import.meta.url));
}
