// The compare screen reads snapshots/<day>-<model>.json. A new run of that day and model
// copies the previous file into snapshots/archive/ before it replaces that name.
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type {
  SavedBoard,
  SavedLeague,
  SavedSlate,
  SavedSport,
  SavedStarters,
  SavedStartersGame,
  SavedWeather,
  SavedWeatherGame,
} from '../shared/saved-slate.js';
import { starterCounts } from '../shared/starters.js';
import { weatherCounts } from '../weather/run.js';

export async function writeAtomic(path: string, body: string) {
  const temp = `${path}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(temp, body);
  await rename(temp, path);
}

function savedAtOf(body: string) {
  try {
    const parsed = JSON.parse(body) as { savedAt?: unknown };
    if (typeof parsed.savedAt === 'string' && Number.isFinite(Date.parse(parsed.savedAt))) return parsed.savedAt;
  } catch {
    return new Date().toISOString();
  }
  return new Date().toISOString();
}

/** 2026-11-18T15:00:00.000Z becomes 2026-11-18T150000Z. */
export function archiveStamp(iso: string) {
  const parsed = Date.parse(iso);
  const source = Number.isFinite(parsed) ? new Date(parsed) : new Date();
  return source
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z')
    .replace(/:/g, '');
}

/**
 * Write snapshots/<label>-<model>.json.
 * When that file already exists and the new body differs, the old body is kept under snapshots/archive/.
 */
export async function saveDecisionSnapshot(
  dir: string,
  label: string,
  model: string,
  saved: unknown,
): Promise<{ path: string; archived?: string }> {
  const fileName = `${label}-${model}.json`;
  const body = `${JSON.stringify(saved, null, 2)}\n`;
  await mkdir(dir, { recursive: true });
  const path = join(dir, fileName);
  const archived = await archivePrevious(dir, fileName, body);
  await writeAtomic(path, body);
  return archived ? { path, archived } : { path };
}

type OriginMark = { fromSavedAt?: string; fromRunId?: string };

/** The origin a retained entry keeps: its own earlier mark when it already
 *  carries one, otherwise the previous save's `savedAt`/`runId`. A retained
 *  entry is never re-dated to the new run (R20). */
function originOf(previous: SavedSlate, entry: OriginMark): OriginMark {
  const runId = entry.fromRunId ?? previous.runId;
  return {
    fromSavedAt: entry.fromSavedAt ?? previous.savedAt,
    ...(runId ? { fromRunId: runId } : {}),
  };
}

function eventIdsOf(board: SavedBoard | undefined) {
  const ids: string[] = [];
  for (const decision of board?.decisions ?? []) {
    if (decision.eventId) ids.push(decision.eventId);
  }
  for (const decision of board?.derivedDecisions ?? []) {
    if (decision.eventId) ids.push(decision.eventId);
  }
  return ids;
}

/** Retained boards keep the earlier run's mark. A whole retained sport marks every league. */
function retainedBoards(sports: SavedSport[]) {
  const retained = new Set<string>();
  const fresh = new Set<string>();
  for (const sport of sports) {
    const sportKept = Boolean(sport.fromSavedAt);
    const leagues = sport.leagues?.length
      ? sport.leagues
      : [{ games: sport.games, props: sport.props, fromSavedAt: sport.fromSavedAt }];
    for (const league of leagues) {
      const target = sportKept || league.fromSavedAt ? retained : fresh;
      for (const id of [...eventIdsOf(league.games), ...eventIdsOf(league.props)]) target.add(id);
    }
  }
  return { retained, fresh };
}

/**
 * Weather follows the boards that remain. A kept board keeps the forecast rows
 * for its events. A board this run rebuilt uses this run's weather, including
 * none. A weather-off rebuild does not drop forecasts still on a kept board,
 * and a weather-on rebuild does not describe a kept weather-off board as a miss.
 */
function mergedWeather(previous: SavedSlate, next: SavedSlate, sports: SavedSport[]): SavedWeather | undefined {
  const { retained, fresh } = retainedBoards(sports);
  const games: SavedWeatherGame[] = [];
  const seen = new Set<string>();
  const take = (game: SavedWeatherGame, keep: boolean) => {
    if (!game.eventId || seen.has(game.eventId) || !keep) return;
    seen.add(game.eventId);
    games.push(game);
  };
  if (next.weather?.enabled) {
    for (const game of next.weather.games) take(game, true);
  }
  if (previous.weather?.enabled) {
    for (const game of previous.weather.games) {
      take(game, retained.has(game.eventId) && !fresh.has(game.eventId));
    }
  }
  if (games.length) {
    return { enabled: true, version: 'weather-v1', counts: weatherCounts(games), games };
  }
  // The fresh run asked for weather and classified nothing. Keep that block
  // so the chip does not say the toggle was off.
  if (next.weather?.enabled) return next.weather;
  return undefined;
}

/**
 * Starter rows follow the boards that remain. A rebuilt board uses this run's
 * rows, including a miss. A kept board keeps the rows from the earlier save.
 */
function mergedStarters(previous: SavedSlate, next: SavedSlate, sports: SavedSport[]): SavedStarters | undefined {
  const { retained, fresh } = retainedBoards(sports);
  const games: SavedStartersGame[] = [];
  const seen = new Set<string>();
  const take = (game: SavedStartersGame, keep: boolean) => {
    if (!game.eventId || seen.has(game.eventId) || !keep) return;
    seen.add(game.eventId);
    games.push(game);
  };
  if (next.starters) {
    for (const game of next.starters.games) take(game, true);
  }
  if (previous.starters) {
    for (const game of previous.starters.games) {
      take(game, retained.has(game.eventId) && !fresh.has(game.eventId));
    }
  }
  if (!games.length) return next.starters;
  const enabled = next.starters?.enabled === true || games.some((game) => game.sentence != null);
  return { enabled, version: 'starters-v1', counts: starterCounts(games), games };
}

/**
 * Fold a scoped save into the previous save for the same day and model (R20).
 * Sports and leagues this run built replace the old ones. Skipped sports and
 * leagues are copied from `previous` with their origin marked. A full save
 * (`scope` absent or `all`), or a previous save with no sports list, is
 * returned unchanged, so a full run keeps the archive-and-replace behavior.
 */
export function mergeScopedSnapshot(previous: SavedSlate, next: SavedSlate): SavedSlate {
  if (next.scope?.type !== 'leagues' || !previous.sports?.length) return next;
  const wanted = new Set(next.scope.leagues.map((league) => `${league.sport}/${league.league}`));
  const nextByLabel = new Map((next.sports ?? []).map((sport) => [sport.label, sport]));
  const sports: SavedSport[] = [];
  for (const prevSport of previous.sports) {
    const nextSport = nextByLabel.get(prevSport.label);
    if (!nextSport) {
      sports.push({ ...prevSport, ...originOf(previous, prevSport) });
      continue;
    }
    if (!prevSport.leagues?.length || !nextSport.leagues?.length) {
      sports.push(nextSport);
      continue;
    }
    const nextLeagues = new Map(nextSport.leagues.map((league) => [league.label, league]));
    const leagues: SavedLeague[] = [];
    for (const prevLeague of prevSport.leagues) {
      const fresh = nextLeagues.get(prevLeague.label);
      if (fresh) {
        leagues.push(fresh);
      } else if (!wanted.has(`${prevSport.label}/${prevLeague.label}`)) {
        leagues.push({ ...prevLeague, ...originOf(previous, prevLeague) });
      }
    }
    for (const fresh of nextSport.leagues) {
      if (!prevSport.leagues.some((league) => league.label === fresh.label)) leagues.push(fresh);
    }
    sports.push(leagues.length ? { ...nextSport, leagues } : nextSport);
  }
  for (const sport of next.sports ?? []) {
    if (!previous.sports.some((prev) => prev.label === sport.label)) sports.push(sport);
  }
  const weather = mergedWeather(previous, next, sports);
  const starters = mergedStarters(previous, next, sports);
  const merged: SavedSlate = { ...next, sports };
  if (weather) merged.weather = weather;
  else delete merged.weather;
  if (starters) merged.starters = starters;
  else delete merged.starters;
  return merged;
}

async function archivePrevious(dir: string, fileName: string, nextBody: string) {
  let previous: string;
  try {
    previous = await readFile(join(dir, fileName), 'utf8');
  } catch {
    return undefined;
  }
  if (previous === nextBody) return undefined;
  const stamp = archiveStamp(savedAtOf(previous));
  const archiveDir = join(dir, 'archive');
  await mkdir(archiveDir, { recursive: true });
  const stem = fileName.replace(/\.json$/, '');
  let archivePath = join(archiveDir, `${stem}-${stamp}.json`);
  try {
    const existing = await readFile(archivePath, 'utf8');
    if (existing === previous) return undefined;
    archivePath = join(archiveDir, `${stem}-${stamp}-${process.pid}.json`);
  } catch {
    // This savedAt is not in the archive yet.
  }
  await writeAtomic(archivePath, previous);
  return archivePath;
}
