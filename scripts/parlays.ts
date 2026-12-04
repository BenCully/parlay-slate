// Builds every sport in sports/index.ts, saves runs/last-run.json and a snapshot, and opens the screen.
// env: TYPESAFE_API_KEY, plus cache settings in .env.settings. Prices come from the books.
// run: npm run slate                              current slate, games that have not kicked off
//      npm run slate -- 2026-11-15                one Eastern calendar day
//      npm run slate -- 2026-11-15 model=jev      TypeSafe through jev-recipes (also the default)
//      npm run slate -- 2026-11-15 model=tail-jev Autojev on the tailnet (model=autojev is the same)
//      npm run slate -- odds=2026-11-15 model=jev prices saved that Eastern day, no live fetch
// npm start with those same arguments does this too. Bare npm start opens the launcher.
import { randomBytes } from 'node:crypto';
import { executeSlate } from '../core/run.js';
import { resolveDataPaths } from '../core/paths.js';
import { readStartArgs, requireRunKeys, selectDecisionModel, normalizeModelName } from '../decisions/judge.js';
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
  /** Sets ODDS_SOURCE for this run only, then restores the previous value. */
  source?: string;
};

export type SlateRunResult = {
  built: boolean;
  close: ScreenClose;
  message: string;
};

export async function runSlate(options: RunSlateOptions = {}): Promise<SlateRunResult> {
  const paths = resolveDataPaths();
  const model = normalizeModelName(options.model ?? 'jev') ?? selectDecisionModel(options.model ?? 'jev');
  requireRunKeys(model);
  let release: (() => Promise<void>) | undefined;
  // The signal ends the run: executeSlate writes its cancelled checkpoint and
  // returns, then the finally block releases the owned lock (R12/R21). The old
  // immediate exit skipped the checkpoint. A second signal still leaves at
  // once.
  const controller = new AbortController();
  const onSigint = () => {
    controller.abort();
    process.once('SIGINT', () => process.exit(130));
    process.once('SIGTERM', () => process.exit(130));
  };
  let listening = false;
  try {
    release = await acquireRunLock(paths.runs);
    process.once('SIGINT', onSigint);
    process.once('SIGTERM', onSigint);
    listening = true;
    const outcome = await executeSlate({
      mode: options.odds ? 'odds-replay' : options.day ? 'day' : 'current',
      ...(options.day ? { day: options.day } : {}),
      ...(options.odds ? { oddsDay: options.odds } : {}),
      model,
      source: options.source ?? (process.env.ODDS_SOURCE?.trim() || 'books'),
      scope: { type: 'all' },
      includeProps: true,
      fresh: Boolean(options.fresh),
    }, {
      paths,
      runId: `run_${randomBytes(16).toString('hex')}`,
      signal: controller.signal,
    });
    if (outcome.status === 'cancelled') {
      process.exitCode = 130;
      return { built: Boolean(outcome.slate), close: 'quit', message: outcome.message };
    }
    if (outcome.status === 'failed' || !outcome.slate) {
      process.exitCode = 1;
      return { built: false, close: 'quit', message: outcome.message };
    }
    process.off('SIGINT', onSigint);
    process.off('SIGTERM', onSigint);
    listening = false;
    const close = await showSlate(outcome.slate);
    return { built: true, close, message: '' };
  } finally {
    if (listening) {
      process.off('SIGINT', onSigint);
      process.off('SIGTERM', onSigint);
    }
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
  runSlate({ day: args.day, model: args.model, odds: args.odds, fresh: args.fresh }).catch((error) => {
    console.error(scrubError(error, 'The slate failed.'));
    process.exit(1);
  });
}
