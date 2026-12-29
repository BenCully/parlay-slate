import { mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { resetDecisionCacheRefresh, setDecisionRefresh } from '../decisions/cache.js';
import { requireRunKeys, resetDecisionBreaker, selectDecisionModel } from '../decisions/judge.js';
import { resetTelemetry, telemetryAggregate, telemetrySummaryText } from '../decisions/telemetry.js';
import { resetEvidenceCaches } from '../espn/runtime.js';
import { oddsSource, setOddsFresh, setOddsReplay } from '../odds/cache.js';
import { resetBookReads } from '../odds/direct.js';
import { scrubError } from '../scripts/scrub.js';
import { mergeScopedSnapshot, saveDecisionSnapshot, writeAtomic } from '../scripts/snapshot.js';
import { loadSavedSlate } from '../shared/legacy.js';
import { type GatePolicy, resolveRiskPolicy, riskBlockOf } from '../shared/risk.js';
import type {
  SavedBoard,
  SavedLeague,
  SavedSlate,
  SavedSport,
  SavedStartersGame,
  SavedWeatherGame,
} from '../shared/saved-slate.js';
import { starterCounts } from '../shared/starters.js';
import { type BuiltBoard, buildBoard } from '../slate/board/index.js';
import { flushTimingLog, resetTiming, setTimingContext, timed, timingSportTotals } from '../slate/timing.js';
import { todayEastern } from '../slate/window.js';
import { isKnownScopeLeague, type LeagueDef, SPORTS, type Sport } from '../sports/index.js';
import { weatherCounts } from '../weather/run.js';
import type { RunContext, RunOutcome, RunScope, ValidatedRunOptions } from './context.js';
import { deleteEnv, envIs, envRaw, setEnv } from './env.js';
import { beginEvidenceCapture, type EvidenceLine, takeEvidenceCapture } from './evidence-sink.js';
import { assertNetworkAllowed } from './network.js';
import { configureRun, info, isCancelled, problem, resetRun, throwIfStopped } from './progress.js';
import { assertRiskAllowed } from './risk-env.js';

export type { RunContext, RunOutcome, ValidatedRunOptions } from './context.js';

function gamesOf(board: BuiltBoard): SavedBoard {
  return {
    title: board.title,
    groups: board.groups,
    note: board.note,
    ticketGroups: board.ticketGroups,
    tickets: board.tickets,
    decisions: board.decisions,
    ...(board.derivedDecisions ? { derivedDecisions: board.derivedDecisions } : {}),
    availability: board.availability,
    ...(board.oddsAt ? { oddsAt: board.oddsAt } : {}),
    ...(typeof board.cached === 'boolean' ? { cached: board.cached } : {}),
    ...(board.sourceCoverage ? { sourceCoverage: board.sourceCoverage } : {}),
  };
}

/** Reject a scoped league this build does not know. The web worker already
 *  checks its request (server `normalizeRequest`); this is the same door for
 *  every other caller, and it runs before any key check or network read. */
function assertKnownScope(scope: RunScope) {
  if (scope.type !== 'leagues') return;
  for (const league of scope.leagues) {
    if (!isKnownScopeLeague(league.sport, league.league))
      throw new Error(`Unknown league ${league.sport} / ${league.league} in the run scope.`);
  }
}

/** The pre-execution scope line (R20). Candidate counts for a model-work
 *  estimate only exist inside a board build, after prices and briefs, so the
 *  scope is listed here and no request estimate is printed at this seam. */
function scopeLine(scope: RunScope, includeProps: boolean) {
  const sports =
    scope.type === 'all' ? 'All sports' : scope.leagues.map((league) => `${league.sport}/${league.league}`).join(', ');
  return `Scope: ${sports}. Props: ${includeProps ? 'on' : 'off (Games only)'}.`;
}

/** Read the previous snapshot for this day and model, when one can be read. */
async function previousSnapshot(dir: string, label: string, model: string): Promise<SavedSlate | undefined> {
  try {
    const body = await readFile(join(dir, `${label}-${model}.json`), 'utf8');
    const loaded = loadSavedSlate(JSON.parse(body) as unknown);
    return loaded.ok ? loaded.slate : undefined;
  } catch {
    return undefined;
  }
}

function wanted(scope: RunScope, sport: string, league: string) {
  if (scope.type === 'all') return true;
  return scope.leagues.some((item) => item.sport === sport && item.league === league);
}

function sportWanted(scope: RunScope, sport: Sport) {
  if (scope.type === 'all') return true;
  if (sport.kind === 'board') return wanted(scope, sport.label, sport.label);
  return sport.leagues.some((league) => wanted(scope, sport.label, league.label));
}

async function runLeague(
  league: LeagueDef,
  slateDay: string | undefined,
  includeProps: boolean,
  sport: string,
  policy: GatePolicy,
  weather: boolean,
  starters: boolean,
): Promise<{
  league: SavedLeague;
  built: boolean;
  weatherGames?: SavedWeatherGame[];
  starterGames?: SavedStartersGame[];
}> {
  throwIfStopped();
  info(league.label, { stage: 'league', sport, league: league.label });
  try {
    const board = await buildBoard(league.source, slateDay, {
      includeProps,
      league: league.label,
      policy,
      weather,
      starters,
    });
    info(`${league.label} saved.`, { stage: 'league-saved', sport, league: league.label });
    return {
      built: true,
      weatherGames: board.weatherGames,
      starterGames: board.starterGames,
      league: {
        label: league.label,
        short: league.short,
        games: gamesOf(board),
        props: board.props,
      },
    };
  } catch (error) {
    if (isCancelled(error)) throw error;
    const safe = scrubError(error, 'This league failed.');
    problem(`${league.label}: ${safe}`, { stage: 'league', sport, league: league.label });
    return {
      built: false,
      league: {
        label: league.label,
        short: league.short,
        games: { title: league.label, groups: [], note: safe, availability: 'failed' },
        props: { title: 'Player props', groups: [], note: safe, availability: 'failed' },
      },
    };
  }
}

function latestOddsAt(sports: SavedSport[]) {
  let latest = '';
  const boards = sports.flatMap(
    (sport) => sport.leagues?.map((league) => league.games) ?? (sport.games ? [sport.games] : []),
  );
  for (const board of boards) {
    const stamp = board.oddsAt;
    if (!stamp || !Number.isFinite(Date.parse(stamp))) continue;
    if (!latest || Date.parse(stamp) > Date.parse(latest)) latest = stamp;
  }
  return latest;
}

function openedBoard(sports: SavedSport[]) {
  for (const sport of sports) {
    if (sport.games) return sport;
    const league = sport.leagues?.find((item) => item.label === 'NFL') ?? sport.leagues?.[0];
    if (league) return league;
  }
  return undefined;
}

function currentSlate(
  sports: SavedSport[],
  options: ValidatedRunOptions,
  runId: string,
  startedAt: string,
  status: SavedSlate['status'],
  source: string,
  policy: GatePolicy,
  ranBy: SavedSlate['ranBy'],
  weatherGames: SavedWeatherGame[],
  starterGames: SavedStartersGame[],
): SavedSlate {
  const first = openedBoard(sports);
  const oddsAt = latestOddsAt(sports);
  // Usage so far, aggregated once per chargeable request (R18). Omitted when
  // the run has made no provider request, so such saves stay as they were.
  const usageSummary = telemetryAggregate();
  return {
    schemaVersion: 1,
    runId,
    status,
    startedAt,
    savedAt: new Date().toISOString(),
    ...(ranBy ? { ranBy } : {}),
    model: options.model,
    risk: riskBlockOf(policy),
    ...(usageSummary.requests || usageSummary.cacheHits ? { usageSummary } : {}),
    // Only a scoped run records its scope, so a full save stays as it was (R20).
    ...(options.scope.type === 'leagues' ? { scope: options.scope } : {}),
    ...(options.weather
      ? {
          weather: {
            enabled: true as const,
            version: 'weather-v1' as const,
            counts: weatherCounts(weatherGames),
            games: weatherGames,
          },
        }
      : {}),
    ...(starterGames.length
      ? {
          starters: {
            enabled: options.starters === true,
            version: 'starters-v1' as const,
            counts: starterCounts(starterGames),
            games: starterGames,
          },
        }
      : {}),
    oddsSource: source,
    ...(oddsAt ? { oddsAt } : {}),
    ...(options.oddsDay ? { oddsDay: options.oddsDay } : {}),
    title: first?.games?.title ?? '',
    groups: first?.games?.groups ?? [],
    note: first?.games?.note,
    ticketGroups: first?.games?.ticketGroups,
    props: first?.props,
    sports,
  };
}

/** Index the slate after the snapshot. A database failure must not fail the run. */
export async function ingestBestEffort(paths: RunContext['paths']) {
  if (envIs('PARLAY_REVIEW_DB', '0')) return;
  const { ingestAfterSnapshot } = await import('../review/ingest.js');
  await ingestAfterSnapshot(paths);
}

async function persistEvidence(history: string, runId: string, lines: EvidenceLine[]) {
  const file = join(history, runId, 'evidence.jsonl');
  await mkdir(dirname(file), { recursive: true });
  const body = lines.map((line) => JSON.stringify({ decisionId: line.decisionId, evidence: line.evidence })).join('\n');
  await writeAtomic(file, `${body}\n`);
}

async function writeJson(path: string, value: unknown) {
  await mkdir(dirname(path), { recursive: true });
  await writeAtomic(path, `${JSON.stringify(value, null, 2)}\n`);
}

/**
 * Walk the sports and save the boards. Does not open a screen, set an exit code, or own the process lock.
 */
export async function executeSlate(options: ValidatedRunOptions, context: RunContext): Promise<RunOutcome> {
  assertKnownScope(options.scope);
  const previousSource = envRaw('ODDS_SOURCE');
  const sourceSet = options.source !== '';
  if (sourceSet) setEnv('ODDS_SOURCE', options.source);
  setOddsFresh(options.fresh);
  resetBookReads();
  if (options.oddsDay) setOddsReplay(options.oddsDay);
  configureRun({
    signal: context.signal,
    sink: (note) => {
      if (note.level === 'error') console.error(note.message);
      else if (note.message) console.log(note.message);
      context.onProgress?.(note);
    },
  });
  const problems: string[] = [];
  const startedAt = new Date().toISOString();
  beginEvidenceCapture();
  const sports: SavedSport[] = [];
  const weatherGames: SavedWeatherGame[] = [];
  const starterGames: SavedStartersGame[] = [];
  let built = false;
  let failed = false;
  let source = options.source;
  assertRiskAllowed(options.risk);
  // Offline fail-fast for every caller. The CLI asserts earlier, before the
  // run lock; the web worker reaches only this point. An odds= replay reads
  // saved prices only, so it is exempt, as is an already-cancelled run.
  if (!options.oddsDay && !context.signal?.aborted) {
    assertNetworkAllowed(options.model === 'tail-jev' ? 'autojev' : 'typesafe');
  }
  const policy = resolveRiskPolicy(options.risk);
  const remember = async (status: SavedSlate['status'], sport?: string) => {
    if (!built) return;
    const saved = currentSlate(
      sports,
      options,
      context.runId,
      startedAt,
      status,
      source,
      policy,
      context.ranBy,
      weatherGames,
      starterGames,
    );
    await writeJson(context.paths.lastRun, saved);
    await writeJson(`${context.paths.history}/${context.runId}/slate.json`, saved);
    await writeJson(`${context.paths.history}/${context.runId}/manifest.json`, {
      runId: context.runId,
      status,
      options,
      risk: riskBlockOf(policy),
      ...(saved.usageSummary ? { usageSummary: saved.usageSummary } : {}),
      startedAt,
      savedAt: saved.savedAt,
    });
    console.log(`Saved ${context.paths.lastRun}`);
    // A cancelled run's partial save is not a checkpoint covering everything
    // built so far; give it its own stage so progress consumers do not mark
    // in-flight leagues saved.
    info('Checkpoint saved.', {
      stage: status === 'cancelled' ? 'cancelled' : 'checkpoint',
      ...(sport ? { sport } : {}),
    });
  };
  try {
    source = oddsSource();
    const chosen = selectDecisionModel(options.model);
    requireRunKeys(chosen);
    // Book reads already reset per run; evidence memoization resets here too
    // (R04), so a second run in one process rechecks the disk cache, the
    // Eastern-day rollover, and prior failures. The decision breaker starts
    // every run closed (R12).
    resetEvidenceCaches();
    resetDecisionBreaker();
    // Decision-cache refresh is per-run too (R19): reset first, then set it
    // from this run's request, so a CLI decisions=fresh cannot leak into a
    // later web-worker run in the same process.
    resetDecisionCacheRefresh();
    setDecisionRefresh(Boolean(options.decisionsFresh));
    // Usage metering and stage timing are per-run too (R18).
    resetTelemetry();
    resetTiming({ model: chosen });
    // The replay freezes prices only; evidence is still read now (R03).
    info(
      options.oddsDay
        ? `Decisions: ${chosen}. Odds-only replay of prices saved on ${options.oddsDay}; evidence is read now, not as of that day.`
        : `Decisions: ${chosen}.`,
      { stage: 'starting' },
    );
    info(scopeLine(options.scope, options.includeProps), { stage: 'starting' });
    const label = options.oddsDay ?? options.day ?? todayEastern();
    setTimingContext({ day: label });
    for (const sport of SPORTS) {
      throwIfStopped();
      if (!sportWanted(options.scope, sport)) continue;
      if (sport.kind === 'board') {
        if (!wanted(options.scope, sport.label, sport.label)) continue;
        try {
          info(sport.label, { stage: 'league', sport: sport.label, league: sport.label });
          const board = await buildBoard(sport.source, options.oddsDay ?? options.day, {
            includeProps: options.includeProps,
            league: sport.label,
            policy,
            weather: options.weather === true,
            starters: options.starters === true,
          });
          if (board.weatherGames) weatherGames.push(...board.weatherGames);
          if (board.starterGames) starterGames.push(...board.starterGames);
          built = true;
          info(`${sport.label} saved.`, {
            stage: 'league-saved',
            sport: sport.label,
            league: sport.label,
          });
          sports.push({ label: sport.label, games: gamesOf(board), props: board.props });
        } catch (error) {
          if (isCancelled(error)) throw error;
          failed = true;
          const safe = scrubError(error, 'This sport failed.');
          problems.push(safe);
          problem(`${sport.label}: ${safe}`, {
            stage: 'league',
            sport: sport.label,
            league: sport.label,
          });
          sports.push({
            label: sport.label,
            games: { title: sport.label, groups: [], note: safe, availability: 'failed' },
            props: { title: 'Player props', groups: [], note: safe, availability: 'failed' },
          });
        }
        await remember('running', sport.label);
        continue;
      }
      const leagues: SavedLeague[] = [];
      for (const league of sport.leagues) {
        if (!wanted(options.scope, sport.label, league.label)) continue;
        const result = await runLeague(
          league,
          options.oddsDay ?? options.day,
          options.includeProps,
          sport.label,
          policy,
          options.weather === true,
          options.starters === true,
        );
        if (result.weatherGames) weatherGames.push(...result.weatherGames);
        if (result.starterGames) starterGames.push(...result.starterGames);
        built = built || result.built;
        if (!result.built) {
          failed = true;
          if (result.league.games.note) problems.push(result.league.games.note);
        }
        leagues.push(result.league);
      }
      if (leagues.length) sports.push({ label: sport.label, leagues });
      await remember('running', sport.label);
    }

    if (!built) {
      const message = 'No sport produced a board. Left runs/last-run.json unchanged.';
      problem(message, { stage: 'finished' });
      return { status: 'failed', slate: null, message, problems };
    }

    const status = failed ? 'partial' : 'succeeded';
    const saved = currentSlate(
      sports,
      options,
      context.runId,
      startedAt,
      status,
      source,
      policy,
      context.ranBy,
      weatherGames,
      starterGames,
    );
    await remember(status);
    // A scoped save keeps the sports and leagues it skipped from the previous
    // snapshot for this day and model, marked with their origin (R20). The
    // checkpoint above stays this run's own boards.
    const previous =
      saved.scope?.type === 'leagues'
        ? await previousSnapshot(context.paths.snapshots, label, saved.model ?? 'jev')
        : undefined;
    const merged = previous ? mergeScopedSnapshot(previous, saved) : saved;
    const { path, archived } = await timed('snapshot', 'run', () =>
      saveDecisionSnapshot(context.paths.snapshots, label, merged.model ?? 'jev', merged),
    );
    if (archived) console.log(`Archived ${archived}`);
    console.log(`Saved ${path}`);
    info('Snapshot saved.', { stage: 'finished' });
    return { status, slate: merged, message: '', problems };
  } catch (error) {
    if (!isCancelled(error)) throw error;
    const message = 'The run was cancelled. Completed boards were kept.';
    if (built) await remember('cancelled');
    info(message, { stage: 'cancelled' });
    return {
      status: 'cancelled',
      slate: built
        ? currentSlate(
            sports,
            options,
            context.runId,
            startedAt,
            'cancelled',
            source,
            policy,
            context.ranBy,
            weatherGames,
            starterGames,
          )
        : null,
      message,
      problems,
    };
  } finally {
    // End-of-run metering (R18/FI-8): stage times to the timing log, then one
    // usage line and one timing total per sport while the run sink is live.
    const sportTotals = timingSportTotals();
    await flushTimingLog({ model: options.model, day: options.oddsDay ?? options.day ?? '' });
    const usageLine = telemetrySummaryText();
    if (usageLine) info(usageLine, { stage: 'finished' });
    for (const [sport, ms] of sportTotals) {
      info(`Timing ${sport}: ${(ms / 1000).toFixed(1)}s`, { stage: 'finished', sport });
    }
    const evidence = takeEvidenceCapture();
    try {
      if (evidence.length) await persistEvidence(context.paths.history, context.runId, evidence);
      await ingestBestEffort(context.paths);
    } catch (error) {
      console.error(`Review ingest failed: ${scrubError(error, 'Review ingest failed.')}`);
    }
    resetRun();
    setOddsFresh(false);
    resetDecisionCacheRefresh();
    setOddsReplay(null);
    if (sourceSet) {
      if (previousSource === undefined) deleteEnv('ODDS_SOURCE');
      else setEnv('ODDS_SOURCE', previousSource);
    }
  }
}
