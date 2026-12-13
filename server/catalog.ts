import { dirname, join } from 'node:path';
import { betterEntry, contained, fileId, listSlateFiles, readContained, runIdOf } from '../core/catalog-files.js';
import type { DataPaths } from '../core/paths.js';
import { compareSlates } from '../shared/compare-rows.js';
import type { CompareDto, RunSummaryDto, SlateDto } from '../shared/contracts.js';
import { loadSavedSlate, modelLabel, slateDto, sourceLabel } from '../shared/legacy.js';
import type { SavedSlate } from '../shared/saved-slate.js';
import { quoteAge } from '../shared/time.js';

export type CatalogEntry = {
  id: string;
  relativePath: string;
  savedAt: string | null;
  summary: RunSummaryDto;
  invalid: boolean;
};

function summaryFor(id: string, relativePath: string, slate: SavedSlate | null, invalid: boolean): RunSummaryDto {
  const alias = relativePath.startsWith('snapshots/') && !relativePath.includes('/archive/')
    ? relativePath.slice('snapshots/'.length).replace(/\.json$/, '')
    : relativePath === 'runs/last-run.json'
      ? 'last'
      : null;
  const immutable = alias == null || relativePath.includes('/archive/') || relativePath.startsWith('runs/history/');
  return {
    id,
    alias,
    immutable: immutable || alias === null,
    status: invalid ? 'failed' : slate?.status ?? 'stored',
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
    usageKnown: false,
    inputTokens: null,
    outputTokens: null,
    invalid,
  };
}

export async function listCatalog(paths: DataPaths): Promise<CatalogEntry[]> {
  const files = await listSlateFiles(paths.root, paths.history, paths.snapshots);
  const byId = new Map<string, CatalogEntry>();
  for (const relativePath of files) {
    const text = await readContained(paths.root, relativePath);
    if (text == null) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      recordInvalid(byId, fileId(relativePath, text), relativePath);
      continue;
    }
    const loaded = loadSavedSlate(parsed);
    if (!loaded.ok) {
      recordInvalid(byId, fileId(relativePath, text), relativePath);
      continue;
    }
    const id = runIdOf(loaded.slate, relativePath, text);
    const entry: CatalogEntry = {
      id,
      relativePath,
      savedAt: loaded.slate.savedAt || null,
      invalid: false,
      summary: summaryFor(id, relativePath, loaded.slate, false),
    };
    const current = byId.get(id);
    // One run id can sit in history and in runs/last-run.json. A stop between
    // those writes left the newer last-run hidden behind the older history
    // file, so the newest savedAt for the id wins.
    if (!current || betterEntry(entry, current)) byId.set(id, entry);
  }
  const entries = [...byId.values()];
  entries.sort((a, b) => (b.savedAt ?? '').localeCompare(a.savedAt ?? '') || b.id.localeCompare(a.id));
  return entries;
}

function recordInvalid(byId: Map<string, CatalogEntry>, id: string, relativePath: string) {
  const entry: CatalogEntry = { id, relativePath, savedAt: null, invalid: true, summary: summaryFor(id, relativePath, null, true) };
  const current = byId.get(id);
  if (!current || current.invalid) byId.set(id, entry);
}

export async function readEntry(paths: DataPaths, entry: CatalogEntry) {
  const text = await readContained(paths.root, entry.relativePath);
  if (text == null) return null;
  try {
    return loadSavedSlate(JSON.parse(text) as unknown);
  } catch {
    return { ok: false as const, message: 'This saved file is not valid JSON.' };
  }
}

export async function slateFor(paths: DataPaths, entry: CatalogEntry, timeZone: string | undefined): Promise<SlateDto | { error: string }> {
  const loaded = await readEntry(paths, entry);
  if (!loaded) return { error: 'That saved file is no longer available.' };
  if (!loaded.ok) return { error: loaded.message };
  return slateDto(loaded.slate, { runId: entry.id, timeZone });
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
  return { runs: slice.map((entry) => entry.summary), nextCursor: entries.length > start + slice.length ? next?.id ?? null : null };
}

export async function compareEntries(
  paths: DataPaths,
  left: CatalogEntry,
  right: CatalogEntry,
  timeZone: string | undefined,
): Promise<CompareDto | { error: string }> {
  const [a, b] = await Promise.all([
    slateFor(paths, left, timeZone),
    slateFor(paths, right, timeZone),
  ]);
  if ('error' in a) return a;
  if ('error' in b) return b;
  return compareSlates(a, b, {
    left: left.summary.alias ?? left.id,
    right: right.summary.alias ?? right.id,
  });
}

export function entryDir(paths: DataPaths, relativePath: string) {
  return dirname(join(paths.root, relativePath));
}

export { betterEntry, contained, readContained, runIdOf };
