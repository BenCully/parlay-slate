export const SPORT_ROWS = [
  { id: 'football', label: 'Football' },
  { id: 'soccer', label: 'Soccer' },
  { id: 'hockey', label: 'Hockey' },
  { id: 'basketball', label: 'Basketball' },
  { id: 'baseball', label: 'Baseball' },
  { id: 'f1', label: 'Formula 1' },
] as const;

export type AnalyticsSportId = (typeof SPORT_ROWS)[number]['id'];

const BY_LABEL: Record<string, AnalyticsSportId> = {
  Football: 'football',
  Soccer: 'soccer',
  Hockey: 'hockey',
  Basketball: 'basketball',
  Baseball: 'baseball',
  'Formula 1': 'f1',
};

export function sportIdForLabel(label: string): AnalyticsSportId | null {
  return BY_LABEL[label] ?? null;
}

export function labelForSport(id: string): string | null {
  return SPORT_ROWS.find((row) => row.id === id)?.label ?? null;
}

export function isSportId(id: string): id is AnalyticsSportId {
  return SPORT_ROWS.some((row) => row.id === id);
}
