import type { PlayerStatLine } from '../prop-stats.js';

export type DriverFinish = {
  driver: string;
  position: number | null;
  status: 'finished' | 'dnf' | 'dsq' | 'dns';
};

export type EventResult = {
  espnEventId: string;
  oddsKey: string;
  startAt: string;
  state: 'pre' | 'in' | 'post';
  statusName: string;
  completed: boolean;
  home: { espnId: string | null; name: string; score: number | null };
  away: { espnId: string | null; name: string; score: number | null };
  periods: { home: number[]; away: number[] } | null;
  finishOrder?: DriverFinish[];
};

export type OutcomeProvider = {
  id: 'espn' | 'fake';
  scoreboard(oddsKey: string, day: string, signal: AbortSignal): Promise<EventResult[]>;
  boxScore(oddsKey: string, espnEventId: string, signal: AbortSignal): Promise<PlayerStatLine[] | null>;
};
