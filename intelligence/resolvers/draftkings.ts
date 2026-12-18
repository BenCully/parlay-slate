import { type DraftKingsPick, loadDraftKingsComments, loadDraftKingsPicks } from '../../odds/draftkings.js';
import { americanFrom, classifySelection, type DraftLeg, renderedLegs, splitMatchup } from './shape.js';
import type { ShareFetch } from './transport.js';

type DraftKingsLeg = {
  outcomeId: string | null;
  eventId: string | null;
  eventName: string;
  startDate: string | null;
  league: string | null;
  marketName: string;
  selection: string;
  player: string | null;
  american: number | null;
  point: number | null;
  opposites?: { selection: string; american: number }[];
};

export type DraftKingsPost = {
  parlayAmerican?: number | null;
  legs: DraftKingsLeg[];
};

const POST_ID = /\/social\/post\/([0-9a-f-]{36})/i;

export function draftKingsTarget(href: string) {
  const url = new URL(href);
  const postId = POST_ID.exec(url.pathname)?.[1] ?? url.searchParams.get('addToBetSlipKey');
  const outcomes = (url.searchParams.get('outcomes') ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  return { postId, outcomes };
}

export function legsFromDraftKings(post: DraftKingsPost): DraftLeg[] {
  return post.legs.map((leg) => {
    const sides = splitMatchup(leg.eventName);
    const classified = classifySelection(leg.marketName, leg.selection);
    const point = leg.point ?? classified.point;
    const prices = [
      ...(leg.american == null ? [] : [{ label: leg.selection, american: leg.american }]),
      ...(leg.opposites ?? []).map((opposite) => ({
        label: opposite.selection,
        american: opposite.american,
      })),
    ];
    return {
      selectionRef: leg.outcomeId,
      sport: null,
      league: leg.league,
      oddsKey: null,
      eventId: leg.eventId,
      matchup: sides.matchup,
      homeTeam: sides.home,
      awayTeam: sides.away,
      kickoff: leg.startDate,
      market: classified.market,
      statKey: classified.statKey,
      selectionLabel: leg.selection || leg.marketName,
      team: classified.team,
      player: leg.player ?? classified.player,
      side: classified.side,
      point,
      sharedAmericanPrice: leg.american,
      liveAmericanPrice: leg.american,
      sides: prices,
      status: leg.american == null ? ('needs-edit' as const) : ('resolved' as const),
      note: leg.american == null ? 'DraftKings did not include a price for this leg.' : null,
      book: 'DraftKings',
    };
  });
}

function emptyLeg(ref: string | null, note: string): DraftLeg {
  return {
    selectionRef: ref,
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
    selectionLabel: ref ? `DraftKings outcome ${ref}` : 'DraftKings leg',
    team: null,
    player: null,
    side: null,
    point: null,
    sharedAmericanPrice: null,
    liveAmericanPrice: null,
    sides: [],
    status: 'needs-edit',
    note,
    book: 'DraftKings',
  };
}

export function readDraftKingsPost(body: unknown): DraftKingsPost | null {
  if (!body || typeof body !== 'object') return null;
  const record = body as {
    legs?: unknown;
    parlayAmerican?: unknown;
    posts?: unknown;
    data?: unknown;
    post?: unknown;
  };
  const posts = Array.isArray(record.posts) ? record.posts : [];
  if (posts.length) {
    const legs = posts.flatMap((post) => betLegs(post));
    const parlay = posts.map((post) => parlayPrice(post)).find((price) => price != null) ?? null;
    return { parlayAmerican: parlay, legs };
  }
  const source = Array.isArray(record.legs)
    ? record
    : record.data && typeof record.data === 'object'
      ? (record.data as { legs?: unknown; parlayAmerican?: unknown })
      : record.post && typeof record.post === 'object'
        ? (record.post as { legs?: unknown; parlayAmerican?: unknown })
        : null;
  if (!source || !Array.isArray(source.legs)) return null;
  const legs = source.legs.map(readLeg).filter((leg): leg is DraftKingsLeg => leg != null);
  return {
    parlayAmerican: americanFrom((source as { parlayAmerican?: unknown }).parlayAmerican),
    legs,
  };
}

function betLegs(post: unknown): DraftKingsLeg[] {
  if (!post || typeof post !== 'object') return [];
  const bet = (post as { bet?: unknown }).bet;
  if (!bet || typeof bet !== 'object') return [];
  const selections = (bet as { selections?: unknown }).selections;
  if (!Array.isArray(selections)) return [];
  return selections.map(readBetSelection).filter((leg): leg is DraftKingsLeg => leg != null);
}

function parlayPrice(post: unknown) {
  if (!post || typeof post !== 'object') return null;
  const bet = (post as { bet?: { displayOdds?: { american?: unknown }; odds?: unknown } }).bet;
  return americanFrom(bet?.displayOdds?.american ?? bet?.odds);
}

function readBetSelection(value: unknown): DraftKingsLeg | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const outcomeId = String(row.selectionId ?? row.providerSelectionId ?? '');
  if (!outcomeId) return null;
  return {
    outcomeId,
    eventId: row.eventId == null ? null : String(row.eventId),
    eventName: String(row.eventName ?? row.matchup ?? 'Unknown matchup'),
    startDate: typeof row.startDate === 'string' ? row.startDate : null,
    league: row.league == null ? null : String(row.league),
    marketName: String(row.marketName ?? row.offerLabel ?? row.market ?? 'Market'),
    selection: String(row.label ?? row.outcomeLabel ?? row.name ?? ''),
    player: row.player == null ? null : String(row.player),
    american: americanFrom(
      row.american ?? (row.displayOdds as { american?: unknown } | undefined)?.american ?? row.currentOddsAmerican,
    ),
    point: typeof row.points === 'number' ? row.points : typeof row.point === 'number' ? row.point : null,
    opposites: [],
  };
}

function pickToLeg(pick: DraftKingsPick): DraftKingsLeg {
  return { ...pick, player: null };
}

function readLeg(value: unknown): DraftKingsLeg | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const selection = String(row.selection ?? row.label ?? row.name ?? '');
  if (!selection && !row.outcomeId) return null;
  const opposites = Array.isArray(row.opposites)
    ? row.opposites.flatMap((opposite) => {
        const item = opposite as { selection?: unknown; american?: unknown };
        const american = americanFrom(item.american);
        return american == null ? [] : [{ selection: String(item.selection ?? ''), american }];
      })
    : [];
  return {
    outcomeId: row.outcomeId == null ? null : String(row.outcomeId),
    eventId: row.eventId == null ? null : String(row.eventId),
    eventName: String(row.eventName ?? row.matchup ?? 'Unknown matchup'),
    startDate: typeof row.startDate === 'string' ? row.startDate : null,
    league: row.league == null ? null : String(row.league),
    marketName: String(row.marketName ?? row.market ?? 'Market'),
    selection,
    player: row.player == null ? null : String(row.player),
    american: americanFrom(row.american ?? row.odds),
    point: typeof row.point === 'number' ? row.point : null,
    opposites,
  };
}

export async function resolveDraftKings(
  href: string,
  fetchShare: ShareFetch,
  capture?: (url: string) => Promise<unknown | null>,
  lookup: (ids: string[]) => Promise<DraftKingsPick[]> = loadDraftKingsPicks,
): Promise<{ legs: DraftLeg[]; parlayAmerican: number | null; notice: string | null }> {
  const target = draftKingsTarget(href);
  if (target.outcomes.length && !target.postId) return resolveOutcomes(target.outcomes, lookup);
  if (!target.postId)
    return {
      legs: [],
      parlayAmerican: null,
      notice: 'That DraftKings link did not include a shared post.',
    };
  let body: unknown = null;
  let missing = false;
  try {
    const opened = await fetchShare(href);
    body = opened.body;
  } catch {
    body = null;
  }
  if (!readDraftKingsPost(body)?.legs.length) {
    try {
      body = await loadDraftKingsComments(target.postId);
      missing = body == null;
    } catch {
      body = null;
    }
  }
  if (!readDraftKingsPost(body)?.legs.length && capture) {
    try {
      const captured = await capture(href);
      if (typeof captured === 'string') {
        const visible = renderedLegs(captured, 'DraftKings');
        if (visible.length)
          return {
            legs: visible,
            parlayAmerican: null,
            notice: 'The DraftKings page was read as text. Check each leg.',
          };
      } else {
        body = captured;
      }
    } catch {
      body = null;
    }
  }
  const post = readDraftKingsPost(body);
  if (missing)
    return {
      legs: [],
      parlayAmerican: null,
      notice: 'DraftKings did not publish that shared post.',
    };
  if (!post?.legs.length)
    return {
      legs: [],
      parlayAmerican: null,
      notice: 'The DraftKings link was seen and the slip was not read.',
    };
  const thin = post.legs
    .filter((leg) => leg.american == null || leg.eventName === 'Unknown matchup')
    .map((leg) => leg.outcomeId)
    .filter((id): id is string => !!id);
  if (thin.length) {
    const picks = await lookup(thin).catch(() => []);
    const byId = new Map(picks.map((pick) => [pick.outcomeId, pickToLeg(pick)]));
    post.legs = post.legs.map((leg) => {
      const picked = leg.outcomeId ? byId.get(leg.outcomeId) : undefined;
      return picked ?? leg;
    });
  }
  return {
    legs: legsFromDraftKings(post),
    parlayAmerican: post.parlayAmerican ?? null,
    notice: null,
  };
}

async function resolveOutcomes(
  ids: string[],
  lookup: (ids: string[]) => Promise<DraftKingsPick[]>,
): Promise<{ legs: DraftLeg[]; parlayAmerican: number | null; notice: string | null }> {
  let picks: DraftKingsPick[] = [];
  try {
    picks = await lookup(ids);
  } catch {
    picks = [];
  }
  const byId = new Map(picks.map((pick) => [pick.outcomeId, pick]));
  const legs = ids.map((id) => {
    const pick = byId.get(id);
    if (!pick) return emptyLeg(id, 'DraftKings did not return that outcome. Add the team, line, and price.');
    const [resolvedLeg] = legsFromDraftKings({ legs: [pickToLeg(pick)] });
    return resolvedLeg ?? emptyLeg(id, 'DraftKings did not return that outcome. Add the team, line, and price.');
  });
  const resolved = legs.filter((leg) => leg.status === 'resolved').length;
  const notice = resolved === ids.length ? null : `${resolved} of ${ids.length} selections came back from DraftKings.`;
  return { legs, parlayAmerican: null, notice };
}
