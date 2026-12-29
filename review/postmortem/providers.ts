import { createHash } from 'node:crypto';
import { Value } from '@sinclair/typebox/value';
import { type PostmortemCritique, PostmortemCritiqueSchema } from '../../shared/review-contracts.js';
import type { ReviewDb } from '../db.js';
import { stampIso } from '../time.js';
import type { CritiquePacket } from './packet.js';
import { POSTMORTEM_PROMPT_VERSION } from './prompt.js';

export type CritiqueResult = {
  critique: PostmortemCritique | { invalid: true; raw: string };
  stripped: number;
  invalid: boolean;
  provider: 'template' | 'fake';
  promptVersion: string;
};

const MISS_CATEGORY: Record<string, PostmortemCritique['key_misses'][number]['category']> = {
  overconfident_favorite: 'model-overconfidence',
  longshot_drag: 'price',
  correlated_sgp_miss: 'correlation',
  high_vig_market: 'price',
  single_leg_buster: 'correlation',
  sport_cold_streak: 'process',
  calibration_gap: 'model-overconfidence',
  gate_cost: 'process',
  no_call_cost: 'data-gap',
  stale_price: 'process',
  thin_evidence: 'evidence',
  injury_flag_ignored: 'injury',
  draw_killed_moneyline: 'variance',
  key_number_push: 'variance',
  market_beat_model: 'model-overconfidence',
  clean_run: 'variance',
};

export function templateCritique(packet: CritiquePacket): PostmortemCritique {
  const tags = [...packet.tags].sort((a, b) => a.tag.localeCompare(b.tag));
  const misses = tags
    .flatMap((tag) =>
      tag.legIds.slice(0, 1).map((legId) => ({
        legId,
        why: tag.evidence.slice(0, 400),
        signal_missed: tag.tag,
        category: MISS_CATEGORY[tag.tag] ?? 'variance',
      })),
    )
    .slice(0, 8);
  return {
    summary: (tags.length
      ? `${tags.length} ${tags.length === 1 ? 'pattern' : 'patterns'} flagged in this run.`
      : 'No diagnostic tags.'
    ).slice(0, 600),
    key_misses: misses,
    what_worked: [],
    concrete_adjustments: tags.slice(0, 5).map((tag) => ({
      title: tag.tag,
      detail: tag.evidence.slice(0, 600),
      target_area: 'none' as const,
      scope: {},
      expected_effect: tag.evidence.slice(0, 400),
      testable_rule: null,
    })),
    prompt_or_filter_diff_suggestion: null,
    variance_vs_process: varianceLabel(misses, tags),
    confidence_note: 'This is one run. Verify confidence is not a win probability.',
  };
}

export function fakeCritique(packet: CritiquePacket, mode: 'valid' | 'unknown-leg' | 'invalid' = 'valid'): unknown {
  if (mode === 'invalid') return 'this is not json {';
  const critique = templateCritique(packet);
  if (mode === 'unknown-leg') {
    const extra: PostmortemCritique['key_misses'][number] = {
      legId: 'leg_deadbeefdeadbeefdeadbeef',
      why: 'missing',
      signal_missed: 'none',
      category: 'variance',
    };
    critique.key_misses = [...critique.key_misses, extra].slice(0, 8);
  }
  return critique;
}

export function acceptCritique(raw: unknown, knownLegIds: Set<string>): CritiqueResult {
  const first = repair(raw);
  const second = first.ok ? first : repair(first.raw);
  if (!second.ok) {
    return {
      critique: { invalid: true, raw: second.raw },
      stripped: 0,
      invalid: true,
      provider: 'template',
      promptVersion: POSTMORTEM_PROMPT_VERSION,
    };
  }
  let stripped = 0;
  const critique = second.value;
  critique.key_misses = critique.key_misses.filter((row) => {
    if (knownLegIds.has(row.legId)) return true;
    stripped += 1;
    return false;
  });
  critique.what_worked = critique.what_worked.filter((row) => {
    if (row.legId == null || knownLegIds.has(row.legId)) return true;
    stripped += 1;
    return false;
  });
  if (!Value.Check(PostmortemCritiqueSchema, critique)) {
    return {
      critique: { invalid: true, raw: JSON.stringify(raw).slice(0, 4000) },
      stripped,
      invalid: true,
      provider: 'template',
      promptVersion: POSTMORTEM_PROMPT_VERSION,
    };
  }
  return {
    critique,
    stripped,
    invalid: false,
    provider: 'template',
    promptVersion: POSTMORTEM_PROMPT_VERSION,
  };
}

function repair(raw: unknown): { ok: true; value: PostmortemCritique } | { ok: false; raw: string } {
  const text = typeof raw === 'string' ? raw : JSON.stringify(raw);
  try {
    const parsed = typeof raw === 'string' ? (JSON.parse(extractJson(raw)) as unknown) : raw;
    if (Value.Check(PostmortemCritiqueSchema, parsed)) return { ok: true, value: parsed };
    return { ok: false, raw: text.slice(0, 4000) };
  } catch {
    return { ok: false, raw: text.slice(0, 4000) };
  }
}

export function storeCritique(
  db: ReviewDb,
  runId: string,
  provider: 'template' | 'fake',
  raw: unknown,
  knownLegIds: Set<string>,
) {
  const accepted = acceptCritique(raw, knownLegIds);
  accepted.provider = provider;
  const hash = createHash('sha256').update(JSON.stringify(raw)).digest('hex');
  const latest = db.get<{ version: number }>(
    'SELECT version FROM run_postmortems WHERE run_id = ? AND layer = ? ORDER BY version DESC LIMIT 1',
    [runId, 'critique'],
  );
  const version = (latest?.version ?? 0) + 1;
  const now = stampIso();
  const id = `pm_${hash.slice(0, 12)}${version.toString(16).padStart(4, '0')}`;
  db.run(
    `INSERT INTO run_postmortems (
      postmortem_id, run_id, layer, version, metrics_json, tags_json, critique_json, provider, prompt_version, input_hash, created_at, updated_at
    ) VALUES (?, ?, 'critique', ?, '{}', '[]', ?, ?, ?, ?, ?, ?)`,
    [
      id,
      runId,
      version,
      JSON.stringify(accepted.critique),
      provider === 'fake' ? 'template' : provider,
      POSTMORTEM_PROMPT_VERSION,
      hash,
      now,
      now,
    ],
  );
  return accepted;
}

function varianceLabel(
  misses: { category: string }[],
  tags: { severity: string }[],
): PostmortemCritique['variance_vs_process'] {
  if (!tags.length) return 'mostly-variance';
  const processMiss = misses.some((row) => row.category === 'process' || row.category === 'data-gap');
  const varianceMiss = misses.some((row) => row.category === 'variance');
  if (processMiss && varianceMiss) return 'mixed';
  if (processMiss || tags.some((tag) => tag.severity === 'critical')) return 'mostly-process';
  return tags.length ? 'mixed' : 'mostly-variance';
}

function extractJson(text: string) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) return text.slice(start, end + 1);
  return text;
}
