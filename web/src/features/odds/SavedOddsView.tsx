import { useQuery } from '@tanstack/react-query';
import { NavLink } from 'react-router-dom';
import { Retry } from '../../components/Retry';
import { Skeleton } from '../../components/Skeleton';
import shell from '../../styles/ui.module.css';
import { savedOdds } from '../../app/api';

export function OddsPage() {
  const query = useQuery({ queryKey: ['odds'], queryFn: savedOdds });
  if (query.isPending) return <Skeleton variant="list" label="Loading saved odds. This does not call a book." />;
  if (query.isError || !query.data) return <Retry label="Saved odds could not be read. This does not call a book." onRetry={() => void query.refetch()} />;
  return (
    <section>
      <h1 className={shell.pageTitle}>Saved odds</h1>
      <div className={shell.stack}>
        {query.data.days.map((day) => (
          <article key={`${day.day}-${day.source}`} className={shell.rowCard}>
            <h2 className={shell.sectionTitle}>{day.day} · {day.sourceLabel}</h2>
            <p>{day.slates.map((slate) => `${slate.sport} ${slate.games}`).join(', ') || 'No slate files'} · {day.props} prop files</p>
            <p className={shell.help}>{day.f1Note}</p>
            <NavLink to={`/runs/new?mode=odds-replay&oddsDay=${day.day}&source=${day.source}`}>Replay</NavLink>
          </article>
        ))}
        {!query.data.days.length ? <p>No saved odds yet. A slate run stores prices in the local cache.</p> : null}
      </div>
    </section>
  );
}
