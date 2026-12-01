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
