import { fetchJson, BROWSER } from '../../odds/http.js';
import { americanFrom, classifySelection, splitMatchup, type DraftLeg } from './shape.js';
import type { ShareFetch } from './transport.js';

export type DraftKingsLeg = {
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
  const postId = POST_ID.exec(url.pathname)?.[1] ?? null;
  const outcomes = (url.searchParams.get('outcomes') ?? '').split(',').map((id) => id.trim()).filter(Boolean);
  return { postId, outcomes };
}

export function legsFromDraftKings(post: DraftKingsPost): DraftLeg[] {
  if (!post.legs.length) return [emptyLeg(null, 'DraftKings did not include any legs. Add each leg below.')];
  return post.legs.map((leg) => {
    const sides = splitMatchup(leg.eventName);
    const classified = classifySelection(leg.marketName, leg.selection);
    const point = leg.point ?? classified.point;
    const prices = [
      ...(leg.american == null ? [] : [{ label: leg.selection, american: leg.american }]),
      ...((leg.opposites ?? []).map((opposite) => ({ label: opposite.selection, american: opposite.american }))),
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
      status: leg.american == null ? 'needs-edit' as const : 'resolved' as const,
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
  const record = body as { legs?: unknown; parlayAmerican?: unknown; data?: unknown; post?: unknown };
  const source = Array.isArray(record.legs) ? record : record.data && typeof record.data === 'object' ? record.data as { legs?: unknown; parlayAmerican?: unknown } : record.post && typeof record.post === 'object' ? record.post as { legs?: unknown; parlayAmerican?: unknown } : null;
  if (!source || !Array.isArray(source.legs)) return null;
  const legs = source.legs.map(readLeg).filter((leg): leg is DraftKingsLeg => leg != null);
  return { parlayAmerican: americanFrom(source.parlayAmerican), legs };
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

const SOCIAL = [
  (id: string) => `https://sportsbook.draftkings.com/sites/US-IL-SB/api/social/v1/posts/${id}`,
  (id: string) => `https://sportsbook-nash.draftkings.com/sites/US-IL-SB/api/social/v1/posts/${id}`,
];

export async function loadDraftKingsPost(postId: string): Promise<DraftKingsPost | null> {
  for (const url of SOCIAL) {
    try {
      const body = await fetchJson(url(postId), { 'User-Agent': BROWSER, Accept: 'application/json' }, 'DraftKings');
      const post = readDraftKingsPost(body);
      if (post?.legs.length) return post;
    } catch {
      // The next public route, then the browser capture, may still have the post.
    }
  }
  return null;
}

export async function resolveDraftKings(href: string, fetchShare: ShareFetch, capture?: (url: string) => Promise<unknown | null>): Promise<{ legs: DraftLeg[]; parlayAmerican: number | null }> {
  const target = draftKingsTarget(href);
  if (target.outcomes.length && !target.postId) {
    return { legs: target.outcomes.map((id) => emptyLeg(id, 'DraftKings outcome ids need a line and a price.')), parlayAmerican: null };
  }
  let post: DraftKingsPost | null = null;
  if (target.postId) {
    try {
      const opened = await fetchShare(href);
      post = readDraftKingsPost(opened.body);
    } catch {
      post = null;
    }
    if (!post?.legs.length) {
      try {
        post = await loadDraftKingsPost(target.postId);
      } catch {
        post = null;
      }
    }
    if (!post?.legs.length && capture) {
      try {
        post = readDraftKingsPost(await capture(href));
      } catch {
        post = null;
      }
    }
  }
  if (!post?.legs.length) {
    return { legs: [emptyLeg(target.postId, 'DraftKings did not publish that shared post. Add each leg below.')], parlayAmerican: null };
  }
  return { legs: legsFromDraftKings(post), parlayAmerican: post.parlayAmerican ?? null };
}
