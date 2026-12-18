// Championship form for one Formula 1 driver. ESPN's standings page, no key.
// A miss leaves a short brief so the race still reaches the decision model.
import { assertNetworkAllowed } from '../../core/network.js';
import { linkedTimeout, rethrowIfStopped } from '../../core/progress.js';
import { readEspnCacheStamped, writeEspnCache } from '../../espn/cache.js';
import { type EvidenceLeg, type GameBrief, nameKey, type SideBrief } from '../../espn/evidence.js';
import { registerEvidenceReset } from '../../espn/runtime.js';

const STANDINGS = 'https://site.api.espn.com/apis/v2/sports/racing/f1/standings';
const TIMEOUT_MS = 10_000;

export type DriverLine = {
  name: string;
  rank: string;
  points: string;
  recent: string[];
};

type StandingStat = { name?: string; displayValue?: string; played?: boolean };

function listWords(values: string[]) {
  if (values.length <= 1) return values[0] ?? '';
  if (values.length === 2) return `${values[0]} and ${values[1]}`;
  return `${values.slice(0, -1).join(', ')}, and ${values.at(-1)}`;
}

function statValue(stats: StandingStat[], name: string) {
  return stats.find((stat) => stat.name === name)?.displayValue?.trim() ?? '';
}

/** One driver row from the ESPN standings payload, or null when the row has no name. */
export function driverLine(entry: unknown): DriverLine | null {
  if (!entry || typeof entry !== 'object') return null;
  const row = entry as { athlete?: { displayName?: string }; stats?: StandingStat[] };
  const name = row.athlete?.displayName?.trim() ?? '';
  if (!name) return null;
  const stats = Array.isArray(row.stats) ? row.stats : [];
  const recent = stats
    .filter((stat) => stat.played === true)
    .slice(-5)
    .map((stat) => {
      const value = stat.displayValue?.trim() ?? '';
      return value && value !== '-' ? value : 'DNF';
    });
  return {
    name,
    rank: statValue(stats, 'rank'),
    points: statValue(stats, 'championshipPts'),
    recent,
  };
}

/** The championship year from the payload, or an empty string when the payload
 *  does not carry one. Nothing is asserted about a year that was not read (R23). */
export function standingsSeason(body: unknown) {
  const year = (body as { season?: { year?: unknown } } | null)?.season?.year;
  const value = typeof year === 'number' ? String(year) : typeof year === 'string' && /^\d{4}$/.test(year) ? year : '';
  return value;
}

export function driverLines(body: unknown): DriverLine[] {
  const children =
    (
      body as {
        children?: { abbreviation?: string; name?: string; standings?: { entries?: unknown[] } }[];
      } | null
    )?.children ?? [];
  const drivers = children.find((child) => child.abbreviation === 'Driver' || child.name === 'Driver Standings');
  return (drivers?.standings?.entries ?? []).map(driverLine).filter((line): line is DriverLine => line != null);
}

/** Exact championship name, then one unique partial match. */
export function matchDriver(lines: DriverLine[], name: string) {
  const key = nameKey(name);
  if (!key) return undefined;
  const exact = lines.filter((line) => nameKey(line.name) === key);
  if (exact.length === 1) return exact[0];
  if (key.length < 4) return undefined;
  const contains = lines.filter((line) => {
    const other = nameKey(line.name);
    return other.includes(key) || key.includes(other);
  });
  return contains.length === 1 ? contains[0] : undefined;
}

/** The brief the decision model reads. Recent numbers are championship points, not finishing places. */
export function describeDriver(
  driver: string,
  line: DriverLine | undefined,
  phrase: string,
  race: string,
  season = '',
  readAt: string | null = null,
) {
  void phrase;
  // The evidence is factual only. The proposed finish lives in the claim, so
  // the text names the race without asserting the bet (R01).
  const raceContext = `The race is the ${race}.`;
  if (!line) return `ESPN has no championship line for ${driver}. ${raceContext}`;
  const place = line.rank ? `P${line.rank}` : 'unranked';
  const points = line.points ? `${line.points} points` : 'no points listed';
  const recent = line.recent.length
    ? `Last five races scored ${listWords(line.recent)} points.`
    : 'ESPN lists no finished races.';
  // The season is the payload's own year; a provenance stamp shows when the
  // standings were read (R23).
  const championship = season ? `the ${season} championship` : 'the championship';
  const provenance = readAt
    ? ` Standings read ${new Date(readAt).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: 'h12' })} Eastern.`
    : '';
  return `${line.name} is ${place} in ${championship} with ${points}. ${recent}${provenance} ${raceContext}`;
}

function side(name: string, record: string, short?: string): SideBrief {
  return {
    name,
    short: short ?? name.split(' ').at(-1) ?? name,
    record,
    rest: 'this race weekend',
    // Formula 1 keeps no injury report; the row must not read as one (R02).
    injury: 'no injury report is kept for drivers',
    margin: null,
    scored: null,
    allowed: null,
  };
}

type StandingRead = { lines: DriverLine[]; season: string; readAt: string | null };

let pending: Promise<StandingRead> | undefined;

// Run-scoped memoization (R04): the next run rechecks the disk cache instead
// of holding this run's standings read for the process life. A failed read
// already evicts itself; a successful one is cleared here.
registerEvidenceReset(() => {
  pending = undefined;
});

async function loadDrivers() {
  if (pending) return pending;
  pending = fetchDrivers().catch((error) => {
    pending = undefined;
    throw error;
  });
  return pending;
}

async function fetchDrivers(): Promise<StandingRead> {
  const cached = await readEspnCacheStamped(STANDINGS, 'day');
  if (cached !== undefined) {
    return {
      lines: driverLines(cached.body),
      season: standingsSeason(cached.body),
      readAt: cached.savedAt,
    };
  }
  let res: Response;
  try {
    assertNetworkAllowed('espn');
    res = await fetch(STANDINGS, { signal: linkedTimeout(TIMEOUT_MS) });
  } catch (error) {
    rethrowIfStopped(error);
    const name = error instanceof Error ? error.name : '';
    console.error(
      name === 'TimeoutError' || name === 'AbortError'
        ? 'ESPN Formula 1 standings timed out.'
        : 'ESPN Formula 1 standings did not answer.',
    );
    return { lines: [], season: '', readAt: null };
  }
  if (!res.ok) {
    console.error(`ESPN Formula 1 standings returned ${res.status}.`);
    return { lines: [], season: '', readAt: null };
  }
  const body = await res.json();
  await writeEspnCache(STANDINGS, body);
  return {
    lines: driverLines(body),
    season: standingsSeason(body),
    readAt: new Date().toISOString(),
  };
}

export async function getBrief(leg: EvidenceLeg): Promise<GameBrief> {
  const phrase = leg.phrase?.trim() || 'to win the race';
  const race = leg.opponent.trim() || 'the race';
  let standing: StandingRead = { lines: [], season: '', readAt: null };
  try {
    standing = await loadDrivers();
  } catch {
    standing = { lines: [], season: '', readAt: null };
  }
  const line = matchDriver(standing.lines, leg.team);
  const text = describeDriver(leg.team, line, phrase, race, standing.season, standing.readAt);
  // A replayed race cannot read championship standings as of that race day.
  const historical = Date.parse(leg.commence) <= Date.now();
  const labeled = historical ? `${text} Standings are current, not as of the race.` : text;
  const record = line?.rank ? `P${line.rank}${line.points ? `, ${line.points} points` : ''}` : 'no championship line';
  return {
    text: labeled,
    pick: side(leg.team, record),
    opponent: side(race, 'the rest of the grid', race),
  };
}
