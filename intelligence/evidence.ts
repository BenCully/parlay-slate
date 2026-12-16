// Neutral ESPN and FotMob facts for one pasted leg. The claim string stays out of the evidence (R01).
import type { ResolvedLegDto } from '../shared/contracts.js';
import { matchKey } from '../shared/names.js';
import { identifyLeague } from './leagues.js';

export type LegFacts = {
  covered: boolean;
  record: string | null;
  margin: number | null;
  scored: number | null;
  allowed: number | null;
  rest: string | null;
  injury: string | null;
  opponentRecord: string | null;
  opponentMargin: number | null;
  opponentScored: number | null;
  opponentAllowed: number | null;
  table: string | null;
  opponentTable: string | null;
  playerLine: string | null;
  brief: string | null;
};

const EMPTY: LegFacts = {
  covered: false,
  record: null,
  margin: null,
  scored: null,
  allowed: null,
  rest: null,
  injury: null,
  opponentRecord: null,
  opponentMargin: null,
  opponentScored: null,
  opponentAllowed: null,
  table: null,
  opponentTable: null,
  playerLine: null,
  brief: null,
};

export function claimFor(
  leg: Pick<ResolvedLegDto, 'market' | 'team' | 'player' | 'side' | 'point' | 'selectionLabel' | 'matchup'>,
) {
  const who = leg.player || leg.team || leg.side || leg.selectionLabel;
  if (leg.market === 'prop' && leg.player) {
    const side = leg.side ?? 'the posted side';
    const line = leg.point == null ? '' : ` ${leg.point}`;
    return `${leg.player} ${side}${line}`.replace(/\s+/g, ' ').trim();
  }
  if (leg.market === 'spread' && leg.point != null) return `${who} covers ${leg.point > 0 ? '+' : ''}${leg.point}`;
  if (leg.market === 'total') return `${leg.side ?? 'The total'} ${leg.point ?? ''}`.trim();
  if (leg.market === 'moneyline') return `${who} wins`;
  return `${who} in ${leg.matchup}`;
}

export function factsText(facts: LegFacts) {
  if (!facts.covered) return 'No ESPN evidence is available for this sport.';
  const lines = [
    facts.record ? `Team record ${facts.record}.` : '',
    facts.margin != null ? `Recent average margin ${facts.margin}.` : '',
    facts.scored != null ? `Recent points scored ${facts.scored}.` : '',
    facts.allowed != null ? `Recent points allowed ${facts.allowed}.` : '',
    facts.rest ? `Rest ${facts.rest}.` : '',
    facts.injury ? `Injuries ${facts.injury}.` : '',
    facts.opponentRecord ? `Opponent record ${facts.opponentRecord}.` : '',
    facts.opponentMargin != null ? `Opponent recent average margin ${facts.opponentMargin}.` : '',
    facts.opponentScored != null ? `Opponent recent points scored ${facts.opponentScored}.` : '',
    facts.opponentAllowed != null ? `Opponent recent points allowed ${facts.opponentAllowed}.` : '',
    facts.table ? `Table ${facts.table}.` : '',
    facts.opponentTable ? `Opponent table ${facts.opponentTable}.` : '',
    facts.playerLine ?? '',
    facts.brief ?? '',
  ];
  const text = lines.filter(Boolean).join(' ');
  return text || 'ESPN did not return a recent form line.';
}

/** Facts for Jev. The returned claim is not copied into the evidence text. */
export async function evidenceForLeg(leg: ResolvedLegDto): Promise<{ claim: string; facts: LegFacts }> {
  const claim = claimFor(leg);
  const league = identifyLeague({ sport: leg.sport, league: leg.league, oddsKey: leg.oddsKey });
  if (!league) return { claim, facts: EMPTY };
  const team = leg.team || (leg.market === 'total' ? leg.homeTeam : leg.side);
  const opponent = otherSide(team, leg.homeTeam, leg.awayTeam);
  if (!team || !opponent) return { claim, facts: { ...EMPTY, covered: false } };
  const home = leg.homeTeam != null && matchKey(team) === matchKey(leg.homeTeam);
  let facts: LegFacts = { ...EMPTY, covered: true };
  try {
    const brief = await league.source.getBrief({
      team,
      opponent,
      home,
      commence: leg.kickoff ?? new Date().toISOString(),
    });
    // A leg with no kickoff is read against now, so say the brief is current
    // form rather than form at kickoff.
    const text =
      leg.kickoff == null && brief.text
        ? `${brief.text} (Recent form as of today, not form at kickoff.)`
        : brief.text || null;
    facts = {
      ...facts,
      record: brief.pick.record || null,
      margin: brief.pick.margin,
      scored: brief.pick.scored,
      allowed: brief.pick.allowed,
      rest: brief.pick.rest || null,
      injury: brief.pick.injury || null,
      opponentRecord: brief.opponent.record || null,
      opponentMargin: brief.opponent.margin,
      opponentScored: brief.opponent.scored,
      opponentAllowed: brief.opponent.allowed,
      table: brief.pick.table ?? null,
      opponentTable: brief.opponent.table ?? null,
      brief: text,
    };
  } catch {
    facts = {
      ...facts,
      record: 'no recent games',
      injury: 'no significant injuries listed',
      brief: 'ESPN did not answer.',
    };
  }
  if (leg.player && leg.market === 'prop' && league.source.profile) {
    facts.playerLine = await playerLine(league.source.profile, team, leg);
  }
  return { claim, facts };
}

async function playerLine(
  profile: NonNullable<ReturnType<typeof identifyLeague>>['source']['profile'],
  team: string,
  leg: ResolvedLegDto,
) {
  if (!profile || !leg.player) return null;
  const info = [...profile.core, ...profile.extra].find((market) => market.market === leg.statKey);
  if (!info) return null;
  try {
    const rosters = await profile.loadRosters([team]);
    const player = rosters.match(team, leg.player);
    if (!player) return null;
    const line = await profile.recentStat(player, info.stat, info.phrase);
    const side = /under/i.test(leg.side ?? '') ? 'under' : /over/i.test(leg.side ?? '') ? 'over' : 'yes';
    return line(side, leg.point).text;
  } catch {
    return null;
  }
}

function otherSide(team: string | null, home: string | null, away: string | null) {
  if (!team || !home || !away) return null;
  if (matchKey(team) === matchKey(home)) return away;
  if (matchKey(team) === matchKey(away)) return home;
  return null;
}

export function judgeState(claim: string, facts: LegFacts, marketType: string) {
  const factualEvidence = factsText(facts).split(claim).join('').trim();
  return { claim, factualEvidence, marketType };
}
