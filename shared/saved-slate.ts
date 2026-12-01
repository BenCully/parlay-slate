/** Browser-safe saved slate. The terminal screen imports these types and still renders them. */

export type DecisionAction = 'take' | 'lean' | 'pass' | 'no-call' | 'no-line' | 'dropped';

/** ESPN identity copied onto a decision when the team list matched. Older saves omit it. */
export type SavedTeamMark = {
  espnId: string;
  abbr: string;
  /** Logo href from the ESPN team payload. Null when that payload had none. */
  logo: string | null;
};

export type SavedDecision = {
  id: string;
  eventId: string;
  market: 'moneyline' | 'spread' | 'total' | 'prop';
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
};

export type SavedTicketLeg = {
  decisionId: string | null;
  eventId: string | null;
  team: string;
  book: string | null;
  americanPrice: number | null;
  kickoff: string | null;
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

export type BoardAvailability = 'ready' | 'empty' | 'failed';

export type SavedProps = {
  title: string;
  groups: string[][][];
  note?: string;
  decisions?: SavedDecision[];
  availability?: BoardAvailability;
};

export type SavedBoard = SavedProps & {
  ticketGroups?: string[][][];
  tickets?: SavedTicket[];
  /** When these games prices were read. Absent on an older save. */
  oddsAt?: string;
  cached?: boolean;
};

export type SavedLeague = {
  label: string;
  short?: string;
  games: SavedBoard;
  props: SavedBoard;
};

export type SavedSport = {
  label: string;
  leagues?: SavedLeague[];
  games?: SavedBoard;
  props?: SavedBoard;
};

export type RunFileStatus = 'running' | 'succeeded' | 'partial' | 'failed' | 'cancelled' | 'interrupted';

export type SavedSlate = {
  savedAt: string;
  /** Present on saves written by the headless engine. Older files omit it. */
  schemaVersion?: 1;
  runId?: string;
  status?: RunFileStatus;
  startedAt?: string;
  model?: string;
  /** Price source that filled this slate. Absent on an older save. An unknown id leaves the header blank. */
  oddsSource?: string;
  /** Eastern day whose saved odds were replayed. Absent on a live run. */
  oddsDay?: string;
  /** Latest games-odds read across the sports in this save. Absent on an older save. */
  oddsAt?: string;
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
    leagues: [{
      label: 'NFL',
      short: 'NFL',
      games: sport.games ?? { title: 'NFL', groups: [], note: 'No games in this save.' },
      props: sport.props ?? { title: 'Player props', groups: [] },
    }],
  };
}

function withNcaa(sport: SavedSport): SavedSport {
  if (sport.label !== 'Football' || !sport.leagues) return sport;
  if (sport.leagues.some((league) => league.label === 'NCAA')) return sport;
  return {
    ...sport,
    leagues: [...sport.leagues, {
      label: 'NCAA',
      short: 'NCAA',
      games: { title: 'NCAA', groups: [], note: ncaaMissing },
      props: { title: 'Player props', groups: [], note: ncaaMissing },
    }],
  };
}

/** Football wrapping used by the terminal and the browser. Old top-level NFL saves become Football / NFL. */
export function sportsOf(saved: SavedSlate): SavedSport[] {
  return (saved.sports?.length ? saved.sports : [legacySport(saved)]).map((sport) => withNcaa(asFootball(sport)));
}

export function rowsHaveDate(groups: string[][][]) {
  return groups.some((group) => group.some((row) => row.length >= 7));
}
