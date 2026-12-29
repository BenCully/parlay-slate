import type { Stats } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { betterEntry, fileId, listSlateFiles, readContained, runIdOf } from '../core/catalog-files.js';
import type { DataPaths } from '../core/paths.js';
import { staleHours } from '../odds/history.js';
import { compareSlates } from '../shared/compare-rows.js';
import type { CompareDto, RunSummaryDto, SlateDto } from '../shared/contracts.js';
import { loadSavedSlate, modelLabel, slateDto, sourceLabel } from '../shared/legacy.js';
import { type SavedSlate, sportsOf } from '../shared/saved-slate.js';
import { quoteAge } from '../shared/time.js';
import { weatherSummary } from '../shared/weather.js';

export type CatalogEntry = {
  id: string;
  relativePath: string;
  savedAt: string | null;
  summary: RunSummaryDto;
  invalid: boolean;
};

function actorOf(slate: SavedSlate | null): { userId: string | null; name: string | null } {
  const actor = slate?.ranBy;
  if (!actor) return { userId: null, name: null };
  const userId = actor.userId.trim();
  const name = actor.displayName?.trim() ?? '';
  return { userId, name: name ? name.slice(0, 80) : null };
}

function leaguesOf(slate: SavedSlate) {
  return sportsOf(slate).flatMap(
    (sport) =>
      sport.leagues ?? [
        {
          label: sport.label,
          games: sport.games ?? { title: sport.label, groups: [] },
          props: sport.props ?? { title: 'Props', groups: [] },
        },
      ],
  );
}

function usageFor(slate: SavedSlate) {
  let usageKnown = false;
  let sawInput = false;
  let sawOutput = false;
  let inputTokens = 0;
  let outputTokens = 0;
  for (const league of leaguesOf(slate)) {
    for (const board of [league.games, league.props]) {
      for (const decision of board.decisions ?? []) {
        const usage = decision.usage;
        if (!usage || typeof usage !== 'object') continue;
        usageKnown = true;
        // Seal guard: only integer token counts of zero or more are summed.
        // A field stays null until a value in that set is actually present.
        const input = usage.inputTokens;
        if (input != null && Number.isInteger(input) && input >= 0) {
          sawInput = true;
          inputTokens += input;
        }
        const output = usage.outputTokens;
        if (output != null && Number.isInteger(output) && output >= 0) {
          sawOutput = true;
          outputTokens += output;
        }
      }
    }
  }
  return {
    usageKnown,
    inputTokens: sawInput ? inputTokens : null,
    outputTokens: sawOutput ? outputTokens : null,
  };
}

// Fallback for a save slateDto cannot build (for example a ticket with no
// legs, which the loader does not validate). Mirrors countsOf in
// shared/legacy.ts over the saved decisions instead of failing the listing.
function mirrorCounts(slate: SavedSlate): SlateDto['counts'] {
  let structured = 0;
  let legacyRows = 0;
  let favorites = 0;
  let take = 0;
  let lean = 0;
  let pass = 0;
  let noCall = 0;
  let tickets = 0;
  for (const league of leaguesOf(slate)) {
    tickets += league.games.tickets?.length ? league.games.tickets.length : (league.games.ticketGroups?.length ?? 0);
    for (const board of [league.games, league.props]) {
      const decisions = board.decisions ?? [];
      if (!decisions.length) {
        legacyRows += board.groups.reduce((total, group) => total + group.length, 0);
        continue;
      }
      structured += decisions.length;
      for (const decision of decisions) {
        if (decision.market === 'moneyline') favorites += 1;
        if (decision.action === 'take') take += 1;
        else if (decision.action === 'lean') lean += 1;
        else if (decision.action === 'pass' || decision.action === 'dropped') pass += 1;
        else noCall += 1;
      }
    }
  }
  const isStructured =
    (structured > 0 && legacyRows === 0) || (structured === 0 && legacyRows === 0 && slate.schemaVersion === 1);
  if (!isStructured) {
    return {
      favorites: null,
      take: null,
      lean: null,
      pass: null,
      noCall: null,
      tickets: null,
      legacy: true,
    };
  }
  return { favorites, take, lean, pass, noCall, tickets, legacy: false };
}

function countsFor(slate: SavedSlate, id: string): SlateDto['counts'] {
  try {
    return slateDto(slate, { runId: id, staleAfterHours: staleHours() }).counts;
  } catch {
    return mirrorCounts(slate);
  }
}

function scopeOf(slate: SavedSlate | null) {
  if (!slate) return undefined;
  const keys = sportsOf(slate).flatMap((sport) =>
    (sport.leagues ?? [{ label: sport.label }]).map((league) => `${sport.label}/${league.label}`),
  );
  return keys.length ? keys.slice(0, 24) : undefined;
}

function summaryFor(id: string, relativePath: string, slate: SavedSlate | null, invalid: boolean): RunSummaryDto {
  const alias =
    relativePath.startsWith('snapshots/') && !relativePath.includes('/archive/')
      ? relativePath.slice('snapshots/'.length).replace(/\.json$/, '')
      : relativePath === 'runs/last-run.json'
        ? 'last'
        : null;
  const immutable = alias == null || relativePath.includes('/archive/') || relativePath.startsWith('runs/history/');
  const usage = slate ? usageFor(slate) : null;
  const counts = slate ? countsFor(slate, id) : null;
  const scope = scopeOf(slate);
  const actor = actorOf(slate);
  const weather = weatherSummary(slate?.weather);
  return {
    id,
    alias,
    immutable: immutable || alias === null,
    status: invalid ? 'failed' : (slate?.status ?? 'stored'),
    mode: slate?.oddsDay ? 'odds-replay' : null,
    model: slate?.model ?? null,
    modelLabel: modelLabel(slate?.model),
    source: slate?.oddsSource ?? null,
    sourceLabel: sourceLabel(slate?.oddsSource),
    scopeLabel: slate?.sports?.map((sport) => sport.label).join(', ') || 'Saved slate',
    savedAt: slate?.savedAt || null,
    startedAt: slate?.startedAt ?? null,
    finishedAt: slate?.status && slate.status !== 'running' ? slate.savedAt : null,
    oddsDay: slate?.oddsDay ?? null,
    quoteAt: slate?.oddsAt ?? null,
    quoteAge: quoteAge(slate?.oddsAt),
    warnings: invalid ? 1 : 0,
    usageKnown: usage?.usageKnown ?? false,
    inputTokens: usage?.inputTokens ?? null,
    outputTokens: usage?.outputTokens ?? null,
    actorUserId: actor.userId,
    actorName: actor.name,
    actorHasAvatar: false,
    actorAvatarRevision: null,
    ...(counts ? { counts } : {}),
    ...(scope ? { scope } : {}),
    ...(weather ? { weather } : {}),
    invalid,
  };
}

type CachedFile = { mtimeMs: number; size: number; ctimeMs: number; entry: CatalogEntry | null };

// Stat-keyed summaries, per data root. A saved file is only re-read and
// re-parsed when its stat changes, so a rewrite of runs/last-run.json
// mid-run invalidates itself on the next call.
const catalogCache = new Map<string, Map<string, CachedFile>>();

function cacheFor(root: string) {
  let byPath = catalogCache.get(root);
  if (!byPath) {
    byPath = new Map<string, CachedFile>();
    catalogCache.set(root, byPath);
  }
  return byPath;
}

function invalidEntry(id: string, relativePath: string): CatalogEntry {
  return {
    id,
    relativePath,
    savedAt: null,
    invalid: true,
    summary: summaryFor(id, relativePath, null, true),
  };
}

async function parseCatalogFile(root: string, relativePath: string): Promise<CatalogEntry | null> {
  const text = await readContained(root, relativePath);
  if (text == null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return invalidEntry(fileId(relativePath, text), relativePath);
  }
  const loaded = loadSavedSlate(parsed);
  if (!loaded.ok) return invalidEntry(fileId(relativePath, text), relativePath);
  const id = runIdOf(loaded.slate, relativePath, text);
  return {
    id,
    relativePath,
    savedAt: loaded.slate.savedAt || null,
    invalid: false,
    summary: summaryFor(id, relativePath, loaded.slate, false),
  };
}

async function loadCatalogFile(
  paths: DataPaths,
  byPath: Map<string, CachedFile>,
  relativePath: string,
): Promise<CatalogEntry | null> {
  let info: Stats;
  try {
    info = await lstat(join(paths.root, relativePath));
  } catch {
    // No stat to key a cache entry on. Fall through to the read so a
    // missing file is skipped (and a missing root still throws) as before.
    return parseCatalogFile(paths.root, relativePath);
  }
  const stat = { mtimeMs: info.mtimeMs, size: info.size, ctimeMs: info.ctimeMs };
  const cached = byPath.get(relativePath);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size && cached.ctimeMs === stat.ctimeMs) {
    // Quote age is relative to now, so a cached summary must not freeze it.
    if (cached.entry) cached.entry.summary.quoteAge = quoteAge(cached.entry.summary.quoteAt);
    return cached.entry;
  }
  const entry = await parseCatalogFile(paths.root, relativePath);
  byPath.set(relativePath, { ...stat, entry });
  return entry;
}

export async function listCatalog(paths: DataPaths): Promise<CatalogEntry[]> {
  const files = await listSlateFiles(paths.root, paths.history, paths.snapshots);
  const byPath = cacheFor(paths.root);
  // Promise.all preserves the file order, so the fold below sees entries in
  // the same order the old sequential loop did. Reads run in bounded chunks
  // so a cold scan of a long history does not fan out without limit.
  const loaded: (CatalogEntry | null)[] = [];
  for (let at = 0; at < files.length; at += 32) {
    loaded.push(
      ...(await Promise.all(
        files.slice(at, at + 32).map((relativePath) => loadCatalogFile(paths, byPath, relativePath)),
      )),
    );
  }
  const current = new Set(files);
  for (const relativePath of [...byPath.keys()]) {
    if (!current.has(relativePath)) byPath.delete(relativePath);
  }
  const byId = new Map<string, CatalogEntry>();
  for (const entry of loaded) {
    if (!entry) continue;
    const existing = byId.get(entry.id);
    if (entry.invalid) {
      if (!existing || existing.invalid) byId.set(entry.id, entry);
      continue;
    }
    // One run id can sit in history and in runs/last-run.json. A stop between
    // those writes left the newer last-run hidden behind the older history
    // file, so the newest savedAt for the id wins.
    if (!existing || betterEntry(entry, existing)) byId.set(entry.id, entry);
  }
  const entries = [...byId.values()];
  entries.sort((a, b) => (b.savedAt ?? '').localeCompare(a.savedAt ?? '') || b.id.localeCompare(a.id));
  return entries;
}

async function readEntry(paths: DataPaths, entry: CatalogEntry) {
  const text = await readContained(paths.root, entry.relativePath);
  if (text == null) return null;
  try {
    return loadSavedSlate(JSON.parse(text) as unknown);
  } catch {
    return { ok: false as const, message: 'This saved file is not valid JSON.' };
  }
}

export async function slateFor(
  paths: DataPaths,
  entry: CatalogEntry,
  timeZone: string | undefined,
): Promise<SlateDto | { error: string }> {
  const loaded = await readEntry(paths, entry);
  if (!loaded) return { error: 'That saved file is no longer available.' };
  if (!loaded.ok) return { error: loaded.message };
  return slateDto(loaded.slate, { runId: entry.id, timeZone, staleAfterHours: staleHours() });
}

export function pageRuns(entries: CatalogEntry[], cursor: string | null, limit: number) {
  let start = 0;
  if (cursor) {
    const index = entries.findIndex((entry) => entry.id === cursor);
    if (index < 0) return { error: 'That page cursor is not in the catalog.' as const };
    start = index + 1;
  }
  const slice = entries.slice(start, start + limit);
  // The cursor is the last id on this page, so the next page starts right after it.
  // The first excluded id was the cursor itself once, which dropped one run per page.
  const next = slice[slice.length - 1];
  return {
    runs: slice.map((entry) => entry.summary),
    nextCursor: entries.length > start + slice.length ? (next?.id ?? null) : null,
  };
}

export async function compareEntries(
  paths: DataPaths,
  left: CatalogEntry,
  right: CatalogEntry,
  timeZone: string | undefined,
): Promise<CompareDto | { error: string }> {
  const [a, b] = await Promise.all([slateFor(paths, left, timeZone), slateFor(paths, right, timeZone)]);
  if ('error' in a) return a;
  if ('error' in b) return b;
  return compareSlates(a, b, {
    left: left.summary.alias ?? left.id,
    right: right.summary.alias ?? right.id,
  });
}
