// NHL goalies and MLB probable pitchers. Display text is derived here.
// The evidence sentence is factual: no advice words. Gate numbers do not live here.
import { type TSchema, Type } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import type { SavedStarter, SavedStarters, SavedStartersGame } from './saved-slate.js';

const nul = <T extends TSchema>(schema: T) => Type.Union([schema, Type.Null()]);

const StarterSchema = Type.Object(
  {
    side: Type.Union([Type.Literal('home'), Type.Literal('away')]),
    name: Type.String({ minLength: 1, maxLength: 80 }),
    status: Type.Union([
      Type.Literal('confirmed'),
      Type.Literal('expected'),
      Type.Literal('probable'),
      Type.Literal('unknown'),
    ]),
    era: Type.Optional(nul(Type.Number())),
    savePct: Type.Optional(nul(Type.Number())),
    goalsAgainstAvg: Type.Optional(nul(Type.Number())),
    wins: Type.Optional(nul(Type.Number())),
    losses: Type.Optional(nul(Type.Number())),
  },
  { additionalProperties: false },
);

const StarterGameSchema = Type.Object(
  {
    eventId: Type.String({ maxLength: 160 }),
    league: Type.String({ maxLength: 40 }),
    status: Type.Union([Type.Literal('used'), Type.Literal('unavailable')]),
    reason: Type.Optional(
      Type.Union([Type.Literal('fetch-failed'), Type.Literal('offline'), Type.Literal('no-scoreboard')]),
    ),
    starters: Type.Optional(Type.Array(StarterSchema, { maxItems: 2 })),
    sentence: nul(Type.String({ maxLength: 400 })),
  },
  { additionalProperties: false },
);

export const StartersBlockSchema = Type.Object(
  {
    enabled: Type.Boolean(),
    version: Type.Literal('starters-v1'),
    counts: Type.Object(
      {
        used: Type.Integer({ minimum: 0 }),
        unavailable: Type.Integer({ minimum: 0 }),
      },
      { additionalProperties: false },
    ),
    games: Type.Array(StarterGameSchema, { maxItems: 400 }),
  },
  { additionalProperties: false },
);

export function starterCounts(games: readonly SavedStartersGame[]) {
  return {
    used: games.filter((game) => game.status === 'used').length,
    unavailable: games.filter((game) => game.status === 'unavailable').length,
  };
}

/** Drop a block the response contract would reject, instead of failing the slate. */
export function startersBlockForDto(block: SavedStarters | undefined): SavedStarters | undefined {
  if (!block) return undefined;
  return Value.Check(StartersBlockSchema, block) ? block : undefined;
}

export function gameStarters(games: readonly SavedStartersGame[] | undefined, eventId: string | undefined) {
  if (!eventId || !games) return undefined;
  return games.find((game) => game.eventId === eventId);
}

function pitcherLeague(league: string) {
  return league === 'MLB' || league === 'baseball_mlb';
}

function lastName(name: string) {
  const parts = name.trim().split(/\s+/);
  return parts[parts.length - 1] || name;
}

function formatSavePct(value: number) {
  const scaled = value > 1 && value <= 100 ? value / 100 : value;
  return scaled.toFixed(3).replace(/^0/, '');
}

function formatEra(value: number) {
  return value.toFixed(2);
}

function statPhrase(starter: SavedStarter) {
  const bits: string[] = [];
  if (starter.savePct != null) bits.push(`${formatSavePct(starter.savePct)} save percentage`);
  if (starter.era != null) bits.push(`${formatEra(starter.era)} ERA`);
  if (starter.goalsAgainstAvg != null) bits.push(`${formatEra(starter.goalsAgainstAvg)} goals-against average`);
  if (starter.wins != null) bits.push(`${starter.wins} wins`);
  if (starter.losses != null) bits.push(`${starter.losses} losses`);
  return bits.join(', ');
}

function ordered(starters: readonly SavedStarter[] | undefined) {
  return (['away', 'home'] as const)
    .map((side) => starters?.find((starter) => starter.side === side))
    .filter((starter): starter is SavedStarter => starter != null);
}

/** Matchup header. Null when the lookup found no names. */
export function starterHeaderText(game: SavedStartersGame): string | null {
  const pitcher = pitcherLeague(game.league);
  if (game.status === 'unavailable') return pitcher ? 'Pitchers unavailable' : 'Goalies unavailable';
  const text = ordered(game.starters)
    .map((starter) => `${lastName(starter.name)} (${starter.status})`)
    .join(' vs ');
  if (!text) return null;
  return pitcher ? text : `G: ${text}`;
}

/** Detail line. Stats that were not stored are left out. */
export function starterDetailText(game: SavedStartersGame): string | null {
  const pitcher = pitcherLeague(game.league);
  if (game.status === 'unavailable') {
    return pitcher ? 'Probable pitchers were unavailable.' : 'Starting goalies were unavailable.';
  }
  const rows = ordered(game.starters);
  if (!rows.length) return null;
  const parts = rows.map((starter) => {
    const stats = statPhrase(starter);
    return stats ? `${starter.name} (${starter.status}, ${stats})` : `${starter.name} (${starter.status})`;
  });
  return `${pitcher ? 'Pitchers' : 'Goalies'}: ${parts.join(' vs ')}.`;
}

export function unavailableStarterSentence(kind: 'goalie' | 'pitcher') {
  return kind === 'pitcher'
    ? 'Probable pitchers were unavailable for this game.'
    : 'Probable starters were unavailable for this game.';
}

/**
 * One factual sentence. Save percentage is named on the first goalie only,
 * matching the NHL wording. A stat that was not stored is omitted.
 */
export function starterSentence(
  starters: readonly SavedStarter[],
  labels: { home: string; away: string },
  kind: 'goalie' | 'pitcher',
): string | null {
  const rows = ordered(starters).flatMap((starter) => {
    const label = labels[starter.side]?.trim();
    return label ? [{ starter, label }] : [];
  });
  if (!rows.length) return null;
  let namedSave = false;
  const parts = rows.map(({ starter, label }) => {
    if (kind === 'pitcher') {
      const era = starter.era != null ? ` (${formatEra(starter.era)} ERA)` : '';
      return `${starter.name}${era} for ${label}`;
    }
    const bits: string[] = [starter.status];
    if (starter.savePct != null) {
      const pct = formatSavePct(starter.savePct);
      bits.push(namedSave ? pct : `${pct} save percentage`);
      namedSave = true;
    }
    return `${starter.name} (${bits.join(', ')}) for ${label}`;
  });
  const lead = kind === 'pitcher' ? 'Probable pitchers' : 'Probable starters';
  return `${lead}: ${parts.join(', ')}.`;
}
