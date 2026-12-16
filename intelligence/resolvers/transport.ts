export type ShareResponse = { status: number; location: string | null; body: unknown };

export type ShareFetch = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
) => Promise<ShareResponse>;

export function pairsFromQuery(url: URL, marketKey: string, selectionKey: string) {
  const markets = indexed(url, marketKey);
  const selections = indexed(url, selectionKey);
  const count = Math.max(markets.length, selections.length);
  const pairs: { marketId: string; selectionId: string }[] = [];
  for (let index = 0; index < count; index += 1) {
    const marketId = markets[index];
    const selectionId = selections[index];
    if (marketId && selectionId) pairs.push({ marketId, selectionId });
  }
  return pairs;
}

function indexed(url: URL, key: string): (string | undefined)[] {
  const values: (string | undefined)[] = [];
  for (const [name, value] of url.searchParams) {
    const match = new RegExp(`^${key}(?:\\[(\\d+)\\])?$`).exec(name);
    if (!match || !value) continue;
    const index = match[1] == null ? values.length : Number(match[1]);
    values[index] = value;
  }
  // Keep the holes: `marketId[0]=a&marketId[2]=c` pairs with `selectionId[2]`, not `[1]`.
  return values;
}
