import {
  fetchHardRockSelections,
  hardRockSelectionIds,
  readHardRockSelections,
  type HardRockSelection,
} from '../../odds/hardrock.js';
import { classifySelection, renderedLegs, splitMatchup, type DraftLeg } from './shape.js';
import type { ShareFetch } from './transport.js';

export function legsFromHardRock(ids: string[], selections: HardRockSelection[]): DraftLeg[] {
  return ids.map((id) => {
    const selection = selections.find((item) => item.id === id);
    if (!selection) return emptyLeg(id, 'Hard Rock Bet did not return this selection. Add the team, line, and price.');
    const sides = splitMatchup(selection.eventName);
    const classified = classifySelection(selection.market, selection.name);
    const prices = [
      ...(selection.american == null ? [] : [{ label: selection.name, american: selection.american }]),
      ...selection.opposites.map((opposite) => ({
        label: opposite.name,
        american: opposite.american,
      })),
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
      status: selection.american == null ? ('expired' as const) : ('resolved' as const),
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

export async function resolveHardRock(
  href: string,
  deepLink: string | null,
  fetchShare: ShareFetch,
  capture?: (url: string) => Promise<unknown | null>,
): Promise<{ legs: DraftLeg[]; notice: string | null }> {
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
        return counted(ids.length ? ids : known, embedded);
      }
    } catch {
      // The share host often answers 403. The selection ids may still be in the pasted URL.
    }
  }
  if (!ids.length) return { legs: [], notice: 'That Hard Rock link did not include selection ids.' };
  let selections: HardRockSelection[] = [];
  let answered = false;
  try {
    const read = await fetchHardRockSelections(ids);
    selections = read.rows;
    answered = read.answered;
  } catch {
    selections = [];
  }
  if (!selections.length && !answered && capture && !href.startsWith('hardrock:')) {
    try {
      const captured = await capture(href);
      if (typeof captured === 'string') {
        const visible = renderedLegs(captured, 'Hard Rock Bet');
        if (visible.length) return { legs: visible, notice: 'The Hard Rock page was read as text. Check each leg.' };
      } else {
        selections = readHardRockSelections(captured);
      }
    } catch {
      selections = [];
    }
  }
  if (!selections.length && !answered)
    return { legs: [], notice: 'The Hard Rock link was seen and the slip was not read.' };
  return counted(ids, selections);
}

function counted(ids: string[], selections: HardRockSelection[]) {
  const legs = legsFromHardRock(ids, selections);
  const found = legs.filter((leg) => leg.status !== 'needs-edit').length;
  const resolved = legs.filter((leg) => leg.status === 'resolved').length;
  if (!ids.length) return { legs, notice: 'The Hard Rock link was seen and the slip was not read.' };
  if (resolved === ids.length) return { legs, notice: null };
  // Legs with no price stay on the slip so the editor can fill them in.
  const notice =
    resolved === 0 && found > 0
      ? `Hard Rock Bet returned ${found} of ${ids.length} selections with no current price.`
      : `${resolved} of ${ids.length} selections came back from Hard Rock Bet.`;
  return { legs, notice };
}
