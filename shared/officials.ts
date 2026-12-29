// Display text for posted officials. It does not change a price, a gate, or a decision.
import type { SavedOfficial } from './saved-slate.js';

const NAME_MAX = 120;
const POSITION_MAX = 80;
const CREW_MAX = 12;

function clean(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim().slice(0, max);
  return text.length > 0 ? text : null;
}

/** A saved crew that matches the slate contract, or undefined when nothing usable remains. */
export function acceptedOfficials(value: unknown): SavedOfficial[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const crew: SavedOfficial[] = [];
  for (const item of value) {
    if (item == null || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const name = clean(row.name, NAME_MAX);
    if (!name) continue;
    if (row.position != null && typeof row.position !== 'string') continue;
    crew.push({ name, position: clean(row.position, POSITION_MAX) });
    if (crew.length === CREW_MAX) break;
  }
  return crew.length > 0 ? crew : undefined;
}

/** "Scott Foster (crew chief), James Capers." An empty crew returns null. */
export function officialsLine(officials: readonly SavedOfficial[] | null | undefined): string | null {
  if (officials == null || officials.length === 0) return null;
  const parts: string[] = [];
  for (const row of officials) {
    const name = row.name.trim();
    if (!name) continue;
    const position = row.position?.trim().toLowerCase();
    parts.push(position ? `${name} (${position})` : name);
  }
  if (parts.length === 0) return null;
  return `${parts.join(', ')}.`;
}
