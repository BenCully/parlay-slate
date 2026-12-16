import { ApiError } from '../../app/api';

/** Plain-language critique-not-configured sentences (REVIEW-11). */
export const JEV_NOT_CONFIGURED = "Jev critique isn't set up on this server, so nothing was sent.";
export const TAIL_JEV_NOT_CONFIGURED = "Tail-Jev critique isn't set up on this server, so nothing was sent.";

/**
 * Plain-language text for a failed critique request. A
 * PROVIDER_NOT_CONFIGURED error never surfaces the raw server message
 * (env-var names, missing-API notes).
 */
export function critiqueErrorText(error: unknown): string {
  if (error instanceof ApiError && error.code === 'PROVIDER_NOT_CONFIGURED') {
    return JEV_NOT_CONFIGURED;
  }
  if (error instanceof ApiError) return error.message;
  return 'That critique could not be generated.';
}

// Mirrors DIAGNOSTIC_TAG_IDS in review/diagnostics.ts with the labels from
// TAG_LABEL in review/repo/analytics.ts. The web bundle cannot import the
// server-side review modules, so the id+label list is copied here. The
// server validates the `tag` filter against its own list.
export const DIAGNOSTIC_TAGS = [
  { id: 'overconfident_favorite', label: 'Overconfident favorites' },
  { id: 'longshot_drag', label: 'Longshot drag' },
  { id: 'correlated_sgp_miss', label: 'Correlated misses' },
  { id: 'high_vig_market', label: 'High vig' },
  { id: 'single_leg_buster', label: 'Single-leg buster' },
  { id: 'sport_cold_streak', label: 'Cold streak' },
  { id: 'calibration_gap', label: 'Calibration gap' },
  { id: 'gate_cost', label: 'Gate cost' },
  { id: 'no_call_cost', label: 'No-call cost' },
  { id: 'stale_price', label: 'Stale price' },
  { id: 'thin_evidence', label: 'Thin evidence' },
  { id: 'injury_flag_ignored', label: 'Injury flag ignored' },
  { id: 'draw_killed_moneyline', label: 'Draw beat the favorite' },
  { id: 'key_number_push', label: 'Key-number push' },
  { id: 'market_beat_model', label: 'Market beat the model' },
  { id: 'clean_run', label: 'Clean run' },
] as const;

export function tagLabel(id: string): string {
  return DIAGNOSTIC_TAGS.find((tag) => tag.id === id)?.label ?? id;
}

/** Severity text for a diagnostic tag. `info` tags render no badge at all. */
export function tagSeverityLabel(severity: string): string | null {
  if (severity === 'info') return null;
  if (severity === 'warn') return 'Warning';
  if (severity === 'critical') return 'Critical';
  return severity;
}

const VARIANCE_LABELS: Record<string, string> = {
  mixed: 'Mixed',
  'mostly-variance': 'Mostly luck',
  'mostly-process': 'Mostly process',
};

/** Plain-language label for a critique's variance-vs-process value. */
export function varianceLabelText(value: string): string {
  return VARIANCE_LABELS[value] ?? value;
}
