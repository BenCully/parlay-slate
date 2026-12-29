// Scoreboard bodies already fetched for the slate window. Schedule reads them
// for leagues that do not get their own range request. Not a disk cache.
const loaded = new Map<string, unknown>();

export function noteLoadedScoreboard(url: string, body: unknown) {
  if (!url || body == null) return;
  loaded.set(url, body);
}

export function readLoadedScoreboard(url: string) {
  return loaded.get(url);
}

export function clearLoadedScoreboards() {
  loaded.clear();
}
