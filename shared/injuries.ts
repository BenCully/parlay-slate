// Injury list saved on a decision. The evidence sentence is separate and
// stays off unless the run asked for injuries=on.
import { Type } from '@sinclair/typebox';

const NOTABLE = ['Out', 'Doubtful', 'Questionable'] as const;
const LIST_CAP = 40;

export type ListedInjury = {
  name: string;
  status: string;
  comment: string | null;
  /** Side this player was listed on. Absent on a list saved before teams were stored. */
  team?: string;
};

export type SavedInjury = ListedInjury & {
  change: 'new' | 'changed' | null;
};

const commentSchema = Type.Union([Type.String({ maxLength: 160 }), Type.Null()]);
const changeSchema = Type.Union([Type.Literal('new'), Type.Literal('changed'), Type.Null()]);

const InjuryEntrySchema = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 80 }),
    team: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
    status: Type.String({ minLength: 1, maxLength: 40 }),
    comment: commentSchema,
    change: changeSchema,
  },
  { additionalProperties: false },
);

/** Absent when the report was not read. Null is the same as absent. An empty array means nobody notable was listed. */
export const InjuryListSchema = Type.Union([Type.Array(InjuryEntrySchema, { maxItems: LIST_CAP }), Type.Null()]);

function clip(text: string, max: number) {
  const trimmed = text.replace(/\s+/g, ' ').trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 3)}...`;
}

function cleanComment(comment: unknown) {
  if (typeof comment !== 'string') return null;
  const text = clip(comment, 80);
  return text ? text : null;
}

function notableRank(label: string) {
  const index = NOTABLE.findIndex((item) => item.toLowerCase() === label.toLowerCase());
  return index === -1 ? NOTABLE.length : index;
}

function canonicalStatus(label: string) {
  const hit = NOTABLE.find((item) => item.toLowerCase() === label.toLowerCase());
  return hit ?? clip(label, 40);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// Case and punctuation only. Unlike nameKey, this keeps Jr, Sr, and II/III/IV/V,
// so "Brian Thomas" and "Brian Thomas Jr." stay two players.
function foldedName(name: string) {
  return name
    .replace(/[øØ]/g, 'o')
    .replace(/[æÆ]/g, 'ae')
    .replace(/[åÅ]/g, 'a')
    .replace(/ß/g, 'ss')
    .replace(/[łŁ]/g, 'l')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function rowKey(row: { name: string; team?: string }) {
  const player = foldedName(row.name);
  if (!player) return '';
  return `${foldedName(row.team ?? '')}\0${player}`;
}

function cleanTeam(value: unknown) {
  if (typeof value !== 'string') return '';
  return clip(value, 120);
}

/** A saved list, or null when the value is not a list that was read. */
export function parseInjuryList(value: unknown): SavedInjury[] | null {
  if (!Array.isArray(value)) return null;
  const rows: SavedInjury[] = [];
  for (const item of value) {
    if (!isRecord(item) || typeof item.name !== 'string' || typeof item.status !== 'string') continue;
    const name = clip(item.name, 80);
    const status = clip(item.status, 40);
    if (!name || !status) continue;
    const change = item.change === 'new' || item.change === 'changed' ? item.change : null;
    const team = cleanTeam(item.team);
    rows.push({ name, status, comment: cleanComment(item.comment), change, ...(team ? { team } : {}) });
    if (rows.length === LIST_CAP) break;
  }
  if (!rows.length && value.length > 0) return null;
  return rows;
}

export function injuriesForDto(value: unknown): { injuries: SavedInjury[] } | Record<string, never> {
  const rows = parseInjuryList(value);
  if (!rows) return {};
  return { injuries: rows };
}

/**
 * Both sides must have been read. `previous` undefined means there is no
 * earlier list, so every change flag stays null. An empty previous list
 * marks everyone new. Identity is the team plus the player, so the same
 * folded name on both teams stays two rows. A list saved with no team does
 * not match a row that has one.
 */
export function gameInjuryList(
  pick: readonly ListedInjury[] | null | undefined,
  opponent: readonly ListedInjury[] | null | undefined,
  previous: readonly ListedInjury[] | undefined,
  sides?: { pick: string; opponent: string },
): SavedInjury[] | undefined {
  if (pick == null || opponent == null) return undefined;
  const byPlayer = new Map<string, ListedInjury>();
  const take = (rows: readonly ListedInjury[], side: string | undefined) => {
    const fallback = cleanTeam(side);
    for (const row of rows) {
      const name = row.name.trim();
      if (!name || notableRank(row.status) >= NOTABLE.length) continue;
      const team = cleanTeam(row.team) || fallback;
      const next: ListedInjury = {
        name: clip(name, 80),
        status: canonicalStatus(row.status),
        comment: cleanComment(row.comment),
        ...(team ? { team } : {}),
      };
      const key = rowKey(next);
      if (!key) continue;
      const existing = byPlayer.get(key);
      if (!existing || notableRank(next.status) < notableRank(existing.status)) byPlayer.set(key, next);
    }
  };
  take(pick, sides?.pick);
  take(opponent, sides?.opponent);
  const current = [...byPlayer.values()].sort((left, right) => {
    const rank = notableRank(left.status) - notableRank(right.status);
    if (rank) return rank;
    const name = left.name.localeCompare(right.name);
    if (name) return name;
    return (left.team ?? '').localeCompare(right.team ?? '');
  });
  let prior: Map<string, ListedInjury> | null = null;
  if (previous) {
    prior = new Map();
    for (const row of previous) {
      const key = rowKey(row);
      if (key) prior.set(key, row);
    }
  }
  return current.slice(0, LIST_CAP).map((row) => {
    if (!prior) return { ...row, change: null };
    const before = prior.get(rowKey(row));
    if (!before) return { ...row, change: 'new' as const };
    if (before.status.toLowerCase() !== row.status.toLowerCase()) return { ...row, change: 'changed' as const };
    return { ...row, change: null };
  });
}

function evidencePhrase(row: SavedInjury) {
  const designation = row.status.toLowerCase();
  return row.comment ? `${row.name} is ${designation} (${row.comment})` : `${row.name} is ${designation}`;
}

/** One factual sentence, or null when nobody is new or changed. */
export function injuryChangeSentence(rows: readonly SavedInjury[]): string | null {
  const fresh = rows.filter((row) => row.change === 'new');
  const changed = rows.filter((row) => row.change === 'changed');
  if (!fresh.length && !changed.length) return null;
  const parts: string[] = [];
  if (fresh.length) {
    parts.push(`New on the injury report since the earlier run today: ${fresh.map(evidencePhrase).join('; ')}.`);
  }
  if (changed.length) {
    parts.push(`Changed on the injury report since the earlier run today: ${changed.map(evidencePhrase).join('; ')}.`);
  }
  return parts.join(' ');
}

function displayName(row: SavedInjury) {
  return row.comment ? `${row.name} (${row.comment})` : row.name;
}

/** Bet-detail line. Groups by status, then flags new and changed players. */
export function injuryDetailLine(rows: readonly SavedInjury[]): string {
  if (!rows.length) return 'Nobody listed Out, Doubtful, or Questionable.';
  const groups: string[] = [];
  for (const designation of NOTABLE) {
    const named = rows.filter((row) => row.status.toLowerCase() === designation.toLowerCase());
    if (!named.length) continue;
    groups.push(`${designation}: ${named.map(displayName).join(', ')}.`);
  }
  const fresh = rows.filter((row) => row.change === 'new');
  const changed = rows.filter((row) => row.change === 'changed');
  if (fresh.length) {
    const names = fresh.map((row) => `${row.name} (${row.status.toLowerCase()})`).join(', ');
    groups.push(`New since the last run: ${names}.`);
  }
  if (changed.length) {
    const names = changed.map((row) => `${row.name} (${row.status.toLowerCase()})`).join(', ');
    groups.push(`Changed since the last run: ${names}.`);
  }
  return groups.join(' ');
}
