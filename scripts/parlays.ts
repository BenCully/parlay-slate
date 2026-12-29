// Builds every sport in sports/index.ts, saves runs/last-run.json and a snapshot, and opens the screen.
// env: TYPESAFE_API_KEY, plus cache settings in .env.settings. Prices come from the books.
// run: npm run slate                              current slate, games that have not kicked off
//      npm run slate -- 2026-11-15                one Eastern calendar day
//      npm run slate -- 2026-11-15 model=jev      TypeSafe through jev-recipes (also the default)
//      npm run slate -- 2026-11-15 model=tail-jev Autojev on the tailnet (model=autojev is the same)
//      npm run slate -- odds=2026-11-15 model=jev prices saved that Eastern day, no live fetch
// npm start with those same arguments does this too. Bare npm start opens the launcher.
import { randomBytes } from 'node:crypto';
import { envValue } from '../core/env.js';
import { assertNetworkAllowed } from '../core/network.js';
import { resolveDataPaths } from '../core/paths.js';
import { assertRiskAllowed, defaultRisk } from '../core/risk-env.js';
import { executeSlate, type RunOutcome } from '../core/run.js';
import { normalizeModelName, readStartArgs, requireRunKeys, selectDecisionModel } from '../decisions/judge.js';
import { scopeFromSportIds } from '../sports/index.js';
import { showSlate } from '../ui/screen.js';
import type { ScreenClose } from '../ui/term.js';
import { isDirectRun } from './entry.js';
import { acquireRunLock } from './lock.js';
import { scrubError } from './scrub.js';

export type RunSlateOptions = {
  day?: string;
  model?: string;
  odds?: string;
  fresh?: boolean;
  /** Bypass and overwrite the exact decision cache (decisions=fresh, R19).
   *  Separate from `fresh`, which refreshes prices only. Default false. */
  decisionsFresh?: boolean;
  /** The risk level chosen by this run request. Omitted runs use the default risk. */
  risk?: number;
  /** Sport and league ids to run (`sports=`). Omitted runs every sport. */
  sports?: string[];
  /** True when launched from the TUI launcher, so the screen hint reads "q returns to launcher" (R17). */
  fromLauncher?: boolean;
  /** False runs Games only, with no Props odds, rosters, or verify calls. Default true. */
  props?: boolean;
  /** Factor venue weather into the evidence. Omitted means off. */
  weather?: boolean;
  /** Append prop hit-rate context to prop evidence. Omitted means off. */
  propContext?: boolean;
  /** Sets ODDS_SOURCE for this run only, then restores the previous value. */
  source?: string;
  /** Cancels the run from outside the signal handlers; tests use this. */
  signal?: AbortSignal;
};

export type SlateRunResult = {
  built: boolean;
  close: ScreenClose;
  message: string;
};

/** Map an engine outcome onto what the launcher and the direct run read. A
 *  cancelled run is not a saved slate: `built` stays false so the launcher
 *  shows the cancel message instead of `Saved the slate.` */
export function slateRunResult(outcome: RunOutcome, close: ScreenClose = 'quit'): SlateRunResult {
  if (outcome.status === 'cancelled') return { built: false, close, message: outcome.message };
  if (outcome.status === 'failed' || !outcome.slate) return { built: false, close, message: outcome.message };
  return { built: true, close, message: '' };
}

export async function runSlate(options: RunSlateOptions = {}): Promise<SlateRunResult> {
  const paths = resolveDataPaths();
  // Validate the scope first: an unknown id fails before keys, lock, or network (R20).
  const scope = options.sports ? scopeFromSportIds(options.sports) : { type: 'all' as const };
  const includeProps = options.props !== false;
  const model = normalizeModelName(options.model ?? 'jev') ?? selectDecisionModel(options.model ?? 'jev');
  // A live run under PARLAY_OFFLINE=1 fails here, before any network call.
  // An odds= replay reads only saved prices; its decision calls still hit
  // the per-call gate in decisions/judge.ts.
  if (!options.odds && !options.signal?.aborted) assertNetworkAllowed(model === 'tail-jev' ? 'autojev' : 'typesafe');
  requireRunKeys(model);
  let release: (() => Promise<void>) | undefined;
  // The signal ends the run: executeSlate writes its cancelled checkpoint and
  // returns, then the finally block releases the owned lock (R12/R21). A second
  // signal still leaves at once, and both signal listeners are removed before
  // control returns to the launcher, so the launcher's own Ctrl-C keeps
  // working instead of arming a bare process.exit.
  const controller = new AbortController();
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener('abort', () => controller.abort(), { once: true });
  }
  const onSecondSignal = () => process.exit(130);
  const onSigint = () => {
    controller.abort();
    process.once('SIGINT', onSecondSignal);
    process.once('SIGTERM', onSecondSignal);
  };
  let listening = false;
  try {
    release = await acquireRunLock(paths.runs);
    process.once('SIGINT', onSigint);
    process.once('SIGTERM', onSigint);
    listening = true;
    const requestedRisk = options.risk ?? defaultRisk();
    assertRiskAllowed(requestedRisk);
    const outcome = await executeSlate(
      {
        mode: options.odds ? 'odds-replay' : options.day ? 'day' : 'current',
        ...(options.day ? { day: options.day } : {}),
        ...(options.odds ? { oddsDay: options.odds } : {}),
        model,
        source: options.source ?? (envValue('ODDS_SOURCE') || 'books'),
        scope,
        includeProps,
        fresh: Boolean(options.fresh),
        ...(options.decisionsFresh ? { decisionsFresh: true } : {}),
        ...(options.weather ? { weather: true } : {}),
        ...(options.propContext ? { propContext: true } : {}),
        risk: requestedRisk,
      },
      {
        paths,
        runId: `run_${randomBytes(16).toString('hex')}`,
        signal: controller.signal,
      },
    );
    if (outcome.status === 'succeeded' && outcome.slate) {
      process.off('SIGINT', onSigint);
      process.off('SIGTERM', onSigint);
      listening = false;
      const close = await showSlate(outcome.slate, { fromLauncher: Boolean(options.fromLauncher) });
      return { built: true, close, message: '' };
    }
    const result = slateRunResult(outcome);
    if (outcome.status === 'cancelled') process.exitCode = 130;
    else process.exitCode = 1;
    return result;
  } finally {
    if (listening) {
      process.off('SIGINT', onSigint);
      process.off('SIGTERM', onSigint);
    }
    // The second-signal exit handlers must not outlive the run: a stale one
    // would make the launcher's next Ctrl-C exit hard before the alt screen
    // can close. `off` also removes a `once` listener that never fired.
    process.off('SIGINT', onSecondSignal);
    process.off('SIGTERM', onSecondSignal);
    if (release) await release();
  }
}

if (isDirectRun(import.meta.url)) {
  let args: ReturnType<typeof readStartArgs>;
  try {
    args = readStartArgs(process.argv.slice(2));
  } catch (error) {
    console.error(scrubError(error, 'Bad arguments.'));
    process.exit(1);
  }
  runSlate({
    day: args.day,
    model: args.model,
    odds: args.odds,
    fresh: args.fresh,
    risk: args.risk,
    ...(args.decisionsFresh ? { decisionsFresh: true } : {}),
    ...(args.sports ? { sports: args.sports } : {}),
    ...(args.props != null ? { props: args.props } : {}),
    ...(args.weather ? { weather: true } : {}),
    ...(args.propContext ? { propContext: true } : {}),
  }).catch((error) => {
    console.error(scrubError(error, 'The slate failed.'));
    process.exit(1);
  });
}
