// Read structured decisions and tickets out of a saved slate. The saved JSON
// is the source of truth: rows come from the recorded `decisions` (and
// `derivedDecisions`) arrays, never from parsing rendered Slip strings.
import { type SavedBoard, type SavedSlate, type SavedTicket, sportsOf } from '../shared/saved-slate.js';
import type { SettleDecision } from './settlement.js';

export type CollectedDecision = SettleDecision & {
  id: string;
  eventId: string;
  matchup: string;
  player: string | null;
  book: string | null;
  americanPrice: number | null;
  implied: number | null;
  kickoff: string;
  slip: string;
  action: string;
  comment: string;
  confidence: number | null;
  verdict: string | null;
  quoteAt: string | null;
  inputHash: string | null;
  provider: string | null;
  promptVersion: string | null;
  derivedFrom: string | null;
  /** Parent tab label of the board this row came from, such as Football. */
  sportLabel: string;
  /** League label within that tab, or null on a single-board sport. */
  leagueLabel: string | null;
  raw: unknown;
};

export type CollectedTicket = {
  ticket: SavedTicket;
  sportLabel: string;
  leagueLabel: string | null;
};

export type CollectedSlate = {
  decisions: CollectedDecision[];
  tickets: CollectedTicket[];
};

function decisionRow(row: Record<string, unknown>, sportLabel: string, leagueLabel: string | null): CollectedDecision {
  const text = (value: unknown) => (typeof value === 'string' ? value : null);
  const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
  const marks = (value: unknown) => {
    const mark = value && typeof value === 'object' ? (value as { espnId?: unknown }).espnId : null;
    return typeof mark === 'string' ? mark : null;
  };
  return {
    id: text(row.id) ?? '',
    eventId: text(row.eventId) ?? '',
    market: text(row.market) ?? '',
    marketKey: text(row.marketKey),
    matchup: text(row.matchup) ?? '',
    team: text(row.team) ?? '',
    opponent: text(row.opponent) ?? '',
    player: text(row.player),
    side: text(row.side),
    point: num(row.point),
    kickoff: text(row.kickoff) ?? '',
    book: text(row.book),
    americanPrice: num(row.americanPrice),
    implied: num(row.implied),
    slip: text(row.slip) ?? '',
    action: text(row.action) ?? '',
    comment: text(row.comment) ?? '',
    confidence: num(row.confidence),
    verdict: text(row.verdict),
    quoteAt: text(row.quoteAt),
    inputHash: text(row.inputHash),
    provider: text(row.provider),
    promptVersion: text(row.promptVersion),
    derivedFrom: text(row.derivedFrom),
    sport: text(row.sport) ?? sportLabel,
    league: text(row.league) ?? leagueLabel,
    teamEspnId: marks(row.teamMark),
    opponentEspnId: marks(row.opponentMark),
    sportLabel,
    leagueLabel,
    raw: row,
  };
}

/** Every structured decision and ticket on a saved slate, in board order. */
export function collectDecisions(slate: SavedSlate): CollectedSlate {
  const decisions: CollectedDecision[] = [];
  const tickets: CollectedTicket[] = [];
  const fromBoard = (board: SavedBoard | undefined, sportLabel: string, leagueLabel: string | null, games: boolean) => {
    if (!board) return;
    for (const row of [...(board.decisions ?? []), ...(board.derivedDecisions ?? [])]) {
      decisions.push(decisionRow(row as unknown as Record<string, unknown>, sportLabel, leagueLabel));
    }
    if (games) {
      for (const ticket of board.tickets ?? []) tickets.push({ ticket, sportLabel, leagueLabel });
    }
  };
  for (const sport of sportsOf(slate)) {
    if (sport.leagues?.length) {
      for (const league of sport.leagues) {
        fromBoard(league.games, sport.label, league.label ?? null, true);
        fromBoard(league.props, sport.label, league.label ?? null, false);
      }
    } else {
      fromBoard(sport.games, sport.label, null, true);
      fromBoard(sport.props, sport.label, null, false);
    }
  }
  return { decisions, tickets };
}
