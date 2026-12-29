import type { RunActor, RunFileStatus, SavedSlate } from '../shared/saved-slate.js';
import type { DataPaths } from './paths.js';
import type { RunNote } from './progress.js';

type LeagueScope = { sport: string; league: string };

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
  /** Bypass and overwrite the exact decision cache (R19). Separate from
   *  `fresh`, which refreshes prices only. Omitted means cached. */
  decisionsFresh?: boolean;
  /** Factor venue weather into the evidence. Omitted means off, and off is not saved. */
  weather?: boolean;
  /** Append prop hit-rate context to prop evidence. Omitted means off, and off is not saved. */
  propContext?: boolean;
  risk: number;
};

export type RunContext = {
  paths: DataPaths;
  runId: string;
  signal: AbortSignal;
  onProgress?: (note: RunNote) => void;
  ranBy?: RunActor;
};

export type RunOutcome = {
  status: RunFileStatus;
  slate: SavedSlate | null;
  message: string;
  problems: string[];
};
