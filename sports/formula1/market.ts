/** FanDuel phrase or slip text → the one bet kept for that driver. */
export function f1MarketKey(text: string | null | undefined): 'win' | 'top2' | 'podium' | null {
  const value = (text ?? '').toLowerCase();
  if (!value) return null;
  if (value.includes('podium')) return 'podium';
  if (value.includes('top 2') || value.includes('top-2') || value.includes('top2')) return 'top2';
  if (value.includes('win')) return 'win';
  return null;
}
