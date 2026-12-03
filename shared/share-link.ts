// Book detection for a pasted share message. No DNS and no fetch, so the browser can use it.

export const SLIP_BOOKS = ['draftkings', 'hardrock', 'betmgm', 'fanduel', 'manual'] as const;

export type SlipBook = (typeof SLIP_BOOKS)[number];

export const BOOK_LABEL: Record<SlipBook, string> = {
  draftkings: 'DraftKings',
  hardrock: 'Hard Rock Bet',
  betmgm: 'BetMGM',
  fanduel: 'FanDuel',
  manual: 'Manual',
};

// Exact hosts the share resolvers fetch. A dangling subdomain of a book is not on this list.
// intelligence/resolvers/hosts.ts re-exports bookFromHostname for those callers.
const HOSTS: { host: string; book: SlipBook }[] = [
  { host: 'share.hardrock.bet', book: 'hardrock' },
  { host: 'app.hardrock.bet', book: 'hardrock' },
  { host: 'api.hardrocksportsbook.com', book: 'hardrock' },
  { host: 'sportsbook.draftkings.com', book: 'draftkings' },
  { host: 'sportsbook-nash.draftkings.com', book: 'draftkings' },
  { host: 'api.draftkings.com', book: 'draftkings' },
  { host: 'sportsbook.fanduel.com', book: 'fanduel' },
  { host: 'account.sportsbook.fanduel.com', book: 'fanduel' },
  { host: 'api.sportsbook.fanduel.com', book: 'fanduel' },
  { host: 'smp.il.sportsbook.fanduel.com', book: 'fanduel' },
  { host: 'scan.il.sportsbook.fanduel.com', book: 'fanduel' },
];

const BETMGM_STATE = /^(?:www|promo|sports)\.[a-z]{2}\.betmgm\.com$/;

const TRACKING = /^(?:wm|tdpeh|pid|fbclid|gclid|mc_cid|mc_eid)$/i;

export function bookFromHostname(hostname: string): SlipBook | null {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  const exact = HOSTS.find((row) => row.host === host);
  if (exact) return exact.book;
  if (BETMGM_STATE.test(host)) return 'betmgm';
  return null;
}

/** First https URL, or a hardrock:// betslip when the paste has no https URL. */
export function extractShareTarget(text: string): { href: string; deepLink: string | null } | null {
  const https = /https:\/\/[^\s<>"']+/i.exec(text);
  if (https?.[0]) {
    const href = https[0].replace(/[),.;]+$/, '');
    const deep = deepLinkFromText(`${href} ${text}`);
    return { href, deepLink: deep };
  }
  const deepLink = deepLinkFromText(text);
  if (!deepLink) return null;
  return { href: deepLink, deepLink };
}

export function deepLinkFromText(text: string) {
  const match = /hardrock:\/\/betslip\/[0-9,]{4,}/i.exec(text);
  if (match?.[0]) return match[0];
  // Share hosts carry the deep link percent-encoded inside deep_link_value.
  for (const url of text.matchAll(/https:\/\/[^\s<>"']+/gi)) {
    try {
      const value = new URL(url[0]).searchParams.get('deep_link_value');
      const encoded = value?.match(/hardrock:\/\/betslip\/[0-9,]{4,}/i)?.[0];
      if (encoded) return encoded;
    } catch {
      // A url the parser cannot read is not the deep link.
    }
  }
  return null;
}

export function detectBook(text: string): SlipBook | null {
  if (/hardrock:\/\/betslip\//i.test(text) || /hardrock\.bet/i.test(text)) return 'hardrock';
  const target = extractShareTarget(text);
  if (!target || target.href.startsWith('hardrock:')) return target ? 'hardrock' : null;
  try {
    return bookFromHostname(new URL(target.href).hostname);
  } catch {
    return null;
  }
}

/** Drop affiliate and campaign parameters. Selection parameters stay. */
export function stripTracking(href: string) {
  const url = new URL(href);
  const kept = new URLSearchParams();
  for (const [key, value] of url.searchParams) {
    if (TRACKING.test(key) || key.toLowerCase().startsWith('utm_') || key.toLowerCase().startsWith('af_')) continue;
    kept.append(key, value);
  }
  url.search = kept.toString();
  url.hash = '';
  return url;
}
