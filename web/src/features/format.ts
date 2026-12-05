import type { RowDto } from '../../../shared/contracts.js';
import { kickoffLabel } from '../../../shared/time.js';

export function actionClass(action: string | null | undefined) {
  if (action === 'take' || action?.startsWith('Ready') || action?.startsWith('Take')) return 'take';
  if (action === 'lean' || action?.startsWith('Review') || action?.startsWith('Lean')) return 'lean';
  if (action === 'no-call' || action === 'no-line' || action?.startsWith('No ')) return 'call';
  return 'pass';
}

export function rowTitle(row: RowDto) {
  if (row.legacy) return [row.team, row.player].filter(Boolean).join(' · ');
  return row.player ? `${row.player} · ${row.team}` : row.matchup;
}

/** Prop type stored on a row that has no player and no posted number. */
export function missingPropLine(row: RowDto) {
  if (row.legacy || row.market !== 'prop' || row.player || row.side || row.point != null) return null;
  const fromId = row.id.match(/:([^:]+):missing$/);
  return fromId?.[1] ?? null;
}

/** Labels that are not the market key with its prefix removed. */
const PROP_LABEL: Record<string, string> = {
  player_goal_scorer_anytime: 'anytime goal',
  player_shots_on_goal: 'shots',
  player_power_play_points: 'pp points',
  player_to_receive_card: 'card',
  batter_stolen_bases: 'steals',
};

/** Short prop name from a priced prop row id, such as `rebounds`. A missing line keeps its own label. */
export function propMarketName(row: RowDto): string | null {
  if (row.legacy || row.market !== 'prop' || missingPropLine(row)) return null;
  const match = row.id.match(/:((?:player|batter|pitcher)_[a-z0-9_]+):[a-z0-9]+:(?:over|under|yes)$/);
  const key = match?.[1];
  if (!key) return null;
  return PROP_LABEL[key] ?? key.replace(/^(?:player|batter|pitcher)_/, '').replace(/_/g, ' ');
}

/** The IANA zone the viewer is in. A browser that cannot answer keeps Eastern. */
export function viewerTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York';
  } catch {
    return 'America/New_York';
  }
}

/** The zone clocks and kickoffs display in. Local changes the display only, never the slate day. */
export function displayTimeZone(): string {
  try {
    if (localStorage.getItem('parlay-time') === 'local') return viewerTimeZone();
  } catch {
    // No storage: stay Eastern.
  }
  return 'America/New_York';
}

/** Kickoff on a ticket leg, in the display zone. Stored text that is not a timestamp stays as saved. */
export function ticketKickoff(leg: { kickoff: string | null }, timeZone = displayTimeZone()): string {
  if (!leg.kickoff) return '';
  if (!/^\d{4}-\d{2}-\d{2}T/.test(leg.kickoff)) return leg.kickoff;
  return kickoffLabel(leg.kickoff, timeZone) || leg.kickoff;
}

export function savedClock(value: string, timeZone = 'America/New_York') {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(date);
}

/** Kickoff for a row, in the display zone. Legacy rows keep their stored text. */
export function kickoffText(row: RowDto, timeZone = displayTimeZone()): string {
  if (row.legacy) return row.dateText || 'Not recorded';
  return kickoffLabel(row.kickoff, timeZone) || row.kickoffLabel;
}

/** A stored `YYYY-MM-DD` day, such as `Dec 1`. Values that are not a date stay as they are. */
export function dayLabel(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return day;
  const date = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(date);
}

export function shortPercent(rate: number) {
  return `${(rate * 100).toFixed(1)}%`;
}

export function rowAction(row: RowDto) {
  return row.legacy ? row.decisionText : row.actionLabel;
}

export function rowDetail(row: RowDto) {
  if (row.legacy) return [row.dateText, row.marketText, row.lineText].filter(Boolean).join(' · ');
  const line = row.point == null ? row.side : `${row.side ?? ''} ${row.point}`.trim();
  return [kickoffText(row), row.market, line, row.priceText, row.book].filter(Boolean).join(' · ');
}

export function matchesQuery(row: RowDto, query: string) {
  if (!query) return true;
  const haystack = row.legacy
    ? `${row.team} ${row.player ?? ''} ${row.decisionText} ${row.slipText} ${row.commentText}`
    : `${row.team} ${row.player ?? ''} ${row.matchup} ${row.slip} ${row.comment} ${row.actionLabel}`;
  return haystack.toLowerCase().includes(query.toLowerCase());
}

export function matchesAction(row: RowDto, action: string) {
  if (!action) return true;
  const id = row.legacy ? legacyActionId(row.decisionText) : row.action;
  if (id == null) return false;
  // The filter groups the same way the run-wide counts do: Pass holds dropped
  // rows and No call holds rows the books never posted.
  if (action === 'pass') return id === 'pass' || id === 'dropped';
  if (action === 'no-call') return id === 'no-call' || id === 'no-line';
  return id === action;
}

const LEGACY_ACTIONS: [RegExp, string][] = [
  [/^(take|ready)\b/i, 'take'],
  [/^(lean|review)\b/i, 'lean'],
  [/^(no[ .-]?(call|line))\b/i, 'no-call'],
  [/^pass\b/i, 'pass'],
];

/** Legacy rows store printed text. Ready is a take and Review is a lean. */
function legacyActionId(text: string): string | null {
  for (const [pattern, id] of LEGACY_ACTIONS) {
    if (pattern.test(text.trim())) return id;
  }
  return null;
}
