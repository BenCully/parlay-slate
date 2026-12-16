import { useQuery } from '@tanstack/react-query';
import { Skeleton } from '../../components/Skeleton';
import { StateView } from '../../components/StateView';
import { Button, ButtonLink } from '../../components/Button';
import shell from '../../styles/ui.module.css';
import { savedOdds } from '../../app/api';
import { useCatalogMasonry } from '../use-catalog-masonry';
import { leagueLabel } from './league-label';
import styles from './odds.module.css';
import type { SavedOddsDto } from '../../../../shared/contracts.js';

type SavedOddsDay = SavedOddsDto['days'][number];

type SourceGroup = {
  source: string;
  sourceLabel: string;
  f1Note: string;
  days: SavedOddsDay[];
};

/** Section order on the page. Unknown sources follow, alphabetical. */
const SOURCE_ORDER: readonly string[] = ['books', 'fanduel', 'draftkings', 'betmgm', 'caesars', 'the-odds-api'];

function groupBySource(days: SavedOddsDay[]): SourceGroup[] {
  const groups = new Map<string, SourceGroup>();
  for (const day of days) {
    const existing = groups.get(day.source);
    if (existing) {
      existing.days.push(day);
    } else {
      groups.set(day.source, {
        source: day.source,
        sourceLabel: day.sourceLabel,
        f1Note: day.f1Note,
        days: [day],
      });
    }
  }
  const rank = (source: string) => {
    const index = SOURCE_ORDER.indexOf(source);
    return index === -1 ? SOURCE_ORDER.length : index;
  };
  return [...groups.values()].sort((a, b) => {
    const diff = rank(a.source) - rank(b.source);
    if (diff !== 0) return diff;
    return a.source < b.source ? -1 : a.source > b.source ? 1 : 0;
  });
}

function SourceSection({ group }: { group: SourceGroup }) {
  const masonryRef = useCatalogMasonry(group.days.length);
  return (
    <section className={styles.sourceSection}>
      <h2 className={shell.sectionTitle}>{group.sourceLabel}</h2>
      <p className={shell.help}>{group.f1Note}</p>
      <div ref={masonryRef} className={`${shell.catalog} ${shell.cardScroll}`}>
        {group.days.map((day) => (
          <article key={`${day.day}-${day.source}`} className={`${shell.rowCard} ${shell.compactCard}`} data-glass="">
            <h3 className={shell.sectionTitle}>{day.day}</h3>
            <ul className={styles.keys}>
              {day.slates.length ? (
                day.slates.map((slate) => (
                  <li
                    key={slate.sport}
                    className={slate.games === 0 ? `${styles.key} ${styles.keyEmpty}` : styles.key}
                    title={slate.sport}
                    tabIndex={0}
                  >
                    {leagueLabel(slate.sport)} · {slate.games}
                  </li>
                ))
              ) : (
                <li className={styles.key}>No slate files</li>
              )}
            </ul>
            <p className={shell.help}>{day.props} prop files.</p>
            <div className={styles.replay}>
              <ButtonLink to={`/runs/new?mode=odds-replay&oddsDay=${day.day}&source=${day.source}`} variant="ghost">
                Replay
              </ButtonLink>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

export function OddsPage() {
  const query = useQuery({
    queryKey: ['odds'],
    queryFn: savedOdds,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  if (query.isPending) return <Skeleton variant="list" label="Loading saved odds. This does not call a book." />;
  if (query.isError || !query.data)
    return (
      <StateView
        kind="error"
        heading="p"
        title="Saved odds could not be read. This does not call a book."
        action={
          <Button variant="ghost" onClick={() => void query.refetch()}>
            Try again
          </Button>
        }
      />
    );
  const groups = groupBySource(query.data.days);
  return (
    <section className={`${shell.scrollPage} ${shell.cardPage}`}>
      <h1 className={shell.pageTitle}>Saved odds</h1>
      <p className={shell.help}>
        Opening a day fills the replay form and fetches nothing. Reading this page does not call a book.
      </p>
      <div className={shell.cardFrame}>
        {groups.map((group) => (
          <SourceSection key={group.source} group={group} />
        ))}
        {!query.data.days.length ? (
          <StateView
            kind="empty"
            heading="p"
            title="No saved odds yet. A slate run stores prices in the local cache."
          />
        ) : null}
      </div>
    </section>
  );
}
