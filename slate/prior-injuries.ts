// Earlier injury lists for the same Eastern day. Only runs/history and
// runs/last-run.json. A save that did not store a list is not a comparison.
import { lstat, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseInjuryList, type SavedInjury } from '../shared/injuries.js';
import { easternDay } from './window.js';

const MAX_BYTES = 20 * 1024 * 1024;

type LeagueLists = { key: string; events: Map<string, SavedInjury[]> | null };

/** Sport label plus league label, the pair scope ids use. NCAA Men is both a hockey and a basketball league. */
export function priorLeagueKey(sport: string, league: string) {
  return `${sport}/${league}`;
}

type PriorSave = {
  runId: string;
  savedAt: string;
  day: string | null;
  leagues: LeagueLists[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown) {
  return typeof value === 'string' ? value : '';
}

function isDay(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

async function readJson(path: string): Promise<unknown | undefined> {
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.size > MAX_BYTES) return undefined;
    return JSON.parse(await readFile(path, 'utf8')) as unknown;
  } catch {
    return undefined;
  }
}

function runDay(slate: Record<string, unknown>, manifest: Record<string, unknown> | null): string | null {
  const options = manifest && isRecord(manifest.options) ? manifest.options : null;
  const oddsDay = text(options?.oddsDay);
  const day = text(options?.day);
  const mode = text(options?.mode);
  if (isDay(oddsDay)) return oddsDay;
  if (isDay(day)) return day;
  if (mode === 'day' || mode === 'odds-replay') return null;
  const stamp = text(manifest?.startedAt) || text(slate.startedAt) || text(slate.savedAt);
  const eastern = stamp ? easternDay(stamp) : '';
  return isDay(eastern) ? eastern : null;
}

function eventsFrom(games: Record<string, unknown> | null): Map<string, SavedInjury[]> | null {
  if (!games) return null;
  let saw = false;
  const map = new Map<string, SavedInjury[]>();
  for (const list of [games.decisions, games.derivedDecisions]) {
    if (!Array.isArray(list)) continue;
    for (const decision of list) {
      if (!isRecord(decision) || !('injuries' in decision)) continue;
      const parsed = parseInjuryList(decision.injuries);
      if (!parsed) continue;
      const eventId = text(decision.eventId);
      if (!eventId) continue;
      saw = true;
      if (!map.has(eventId)) map.set(eventId, parsed);
    }
  }
  return saw ? map : null;
}

function leaguesFrom(slate: Record<string, unknown>): LeagueLists[] {
  if (!Array.isArray(slate.sports)) return [];
  const slices: LeagueLists[] = [];
  for (const sport of slate.sports) {
    if (!isRecord(sport) || typeof sport.label !== 'string') continue;
    if (Array.isArray(sport.leagues)) {
      for (const league of sport.leagues) {
        if (!isRecord(league) || typeof league.label !== 'string') continue;
        if (typeof league.fromSavedAt === 'string') continue;
        const games = isRecord(league.games) ? league.games : null;
        slices.push({ key: priorLeagueKey(sport.label, league.label), events: eventsFrom(games) });
      }
      continue;
    }
    if (typeof sport.fromSavedAt === 'string') continue;
    const games = isRecord(sport.games) ? sport.games : null;
    slices.push({ key: priorLeagueKey(sport.label, sport.label), events: eventsFrom(games) });
  }
  return slices;
}

function interpret(body: unknown, manifestBody: unknown): PriorSave | null {
  if (!isRecord(body)) return null;
  const savedAt = text(body.savedAt);
  if (!savedAt) return null;
  const manifest = isRecord(manifestBody) ? manifestBody : null;
  const runId = text(body.runId) || text(manifest?.runId);
  return { runId, savedAt, day: runDay(body, manifest), leagues: leaguesFrom(body) };
}

async function readHistory(history: string): Promise<PriorSave[]> {
  let names: string[] = [];
  try {
    names = await readdir(history);
  } catch {
    return [];
  }
  const saves: PriorSave[] = [];
  for (const name of names) {
    if (name.startsWith('.')) continue;
    const dir = join(history, name);
    try {
      const info = await lstat(dir);
      if (!info.isDirectory()) continue;
    } catch {
      continue;
    }
    const save = interpret(await readJson(join(dir, 'slate.json')), await readJson(join(dir, 'manifest.json')));
    if (save) saves.push(save);
  }
  return saves;
}

/**
 * Latest injury lists for `day`, keyed by sport and league label, then event id.
 * The current run is ignored. A league whose latest save has no list is
 * left out, so the caller omits change flags instead of inventing them.
 * Another sport's save, even with an equal or newer `savedAt`, does not replace this league.
 */
export async function loadPriorInjuries(
  history: string,
  lastRun: string,
  day: string,
  excludeRunId: string,
): Promise<Map<string, Map<string, SavedInjury[]>>> {
  const byRun = new Map<string, PriorSave>();
  for (const save of await readHistory(history)) {
    const id = save.runId || `anon:${save.savedAt}:${byRun.size}`;
    const existing = byRun.get(id);
    if (!existing || save.savedAt > existing.savedAt) byRun.set(id, save);
  }
  const last = interpret(await readJson(lastRun), null);
  if (last?.runId && !byRun.has(last.runId)) byRun.set(last.runId, last);
  if (last && !last.runId) byRun.set(`last:${last.savedAt}`, last);

  const best = new Map<string, { savedAt: string; events: Map<string, SavedInjury[]> | null }>();
  for (const save of byRun.values()) {
    if (save.day !== day) continue;
    if (excludeRunId && save.runId === excludeRunId) continue;
    for (const league of save.leagues) {
      const current = best.get(league.key);
      if (current && current.savedAt >= save.savedAt) continue;
      best.set(league.key, { savedAt: save.savedAt, events: league.events });
    }
  }
  const out = new Map<string, Map<string, SavedInjury[]>>();
  for (const [label, seen] of best) {
    if (seen.events) out.set(label, seen.events);
  }
  return out;
}
