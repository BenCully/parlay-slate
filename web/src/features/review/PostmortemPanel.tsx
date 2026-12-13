import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import type { ReviewRunDto } from '../../../../shared/review-contracts.js';
import styles from './review.module.css';

export function PostmortemPanel({
  layerA,
  critiques,
  busy,
  message,
  onGenerate,
  onTrack,
}: {
  layerA: ReviewRunDto['layerA'];
  critiques: ReviewRunDto['critiques'];
  busy: boolean;
  message: string;
  onGenerate: (provider: 'template' | 'jev' | 'tail-jev') => void;
  onTrack: (title: string, body: string, category: string) => void;
}) {
  const latest = critiques[0];
  return (
    <section aria-labelledby="postmortem-title" className={styles.card}>
      <h2 id="postmortem-title">What the numbers say</h2>
      <ul>
        {(layerA?.tags ?? []).map((tag) => (
          <li key={tag.tag}>
            <Badge tone={tag.severity === 'critical' ? 'call' : 'neutral'}>{tag.severity}</Badge>
            <strong> {tag.label}</strong>
            <p>{tag.evidence}</p>
            <Button variant="ghost" className={styles.tap} onClick={() => onTrack(tag.label, tag.evidence, tag.tag === 'gate_cost' ? 'gate-proposal' : 'other')}>Track as lesson</Button>
          </li>
        ))}
      </ul>
      {!layerA?.tags.length ? <p>No diagnostic tags yet.</p> : null}
      <h3>How it could have been better</h3>
      <div className={styles.row}>
        <Button className={styles.tap} disabled={busy} onClick={() => onGenerate('template')}>Generate critique</Button>
        <Button variant="ghost" className={styles.tap} onClick={() => onGenerate('jev')}>Jev · Uses tokens</Button>
        <Button variant="ghost" className={styles.tap} onClick={() => onGenerate('tail-jev')}>Tail-Jev · Uses tokens</Button>
      </div>
      {message && !message.startsWith('Settled') ? <p className={styles.live}>{message}</p> : null}
      {latest?.critique ? (
        <div>
          <p>{latest.critique.summary}</p>
          <p><Badge>AI opinion — check against the numbers above.</Badge> {latest.critique.variance_vs_process}</p>
          <ul>
            {latest.critique.concrete_adjustments.map((item) => (
              <li key={item.title}>
                <strong>{item.title}</strong>
                <p>{item.detail}</p>
                {item.target_area === 'gates' ? (
                  <p className={styles.lock}><span aria-hidden="true">Lock</span> Gate changes need Ben and are never applied from here.</p>
                ) : (
                  <Button variant="ghost" onClick={() => onTrack(item.title, item.detail, 'other')}>Track as lesson</Button>
                )}
              </li>
            ))}
          </ul>
          {latest.critique.prompt_or_filter_diff_suggestion ? <pre className={styles.pre}>{latest.critique.prompt_or_filter_diff_suggestion}</pre> : null}
        </div>
      ) : <p>Template is free. Jev and Tail-Jev critiques are not configured.</p>}
    </section>
  );
}
