import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { type CSSProperties, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { RunSummaryDto } from '../../../../shared/contracts.js';
import { reviewRunIds, runs } from '../../app/api';
import { Badge, type BadgeTone } from '../../components/Badge';
import { Button, ButtonLink } from '../../components/Button';
import { CopyButton } from '../../components/CopyButton';
import { FieldSwap } from '../../components/FieldMark';
import { SportIcon } from '../../components/SportIcon';
import { StateView } from '../../components/StateView';
import shell from '../../styles/ui.module.css';
import { trackUsage } from '../../telemetry/usage';
import { dayLabel, displayTimeZone, savedClock, savedTime } from '../format';
import { weatherTone } from '../slate/WeatherFacts';
import { SPORT_ACCENT } from '../sport-accent';
import type { SportId } from '../sport-id';
import { useCatalogMasonry } from '../use-catalog-masonry';
import styles from './runs.module.css';

const MODEL_FILTERS = ['jev', 'tail-jev'] as const;
const STATUS_OPTIONS = [
  ['stored', 'Stored'],
  ['succeeded', 'Succeeded'],
  ['partial', 'Partial'],
  ['running', 'Running'],
  ['failed', 'Failed'],
  ['cancelled', 'Cancelled'],
  ['interrupted', 'Interrupted'],
] as const;
// Labels mirror sourceLabel in shared/legacy.ts; there is no web-side helper.
const SOURCE_OPTIONS = [
  ['books', 'All books'],
  ['fanduel', 'FanDuel'],
  ['draftkings', 'DraftKings'],
  ['betmgm', 'BetMGM'],
  ['caesars', 'Caesars'],
  ['the-odds-api', 'The Odds API'],
] as const;

function allowed(params: URLSearchParams, name: string, values: readonly string[]) {
  const value = params.get(name) ?? '';
  return values.includes(value) ? value : '';
}

function countText(count: number, singular: string, plural: string) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function countsLine(run: RunSummaryDto) {
  const counts = run.counts;
  if (!counts || counts.legacy) return null;
  const parts = [
    countText(counts.take ?? 0, 'take', 'takes'),
    countText(counts.favorites ?? 0, 'favorite', 'favorites'),
  ];
  if ((counts.tickets ?? 0) > 0) parts.push(countText(counts.tickets ?? 0, 'ticket', 'tickets'));
  return parts.join(' · ');
}

function statusLabel(status: string) {
  return STATUS_OPTIONS.find(([value]) => value === status)?.[1] ?? status;
}

type CardTone = 'good' | 'warn' | 'bad' | 'neutral';

function cardTone(status: string): CardTone {
  if (status === 'succeeded' || status === 'stored') return 'good';
  if (status === 'partial' || status === 'running') return 'warn';
  if (status === 'failed' || status === 'cancelled' || status === 'interrupted') return 'bad';
  return 'neutral';
}

function badgeTone(tone: CardTone): BadgeTone {
  if (tone === 'good') return 'take';
  if (tone === 'warn') return 'lean';
  if (tone === 'bad') return 'call';
  return 'neutral';
}

const SPORT_BY_LABEL: Record<string, SportId> = {
  football: 'football',
  soccer: 'soccer',
  hockey: 'hockey',
  basketball: 'basketball',
  baseball: 'baseball',
  'formula 1': 'f1',
  f1: 'f1',
};

function scopeSports(label: string): { name: string; sport: SportId }[] | null {
  const parts = label
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (!parts.length) return null;
  const sports = parts.map((name) => {
    const sport = SPORT_BY_LABEL[name.toLowerCase()];
    return sport ? { name, sport } : null;
  });
  if (sports.some((sport) => !sport)) return null;
  return sports as { name: string; sport: SportId }[];
}

type CardFace =
  { kind: 'day'; month: string; dayNum: string; sub: string } | { kind: 'stamp'; hero: string; sub: string | null };

function splitDay(value: string): { month: string; dayNum: string } | null {
  const match = /^([A-Za-z]+)\s+(\d+)$/.exec(value);
  if (!match?.[1] || !match[2]) return null;
  return { month: match[1], dayNum: match[2] };
}

/** `Dec 20, 10:25 PM EST` from the saved clock, when the save has no odds day. */
function splitClock(value: string): { month: string; dayNum: string; rest: string } | null {
  const match = /^([A-Za-z]+)\s+(\d+),\s+(.+)$/.exec(value);
  if (!match?.[1] || !match[2] || !match[3]) return null;
  return { month: match[1], dayNum: match[2], rest: match[3] };
}

function cardFace(run: RunSummaryDto): CardFace {
  const zone = displayTimeZone();
  const stamp = run.savedAt ?? run.startedAt;
  const when = run.savedAt ? 'Saved' : 'Started';
  const day = run.oddsDay ? dayLabel(run.oddsDay) : null;
  const clock = stamp ? (day ? savedTime(stamp, zone) : savedClock(stamp, zone)) : null;
  if (day) {
    const parts = splitDay(day);
    const sub = clock ? `${when} ${clock}` : 'Time not recorded';
    if (parts) return { kind: 'day', ...parts, sub };
    return { kind: 'stamp', hero: day, sub };
  }
  if (clock) {
    const parts = splitClock(clock);
    if (parts) return { kind: 'day', month: parts.month, dayNum: parts.dayNum, sub: parts.rest };
    return { kind: 'stamp', hero: clock, sub: null };
  }
  return { kind: 'stamp', hero: 'Time not recorded', sub: null };
}

function UsageLine({ run }: { run: RunSummaryDto }) {
  if (!run.usageKnown) return <p className={styles.note}>Token usage not recorded for this run</p>;
  if (run.inputTokens == null && run.outputTokens == null) return <p className={styles.note}>Usage recorded</p>;
  const model = run.modelLabel ?? 'model';
  return (
    <p className={styles.usage}>{`${run.inputTokens ?? '—'} in · ${run.outputTokens ?? '—'} out (${model} tokens)`}</p>
  );
}

function RunCard({ run, review }: { run: RunSummaryDto; review: boolean }) {
  const tone = cardTone(run.status);
  const face = cardFace(run);
  const counts = countsLine(run);
  const actor = actorLine(run);
  const sports = scopeSports(run.scopeLabel);
  const model = run.modelLabel ?? 'Saved';
  const source = run.sourceLabel ?? 'Source not recorded';
  return (
    <article
      className={`${shell.rowCard} ${shell.runCard} ${shell.compactCard} ${styles.card}`}
      data-glass=""
      data-tone={tone}
      data-invalid={run.invalid ? '' : undefined}
    >
      <h2 className={`${shell.sectionTitle} sr`}>{cardTitle(run)}</h2>
      <div className={styles.face}>
        <div className={styles.mast}>
          <div className={styles.when} aria-hidden="true">
            {face.kind === 'day' ? (
              <p className={styles.day}>
                <span className={styles.dayMonth}>{face.month}</span>
                <span className={styles.dayNum}>{face.dayNum}</span>
              </p>
            ) : (
              <p className={styles.stamp}>{face.hero}</p>
            )}
            {face.sub ? <p className={styles.sub}>{face.sub}</p> : null}
          </div>
          <div className={styles.badgeSlot}>
            <Badge tone={badgeTone(tone)} size="sm">
              {statusLabel(run.status)}
            </Badge>
          </div>
          <p className={styles.serial} aria-hidden="true">
            {run.id.slice(-4)}
          </p>
        </div>
        <div className={styles.meta}>
          <p className={styles.modelLine} aria-hidden="true">
            <span className={styles.model}>{model}</span>
            <span className={styles.sep}>·</span>
            <span className={styles.source}>{source}</span>
          </p>
          {run.weather ? (
            <Badge tone={weatherTone(run.weather.state)} size="sm">
              <span title={run.weather.detail ?? undefined}>{run.weather.label}</span>
            </Badge>
          ) : null}
          {actor ? <ActorChip run={run} label={actor} /> : null}
        </div>
        {sports ? (
          <ul className={styles.sports} aria-label="Sports">
            {sports.map((sport) => (
              <li
                key={sport.name}
                className={styles.sport}
                style={{ ['--sport' as string]: SPORT_ACCENT[sport.sport] } as CSSProperties}
              >
                <SportIcon sport={sport.sport} style={{ width: 14, height: 14, color: SPORT_ACCENT[sport.sport] }} />
                {sport.name}
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.scope}>{run.scopeLabel}</p>
        )}
        <div className={styles.stats}>
          <p className={styles.facts}>
            {run.immutable ? "Kept copy — this run's link never changes" : "Today's current run"}
            {/* The age is server-computed per request and advances with real time;
                the span keeps the visual freeze's mask exact (see visual.spec.ts). */}
            {run.quoteAt != null ? <span> · Odds {run.quoteAge ?? 'not recorded'}</span> : null}
          </p>
          {counts ? <p className={styles.counts}>{counts}</p> : null}
          <UsageLine run={run} />
          <p className={`${shell.idLine} ${styles.idRow}`}>
            <code className={shell.idText} title={run.id}>
              {run.id}
            </code>
          </p>
          {run.invalid ? <p className={shell.error}>This file is corrupt.</p> : null}
        </div>
      </div>
      <div className={styles.dock}>
        <div className={styles.dockCell}>
          <CopyButton className={styles.dockButton} glass={false} text={run.id} label="Copy id" />
        </div>
        {run.invalid ? null : (
          <div className={styles.dockCell}>
            <ButtonLink
              className={`${styles.dockButton} ${styles.dockOpen}`}
              glass={false}
              to={`/runs/${run.id}`}
              onClick={() => trackUsage('saved_run_opened', { source: 'history' })}
            >
              Open
            </ButtonLink>
          </div>
        )}
        {!run.invalid && review ? (
          <div className={styles.dockCell}>
            <ButtonLink className={styles.dockButton} glass={false} variant="ghost" to={`/review/runs/${run.id}`}>
              Review
            </ButtonLink>
          </div>
        ) : null}
        {run.invalid ? null : (
          <div className={styles.dockCell}>
            <ButtonLink className={styles.dockButton} glass={false} variant="ghost" to={`/compare?left=${run.id}`}>
              Compare
            </ButtonLink>
          </div>
        )}
      </div>
    </article>
  );
}

const UUID_USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function actorLine(run: RunSummaryDto) {
  const name = run.actorName?.trim();
  if (name) return name;
  const userId = run.actorUserId?.trim();
  if (!userId) return null;
  if (UUID_USER_ID.test(userId)) return 'Member';
  return userId;
}

function ActorChip({ run, label }: { run: RunSummaryDto; label: string }) {
  const revision = run.actorAvatarRevision ?? '';
  const [failedRevision, setFailedRevision] = useState<string | null>(null);
  const userId = run.actorUserId?.trim() ?? '';
  const showPhoto = Boolean(run.actorHasAvatar && userId && failedRevision !== revision);
  const letter = (label.trim()[0] || '?').toUpperCase();
  return (
    <p className={styles.actorChip} title={label}>
      {showPhoto ? (
        <img
          className={styles.actorPhoto}
          src={`/api/v1/actors/${encodeURIComponent(userId)}/avatar?v=${encodeURIComponent(revision)}`}
          alt=""
          width={22}
          height={22}
          onError={() => setFailedRevision(revision)}
        />
      ) : (
        <span className={styles.actorLetter} aria-hidden="true">
          {letter}
        </span>
      )}
      <span className={styles.actorName}>{label}</span>
    </p>
  );
}

// The card names the odds day when the save has one, and always a clock when a timestamp exists.
function cardTitle(run: RunSummaryDto) {
  const zone = displayTimeZone();
  const model = run.modelLabel ?? 'Saved';
  const source = run.sourceLabel ?? 'Source not recorded';
  const stamp = run.savedAt ?? run.startedAt;
  const when = run.savedAt ? 'saved' : 'started';
  const suffix = ` · ${run.id.slice(-4)}`;
  if (run.oddsDay && stamp)
    return `${dayLabel(run.oddsDay)} · ${model} · ${source} · ${when} ${savedTime(stamp, zone)}${suffix}`;
  if (run.oddsDay) return `${dayLabel(run.oddsDay)} · ${model} · ${source} · time not recorded${suffix}`;
  if (stamp) return `${savedClock(stamp, zone)} · ${model} · ${source}${suffix}`;
  return `time not recorded · ${model} · ${source}${suffix}`;
}

export function RunsPage() {
  const [params, setParams] = useSearchParams();
  const model = allowed(params, 'model', MODEL_FILTERS);
  const status = allowed(
    params,
    'status',
    STATUS_OPTIONS.map(([value]) => value),
  );
  const source = allowed(
    params,
    'source',
    SOURCE_OPTIONS.map(([value]) => value),
  );
  const filters = { model, status, source };
  const filterParams = new URLSearchParams();
  if (model) filterParams.set('model', model);
  if (status) filterParams.set('status', status);
  if (source) filterParams.set('source', source);
  const searchString = filterParams.toString();
  const hasFilters = Boolean(model || status || source);

  function setFilter(name: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    setParams(next, { replace: true });
  }

  function clearFilters() {
    const next = new URLSearchParams(params);
    next.delete('model');
    next.delete('status');
    next.delete('source');
    setParams(next, { replace: true });
  }

  const query = useInfiniteQuery({
    queryKey: ['run-history', searchString],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => runs(pageParam, filters),
    getNextPageParam: (page) => page.nextCursor,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const indexed = useQuery({
    queryKey: ['review', 'ids'],
    queryFn: reviewRunIds,
    retry: false,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
  const loadMore = () => query.fetchNextPage();
  const items = query.data?.pages.flatMap((page) => page.runs) ?? [];
  const masonryRef = useCatalogMasonry(items.length);

  return (
    <section className={`${shell.scrollPage} ${shell.cardPage}`}>
      <div className={styles.headerRow}>
        <h1 className={shell.pageTitle}>Runs</h1>
        <ButtonLink to="/runs/new">New run</ButtonLink>
      </div>
      <p className={shell.help}>
        Every run keeps its own permanent link, even after a newer run replaces today&apos;s slate. Replaced runs stay
        in this list.
      </p>
      <div className={styles.bar}>
        <label className={styles.field}>
          Model
          <select aria-label="Model" value={model} onChange={(event) => setFilter('model', event.target.value)}>
            <option value="">All models</option>
            <option value="jev">Jev</option>
            <option value="tail-jev">Tail-Jev</option>
          </select>
        </label>
        <label className={styles.field}>
          Status
          <select aria-label="Status" value={status} onChange={(event) => setFilter('status', event.target.value)}>
            <option value="">All statuses</option>
            {STATUS_OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          Source
          <select aria-label="Source" value={source} onChange={(event) => setFilter('source', event.target.value)}>
            <option value="">All sources</option>
            {SOURCE_OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {hasFilters ? (
          <Button variant="ghost" onClick={clearFilters}>
            Clear filters
          </Button>
        ) : null}
      </div>
      <FieldSwap pending={query.isPending} label="Loading history.">
        {!query.data ? (
          <StateView
            kind="error"
            title="Saved runs could not be read."
            action={
              <Button variant="ghost" onClick={() => void query.refetch()}>
                Try again
              </Button>
            }
          />
        ) : (
          <div className={shell.cardFrame}>
            <div ref={masonryRef} className={`${shell.catalog} ${shell.cardScroll}`}>
              {items.map((run) => (
                <RunCard key={run.id} run={run} review={indexed.data?.runIds.includes(run.id) ?? false} />
              ))}
              {!items.length ? (
                <StateView
                  kind="empty"
                  heading="p"
                  title={hasFilters ? 'No runs match these filters.' : 'No saved runs yet.'}
                />
              ) : null}
            </div>
            {query.hasNextPage ? (
              <div className={shell.actions}>
                <Button variant="ghost" onClick={() => void loadMore()} disabled={query.isFetchingNextPage}>
                  Show more
                </Button>
              </div>
            ) : null}
            {query.isFetchNextPageError ? (
              <StateView
                kind="error"
                heading="p"
                title="Older runs could not be read."
                onRetry={() => void loadMore()}
              />
            ) : null}
          </div>
        )}
      </FieldSwap>
    </section>
  );
}
