import type { SlipBook } from '../../shared/share-link.js';
import { captureShareJson } from '../browser-resolver.js';
import { guardedRequest, type LookupFn } from '../url-guard.js';
import { resolveBetMgm } from './betmgm.js';
import { resolveDraftKings } from './draftkings.js';
import { resolveFanDuel } from './fanduel.js';
import { resolveHardRock } from './hardrock.js';
import type { DraftLeg } from './shape.js';
import type { ShareFetch } from './transport.js';

export type ResolveDraft = {
  book: SlipBook;
  legs: DraftLeg[];
  sharedParlayAmerican: number | null;
  notice: string | null;
};

export type ResolverDeps = {
  fetchShare?: ShareFetch;
  capture?: (url: string) => Promise<unknown | null>;
  lookup?: LookupFn;
};

function shareFetch(lookup?: LookupFn): ShareFetch {
  return async (url, init) => guardedRequest(url, init, lookup);
}

export async function resolveBook(book: SlipBook, href: string, deepLink: string | null, deps: ResolverDeps = {}): Promise<ResolveDraft> {
  const fetchShare = deps.fetchShare ?? shareFetch(deps.lookup);
  const capture = deps.capture ?? ((url: string) => captureShareJson(url).catch(() => null));
  if (book === 'fanduel') {
    const legs = await resolveFanDuel(href, fetchShare);
    return { book, legs, sharedParlayAmerican: null, notice: noticeFor(legs) };
  }
  if (book === 'betmgm') {
    const legs = await resolveBetMgm(href, fetchShare);
    return { book, legs, sharedParlayAmerican: null, notice: noticeFor(legs) };
  }
  if (book === 'draftkings') {
    const result = await resolveDraftKings(href, fetchShare, capture);
    return { book, legs: result.legs, sharedParlayAmerican: result.parlayAmerican, notice: noticeFor(result.legs) };
  }
  const legs = await resolveHardRock(href, deepLink, fetchShare, capture);
  return { book: 'hardrock', legs, sharedParlayAmerican: null, notice: noticeFor(legs) };
}

function noticeFor(legs: DraftLeg[]) {
  const missing = legs.filter((leg) => leg.status !== 'resolved').length;
  if (!missing) return null;
  if (missing === legs.length) return 'None of the legs could be read from the link. Complete them below. Previewing a link does not call Jev.';
  return `${legs.length - missing} of ${legs.length} legs loaded from the link. Complete or edit the rest below.`;
}
