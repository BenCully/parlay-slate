import { useEffect, useState } from 'react';
import type { ReviewRunDto } from '../../../../shared/review-contracts.js';
import { ApiError } from '../../app/api';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import styles from './review.module.css';
import { tagLabel, tagSeverityLabel, varianceLabelText } from './tag-labels';

const JEV_NOT_CONFIGURED = "Jev critique isn't set up on this server, so nothing was sent.";
const TAIL_JEV_NOT_CONFIGURED = "Tail-Jev critique isn't set up on this server, so nothing was sent.";

/**
 * Plain-language text for a failed critique request. A
 * PROVIDER_NOT_CONFIGURED error never surfaces the raw server message
 * (env-var names, missing-API notes); the caller (the run review page)
 * can pass its mutation error through here instead of `error.message`.
 */
export function critiqueErrorText(error: unknown): string {
  if (error instanceof ApiError && error.code === 'PROVIDER_NOT_CONFIGURED') {
    return JEV_NOT_CONFIGURED;
  }
  if (error instanceof ApiError) return error.message;
  return 'That critique could not be generated.';
}

/**
 * Panel-side guard for the `message` prop: if the page hands us the raw
 * PROVIDER_NOT_CONFIGURED server text, swap it for the plain sentence so
 * raw server error text for that code is never rendered here.
 */
function panelMessageText(message: string): string {
  if (message.includes('AUTOJEV') || message.includes('Autojev does not return')) {
    return TAIL_JEV_NOT_CONFIGURED;
  }
  if (
    message.includes('PROVIDER_NOT_CONFIGURED') ||
    message.includes('TYPESAFE_API_KEY') ||
    message.includes('jev-recipes') ||
    message.includes('critique is not configured')
  ) {
    return JEV_NOT_CONFIGURED;
  }
  return message;
}

/** Older stored template summaries read "Layer A flagged N pattern(s)." */
function summaryText(summary: string): string {
  const match = /^Layer A flagged (\d+) pattern\(s\)\.$/.exec(summary.trim());
  return match ? `${match[1]} pattern(s) flagged in this run.` : summary;
}

export type PostmortemPatch = { humanNotes?: string; humanRating?: number };

export function PostmortemPanel({
  layerA,
  critiques,
  busy,
  message = '',
  onGenerate,
  onTrack,
  onSaveReview,
  saveBusy,
}: {
  layerA: ReviewRunDto['layerA'];
  critiques: ReviewRunDto['critiques'];
  busy: boolean;
  message?: string;
  onGenerate: (provider: 'template' | 'jev' | 'tail-jev') => void;
  onTrack: (title: string, body: string, category: string) => void;
  onSaveReview?: (id: string, patch: PostmortemPatch) => void;
  saveBusy?: boolean;
}) {
  const latest = critiques[0];
  const [rating, setRating] = useState(latest?.humanRating ? String(latest.humanRating) : '');
  const [notes, setNotes] = useState(latest?.humanNotes ?? '');
  useEffect(() => {
    setRating(latest?.humanRating ? String(latest.humanRating) : '');
    setNotes(latest?.humanNotes ?? '');
  }, [latest?.postmortemId, latest?.humanRating, latest?.humanNotes]);
  return (
    <section aria-labelledby="postmortem-title" className={styles.card} data-pane="">
      <h2 id="postmortem-title">What the numbers say</h2>
      <ul>
        {(layerA?.tags ?? []).map((tag) => {
          const severityLabel = tagSeverityLabel(tag.severity);
          return (
            <li key={tag.tag}>
              {severityLabel ? (
                <Badge tone={tag.severity === 'critical' ? 'call' : 'neutral'}>{severityLabel}</Badge>
              ) : null}
              <strong> {tag.label}</strong>
              <p>{tag.evidence}</p>
              <Button
                variant="ghost"
                className={styles.tap}
                onClick={() => onTrack(tag.label, tag.evidence, tag.tag === 'gate_cost' ? 'gate-proposal' : 'other')}
              >
                Track as lesson
              </Button>
            </li>
          );
        })}
      </ul>
      {!layerA?.tags.length ? <p>No diagnostic tags yet.</p> : null}
      <h3>How it could have been better</h3>
      <div className={styles.row}>
        <Button className={styles.tap} disabled={busy} aria-busy={busy} onClick={() => onGenerate('template')}>
          Generate critique
        </Button>
        <Button variant="ghost" className={styles.tap} disabled onClick={() => onGenerate('jev')}>
          Jev · Not configured
        </Button>
        <Button variant="ghost" className={styles.tap} disabled onClick={() => onGenerate('tail-jev')}>
          Tail-Jev · Not configured
        </Button>
      </div>
      {message && !message.startsWith('Settled') ? (
        <p className={styles.live} role="status">
          {panelMessageText(message)}
        </p>
      ) : null}
      {latest?.critique ? (
        <div>
          <p>{summaryText(latest.critique.summary)}</p>
          <p>
            <Badge>
              {latest.provider === 'jev' || latest.provider === 'tail-jev'
                ? 'AI-generated — check against the numbers above.'
                : 'Template-generated from the numbers above.'}
            </Badge>{' '}
            {varianceLabelText(latest.critique.variance_vs_process)}
          </p>
          <ul>
            {latest.critique.concrete_adjustments.map((item) => {
              const titleLabel = tagLabel(item.title);
              return (
                <li key={item.title}>
                  <strong>{titleLabel}</strong>
                  <p>{item.detail}</p>
                  {item.target_area === 'gates' ? (
                    <p className={styles.lock}>Locked: gate changes are never applied from a critique.</p>
                  ) : (
                    <Button variant="ghost" onClick={() => onTrack(titleLabel, item.detail, 'other')}>
                      Track as lesson
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
          {latest.critique.prompt_or_filter_diff_suggestion ? (
            <pre className={styles.pre}>{latest.critique.prompt_or_filter_diff_suggestion}</pre>
          ) : null}
        </div>
      ) : (
        <p>Template critique is free.</p>
      )}
      {latest ? (
        <div>
          <label className={styles.field}>
            Rating
            <select aria-label="Rating" value={rating} onChange={(event) => setRating(event.target.value)}>
              {/* No empty option once a rating exists: the PATCH cannot clear
                  it (the server COALESCEs), so offering one would lie. */}
              {latest.humanRating == null ? <option value="">Rating</option> : null}
              {[1, 2, 3, 4, 5].map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.field}>
            Review notes
            <textarea className={styles.note} value={notes} onChange={(event) => setNotes(event.target.value)} />
          </label>
          <Button
            variant="ghost"
            disabled={saveBusy || !onSaveReview}
            onClick={() => {
              const patch: PostmortemPatch = { humanNotes: notes };
              if (rating !== '') patch.humanRating = Number(rating);
              onSaveReview?.(latest.postmortemId, patch);
            }}
          >
            Save review
          </Button>
        </div>
      ) : null}
    </section>
  );
}
