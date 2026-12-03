import type { RowDto } from '../../../shared/contracts.js';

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

export function savedClock(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(date);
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
  return [row.kickoffLabel, row.market, line, row.priceText, row.book].filter(Boolean).join(' · ');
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
  if (row.legacy) return row.decisionText.toLowerCase().includes(action);
  return row.action === action;
}
