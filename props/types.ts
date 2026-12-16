// Player props for one sport. The sport module supplies the markets and the ESPN lookups.
// Lines come from The Odds API event odds (same key as the slate).
// The brief is the player's ESPN game log. No extra account.
import { info } from '../core/progress.js';
import { decisionModel, PROPS_PROMPT_VERSION } from '../decisions/judge.js';
import { type InjuryReading, nameKey } from '../espn/evidence.js';
import type { PlayerRef } from '../espn/players.js';
import { BOOKS, bookLabel } from '../odds/books.js';
import {
  type BookRead,
  buildCoverage,
  isDirectOddsSource,
  type OddsBook,
  type OddsOutcome,
  oddsGet,
  oddsReplayDay,
  oddsRequestSource,
  oddsSource,
  oddsSourceLabel,
} from '../odds/cache.js';
import { scrubText } from '../scripts/scrub.js';
import { implied } from '../shared/parlay-math.js';
import { assertPolicyWithinBounds, type GatePolicy, LEGACY_POLICY } from '../shared/risk.js';
import type { DecisionAction, SavedDecision, SavedTeamMark, SourceCoverage } from '../shared/saved-slate.js';
import { formatConfidence } from '../slate/board/index.js';
import { formatGate } from '../slate/gate-copy.js';
import { mapPool } from '../slate/pool.js';
import { actionFromVerdict, decisionRecord } from '../slate/records.js';
import { kickoffCell } from '../slate/window.js';

// The gates live in shared/risk.ts. Do not copy a number here.

type YesCopy = {
  slip: (who: string, price: string) => string;
  thing: string;
  claim: (player: string, opponent: string, when: string) => string;
};

export type MarketInfo = {
  market: string;
  label: string;
  phrase: string;
  stat: string;
  yes?: YesCopy;
};

export type SlateGame = {
  eventId: string;
  home: string;
  away: string;
  commence: string;
  homeImplied: number;
  awayImplied: number;
};

export type PropCheck = {
  verdict: 'supported' | 'contradicted' | 'unsupported';
  confidence: number;
  status: 'ready' | 'review';
  probabilities?: Partial<Record<'supported' | 'contradicted' | 'unsupported', number>>;
  /** Provider metadata for the call that produced this check (R13). */
  providerModel?: string | null;
  usage?: { inputTokens: number | null; outputTokens: number | null } | null;
  providerConfidence?: number | null;
  executionMs?: number | null;
};

export type Claim = { id: string; claim: string; evidence: string };

export type SideName = 'Over' | 'Under' | 'Yes';

export type Posted = {
  playerName: string;
  point: number | null;
  overPrice: number | null;
  underPrice: number | null;
  yesPrice: number | null;
  book: string;
};

export type Brief = {
  evidence: string;
  blurb: string;
  observedAt: string;
  injury: InjuryReading;
  /** Logged games behind the sentence. Null when ESPN had no log. */
  sampleGames: number | null;
};

/** A take needs this many prior games. The sample gate lives in shared/risk.ts. */

/** One injury lookup sentence. Only a successful, relevant lookup may read as
 *  clean health; a failed or unmatched report says the status is unknown (R02). */

export type QuoteRead = { at: string | null; state: 'cached' | 'live' };

export type YardRow = {
  kind: 'yard';
  eventId: string;
  team: string;
  opponent: string;
  home: boolean;
  commence: string;
  player: PlayerRef;
  info: MarketInfo;
  point: number;
  overPrice: number;
  underPrice: number;
  overId: string;
  underId: string;
  overBrief: Brief;
  underBrief: Brief;
  book: string;
  quote: QuoteRead;
};

export type SingleRow = {
  kind: 'single';
  eventId: string;
  team: string;
  opponent: string;
  home: boolean;
  commence: string;
  player: PlayerRef;
  info: MarketInfo;
  side: SideName;
  point: number | null;
  price: number;
  implied: number;
  id: string;
  extra: boolean;
  brief: Brief;
  book: string;
  quote: QuoteRead;
};

type MissingRow = {
  kind: 'missing';
  team: string;
  /** The game's event id, so the compare key carries the event (R14). */
  eventId: string;
  label: string;
  reason: string;
  commence: string;
  quote: QuoteRead;
};

/** One market's lines for one team: the first book in BOOKS order whose posted
 *  lines match a roster player, with the lines from that one book so Over and
 *  Under stay paired at one book, one player, and one point (R06). */
export type TeamMarket = {
  lines: Posted[];
  /** True when any book posted this market, matched or not. */
  posted: boolean;
};

export type Built = YardRow | SingleRow | MissingRow;

export type PropProfile = {
  sport: string;
  markets: string[];
  core: MarketInfo[];
  extra: MarketInfo[];
  title: string;
  note: string;
  logLabel?: string;
  loadRosters: (teamNames: string[]) => Promise<{
    match: (team: string, player: string) => PlayerRef | null;
    failed: string[];
  }>;
  injuryFor: (teamName: string, playerName: string, kickoffMs?: number) => Promise<InjuryReading>;
  recentStat: (
    player: PlayerRef,
    stat: string,
    phrase: string,
    /** Kickoff instant; log rows at or after it are excluded (R03). */
    cutoff?: number,
  ) => Promise<(side: 'over' | 'under' | 'yes', point: number | null) => { text: string; games: number | null }>;
  allowOneSide?: boolean;
  teamShort?: (name: string) => Promise<string | null>;
  /** ESPN id, abbreviation, and logo href. Opening a saved slate does not call this. */
  teamMark?: (name: string) => Promise<SavedTeamMark | null>;
  realExtra: (option: {
    market: string;
    side: 'Over' | 'Under' | 'Yes';
    posted: { point: number | null };
    ref: PlayerRef;
  }) => boolean;
  featureExtra: (option: { market: string; ref: PlayerRef }, featured: Set<string>) => boolean;
  /** Soccer may leave the featured block. Other sports stay on a featured player, or the kicker. */
  extraFallback?: boolean;
};

export type ExtraOption = {
  implied: number;
  market: string;
  player: string;
  info: MarketInfo;
  posted: Posted;
  ref: PlayerRef;
  side: 'Over' | 'Under' | 'Yes';
  price: number;
};
