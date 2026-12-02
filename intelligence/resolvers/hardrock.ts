import { hardRockSelectionIds, hardRockSelections, readHardRockSelections, type HardRockSelection } from '../../odds/hardrock.js';
import { classifySelection, splitMatchup, type DraftLeg } from './shape.js';
import type { ShareFetch } from './transport.js';

export function legsFromHardRock(ids: string[], selections: HardRockSelection[]): DraftLeg[] {
  if (!ids.length) return [emptyLeg(null, 'That Hard Rock link did not include selection ids.')];
  return ids.map((id) => {
    const selection = selections.find((item) => item.id === id);
    if (!selection) return emptyLeg(id, 'Hard Rock Bet did not return this selection. Add the team, line, and price.');
    const sides = splitMatchup(selection.eventName);
    const classified = classifySelection(selection.market, selection.name);
    const prices = [
      ...(selection.american == null ? [] : [{ label: selection.name, american: selection.american }]),
      ...selection.opposites.map((opposite) => ({ label: opposite.name, american: opposite.american })),
    ];
    return {
      selectionRef: id,
      sport: selection.sport,
      league: selection.league,
      oddsKey: null,
      eventId: null,
      matchup: sides.matchup,
      homeTeam: sides.home,
      awayTeam: sides.away,
      kickoff: selection.startTime,
      market: classified.market,
      statKey: classified.statKey,
      selectionLabel: selection.name,
      team: classified.team,
      player: classified.player,
      side: classified.side,
      point: classified.point,
      sharedAmericanPrice: selection.american,
      liveAmericanPrice: selection.american,
      sides: prices,
      status: selection.american == null ? 'expired' as const : 'resolved' as const,
      note: selection.american == null ? 'Hard Rock Bet has no current price for this selection.' : null,
      book: 'Hard Rock Bet',
    };
  });
}

function emptyLeg(id: string | null, note: string): DraftLeg {
  return {
    selectionRef: id,
    sport: null,
    league: null,
    oddsKey: null,
    eventId: null,
    matchup: 'Unknown matchup',
    homeTeam: null,
    awayTeam: null,
    kickoff: null,
    market: 'other',
    statKey: null,
    selectionLabel: id ? `Hard Rock selection ${id}` : 'Hard Rock leg',
    team: null,
    player: null,
    side: null,
    point: null,
    sharedAmericanPrice: null,
    liveAmericanPrice: null,
    sides: [],
    status: 'needs-edit',
    note,
    book: 'Hard Rock Bet',
  };
}

export async function resolveHardRock(href: string, deepLink: string | null, fetchShare: ShareFetch, capture?: (url: string) => Promise<unknown | null>): Promise<DraftLeg[]> {
  let ids = hardRockSelectionIds(deepLink ?? href);
  if (!ids.length && !href.startsWith('hardrock:')) {
    try {
      const opened = await fetchShare(href);
      const fromLocation = hardRockSelectionIds(opened.location ?? '');
      if (fromLocation.length) ids = fromLocation;
      if (!ids.length && typeof opened.body === 'string') ids = hardRockSelectionIds(opened.body);
      const embedded = readHardRockSelections(opened.body);
      if (embedded.length) {
        const known = embedded.map((row) => row.id);
        return legsFromHardRock(ids.length ? ids : known, embedded);
      }
    } catch {
      // The share host often answers 403. The selection ids may still be in the pasted URL.
    }
  }
  if (!ids.length) return [emptyLeg(null, 'That Hard Rock link did not include selection ids.')];
  let selections: HardRockSelection[] = [];
  try {
    selections = await hardRockSelections(ids);
  } catch {
    selections = [];
  }
  if (!selections.length && capture && !href.startsWith('hardrock:')) {
    try {
      selections = readHardRockSelections(await capture(href));
    } catch {
      selections = [];
    }
  }
  return legsFromHardRock(ids, selections);
}
