/** Folded team names shared by the evidence client and the browser crest resolver. */

const DROP = new Set(['fc', 'afc', 'cf', 'sc', 'ac', 'as', 'sv', 'fsv', 'fk', 'vfb', 'tsg', 'rb', 'de', 'and']);

const ALIASES: Record<string, string> = {
  koln: 'cologne',
  'bayern munchen': 'bayern munich',
  'sporting lisbon': 'sporting cp',
  'athletic bilbao': 'athletic club',
  hamburger: 'hamburg',
  'club bruges': 'club brugge',
  inter: 'internazionale',
  'inter milan': 'internazionale',
  'slavia praha': 'slavia prague',
  'los angeles clippers': 'la clippers',
  'los angeles': 'lafc',
  'los angeles galaxy': 'la galaxy',
  'new york red bulls': 'red bull new york',
  'ny red bulls': 'red bull new york',
  'dc united': 'd c united',
  nyc: 'new york city',
  'sporting kc': 'sporting kansas city',
  skc: 'sporting kansas city',
  'oakland athletics': 'athletics',
  'sacramento athletics': 'athletics',
  'las vegas athletics': 'athletics',
  'st johns': 'st john s red storm',
  seattle: 'seattle u redhawks',
  albany: 'ualbany great danes',
  'new orleans': 'lsu new orleans privateers',
  citadel: 'the citadel bulldogs',
  'nebraska omaha mavericks': 'omaha mavericks',
  'nebraska omaha': 'omaha mavericks',
  'miami ohio': 'miami oh redhawks',
  'union college': 'union garnet chargers',
  umass: 'massachusetts minutemen',
  'alaska fairbanks': 'alaska nanooks',
  alcorn: 'alcorn state braves',
};

export function foldName(name: string) {
  return name
    .replace(/[øØ]/g, 'o')
    .replace(/[æÆ]/g, 'ae')
    .replace(/[åÅ]/g, 'a')
    .replace(/ß/g, 'ss')
    .replace(/[łŁ]/g, 'l')
    .normalize('NFD')
    .replace(/\p{M}/gu, '');
}

export function nameKey(name: string) {
  return foldName(name)
    .toLowerCase()
    .replace(/\b(jr|sr|ii|iii|iv|v)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

/** A trailing women's mark posted by a book, such as `Iowa (W)` or `Maryland [W]`. */
function withoutWomenMark(name: string) {
  return name.replace(/\s*[\[(]w[\])]\s*$/i, '');
}

/** Folded team name that keeps spaces. Apostrophes and punctuation become spaces. */
export function matchKey(name: string) {
  return foldName(withoutWomenMark(name))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function canonName(name: string) {
  return foldName(name)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token && !DROP.has(token) && !/^\d+$/.test(token))
    .join(' ');
}

/** Alias applied after accent folding, or undefined when the name is not in the table. */
export function aliasTarget(name: string) {
  return ALIASES[matchKey(name)];
}

/** Alias for a key that is already folded. The club matcher looks up the canon key, not the spaced name. */
export function aliasForKey(key: string) {
  return ALIASES[key];
}

/** Club name after dropping FC and AS, then the alias table. FotMob and the Odds API share this key. */
export function clubKey(name: string) {
  const key = canonName(name);
  return ALIASES[key] ?? key;
}
