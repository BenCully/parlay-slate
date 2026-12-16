import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type {
  AnalyzedLegDto,
  ParlayAnalysisDto,
  ParlayListDto,
  ParlaySlipDto,
  ResolvedLegDto,
} from '../../../../shared/contracts.js';
import {
  formatAmerican,
  formatMoney,
  formatPercent,
  gradeRank,
  quoteSlip,
  type SlipQuote,
} from '../../../../shared/parlay-math.js';
import { BOOK_LABEL, detectBook } from '../../../../shared/share-link.js';
import { kickoffLabel } from '../../../../shared/time.js';
import { useBootstrap } from '../../app/AppShell';
import {
  ApiError,
  analyzeParlaySlip,
  deleteParlaySlip,
  getParlaySlip,
  listParlaySlips,
  resolveParlayLink,
} from '../../app/api';
import { Badge, type BadgeTone } from '../../components/Badge';
import { Button } from '../../components/Button';
import { CopyButton } from '../../components/CopyButton';
import { StateView } from '../../components/StateView';
import shell from '../../styles/ui.module.css';
import { displayTimeZone } from '../format';
import { Meter } from '../slate/meters';
import styles from './intelligence.module.css';

type SlipRow = ParlayListDto['slips'][number];
type SlipState = 'Analyzed' | 'Read' | 'Unpriced' | 'Not read';
type SortKey = 'newest' | 'oldest' | 'legs' | 'book';

export function RecentSlips({
  slips,
  ready,
  currentId,
  onDeleted,
}: {
  slips: SlipRow[];
  ready: boolean;
  currentId: string;
  onDeleted: (slipId: string) => void;
}) {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState('');
  const [stateFilter, setStateFilter] = useState<'all' | SlipState>('all');
  const [bookFilter, setBookFilter] = useState<'all' | SlipRow['book']>('all');
  const [sort, setSort] = useState<SortKey>('newest');
  const [pending, setPending] = useState('');
  const remove = useMutation({
    mutationFn: (id: string) => deleteParlaySlip(id),
    onSuccess: async (_data, id) => {
      setPending('');
      onDeleted(id);
      await queryClient.cancelQueries({ queryKey: ['parlay-slip', id] });
      queryClient.removeQueries({ queryKey: ['parlay-slip', id] });
      await queryClient.invalidateQueries({ queryKey: ['parlay-slips'] });
    },
  });
  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = slips.filter((item) => {
      const state = historyState(item);
      if (stateFilter !== 'all' && state !== stateFilter) return false;
      if (bookFilter !== 'all' && item.book !== bookFilter) return false;
      if (!needle) return true;
      return `${item.bookLabel} ${historyCount(item)} ${state} ${item.headline}`.toLowerCase().includes(needle);
    });
    return filtered.sort((left, right) => {
      if (sort === 'oldest') return left.updatedAt.localeCompare(right.updatedAt);
      if (sort === 'legs') return right.legCount - left.legCount || right.updatedAt.localeCompare(left.updatedAt);
      if (sort === 'book')
        return left.bookLabel.localeCompare(right.bookLabel) || right.updatedAt.localeCompare(left.updatedAt);
      return right.updatedAt.localeCompare(left.updatedAt);
    });
  }, [bookFilter, query, slips, sort, stateFilter]);

  function renderRow(item: SlipRow) {
    const count = historyCount(item);
    const state = historyState(item);
    const current = item.slipId === currentId;
    return (
      <li key={item.slipId} className={styles.historyItem}>
        <Link
          className={current ? styles.current : styles.historyLink}
          data-glass=""
          data-book={item.book}
          aria-current={current ? 'page' : undefined}
          to={`/parlay-intelligence/${item.slipId}`}
        >
          <span className={styles.historyTop}>
            <span className={`${styles.bookChip} ${bookTone(item.book)}`}>{item.bookLabel}</span>
            <span>{count}</span>
            <span className={`${styles.stateChip} ${stateTone(state)}`}>{state}</span>
          </span>
          <span className={styles.historyMeta}>
            {kickoffLabel(item.updatedAt, displayTimeZone()) || item.updatedAt}
          </span>
          <span className={`${styles.historyMeta} ${styles.historyHeadline}`}>{item.headline}</span>
        </Link>
        {pending === item.slipId ? (
          <div className={styles.confirm}>
            <span>Delete this slip?</span>
            <Button
              variant="ghost"
              className={styles.deleteBtn}
              type="button"
              onClick={() => remove.mutate(item.slipId)}
            >
              Delete
            </Button>
            <Button variant="ghost" className={styles.deleteBtn} type="button" onClick={() => setPending('')}>
              Cancel
            </Button>
          </div>
        ) : (
          <Button
            variant="ghost"
            className={styles.deleteBtn}
            type="button"
            aria-label={`Delete ${item.bookLabel} ${count}`}
            onClick={() => setPending(item.slipId)}
          >
            Delete
          </Button>
        )}
      </li>
    );
  }

  // Dead reads sit behind one collapsed summary in the all-states view; any
  // state filter shows the rows flat, as before.
  const grouped = stateFilter === 'all';
  const readable = rows.filter((item) => historyState(item) !== 'Not read');
  const deadReads = rows.filter((item) => historyState(item) === 'Not read');
  const deadReason = sharedDeadReason(deadReads);
  const deadOpen = deadReads.some((item) => item.slipId === currentId);

  return (
    <section className={styles.history} data-pane="" aria-label="Recent slips">
      <div className={styles.historyHead}>
        <h2>Recent slips</h2>
        <p className={styles.historyMeta}>{rows.length === 1 ? '1 slip' : `${rows.length} slips`}</p>
      </div>
      <div className={styles.toolbar}>
        <input
          className={styles.search}
          data-glass="sunken"
          aria-label="Search slips"
          placeholder="Search slips"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <select
          className={styles.picker}
          data-glass="sunken"
          aria-label="Filter slips"
          value={stateFilter}
          onChange={(event) => setStateFilter(event.target.value as 'all' | SlipState)}
        >
          <option value="all">All states</option>
          <option value="Analyzed">Analyzed</option>
          <option value="Read">Read</option>
          <option value="Unpriced">Unpriced</option>
          <option value="Not read">Not read</option>
        </select>
        <select
          className={styles.picker}
          data-glass="sunken"
          aria-label="Filter book"
          value={bookFilter}
          onChange={(event) => setBookFilter(event.target.value as 'all' | SlipRow['book'])}
        >
          <option value="all">All books</option>
          <option value="fanduel">FanDuel</option>
          <option value="draftkings">DraftKings</option>
          <option value="hardrock">Hard Rock Bet</option>
          <option value="betmgm">BetMGM</option>
        </select>
        <select
          className={styles.picker}
          data-glass="sunken"
          aria-label="Sort slips"
          value={sort}
          onChange={(event) => setSort(event.target.value as SortKey)}
        >
          <option value="newest">Newest</option>
          <option value="oldest">Oldest</option>
          <option value="legs">Most legs</option>
          <option value="book">Book</option>
        </select>
      </div>
      {grouped ? (
        <>
          {readable.length ? <ul className={styles.historyList}>{readable.map((item) => renderRow(item))}</ul> : null}
          {deadReads.length ? (
            <details className={`${styles.details} ${styles.deadGroup}`} open={deadOpen}>
              <summary>{`Not read (${deadReads.length})${deadReason ? ` · ${deadReason}` : ''}`}</summary>
              <ul className={styles.historyList}>{deadReads.map((item) => renderRow(item))}</ul>
            </details>
          ) : null}
        </>
      ) : (
        <ul className={styles.historyList}>{rows.map((item) => renderRow(item))}</ul>
      )}
      {ready && slips.length === 0 ? <StateView kind="empty" heading="p" title="No saved slips yet." /> : null}
      {ready && slips.length > 0 && rows.length === 0 ? (
        <StateView kind="empty" heading="p" title="No slips match." />
      ) : null}
      {remove.isError ? (
        <p className={shell.error} role="alert">
          {remove.error instanceof Error ? remove.error.message : 'That slip was not deleted.'}
        </p>
      ) : null}
    </section>
  );
}

function bookTone(book: string) {
  if (book === 'fanduel') return styles.bookFanduel ?? '';
  if (book === 'draftkings') return styles.bookDraftkings ?? '';
  if (book === 'hardrock') return styles.bookHardrock ?? '';
  if (book === 'betmgm') return styles.bookBetmgm ?? '';
  return '';
}

function stateTone(state: string) {
  if (state === 'Analyzed') return styles.stateAnalyzed ?? '';
  if (state === 'Read') return styles.stateRead ?? '';
  if (state === 'Unpriced') return styles.stateUnpriced ?? '';
  return styles.stateMiss ?? '';
}

function askedCount(headline: string) {
  const match = /^(\d+) of (\d+) selections came back/.exec(headline);
  return match ? Number(match[2]) : 0;
}

function historyCount(item: { analyzed: boolean; legCount: number; pricedCount: number; headline: string }) {
  const asked = !item.analyzed && item.pricedCount === 0 ? Math.max(item.legCount, askedCount(item.headline)) : 0;
  if (asked > 0) return asked === 1 ? '1 selection' : `${asked} selections`;
  return item.legCount === 1 ? '1 leg' : `${item.legCount} legs`;
}

function historyState(item: { analyzed: boolean; legCount: number; pricedCount: number; headline: string }) {
  if (item.analyzed) return 'Analyzed';
  if (item.pricedCount > 0) return 'Read';
  if (item.legCount > 0 || askedCount(item.headline) > 0) return 'Unpriced';
  return 'Not read';
}

function deadReadReason(headline: string): string | null {
  if (headline.includes('was seen and the slip was not read')) return 'Share link unread';
  if (
    headline.includes('did not expand') ||
    headline.includes('did not include') ||
    headline.includes('did not publish')
  )
    return 'Link incomplete';
  return null;
}

function sharedDeadReason(items: SlipRow[]): string | null {
  if (!items.length) return null;
  const reason = deadReadReason(items[0]!.headline);
  if (!reason) return null;
  return items.every((item) => deadReadReason(item.headline) === reason) ? reason : null;
}
