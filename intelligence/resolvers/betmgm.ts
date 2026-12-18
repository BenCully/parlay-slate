import { type BetMgmFixture, type BetMgmMarket, type BetMgmOption, betMgmFixtureById } from '../../odds/betmgm.js';
import { textValue } from '../../odds/http.js';
import { americanFrom, classifySelection, type DraftLeg, splitMatchup } from './shape.js';
import type { ShareFetch } from './transport.js';

export type BetMgmTriplet = { fixtureId: string; marketId: string; optionId: string };

export function betMgmTriplets(href: string): BetMgmTriplet[] {
  const url = new URL(href);
  const raw = url.searchParams.get('options') ?? '';
  const triplets: BetMgmTriplet[] = [];
  for (const piece of raw.split(',')) {
    const [fixtureId, marketId, optionId] = piece.trim().split('-');
    if (fixtureId && marketId && optionId && /^\d+$/.test(fixtureId)) triplets.push({ fixtureId, marketId, optionId });
  }
  return triplets;
}

export function legsFromBetMgm(triplets: BetMgmTriplet[], fixtures: BetMgmFixture[]): DraftLeg[] {
  return triplets.map((triplet) => {
    const fixture = fixtures.find((item) => String(item.id ?? '') === triplet.fixtureId);
    const market = (fixture?.optionMarkets ?? []).find(
      (item) => optionId(item) === triplet.marketId || marketKey(item) === triplet.marketId,
    );
    const option = (market?.options ?? []).find((item) => optionKey(item) === triplet.optionId);
    if (!fixture || !market || !option) {
      return emptyLeg(triplet, 'BetMGM did not return that selection. Add the team, line, and price.');
    }
    const name = textValue(fixture.name);
    const sides = participants(fixture) ?? splitMatchup(name);
    const label = textValue(option.name);
    const classified = classifySelection(textValue(market.name) || 'Market', label);
    const price = americanFrom(option.price?.americanOdds);
    return {
      selectionRef: triplet.optionId,
      sport: null,
      league: textValue(fixture.competition?.name) || null,
      oddsKey: null,
      eventId: triplet.fixtureId,
      matchup: sides.matchup,
      homeTeam: sides.home,
      awayTeam: sides.away,
      kickoff: fixture.startDate ?? null,
      market: classified.market,
      statKey: classified.statKey,
      selectionLabel: label || classified.side || 'BetMGM selection',
      team: classified.team,
      player: classified.player,
      side: classified.side,
      point: classified.point,
      sharedAmericanPrice: price,
      liveAmericanPrice: price,
      sides: (market.options ?? []).flatMap((item) => {
        const american = americanFrom(item.price?.americanOdds);
        return american == null ? [] : [{ label: textValue(item.name), american }];
      }),
      status: price == null ? 'expired' : 'resolved',
      note: price == null ? 'BetMGM has no current price for this selection.' : null,
      book: 'BetMGM',
    };
  });
}

function participants(fixture: BetMgmFixture) {
  let home = '';
  let away = '';
  for (const person of fixture.participants ?? []) {
    const name = textValue(person.name);
    if (person.properties?.type === 'HomeTeam') home = name;
    if (person.properties?.type === 'AwayTeam') away = name;
  }
  if (!home || !away) return null;
  return { home, away, matchup: `${away} @ ${home}` };
}

function marketKey(market: BetMgmMarket) {
  const id = (market as BetMgmMarket & { id?: string | number }).id;
  return id == null ? '' : String(id);
}

function optionKey(option: BetMgmOption) {
  const id = (option as BetMgmOption & { id?: string | number }).id;
  return id == null ? '' : String(id);
}

function optionId(market: BetMgmMarket) {
  return marketKey(market);
}

function emptyLeg(triplet: BetMgmTriplet, note: string): DraftLeg {
  return {
    selectionRef: triplet.optionId,
    sport: null,
    league: null,
    oddsKey: null,
    eventId: triplet.fixtureId,
    matchup: 'Unknown matchup',
    homeTeam: null,
    awayTeam: null,
    kickoff: null,
    market: 'other',
    statKey: null,
    selectionLabel: `BetMGM ${triplet.fixtureId}-${triplet.marketId}-${triplet.optionId}`,
    team: null,
    player: null,
    side: null,
    point: null,
    sharedAmericanPrice: null,
    liveAmericanPrice: null,
    sides: [],
    status: 'needs-edit',
    note,
    book: 'BetMGM',
  };
}

export async function resolveBetMgm(
  href: string,
  fetchShare: ShareFetch,
  load: (id: string) => Promise<BetMgmFixture | null> = betMgmFixtureById,
): Promise<{ legs: DraftLeg[]; notice: string | null }> {
  let current = href;
  let triplets = betMgmTriplets(current);
  if (!triplets.length) {
    const opened = await fetchShare(current);
    if (opened.location) {
      current = new URL(opened.location, current).toString();
      triplets = betMgmTriplets(current);
    }
    const embedded = readFixtures(opened.body);
    if (!triplets.length && embedded.length) {
      const derived = tripletsFromFixtures(embedded);
      return counted(legsFromBetMgm(derived, embedded), derived.length);
    }
  }
  if (!triplets.length) return { legs: [], notice: 'BetMGM did not include selection ids.' };
  const fixtures: BetMgmFixture[] = [];
  for (const id of new Set(triplets.map((triplet) => triplet.fixtureId))) {
    try {
      const fixture = await load(id);
      if (fixture) fixtures.push(fixture);
    } catch {
      // The leg stays editable when this fixture does not load.
    }
  }
  const legs = legsFromBetMgm(triplets, fixtures);
  return counted(legs, triplets.length);
}

function counted(legs: DraftLeg[], requested: number) {
  const resolved = legs.filter((leg) => leg.status === 'resolved').length;
  if (!requested) return { legs, notice: 'BetMGM did not include selection ids.' };
  if (resolved === requested) return { legs, notice: null };
  // Legs with no price stay on the slip so the editor can fill them in.
  return { legs, notice: `${resolved} of ${requested} selections came back from BetMGM.` };
}

function tripletsFromFixtures(fixtures: BetMgmFixture[]): BetMgmTriplet[] {
  const triplets: BetMgmTriplet[] = [];
  for (const fixture of fixtures) {
    for (const market of fixture.optionMarkets ?? []) {
      for (const option of market.options ?? []) {
        const optionId = optionKey(option);
        if (fixture.id && marketKey(market) && optionId) {
          triplets.push({ fixtureId: String(fixture.id), marketId: marketKey(market), optionId });
        }
      }
    }
  }
  return triplets;
}

function readFixtures(body: unknown): BetMgmFixture[] {
  if (!body || typeof body !== 'object') return [];
  const record = body as { fixtures?: BetMgmFixture[]; fixture?: BetMgmFixture };
  if (Array.isArray(record.fixtures)) return record.fixtures;
  if (record.fixture) return [record.fixture];
  return [];
}
