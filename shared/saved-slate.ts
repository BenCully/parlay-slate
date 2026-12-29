/** Browser-safe saved slate. The terminal screen imports these types and still renders them. */

export type DecisionAction = 'take' | 'lean' | 'pass' | 'no-call' | 'no-line' | 'dropped';

/** ESPN identity copied onto a decision when the team list matched. Older saves omit it. */
export type SavedTeamMark = {
  espnId: string;
  abbr: string;
  /** Logo href from the ESPN team payload. Null when that payload had none. */
  logo: string | null;
};

/** One alternative quote for the same selection, from a book that did not win the row. */
export type SavedQuoteAlt = {
  market: 'moneyline' | 'spread' | 'total';
  side: string;
  book: string;
  americanPrice: number;
  point: number | null;
};

/** Resolved gate values for a run's risk policy. */
type SavedGatePolicy = {
  minImplied: number;
  rerankMin: number;
  rerankTopK: number;
  verifyMin: number;
  ticketSizes: number[];
  maxTickets: number;
  propMinSampleGames: number;
};

/** The run's level and resolved gates, recorded on the slate and manifest. */
export type SavedRisk = {
  level: number;
  policyVersion: string;
  gates: SavedGatePolicy;
};

/** The gate values a decision was judged against. Props skip rerank, so those two stay null there. */
type SavedGates = {
  favoriteMin?: number | null;
  rerankMin: number | null;
  topK: number | null;
  verifyMin: number;
  ticketSizes?: number[] | null;
  maxTickets?: number | null;
  propMinSampleGames?: number | null;
};

/** Token usage the provider reported. Null when the provider did not report it. */
type SavedUsage = {
  inputTokens: number | null;
  outputTokens: number | null;
};

/**
 * Run-level provider usage, aggregated once per chargeable request (R18).
 * Token totals sum only the requests that reported those tokens; a request
 * with unknown usage counts in `unknownCount` and is never zero-filled.
 * Cache hits are counted apart: they made no provider request.
 */
export type SavedUsageSummary = {
  at: string;
  requests: number;
  failures: number;
  unknownCount: number;
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
  cacheHits: number;
  cacheMisses: number;
  cacheBypasses: number;
  byStage: Record<
    string,
    {
      requests: number;
      failures: number;
      unknownCount: number;
      inputTokens: number;
      outputTokens: number;
      durationMs: number;
    }
  >;
};

export type SavedDecision = {
  id: string;
  eventId: string;
  market: 'moneyline' | 'spread' | 'total' | 'prop';
  /**
   * Odds market key for a prop, or win | top2 | podium for Formula 1.
   * Absent on an older save. The importer still parses the decision id.
   */
  marketKey?: string | null;
  matchup: string;
  team: string;
  opponent: string;
  player: string | null;
  side: string | null;
  point: number | null;
  kickoff: string;
  book: string | null;
  americanPrice: number | null;
  implied: number | null;
  action: DecisionAction;
  actionLabel: string;
  slip: string;
  comment: string;
  relevance: number | null;
  verdict: 'supported' | 'contradicted' | 'unsupported' | null;
  /** Confidence that the verdict is supported by the stored evidence. Not a win probability. */
  confidence: number | null;
  eligibility: string;
  evidenceHash: string | null;
  warning: string | null;
  /** Picked team. Absent on an older save. */
  teamMark?: SavedTeamMark;
  /** The other side. Absent on an older save, and absent when the row has no opponent. */
  opponentMark?: SavedTeamMark;
  /**
   * Provenance recorded since schemaVersion 1. Every field is optional so an
   * older save still opens, and a row that cannot be judged leaves it off.
   * No key and no private URL is ever stored here.
   */
  sport?: string;
  league?: string | null;
  /** When the prices on this row were read. Null when the row has no quote. */
  quoteAt?: string | null;
  /** Whether that read came from the odds cache or the book. */
  quoteState?: 'cached' | 'live' | null;
  /** Other books' quotes for the same selection, in book order. */
  quotedAlternatives?: SavedQuoteAlt[];
  /** When the evidence text was read. Separate from the kickoff and the cutoff. */
  evidenceObservedAt?: string | null;
  /** Observations at or after this instant are excluded from the evidence. Null when there is no cutoff. */
  evidenceCutoff?: string | null;
  /** Decision model that judged this row: jev or tail-jev. */
  provider?: string | null;
  /** The model version the provider returned, when it sent one. */
  providerModel?: string | null;
  /** Recipe or prompt version behind the questions. Old decisions do not reuse a new prompt. */
  promptVersion?: string | null;
  /** Full verdict probabilities from the verify call. */
  probabilities?: Record<string, number> | null;
  /** The probability of the option that was chosen. */
  chosenProbability?: number | null;
  /** A separate confidence field the provider sent, when one was sent. Never read as a win probability. */
  providerConfidence?: number | null;
  /** Why rerank left the row out: under the rerank gate, or outside the rerank top count. */
  dropReason?: 'gate' | 'cap' | null;
  /** The gate values in force when this row was judged. */
  gates?: SavedGates;
  /** Where a derived decision came from, for example `spread-flip`. */
  derivedFrom?: string | null;
  /** Hash of the decision inputs: provider, prompt version, claim, and evidence. */
  inputHash?: string | null;
  /** How long the provider call that produced this row took. */
  executionMs?: number | null;
  /** Token usage the provider reported for this row. */
  usage?: SavedUsage | null;
};

export type SavedTicketLeg = {
  decisionId: string | null;
  eventId: string | null;
  team: string;
  book: string | null;
  americanPrice: number | null;
  kickoff: string | null;
  /** When this leg's price was read. Absent on older saves. */
  quoteAt?: string | null;
  /** Formula 1 bet phrase for this leg, such as "to finish top 2". Absent on older saves and on non-outright legs. */
  phrase?: string | null;
  /** Present when the slate copied an ESPN team mark onto this leg. */
  teamMark?: SavedTeamMark;
};

export type SavedTicket = {
  id: string;
  legs: SavedTicketLeg[];
  /** Product of vig-included market probabilities. Not a calibrated hit probability. */
  marketProduct: number;
  /** Product of the legs' decimal prices. Not a sportsbook parlay quote. */
  decimalProduct: number;
  assumptions: string[];
  comment: string;
};

type BoardAvailability = 'ready' | 'empty' | 'failed';

/**
 * How one board's prices were read (R15/R22). The configured source is what the
 * run asked for; the books lists name every book that was attempted, grouped by
 * what happened. Reasons are sanitized sentences: no request URL and no key.
 * Absent on older saves, and on boards that failed before a read was attempted.
 */
export type SourceCoverage = {
  /** Source id the run was configured with, for example books or fanduel. */
  configured: string;
  /** Source that actually filled this board, for example FanDuel on Formula 1 when the run is books. */
  used: string | null;
  /** Every book label that was tried, in book order. */
  attempted: string[];
  /** Books that returned this league or event with prices. */
  answered: string[];
  /** Books that returned a successful response with nothing priced. */
  empty: string[];
  /** Books with no integration for this league, so nothing was requested. */
  unsupported: string[];
  /** Books whose read threw. */
  failed: string[];
  /** Sanitized first failure or emptiness reason, when there was one. */
  reason: string | null;
  /** When this read happened. */
  at: string;
};

export type SavedProps = {
  title: string;
  groups: string[][][];
  note?: string;
  decisions?: SavedDecision[];
  availability?: BoardAvailability;
  /** How the prices behind this tab were read (R15). Absent on an older save. */
  sourceCoverage?: SourceCoverage;
  /** When these prop prices were read. Absent on an older save. */
  oddsAt?: string;
  cached?: boolean;
};

export type SavedBoard = SavedProps & {
  ticketGroups?: string[][][];
  tickets?: SavedTicket[];
  /** Derived decisions such as spread flips, kept out of the row-aligned `decisions` array. */
  derivedDecisions?: SavedDecision[];
  /** When these games prices were read. Absent on an older save. */
  oddsAt?: string;
  cached?: boolean;
};

/** One league a scoped run asked for (R20). */
type SavedScopeLeague = {
  sport: string;
  league: string;
};

/** The scope a save was built under. Persisted only on a scoped save, so a
 *  full save stays absent and older saves read as full runs. A scoped save
 *  may still hold retained sports and leagues from an earlier run; those
 *  entries carry `fromSavedAt`/`fromRunId` instead of the new run's stamps. */
type SavedScope = { type: 'all' } | { type: 'leagues'; leagues: SavedScopeLeague[] };

export type SavedLeague = {
  label: string;
  short?: string;
  games: SavedBoard;
  props: SavedBoard;
  /** When the run that built this league saved. Present only when a scoped
   *  save retained this league from an earlier run (R20). */
  fromSavedAt?: string;
  /** The run that built this league. Present with `fromSavedAt` on a retained league. */
  fromRunId?: string;
};

export type SavedSport = {
  label: string;
  leagues?: SavedLeague[];
  games?: SavedBoard;
  props?: SavedBoard;
  /** When the run that built this sport saved. Present only when a scoped
   *  save retained this whole sport from an earlier run (R20). */
  fromSavedAt?: string;
  /** The run that built this sport. Present with `fromSavedAt` on a retained sport. */
  fromRunId?: string;
};

type WeatherGameStatus = 'used' | 'not-applicable' | 'unavailable';

export type WeatherReason =
  | 'indoor'
  | 'retractable-roof'
  | 'venue-not-found'
  | 'no-coordinates'
  | 'beyond-horizon'
  | 'fetch-failed'
  | 'no-venue'
  | 'offline';

export type WeatherValues = {
  /** Temperature at the kickoff hour, whole °F. */
  tempF: number | null;
  tempFMin: number | null;
  tempFMax: number | null;
  windMphMax: number | null;
  gustMphMax: number | null;
  windDirDeg: number | null;
  precipInTotal: number | null;
  precipProbMax: number | null;
  snowInTotal: number | null;
  humidityPct: number | null;
  feelsLikeFMin: number | null;
  feelsLikeFMax: number | null;
  cloudCoverPct: number | null;
  conditions: string | null;
  /** Sunset in the venue's local time, such as "4:23 PM". */
  sunset: string | null;
  sunsetDuringGame: boolean | null;
};

/** One game's weather on a run that asked for it. Absent fields stay off older saves. */
export type SavedWeatherGame = {
  eventId: string;
  league: string;
  venueId: string | null;
  venueName: string | null;
  coordsSource: 'table' | 'city' | null;
  status: WeatherGameStatus;
  reason?: WeatherReason;
  kind?: 'forecast' | 'archived';
  provider?: 'open-meteo' | 'nws' | 'met-norway';
  fetchedAt?: string;
  timezone?: string | null;
  values?: WeatherValues;
  /** The sentence appended to the evidence, or null when nothing was appended. */
  sentence: string | null;
};

export type SavedWeather = {
  enabled: boolean;
  version: 'weather-v1';
  counts: { used: number; notApplicable: number; unavailable: number };
  games: SavedWeatherGame[];
};

export type SavedStarter = {
  side: 'home' | 'away';
  name: string;
  status: 'confirmed' | 'expected' | 'probable' | 'unknown';
  era?: number | null;
  savePct?: number | null;
  goalsAgainstAvg?: number | null;
  wins?: number | null;
  losses?: number | null;
};

/** One NHL or MLB game's starters. Absent on other sports and on older saves. */
export type SavedStartersGame = {
  eventId: string;
  league: string;
  status: 'used' | 'unavailable';
  reason?: 'fetch-failed' | 'offline' | 'no-scoreboard';
  starters?: SavedStarter[];
  /** Appended to the evidence only when the run asked for starters. Null otherwise. */
  sentence: string | null;
};

/**
 * Goalies and probable pitchers saved for the slate. `enabled` is the evidence
 * toggle. The block is still present when display ran and evidence was off.
 * Absent when PARLAY_STARTERS=0 skipped the reads, and on older saves.
 */
export type SavedStarters = {
  enabled: boolean;
  version: 'starters-v1';
  counts: { used: number; unavailable: number };
  games: SavedStartersGame[];
};

export type RunFileStatus = 'running' | 'succeeded' | 'partial' | 'failed' | 'cancelled' | 'interrupted';

/** Who started the run. Older saves and command-line runs omit it. */
export type RunActor = {
  userId: string;
  displayName: string | null;
};

export type SavedSlate = {
  savedAt: string;
  /** Present on saves written by the headless engine. Older files omit it. */
  schemaVersion?: 1;
  runId?: string;
  status?: RunFileStatus;
  startedAt?: string;
  /** Signed-in account that started the run. Absent on older saves and on CLI runs. */
  ranBy?: RunActor;
  model?: string;
  /** The run's risk level and resolved gates. Absent on a save from before levels existed. */
  risk?: SavedRisk;
  /** Price source that filled this slate. Absent on an older save. An unknown id leaves the header blank. */
  oddsSource?: string;
  /** Eastern day whose saved odds were replayed. Absent on a live run. */
  oddsDay?: string;
  /** Latest games-odds read across the sports in this save. Absent on an older save. */
  oddsAt?: string;
  /** Provider usage for the run that wrote this save (R18). Absent on older saves and on runs with no provider request. */
  usageSummary?: SavedUsageSummary;
  /** Scope this save was built under (R20). Absent on a full run and on older saves. */
  scope?: SavedScope;
  /** Weather factored into the evidence. Absent when the toggle was off and on older saves. */
  weather?: SavedWeather;
  /** NHL goalies and MLB probable pitchers. Absent when those reads were skipped, and on older saves. */
  starters?: SavedStarters;
  title: string;
  groups: string[][][];
  note?: string;
  ticketGroups?: string[][][];
  props?: SavedProps;
  sports?: SavedSport[];
};

const ncaaMissing = 'NCAA lines are not in this save. Run npm start to load the current college week.';

function legacySport(saved: SavedSlate): SavedSport {
  return {
    label: 'NFL',
    games: {
      title: saved.title,
      groups: saved.groups,
      note: saved.note,
      ticketGroups: saved.ticketGroups,
    },
    props: saved.props ?? { title: 'Player props', groups: [] },
  };
}

function asFootball(sport: SavedSport): SavedSport {
  if (sport.label !== 'NFL' || sport.leagues?.length) return sport;
  return {
    label: 'Football',
    leagues: [
      {
        label: 'NFL',
        short: 'NFL',
        games: sport.games ?? { title: 'NFL', groups: [], note: 'No games in this save.' },
        props: sport.props ?? { title: 'Player props', groups: [] },
      },
    ],
  };
}

function withNcaa(sport: SavedSport): SavedSport {
  if (sport.label !== 'Football' || !sport.leagues) return sport;
  if (sport.leagues.some((league) => league.label === 'NCAA')) return sport;
  return {
    ...sport,
    leagues: [
      ...sport.leagues,
      {
        label: 'NCAA',
        short: 'NCAA',
        games: { title: 'NCAA', groups: [], note: ncaaMissing },
        props: { title: 'Player props', groups: [], note: ncaaMissing },
      },
    ],
  };
}

/** Football wrapping used by the terminal and the browser. Old top-level NFL saves become Football / NFL. */
export function sportsOf(saved: SavedSlate): SavedSport[] {
  return (saved.sports?.length ? saved.sports : [legacySport(saved)]).map((sport) => withNcaa(asFootball(sport)));
}

export function rowsHaveDate(groups: string[][][]) {
  return groups.some((group) => group.some((row) => row.length >= 7));
}
