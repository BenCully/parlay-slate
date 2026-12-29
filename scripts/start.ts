// Bare `npm start` opens the launcher. Slate arguments run the slate directly.
import { readStartArgs } from '../decisions/judge.js';
import { launchTui } from '../ui/tui/launch.js';
import { classifyStart } from './route.js';
import { scrubError } from './scrub.js';

const route = classifyStart(process.argv.slice(2));

async function direct(args: string[]) {
  const { runSlate } = await import('./parlays.js');
  const parsed = readStartArgs(args);
  await runSlate({
    day: parsed.day,
    model: parsed.model,
    odds: parsed.odds,
    fresh: parsed.fresh,
    risk: parsed.risk,
    ...(parsed.decisionsFresh ? { decisionsFresh: true } : {}),
    ...(parsed.sports ? { sports: parsed.sports } : {}),
    ...(parsed.props != null ? { props: parsed.props } : {}),
    ...(parsed.weather ? { weather: true } : {}),
    ...(parsed.propContext ? { propContext: true } : {}),
  });
}

const opening =
  route.mode === 'slate' || !process.stdin.isTTY || !process.stdout.isTTY
    ? // The arguments still go through readStartArgs, so an unknown option fails
      // before any key check, lock, network, or model call (R09).
      direct(route.mode === 'slate' ? route.args : route.prefill)
    : launchTui({ splash: route.splash, prefill: route.prefill });

opening.catch((error) => {
  console.error(scrubError(error, 'The slate failed.'));
  process.exit(1);
});
