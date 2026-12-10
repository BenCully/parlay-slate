export type SportId = 'football' | 'soccer' | 'hockey' | 'basketball' | 'baseball' | 'f1';

/** Map a slate sport label to the emblem id. The six sports are the whole set. */
export function sportId(label: string): SportId {
  const name = label.trim().toLowerCase();
  if (name.startsWith('foot')) return 'football';
  if (name.startsWith('soc')) return 'soccer';
  if (name.startsWith('hock')) return 'hockey';
  if (name.startsWith('bask')) return 'basketball';
  if (name.startsWith('base')) return 'baseball';
  if (name.startsWith('formula') || name === 'f1') return 'f1';
  return 'football';
}
