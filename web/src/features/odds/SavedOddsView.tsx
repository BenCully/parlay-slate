import { useQuery } from '@tanstack/react-query';
import { Retry } from '../../components/Retry';
import { Skeleton } from '../../components/Skeleton';
import { ButtonLink } from '../../components/Button';
import shell from '../../styles/ui.module.css';
import { savedOdds } from '../../app/api';
import { useCatalogMasonry } from '../use-catalog-masonry';
import { leagueLabel } from './league-label';
import styles from './odds.module.css';

export function OddsPage() {
  const query = useQuery({
    queryKey: ['odds'],
    queryFn: savedOdds,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  const dayCount = query.data?.days.length ?? 0;
  const masonryRef = useCatalogMasonry(dayCount);
  if (query.isPending) return <Skeleton variant="list" label="Loading saved odds. This does not call a book." />;
  if (query.isError || !query.data) return <Retry label="Saved odds could not be read. This does not call a book." onRetry={() => void query.refetch()} />;
  return (
    <section className={`${shell.scrollPage} ${shell.cardPage}`}>
      <h1 className={shell.pageTitle}>Saved odds</h1>
      <p className={shell.help}>Opening a day fills the replay form and does not fetch prices. Reading this page does not call a book.</p>
      <div className={shell.cardFrame}>
        <div ref={masonryRef} className={`${shell.catalog} ${shell.cardScroll}`}>
          {query.data.days.map((day) => (
            <article key={`${day.day}-${day.source}`} className={`${shell.rowCard} ${shell.compactCard}`} data-glass="">
              <h2 className={shell.sectionTitle}>{day.day} · {day.sourceLabel}</h2>
              <ul className={styles.keys}>
                {day.slates.length ? day.slates.map((slate) => (
                  <li key={slate.sport} className={styles.key} title={slate.sport} tabIndex={0}>{leagueLabel(slate.sport)} · {slate.games}</li>
                )) : <li className={styles.key}>No slate files</li>}
              </ul>
              <p className={shell.help}>{day.props} prop files. {day.f1Note}</p>
              <div className={styles.replay}>
                <ButtonLink to={`/runs/new?mode=odds-replay&oddsDay=${day.day}&source=${day.source}`} variant="ghost">Replay</ButtonLink>
              </div>
            </article>
          ))}
          {!query.data.days.length ? <p>No saved odds yet. A slate run stores prices in the local cache.</p> : null}
        </div>
      </div>
    </section>
  );
}
