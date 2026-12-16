// One JSON line per odds response in gitignored runs/quota.jsonl.
// Eastern time, sport, event id for a prop, cached or live, credits remaining.
// No URL and no key. A write failure does not fail the slate.
import { appendFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { envValue } from '../core/env.js';

export type QuotaSource = 'cached' | 'live';

export type QuotaEntry = {
  time: string;
  zone: 'America/New_York';
  sport: string;
  event?: string;
  source: QuotaSource;
  remaining: number | null;
};

function defaultQuotaFile() {
  const root = envValue('PARLAY_DATA_ROOT');
  if (root) return join(root, 'runs', 'quota.jsonl');
  return fileURLToPath(new URL('../runs/quota.jsonl', import.meta.url));
}

let chain: Promise<void> = Promise.resolve();
let warnedLegacyPath = false;

/** America/New_York wall time as YYYY-MM-DDTHH:MM:SS. */
export function easternClock(when: Date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(when);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  const hour = value('hour') === '24' ? '00' : value('hour');
  return `${value('year')}-${value('month')}-${value('day')}T${hour}:${value('minute')}:${value('second')}`;
}

/** Sport key, plus the event id for a prop request. The request path is not copied into the line. */
export function quotaEntry(
  request: string,
  source: QuotaSource,
  remaining: number | null,
  when = new Date(),
): QuotaEntry {
  const path = request.split('?')[0] ?? '';
  const sport = /\/sports\/([^/]+)/.exec(path)?.[1] ?? 'unknown';
  const event = /\/events\/([^/]+)/.exec(path)?.[1];
  return {
    time: easternClock(when),
    zone: 'America/New_York',
    sport,
    ...(event ? { event } : {}),
    source,
    remaining,
  };
}

/** `0` is off. `1` or `true` uses the default file, or `QUOTA_LOG_PATH` when that is set. A path in `QUOTA_LOG` still writes there and warns once. */
export function quotaLogFile() {
  const flag = envValue('QUOTA_LOG');
  if (flag === '0') return '';
  if (flag && (flag.includes('/') || flag.endsWith('.jsonl'))) {
    if (!warnedLegacyPath) {
      warnedLegacyPath = true;
      console.error('QUOTA_LOG is a file path. Use QUOTA_LOG_PATH for that file, and set QUOTA_LOG=1.');
    }
    return flag;
  }
  const custom = envValue('QUOTA_LOG_PATH');
  const on = flag === '1' || flag === 'true' || flag == null || flag === '';
  if (!on && flag) return custom || (envValue('NODE_TEST_CONTEXT') ? '' : defaultQuotaFile());
  if (custom) return custom;
  if (envValue('NODE_TEST_CONTEXT')) return '';
  return defaultQuotaFile();
}

/** Append one line. QUOTA_LOG=0 turns it off. QUOTA_LOG=1 uses the default file. QUOTA_LOG_PATH picks another file. */
export async function appendQuota(entry: QuotaEntry) {
  const file = quotaLogFile();
  if (!file) return;
  const line = `${JSON.stringify(entry)}\n`;
  const run = chain
    .then(async () => {
      await mkdir(dirname(file), { recursive: true });
      await appendFile(file, line);
    })
    .catch(() => {
      console.error('Quota log was not written.');
    });
  chain = run;
  await run;
}
