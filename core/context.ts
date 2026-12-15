import type { DataPaths } from './paths.js';
import type { RunNote } from './progress.js';
import type { RunFileStatus, SavedSlate } from '../shared/saved-slate.js';

export type LeagueScope = { sport: string; league: string };

export type RunScope = { type: 'all' } | { type: 'leagues'; leagues: LeagueScope[] };

export type ValidatedRunOptions = {
  mode: 'current' | 'day' | 'odds-replay';
  day?: string;
  oddsDay?: string;
  model: 'jev' | 'tail-jev';
  source: string;
  scope: RunScope;
  includeProps: boolean;
  fresh: boolean;
  risk: number;
};

export type RunContext = {
  paths: DataPaths;
  runId: string;
  signal: AbortSignal;
  onProgress?: (note: RunNote) => void;
};

export type RunOutcome = {
  status: RunFileStatus;
  slate: SavedSlate | null;
  message: string;
  problems: string[];
};
