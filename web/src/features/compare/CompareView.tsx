import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { CompareDto } from '../../../../shared/contracts.js';
import { Badge } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Retry } from '../../components/Retry';
import { Skeleton } from '../../components/Skeleton';
import { MOTION, fadeRise } from '../../motion/animate';
import { useMotion } from '../../motion/preferences';
import shell from '../../styles/ui.module.css';
import { compare, runs } from '../../app/api';
import styles from './compare.module.css';

const PAGE = 80;

export function ComparePage() {
  const list = useQuery({ queryKey: ['runs'], queryFn: () => runs() });
  const [left, setLeft] = useState('');
  const [right, setRight] = useState('');
  const [shown, setShown] = useState(PAGE);
  const regionRef = useRef<HTMLDivElement>(null);
  const { resolved } = useMotion();
  const query = useQuery({
    queryKey: ['compare', left, right],
    queryFn: () => compare(left, right),
    enabled: Boolean(left && right),
  });

  useEffect(() => {
    setShown(PAGE);
  }, [left, right]);

  useEffect(() => {
    if (regionRef.current && query.data) fadeRise(regionRef.current, resolved);
  }, [query.data, resolved]);

  return (
    <section>
      <h1 className={shell.pageTitle}>Compare</h1>
      <p className={shell.help}>Comparing saved runs is free. Agreement is shown only when the selection, line, and stored evidence identity match.</p>
      {list.isPending ? <Skeleton variant="form" label="Loading history." /> : null}
      {list.isError ? <Retry label="Saved runs could not be read." onRetry={() => void list.refetch()} /> : null}
      <form className={styles.filters}>
        <label>Left
          <select value={left} onChange={(event) => setLeft(event.target.value)} aria-label="Left run">
            <option value="">Choose</option>
            {list.data?.runs.filter((run) => !run.invalid).map((run) => <option key={run.id} value={run.id}>{run.modelLabel} {run.savedAt}</option>)}
          </select>
        </label>
        <label>Right
          <select value={right} onChange={(event) => setRight(event.target.value)} aria-label="Right run">
            <option value="">Choose</option>
            {list.data?.runs.filter((run) => !run.invalid).map((run) => <option key={run.id} value={run.id}>{run.modelLabel} {run.savedAt}</option>)}
          </select>
        </label>
      </form>
      {query.isPending && left && right ? <Skeleton variant="list" label="Loading the comparison." /> : null}
      {query.isError ? <Retry label="The comparison could not be read." onRetry={() => void query.refetch()} /> : null}
      {query.data ? (
        <div
          ref={regionRef}
          className={query.isFetching ? styles.dim : undefined}
          aria-busy={query.isFetching}
          style={{ transition: `opacity ${MOTION.filter}ms var(--ease-out)` }}
        >
          {query.data.inputMismatch.map((line) => <p key={line}>{line}</p>)}
          <p>{agreementText(query.data.agreement)}</p>
          <div className={styles.list}>
            {query.data.rows.slice(0, shown).map((row) => (
              <article key={row.key} className={styles.card}>
                <Badge>{row.state}</Badge>
                <p className={styles.note}>{row.note}</p>
                <div className={styles.pair}>
                  <div>
                    <p className={styles.side}>Left</p>
                    <p className={styles.line}>{row.left?.label ?? 'Missing'} {row.left?.action ?? ''} {row.left?.priceText ?? ''}</p>
                  </div>
                  <div>
                    <p className={styles.side}>Right</p>
                    <p className={styles.line}>{row.right?.label ?? 'Missing'} {row.right?.action ?? ''} {row.right?.priceText ?? ''}</p>
                  </div>
                </div>
              </article>
            ))}
          </div>
          <p className={shell.help}>Showing {Math.min(shown, query.data.rows.length)} of {query.data.rows.length}.</p>
          {shown < query.data.rows.length ? <Button variant="ghost" onClick={() => setShown((value) => value + PAGE)}>Show more</Button> : null}
        </div>
      ) : null}
    </section>
  );
}

export function agreementText(agreement: CompareDto['agreement']) {
  if (agreement.reason) return agreement.reason;
  if (agreement.rate == null) return 'Agreement is unknown.';
  return `Agreement ${agreement.rate * 100}% of ${agreement.comparable} comparable rows.`;
}
