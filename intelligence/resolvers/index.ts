import type { SlipBook } from '../../shared/share-link.js';
import { captureShareJson } from '../browser-resolver.js';
import { guardedRequest, ShareUrlError, type LookupFn } from '../url-guard.js';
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

export async function resolveBook(
  book: SlipBook,
  href: string,
  deepLink: string | null,
  deps: ResolverDeps = {},
): Promise<ResolveDraft> {
  const fetchShare = deps.fetchShare ?? shareFetch(deps.lookup);
  const capture =
    deps.capture ??
    (async (url: string) => {
      try {
        return await captureShareJson(url);
      } catch (error) {
        if (error instanceof ShareUrlError) throw error;
        return null;
      }
    });
  if (book === 'fanduel') {
    const result = await resolveFanDuel(href, fetchShare);
    return { book, legs: result.legs, sharedParlayAmerican: null, notice: result.notice };
  }
  if (book === 'betmgm') {
    const result = await resolveBetMgm(href, fetchShare);
    return { book, legs: result.legs, sharedParlayAmerican: null, notice: result.notice };
  }
  if (book === 'draftkings') {
    const result = await resolveDraftKings(href, fetchShare, capture);
    return {
      book,
      legs: result.legs,
      sharedParlayAmerican: result.parlayAmerican,
      notice: result.notice,
    };
  }
  const result = await resolveHardRock(href, deepLink, fetchShare, capture);
  return { book: 'hardrock', legs: result.legs, sharedParlayAmerican: null, notice: result.notice };
}
