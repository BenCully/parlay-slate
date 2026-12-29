import type { RowDto } from '../../../shared/contracts.js';
import { kickoffLabel } from '../../../shared/time.js';

export function actionClass(action: string | null | undefined) {
  if (action === 'take' || action?.startsWith('Ready') || action?.startsWith('Take')) return 'take';
  if (action === 'lean' || action?.startsWith('Review') || action?.startsWith('Lean')) return 'lean';
  if (action === 'no-call' || action === 'no-line' || action?.startsWith('No ')) return 'call';
  return 'pass';
}

const ACTION_WORDS: Record<string, string> = {
  take: 'Take',
  lean: 'Lean',
  pass: 'Pass',
  dropped: 'Pass',
  'no-call': 'No call',
  'no-line': 'No call',
};

const PRINTED_ACTION = /^(?:take|ready|lean|review|pass|dropped|no[ .-]?(?:call|line))\b/i;

/** The word a stored decision string should show. Ready is Take. Review is Lean. */
export function printedAction(text: string) {
  const id = legacyActionId(text);
  if (!id) return text;
  const word = ACTION_WORDS[id] ?? text;
  const rest = text.trim().replace(PRINTED_ACTION, '').trim();
  return rest ? `${word} ${rest}` : word;
}

/**
 * One action word for the table and the dialog. Structured rows follow `action`.
 * The number stays the stored text, so the 0.80 three-decimal rule is unchanged.
 * The dialog can keep why a Pass was dropped and why a No call had no line.
 */
export function displayActionLabel(row: RowDto, options?: { detail?: boolean }) {
  if (row.legacy) return printedAction(row.decisionText);
  const word = ACTION_WORDS[row.action] ?? row.actionLabel;
  const number = row.actionLabel.match(/(\d+\.\d+)\s*$/)?.[1] ?? '';
  if (options?.detail && row.action === 'dropped') {
    return number ? `Pass · dropped at rerank ${number}` : 'Pass · dropped at rerank';
  }
  if (options?.detail && row.action === 'no-line') return 'No call · no line';
  return number ? `${word} ${number}` : word;
}

/** Spread-flip copy, shown only on a row recorded as a flip (see isSpreadFlip). */
export const SPREAD_FLIP_TEXT =
  'Flipped pick — the model rejected the spread, so this is the other side at the opposite number.';

/**
 * Whether a row is a derived spread flip. The slate and review rows now
 * include `derivedFrom` for derived spread flips.
 */
export function isSpreadFlip(row: RowDto): boolean {
  if (row.legacy) return false;
  const derived = (row as Extract<RowDto, { legacy: false }> & { derivedFrom?: string | null }).derivedFrom;
  return derived === 'spread-flip';
}

/** The badge this row shows: the action word, never a trailing score. */
export function badgeActionLabel(row: RowDto, options?: { detail?: boolean }): string {
  return displayActionLabel(row, options)
    .replace(/\s+\d+(?:\.\d+)?\s*$/, '')
    .trim();
}

/**
 * The check reading behind a badge, built from the row's recorded check value
 * and its recorded verify bar. Null when either was not recorded, so no bar
 * is ever invented here.
 */
export function badgeCheckScore(row: RowDto): { word: string; value: string; bar: string } | null {
  if (row.legacy) return null;
  const check = row.chosenProbability ?? row.confidence;
  const bar = row.gates?.verifyMin;
  if (check == null || bar == null) return null;
  return { word: badgeActionLabel(row), value: check.toFixed(2), bar: bar.toFixed(2) };
}

function signedPoint(point: number) {
  const text = point.toFixed(1);
  return point > 0 ? `+${text}` : text;
}

/** Market cell text. A spread names the team and the signed number. */
export function marketLine(row: RowDto) {
  if (row.legacy) return row.marketText || 'Not recorded';
  const missing = missingPropLine(row);
  if (missing) return missing;
  if (row.market === 'spread' && row.point != null) return `${row.team} ${signedPoint(row.point)}`;
  const line = row.point == null ? row.side : `${row.side ?? ''} ${row.point}`.trim();
  return [row.market === 'prop' ? null : row.market, line].filter(Boolean).join(' ') || 'Not recorded';
}

export function rowTitle(row: RowDto) {
  if (row.legacy) return [row.team, row.player].filter(Boolean).join(' · ');
  return row.player ? `${row.player} · ${row.team}` : row.matchup;
}

/** Prop type stored on a row that has no player and no posted number. */
function missingPropLine(row: RowDto) {
  if (row.legacy || row.market !== 'prop' || row.player || row.side || row.point != null) return null;
  const fromId = row.id.match(/:([^:]+):missing$/);
  return fromId?.[1] ?? null;
}

/** A placeholder prop row: the book posted no priced line for that market. */
export function isPlaceholderProp(row: RowDto) {
  return missingPropLine(row) !== null;
}

/** Labels that are not the market key with its prefix removed. */
const PROP_LABEL: Record<string, string> = {
  player_goal_scorer_anytime: 'anytime goal',
  player_shots_on_goal: 'shots',
  player_power_play_points: 'pp points',
  player_to_receive_card: 'card',
  batter_stolen_bases: 'steals',
};

/**
 * The raw prop market key for a priced prop row, such as `player_rebounds`.
 * The DTO `marketKey` wins when the save recorded one; otherwise the key is
 * parsed from the row id. Missing, legacy, and non-prop rows have no key.
 */
export function marketKeyOf(row: RowDto): string | null {
  if (row.legacy || row.market !== 'prop' || missingPropLine(row)) return null;
  if (row.marketKey) return row.marketKey;
  const match = row.id.match(/:((?:player|batter|pitcher)_[a-z0-9_]+):[a-z0-9]+:(?:over|under|yes)$/);
  return match?.[1] ?? null;
}

/** Short prop name from a priced prop row, such as `rebounds`. A missing line keeps its own label. */
export function propMarketName(row: RowDto): string | null {
  const key = marketKeyOf(row);
  if (!key) return null;
  return PROP_LABEL[key] ?? key.replace(/^(?:player|batter|pitcher)_/, '').replace(/_/g, ' ');
}

const TIME_SETTING_KEY = 'parlay-time';

export type TimeSetting = 'et' | 'local';

/** The stored display-times choice. Blocked storage keeps Eastern. */
export function readTimeSetting(): TimeSetting {
  try {
    return localStorage.getItem(TIME_SETTING_KEY) === 'local' ? 'local' : 'et';
  } catch {
    return 'et';
  }
}

export function writeTimeSetting(value: TimeSetting) {
  try {
    localStorage.setItem(TIME_SETTING_KEY, value);
  } catch {
    /* The in-memory choice still applies for this session. */
  }
}

export function clearTimeSetting() {
  try {
    localStorage.removeItem(TIME_SETTING_KEY);
  } catch {
    /* Nothing reads it after this visit if storage stays blocked. */
  }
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
  return readTimeSetting() === 'local' ? viewerTimeZone() : 'America/New_York';
}

function movementClock(iso: string, timeZone: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    hourCycle: 'h12',
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? '';
  const hour = part('hour');
  const minute = part('minute');
  const period = part('dayPeriod');
  if (!hour || !minute || !period) return '';
  return `${hour}:${minute} ${period}`;
}

function movementPrice(price: number, point: number | null) {
  const american = `${price > 0 ? '+' : ''}${price}`;
  if (point == null) return american;
  const line = `${point > 0 ? '+' : ''}${point}`;
  return `${american} (${line})`;
}

/** Movement since the first logged price. Empty when the save has no history. */
export function priceMovementText(
  row: {
    americanPrice: number | null;
    point: number | null;
    firstSeen?: { americanPrice: number; point: number | null; at: string } | null;
  },
  timeZone = displayTimeZone(),
) {
  const seen = row.firstSeen;
  if (!seen || row.americanPrice == null || !Number.isFinite(seen.americanPrice)) return '';
  const clock = movementClock(seen.at, timeZone);
  if (!clock) return '';
  const then = movementPrice(seen.americanPrice, seen.point);
  const now = movementPrice(row.americanPrice, row.point);
  if (seen.americanPrice === row.americanPrice && seen.point === row.point) return `First seen ${then} at ${clock}`;
  return `First seen ${then} at ${clock} → now ${now}`;
}

/** When a ticket leg's price was read (R24), in the display zone. Absent on older saves. */
export function ticketQuoteTime(leg: { quoteAt?: string | null }, timeZone = displayTimeZone()): string {
  if (!leg.quoteAt) return '';
  return `Quoted ${savedClock(leg.quoteAt, timeZone)}`;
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

/** Clock only, for a card that already shows the day. */
export function savedTime(value: string, timeZone = 'America/New_York') {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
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
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export function shortPercent(rate: number) {
  return `${(rate * 100).toFixed(1)}%`;
}

export function matchesQuery(row: RowDto, query: string) {
  if (!query) return true;
  const haystack = row.legacy
    ? `${row.team} ${row.player ?? ''} ${row.decisionText} ${printedAction(row.decisionText)} ${row.slipText} ${row.commentText}`
    : `${row.team} ${row.player ?? ''} ${row.matchup} ${row.slip} ${row.comment} ${row.actionLabel} ${displayActionLabel(row)}`;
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
  [/^dropped\b/i, 'dropped'],
  [/^pass\b/i, 'pass'],
];

/** Legacy rows store printed text. Ready is a take and Review is a lean. */
function legacyActionId(text: string): string | null {
  for (const [pattern, id] of LEGACY_ACTIONS) {
    if (pattern.test(text.trim())) return id;
  }
  return null;
}
