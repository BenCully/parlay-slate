import type { PlayerStatLine } from '../prop-stats.js';
import type { DriverFinish, EventResult } from './provider.js';

type Json = Record<string, unknown>;

function record(value: unknown): Json | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : null;
}

function text(value: unknown) {
  return typeof value === 'string' ? value : '';
}

function num(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

export function parseScoreboard(body: unknown, oddsKey: string): EventResult[] {
  const root = record(body);
  const events = Array.isArray(root?.events) ? root.events : [];
  return events.flatMap((item) => {
    const event = record(item);
    const competition = record(Array.isArray(event?.competitions) ? event.competitions[0] : null);
    if (!event || !competition || !text(event.id)) return [];
    const status = record(record(competition.status)?.type);
    const state = text(status?.state);
    const competitors = Array.isArray(competition.competitors) ? competition.competitors : [];
    const finishOrder = competitors.flatMap((row) => driverOf(row));
    const homeRow = competitors.map(record).find((row) => row?.homeAway === 'home') ?? null;
    const awayRow = competitors.map(record).find((row) => row?.homeAway === 'away') ?? null;
    const home = sideOf(homeRow);
    const away = sideOf(awayRow);
    const homeLines = linesOf(homeRow);
    const awayLines = linesOf(awayRow);
    return [
      {
        espnEventId: text(event.id),
        oddsKey,
        startAt: text(event.date) || text(competition.date),
        state: state === 'in' || state === 'post' ? state : 'pre',
        statusName: text(status?.name) || 'STATUS_SCHEDULED',
        completed: status?.completed === true,
        home,
        away,
        periods: homeLines.length || awayLines.length ? { home: homeLines, away: awayLines } : null,
        ...(finishOrder.length ? { finishOrder } : {}),
      },
    ];
  });
}

function sideOf(row: Json | null): EventResult['home'] {
  const team = record(row?.team);
  const athlete = record(row?.athlete);
  return {
    espnId: text(team?.id) || null,
    name: text(team?.displayName) || text(athlete?.displayName),
    score: num(row?.score),
  };
}

function linesOf(row: Json | null) {
  const lines = Array.isArray(row?.linescores) ? row.linescores : [];
  return lines.flatMap((line) => {
    const value = num(record(line)?.value);
    return value == null ? [] : [value];
  });
}

function driverOf(value: unknown): DriverFinish[] {
  const row = record(value);
  const athlete = record(row?.athlete);
  const name = text(athlete?.displayName) || text(athlete?.fullName);
  if (!row || !name) return [];
  const statusName = text(record(record(row.status)?.type)?.name).toUpperCase();
  const position = num(row.order);
  const status = /DNS|DID_NOT_START/.test(statusName)
    ? 'dns'
    : /DSQ|DISQUAL/.test(statusName)
      ? 'dsq'
      : /DNF|DID_NOT_FINISH|RETIRED/.test(statusName)
        ? 'dnf'
        : 'finished';
  return [{ driver: name, position: status === 'finished' ? position : position, status }];
}

export function parseBoxScore(body: unknown): PlayerStatLine[] {
  const root = record(body);
  const box = record(root?.boxscore);
  const players = new Map<string, PlayerStatLine>();
  const teams = Array.isArray(box?.players) ? box.players : [];
  for (const teamValue of teams) {
    const team = record(teamValue);
    const teamId = text(record(team?.team)?.id) || null;
    for (const groupValue of Array.isArray(team?.statistics) ? team.statistics : []) {
      const group = record(groupValue);
      const keys = Array.isArray(group?.keys) ? group.keys.map(text) : [];
      for (const athleteValue of Array.isArray(group?.athletes) ? group.athletes : []) {
        addAthlete(players, record(athleteValue), teamId, keys);
      }
    }
  }
  for (const sideValue of Array.isArray(root?.rosters) ? root.rosters : []) {
    const side = record(sideValue);
    const teamId = text(record(side?.team)?.id) || null;
    for (const playerValue of Array.isArray(side?.roster) ? side.roster : []) {
      addSoccer(players, record(playerValue), teamId);
    }
  }
  return [...players.values()];
}

function addAthlete(players: Map<string, PlayerStatLine>, athlete: Json | null, teamId: string | null, keys: string[]) {
  if (!athlete) return;
  const person = record(athlete.athlete);
  const name = text(person?.displayName);
  if (!name) return;
  const line = ensure(players, text(person?.id), name, teamId);
  if (athlete.didNotPlay === true) line.played = false;
  const stats = Array.isArray(athlete.stats) ? athlete.stats : [];
  keys.forEach((key, index) => {
    const value = statNumber(stats[index], key);
    if (value != null) line.stats[key] = value;
  });
}

function addSoccer(players: Map<string, PlayerStatLine>, player: Json | null, teamId: string | null) {
  if (!player) return;
  const person = record(player.athlete);
  const name = text(person?.displayName);
  if (!name) return;
  const line = ensure(players, text(person?.id), name, teamId);
  if (player.active === false && player.starter === false) line.played = false;
  const appearances = (Array.isArray(player.stats) ? player.stats : [])
    .map(record)
    .find((stat) => stat?.name === 'appearances');
  if (appearances && num(appearances.displayValue) === 0) line.played = false;
  for (const statValue of Array.isArray(player.stats) ? player.stats : []) {
    const stat = record(statValue);
    const key = text(stat?.name);
    const value = num(stat?.displayValue);
    if (key && value != null) line.stats[key] = value;
  }
}

function ensure(players: Map<string, PlayerStatLine>, id: string, name: string, teamId: string | null) {
  const key = id || name;
  const existing = players.get(key);
  if (existing) return existing;
  const created: PlayerStatLine = {
    espnId: id || null,
    name,
    teamEspnId: teamId,
    played: true,
    stats: {},
  };
  players.set(key, created);
  return created;
}

function statNumber(value: unknown, key: string) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const textValue = String(value);
  if (key.includes('/') || key.includes('-')) {
    const head = textValue.split(/[/-]/)[0] ?? '';
    return num(head);
  }
  if (textValue.includes(':')) return null;
  return num(textValue);
}
