import { useQuery } from '@tanstack/react-query';
import { Retry } from '../../components/Retry';
import { Skeleton } from '../../components/Skeleton';
import { ButtonLink } from '../../components/Button';
import shell from '../../styles/ui.module.css';
import { savedOdds } from '../../app/api';
import { leagueLabel } from './league-label';
import styles from './odds.module.css';

export function OddsPage() {
  const query = useQuery({ queryKey: ['odds'], queryFn: savedOdds });
  if (query.isPending) return <Skeleton variant="list" label="Loading saved odds. This does not call a book." />;
  if (query.isError || !query.data) return <Retry label="Saved odds could not be read. This does not call a book." onRetry={() => void query.refetch()} />;
  return (
    <section className={`${shell.scrollPage} ${shell.cardPage}`}>
      <h1 className={shell.pageTitle}>Saved odds</h1>
      <p className={shell.help}>Opening a day fills the replay form and does not fetch prices. Reading this page does not call a book.</p>
      <div className={shell.cardFrame}>
        <div className={`${shell.stack} ${shell.cardScroll}`}>
          {query.data.days.map((day) => (
            <article key={`${day.day}-${day.source}`} className={shell.rowCard} data-glass="">
              <h2 className={shell.sectionTitle}>{day.day} · {day.sourceLabel}</h2>
              <ul className={styles.keys}>
                {day.slates.length ? day.slates.map((slate) => (
                  <li key={slate.sport} className={styles.key} title={slate.sport} tabIndex={0}>{leagueLabel(slate.sport)} · {slate.games}</li>
                )) : <li className={styles.key}>No slate files</li>}
              </ul>
              <p className={shell.help}>{day.props} prop files. {day.f1Note}</p>
              <ButtonLink to={`/runs/new?mode=odds-replay&oddsDay=${day.day}&source=${day.source}`} variant="ghost">Replay</ButtonLink>
            </article>
          ))}
          {!query.data.days.length ? <p>No saved odds yet. A slate run stores prices in the local cache.</p> : null}
        </div>
      </div>
    </section>
  );
}
