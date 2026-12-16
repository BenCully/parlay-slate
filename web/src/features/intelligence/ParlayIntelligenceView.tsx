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
import { displayTimeZone } from '../format';
import {
  ApiError,
  analyzeParlaySlip,
  deleteParlaySlip,
  getParlaySlip,
  listParlaySlips,
  resolveParlayLink,
} from '../../app/api';
import { useBootstrap } from '../../app/AppShell';
import { Badge, type BadgeTone } from '../../components/Badge';
import { Button } from '../../components/Button';
import { CopyButton } from '../../components/CopyButton';
import { StateView } from '../../components/StateView';
import { Meter } from '../slate/meters';
import shell from '../../styles/ui.module.css';
import styles from './intelligence.module.css';

type Leg = ResolvedLegDto | AnalyzedLegDto;

// Unsaved leg edits by slip id, so leaving and returning to a slip in this tab
// restores them. Cleared when analysis saves them, when the slip is deleted, and
// when the same link is loaded afresh.
const editDrafts = new Map<string, { legs: Leg[]; checked: Record<string, boolean> }>();

const TONE: Record<string, BadgeTone> = {
  take: 'take',
  lean: 'lean',
  pass: 'pass',
  fade: 'call',
  'no-call': 'call',
};
const MARKETS = ['moneyline', 'spread', 'total', 'prop', 'other'] as const;

function slipNotFound(error: unknown) {
  return (
    typeof error === 'object' &&
    error != null &&
    'code' in error &&
    (error as { code?: string }).code === 'SLIP_NOT_FOUND'
  );
}

function isAnalyzed(leg: Leg): leg is AnalyzedLegDto {
  return 'headline' in leg;
}

function priced(leg: Leg) {
  return leg.status === 'resolved' && leg.effectiveAmericanPrice != null;
}

function ready(leg: Leg) {
  return (
    leg.status !== 'needs-edit' &&
    leg.effectiveAmericanPrice != null &&
    leg.market !== 'other' &&
    Boolean(leg.selectionLabel) &&
    Boolean(leg.league)
  );
}

async function readClipboard() {
  if (!navigator.clipboard?.readText) throw new Error('clipboard unavailable');
  return navigator.clipboard.readText();
}

function previewHeadline(quote: SlipQuote) {
  if (quote.fairCombinedWinProb == null) return 'The link did not include a readable line.';
  const one = quote.oneInN == null ? '' : ` (~1 in ${quote.oneInN})`;
  return `${formatPercent(quote.fairCombinedWinProb)} fair chance${one}.`;
}

export function ParlayIntelligencePage() {
  const { slipId = '' } = useParams();
  const navigate = useNavigate();
  const boot = useBootstrap();
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const [pasteOpen, setPasteOpen] = useState(true);
  const [model, setModel] = useState<'jev' | 'tail-jev'>('jev');
  const [legs, setLegs] = useState<Leg[]>([]);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [slip, setSlip] = useState<ParlaySlipDto | null>(null);
  const [analysis, setAnalysis] = useState<ParlayAnalysisDto | null>(null);
  const [error, setError] = useState('');
  // The slip id the editor was loaded from, and whether that editor holds unsaved edits.
  // A refetch of the saved slip must not wipe those edits, and a new id must clear them.
  const loadedRef = useRef<string | null>(null);
  const dirtyRef = useRef(false);
  const legsBlockRef = useRef<HTMLDivElement>(null);
  const scrollNewLeg = useRef(false);
  const [deletedIds, setDeletedIds] = useState<ReadonlySet<string>>(() => new Set());
  const saved = useQuery({
    queryKey: ['parlay-slip', slipId],
    queryFn: () => getParlaySlip(slipId),
    enabled: /^slip_[a-f0-9]{16}$/.test(slipId) && !deletedIds.has(slipId),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
  const recent = useQuery({
    queryKey: ['parlay-slips'],
    queryFn: listParlaySlips,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    if (!scrollNewLeg.current) return;
    scrollNewLeg.current = false;
    const cards = legsBlockRef.current?.querySelectorAll('article');
    const card = cards?.[cards.length - 1];
    if (card && typeof card.scrollIntoView === 'function') card.scrollIntoView({ block: 'nearest' });
  }, [legs]);

  // A paste anywhere outside a field that detects as a book link fills the share
  // field and opens it. A paste into a field keeps the native behavior instead.
  useEffect(() => {
    function onPaste(event: ClipboardEvent) {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      )
        return;
      const pasted = event.clipboardData?.getData('text') ?? '';
      if (!pasted || !detectBook(pasted)) return;
      setText(pasted);
      setPasteOpen(true);
    }
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  useEffect(() => {
    if (!/^slip_[a-f0-9]{16}$/.test(slipId)) {
      loadedRef.current = null;
      dirtyRef.current = false;
      setSlip(null);
      setAnalysis(null);
      setLegs([]);
      setChecked({});
      setPasteOpen(true);
      setError('');
      return;
    }
    if (loadedRef.current !== slipId) {
      loadedRef.current = null;
      dirtyRef.current = false;
      setSlip(null);
      setAnalysis(null);
      setLegs([]);
      setChecked({});
      setError('');
      setPasteOpen(false);
    }
  }, [slipId]);

  useEffect(() => {
    if (!/^slip_[a-f0-9]{16}$/.test(slipId)) return;
    if (!saved.data || saved.data.slip.slipId !== slipId) return;
    if (loadedRef.current === slipId && dirtyRef.current) return;
    loadedRef.current = slipId;
    setSlip(saved.data.slip);
    setAnalysis(saved.data.analysis);
    const draft = editDrafts.get(slipId);
    if (draft) {
      // Restored edits are still unsaved, so a refetch must not wipe them.
      dirtyRef.current = true;
      setLegs(draft.legs);
      setChecked(draft.checked);
    } else {
      dirtyRef.current = false;
      const next = saved.data.analysis?.legs ?? saved.data.slip.legs;
      setLegs(next);
      setChecked(Object.fromEntries(next.map((leg) => [leg.legId, true])));
    }
    setText('');
    setPasteOpen(false);
    setError('');
  }, [saved.data, slipId]);

  const resolve = useMutation({
    mutationFn: () => resolveParlayLink(text),
    onSuccess: async (next) => {
      editDrafts.delete(next.slipId);
      queryClient.setQueryData(['parlay-slip', next.slipId], { slip: next, analysis: null });
      setError('');
      setText('');
      setPasteOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['parlay-slips'] });
      navigate(`/parlay-intelligence/${next.slipId}`);
    },
    onError: (reason) => setError(reason instanceof Error ? reason.message : 'The link could not be read.'),
  });

  const checkedLegs = legs.filter((leg) => checked[leg.legId] !== false);
  const analyzable = checkedLegs.length > 0 && checkedLegs.every(ready);

  const analyze = useMutation({
    mutationFn: () => {
      if (!slip) throw new Error('Load a slip first.');
      return analyzeParlaySlip({
        slipId: slip.slipId,
        model,
        // Every leg is posted so the saved slip keeps the unchecked ones. `included` tells
        // the model which legs are in the parlay.
        legs: legs.map((leg) => ({
          legId: leg.legId,
          included: checked[leg.legId] !== false,
          selectionLabel: leg.selectionLabel,
          team: leg.team,
          player: leg.player,
          homeTeam: leg.homeTeam,
          awayTeam: leg.awayTeam,
          matchup: leg.matchup,
          market: leg.market,
          side: leg.side,
          point: leg.point,
          americanPrice: leg.effectiveAmericanPrice,
          sport: leg.sport,
          league: leg.league,
          kickoff: leg.kickoff,
          statKey: leg.statKey,
        })),
      });
    },
    onSuccess: async (next) => {
      editDrafts.delete(next.slipId);
      setAnalysis(next);
      dirtyRef.current = false;
      setLegs((current) => current.map((leg) => next.legs.find((item) => item.legId === leg.legId) ?? leg));
      setError('');
      await queryClient.invalidateQueries({ queryKey: ['parlay-slip', next.slipId] });
      await queryClient.invalidateQueries({ queryKey: ['parlay-slips'] });
    },
    onError: (reason) => setError(reason instanceof ApiError ? reason.message : 'The parlay was not analyzed.'),
  });

  const quote = useMemo(
    () =>
      quoteSlip(
        legs.map((leg) => ({
          legId: leg.legId,
          label: leg.selectionLabel,
          american: leg.effectiveAmericanPrice,
          fairWinProb: leg.fairWinProb,
          rawImpliedProb: leg.rawImpliedProb,
          included: checked[leg.legId] !== false && priced(leg),
          gradeRank: isAnalyzed(leg) ? gradeRank(leg.grade) : 0,
        })),
      ),
    [legs, checked],
  );

  const book = detectBook(text);
  const selectedModel = boot.data?.models.find((item) => item.id === model);
  // Until the bootstrap answers, do not block Analyze; once known, an
  // unconfigured model disables it (the .env help text beside it says why).
  const selectedModelConfigured = selectedModel ? selectedModel.configured : true;
  const display = analysis && analysis.slipId === slip?.slipId ? analysis : null;
  const resolvedCount = legs.filter(priced).length;
  const headline = display?.summary.overallHeadline ?? previewHeadline(quote);
  // A combined chance is only fair when every included leg devigged. A leg with
  // no known other side still shows its raw, vig-included probability.
  const fairLabel = legs.some(
    (leg) => checked[leg.legId] !== false && priced(leg) && leg.fairWinProb == null && leg.rawImpliedProb != null,
  )
    ? 'Hit chance, vig included'
    : 'Fair hit chance';
  const analyzeName = analyzable ? 'Analyze parlay' : 'Analyze parlay, complete each checked leg first';

  // Book, each checked leg, the combined price, and the fair chance, as one plain-text copy.
  const summaryText = useMemo(() => {
    if (!slip) return '';
    const lines = [slip.bookLabel];
    for (const leg of checkedLegs) {
      if (!priced(leg)) continue;
      const price = leg.effectiveAmericanPrice != null ? formatAmerican(leg.effectiveAmericanPrice) : null;
      lines.push([leg.selectionLabel, price].filter(Boolean).join(' · '));
    }
    if (quote.calculatedAmerican != null) lines.push(`Combined ${formatAmerican(quote.calculatedAmerican)}`);
    if (quote.fairCombinedWinProb != null) lines.push(`${fairLabel} ${formatPercent(quote.fairCombinedWinProb)}`);
    return lines.join('\n');
  }, [slip, checkedLegs, quote, fairLabel]);

  async function pasteClipboard() {
    try {
      const next = (await readClipboard()).trim();
      if (!next) {
        setError('The clipboard is empty.');
        return;
      }
      setText(next);
      setError('');
    } catch {
      setError('The clipboard could not be read. Paste into the field instead.');
    }
  }

  function rememberDraft(nextLegs: Leg[], nextChecked: Record<string, boolean>) {
    const key = slip?.slipId ?? slipId;
    if (!/^slip_[a-f0-9]{16}$/.test(key)) return;
    editDrafts.set(key, { legs: [...nextLegs], checked: { ...nextChecked } });
  }

  return (
    <section className={shell.scrollPage}>
      <div className={styles.header}>
        <div>
          <h1 className={shell.pageTitle}>
            {slip ? `Parlay intelligence · ${slip.bookLabel}` : 'Parlay intelligence'}
          </h1>
          <p className={shell.help}>
            Paste a share link from DraftKings, Hard Rock Bet, BetMGM, or FanDuel. Previewing the slip is free.
            Analyzing picks uses Jev.
          </p>
        </div>
      </div>
      {pasteOpen || !slip ? (
        <form
          className={styles.paste}
          data-pane=""
          aria-busy={resolve.isPending}
          onSubmit={(event) => {
            event.preventDefault();
            resolve.mutate();
          }}
        >
          <label className={shell.help} htmlFor="share-link">
            Share link
          </label>
          <div className={styles.row}>
            <div className={styles.fieldWrap}>
              <textarea
                id="share-link"
                className={styles.field}
                data-glass="sunken"
                value={text}
                onChange={(event) => setText(event.target.value)}
                placeholder="Paste a share link or message"
              />
              <Button
                variant="ghost"
                className={styles.pasteBtn}
                type="button"
                disabled={resolve.isPending}
                onClick={() => void pasteClipboard()}
              >
                Paste
              </Button>
            </div>
            <Button className={styles.load} type="submit" disabled={text.trim().length < 8 || resolve.isPending}>
              {resolve.isPending ? `Reading ${book ? BOOK_LABEL[book] : 'the book'}` : 'Load slip'}
            </Button>
          </div>
          <p className={styles.books}>
            <span
              className={`${styles.bookChip} ${styles.bookDraftkings} ${book === 'draftkings' ? styles.detected : ''}`}
              data-detected={book === 'draftkings' ? 'true' : undefined}
            >
              DraftKings
            </span>
            <span
              className={`${styles.bookChip} ${styles.bookHardrock} ${book === 'hardrock' ? styles.detected : ''}`}
              data-detected={book === 'hardrock' ? 'true' : undefined}
            >
              Hard Rock Bet
            </span>
            <span
              className={`${styles.bookChip} ${styles.bookBetmgm} ${book === 'betmgm' ? styles.detected : ''}`}
              data-detected={book === 'betmgm' ? 'true' : undefined}
            >
              BetMGM
            </span>
            <span
              className={`${styles.bookChip} ${styles.bookFanduel} ${book === 'fanduel' ? styles.detected : ''}`}
              data-detected={book === 'fanduel' ? 'true' : undefined}
            >
              FanDuel
            </span>
          </p>
        </form>
      ) : (
        <div className={styles.collapsed} data-pane="">
          <p className={styles.note}>Loaded from {slip.bookLabel}.</p>
          <Button
            variant="ghost"
            type="button"
            onClick={() => {
              setPasteOpen(true);
              setError('');
            }}
          >
            Paste another link
          </Button>
        </div>
      )}
      {error ? (
        <p className={shell.error} role="alert">
          {error}
        </p>
      ) : null}
      {deletedIds.has(slipId) || slipNotFound(saved.error) ? (
        <p className={shell.error} role="status">
          This slip was deleted. <Link to="/parlay-intelligence">Back to Parlay intelligence</Link>
        </p>
      ) : saved.isError ? (
        <p className={shell.error} role="alert">
          That saved slip could not be opened.
        </p>
      ) : null}
      {slip ? (
        <section className={styles.summary} data-pane="" data-book={slip.book} aria-label="Extracted slip">
          {resolvedCount ? (
            <div className={styles.titleRow}>
              <h2>
                {slip.bookLabel} · {resolvedCount === 1 ? '1-leg parlay' : `${resolvedCount}-leg parlay`}
              </h2>
            </div>
          ) : null}
          <p className={styles.source}>
            {slip.bookLabel} · {kickoffLabel(slip.createdAt, displayTimeZone()) || slip.createdAt}
          </p>
          {slip.sourceUrl ? <p className={styles.source}>{slip.sourceUrl}</p> : null}
          {resolvedCount ? (
            <>
              <div className={styles.metrics} aria-live="polite">
                {slip.sharedParlayAmerican != null ? (
                  <span>
                    Quoted <strong>{formatAmerican(slip.sharedParlayAmerican)}</strong>
                  </span>
                ) : null}
                {quote.calculatedAmerican != null ? (
                  <span>
                    Combined <strong>{formatAmerican(quote.calculatedAmerican)}</strong>
                  </span>
                ) : null}
                {quote.tenPayout != null ? (
                  <span>
                    $10 pays <strong>{formatMoney(quote.tenPayout)}</strong>
                  </span>
                ) : null}
                {quote.hundredPayout != null ? (
                  <span>
                    $100 pays <strong>{formatMoney(quote.hundredPayout)}</strong>
                  </span>
                ) : null}
                {quote.fairCombinedWinProb != null ? (
                  <span>
                    {fairLabel} <strong>{formatPercent(quote.fairCombinedWinProb)}</strong>
                  </span>
                ) : null}
                {quote.rawCombinedImpliedProb != null ? (
                  <span>
                    Vig break-even <strong>{formatPercent(quote.rawCombinedImpliedProb)}</strong>
                  </span>
                ) : null}
                {quote.estimatedHoldPct != null ? (
                  <span>
                    Hold <strong>{formatPercent(quote.estimatedHoldPct)}</strong>
                  </span>
                ) : null}
              </div>
              <p className={styles.headline}>{headline}</p>
            </>
          ) : (
            <p className={`${styles.headline} ${styles.miss}`}>
              {slip.notice ?? 'The link did not include a readable line.'}
            </p>
          )}
          <div className={styles.actions}>
            <label className={styles.model}>
              Model
              <select
                data-glass="sunken"
                aria-label="Model"
                value={model}
                onChange={(event) => setModel(event.target.value as 'jev' | 'tail-jev')}
              >
                <option value="jev">Jev</option>
                <option value="tail-jev">Tail-Jev</option>
              </select>
            </label>
            <Button
              className={styles.analyze}
              variant={analyzable ? 'primary' : 'ghost'}
              type="button"
              aria-label={analyzeName}
              disabled={!analyzable || analyze.isPending || !selectedModelConfigured}
              onClick={() => analyze.mutate()}
            >
              {analyze.isPending ? 'Analyzing' : 'Analyze parlay'}
            </Button>
            <Button variant="ghost" type="button" onClick={() => navigate('/parlay-intelligence')}>
              Clear
            </Button>
            {slip ? <CopyButton text={summaryText} label="Copy summary" /> : null}
            {selectedModel && !selectedModel.configured ? (
              <p className={shell.help}>
                Set {selectedModel.missing.join(' and ')} in .env before {selectedModel.label} can analyze.
              </p>
            ) : null}
          </div>
          {!analyzable && !analyze.isPending ? (
            <p className={shell.help}>Add a price to each checked leg before analyzing.</p>
          ) : null}
          {resolvedCount && slip.notice ? <p className={styles.note}>{slip.notice}</p> : null}
          {(display?.summary.sameGameGroups ?? slip.summary.sameGameGroups).map((group) => (
            <p key={group.matchup} className={styles.note}>
              {group.matchup}: {group.note}
            </p>
          ))}
          {quote.dropWeakest ? (
            <p className={styles.note}>
              Dropping {quote.dropWeakest.legLabel} leaves a {formatPercent(quote.dropWeakest.newFairWinProb)} fair hit
              chance at {formatAmerican(quote.dropWeakest.newAmericanPrice)}.
            </p>
          ) : null}
        </section>
      ) : null}
      {legs.length > 0 || slip ? (
        <div className={styles.legsBlock} ref={legsBlockRef}>
          {legs.map((leg, index) => (
            <LegCard
              key={leg.legId}
              leg={leg}
              index={index}
              checked={checked[leg.legId] !== false}
              weakestLegId={quote.weakestLegId}
              activeLegCount={quote.activeLegCount}
              onChecked={(value) => {
                dirtyRef.current = true;
                const nextChecked = { ...checked, [leg.legId]: value };
                setChecked(nextChecked);
                rememberDraft(legs, nextChecked);
              }}
              onChange={(next) => {
                dirtyRef.current = true;
                const nextLegs = legs.map((item) => (item.legId === leg.legId ? next : item));
                setLegs(nextLegs);
                rememberDraft(nextLegs, checked);
              }}
              onRemove={() => {
                dirtyRef.current = true;
                const nextLegs = legs.filter((item) => item.legId !== leg.legId);
                setLegs(nextLegs);
                rememberDraft(nextLegs, checked);
              }}
            />
          ))}
          {slip ? (
            <div className={styles.addLeg}>
              <Button
                variant="ghost"
                type="button"
                onClick={() => {
                  dirtyRef.current = true;
                  scrollNewLeg.current = true;
                  const nextLegs = [...legs, blankLeg(legs.length + 1)];
                  setLegs(nextLegs);
                  rememberDraft(nextLegs, checked);
                }}
              >
                Add leg
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
      <RecentSlips
        slips={recent.data?.slips ?? []}
        ready={recent.data != null}
        currentId={slipId}
        onDeleted={(slipIdToDrop) => {
          editDrafts.delete(slipIdToDrop);
          setDeletedIds((current) => new Set(current).add(slipIdToDrop));
          if (slipIdToDrop === slipId) navigate('/parlay-intelligence', { replace: true });
        }}
      />
    </section>
  );
}

type SlipRow = ParlayListDto['slips'][number];
type SlipState = 'Analyzed' | 'Read' | 'Unpriced' | 'Not read';
type SortKey = 'newest' | 'oldest' | 'legs' | 'book';

function RecentSlips({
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

function LegCard({
  leg,
  index,
  checked,
  weakestLegId,
  activeLegCount,
  onChecked,
  onChange,
  onRemove,
}: {
  leg: Leg;
  index: number;
  checked: boolean;
  weakestLegId: string | null;
  activeLegCount: number;
  onChecked: (value: boolean) => void;
  onChange: (leg: Leg) => void;
  onRemove: () => void;
}) {
  const analyzed = isAnalyzed(leg) && leg.grade != null;
  const longshot = leg.fairWinProb != null && leg.fairWinProb < 0.4;
  const weakest = activeLegCount > 1 && weakestLegId != null && leg.legId === weakestLegId;
  const evidenceStrength = isAnalyzed(leg) ? leg.evidenceStrength : null;
  const fairPct = leg.fairWinProb == null ? null : Math.round(Math.min(1, Math.max(0, leg.fairWinProb)) * 100);
  const title = leg.league ? `Leg ${index + 1} · ${leg.league}` : `Leg ${index + 1}`;
  const who = leg.player || leg.team || leg.selectionLabel;
  const line = leg.point == null ? '' : ` ${leg.point > 0 && leg.market === 'spread' ? '+' : ''}${leg.point}`;
  return (
    <article
      className={`${styles.leg} ${checked ? '' : styles.dim} ${weakest ? styles.legWeakest : ''}`}
      data-glass=""
      data-status={leg.status}
    >
      <div className={styles.legTop}>
        <label className={styles.check}>
          <input type="checkbox" checked={checked} onChange={(event) => onChecked(event.target.checked)} />
          <span>{title}</span>
        </label>
        <span className={styles.badges}>
          {longshot ? <Badge tone="lean">Longshot leg</Badge> : null}
          {weakest ? <Badge tone="call">Weakest leg</Badge> : null}
          {analyzed ? <Badge tone={TONE[leg.grade] ?? 'neutral'}>{leg.gradeLabel}</Badge> : null}
          {evidenceStrength ? <Badge tone="neutral">Evidence: {evidenceStrength}</Badge> : null}
          {leg.status !== 'resolved' ? (
            <Badge tone="call">{leg.status === 'expired' ? 'Expired' : 'Needs edit'}</Badge>
          ) : null}
        </span>
      </div>
      {leg.status === 'resolved' ? (
        <>
          <p className={styles.pick}>
            {who}
            {leg.market !== 'other' ? ` · ${leg.market}${line}` : ''}
            {leg.effectiveAmericanPrice != null ? ` · ${formatAmerican(leg.effectiveAmericanPrice)}` : ''}
          </p>
          {leg.fairWinProb != null && fairPct != null ? (
            <div
              className={styles.fairMeter}
              role="meter"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={fairPct}
              aria-label={`Fair win chance ${fairPct}%`}
            >
              <Meter label="Fair" value={leg.fairWinProb} format={formatPercent} />
            </div>
          ) : null}
          <p className={styles.sub}>
            {leg.matchup}
            {leg.kickoffLabel ? ` · ${leg.kickoffLabel}` : ''}
          </p>
        </>
      ) : (
        <>
          <p className={styles.sub}>{leg.note}</p>
          {leg.selectionRef ? <p className={styles.mono}>{leg.selectionRef}</p> : null}
        </>
      )}
      {analyzed ? <p className={styles.headline}>{leg.headline}</p> : null}
      {analyzed && leg.bullets.length ? (
        <ul className={styles.bullets}>
          {leg.bullets.map((bullet) => (
            <li key={bullet.label} className={styles[bullet.tone]}>
              {bullet.tone === 'positive' ? '+' : bullet.tone === 'negative' ? '−' : '~'} {bullet.label}: {bullet.text}
            </li>
          ))}
        </ul>
      ) : null}
      {leg.status !== 'resolved' ? (
        <Editor leg={leg} index={index} onChange={onChange} />
      ) : (
        <details className={styles.details}>
          <summary>Edit leg</summary>
          <Editor leg={leg} index={index} onChange={onChange} />
        </details>
      )}
      <div className={styles.addRow}>
        <Button variant="ghost" type="button" onClick={onRemove}>
          Remove leg
        </Button>
      </div>
      {analyzed && leg.verdict ? (
        <details className={styles.details}>
          <summary>Show model details</summary>
          <p>
            Verdict {leg.verdict}
            {leg.confidence != null ? ` at ${(leg.confidence * 100).toFixed(0)}%` : ''}.
          </p>
          {leg.probabilities ? (
            <p>
              Supported {(leg.probabilities.supported * 100).toFixed(0)}% · contradicted{' '}
              {(leg.probabilities.contradicted * 100).toFixed(0)}% · unsupported{' '}
              {(leg.probabilities.unsupported * 100).toFixed(0)}%.
            </p>
          ) : null}
          {leg.rawEvidenceBrief ? <p>{leg.rawEvidenceBrief}</p> : null}
          <p>
            Devig {leg.probMethod}. Raw implied{' '}
            {leg.rawImpliedProb == null ? 'unknown' : formatPercent(leg.rawImpliedProb)}.
          </p>
        </details>
      ) : null}
    </article>
  );
}

/** The line input. The raw text stands in while the person types, so a leading minus stays. */
function LineField({ leg, index, onChange }: { leg: Leg; index: number; onChange: (leg: Leg) => void }) {
  const [raw, setRaw] = useState<string | null>(null);
  const typed = raw != null && /^-?\d+(\.\d+)?$/.test(raw.trim()) ? Number(raw) : null;
  const stale = raw != null && typed != null && leg.point != null && typed !== leg.point;
  const shown = raw == null || stale ? (leg.point == null ? '' : String(leg.point)) : raw;
  const setLine = (text: string) => {
    setRaw(text);
    const trimmed = text.trim();
    if (trimmed === '') {
      onChange(applyLeg(leg, { point: null }, true));
      return;
    }
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) onChange(applyLeg(leg, { point: Number(trimmed) }, true));
  };
  return (
    <label>
      Line
      <input
        data-glass="sunken"
        aria-label={`Leg ${index + 1} line`}
        value={shown}
        onChange={(event) => setLine(event.target.value)}
      />
    </label>
  );
}

function Editor({ leg, index, onChange }: { leg: Leg; index: number; onChange: (leg: Leg) => void }) {
  const set = (partial: Partial<Leg>, label = true) => onChange(applyLeg(leg, partial, label));
  return (
    <div className={styles.editor}>
      <label>
        Sport
        <input
          data-glass="sunken"
          aria-label={`Leg ${index + 1} sport`}
          value={leg.sport ?? ''}
          onChange={(event) => set({ sport: event.target.value || null })}
        />
      </label>
      <label>
        League
        <input
          data-glass="sunken"
          aria-label={`Leg ${index + 1} league`}
          value={leg.league ?? ''}
          onChange={(event) => set({ league: event.target.value || null })}
        />
      </label>
      <label>
        Away
        <input
          data-glass="sunken"
          aria-label={`Leg ${index + 1} away`}
          value={leg.awayTeam ?? ''}
          onChange={(event) => set({ awayTeam: event.target.value || null })}
        />
      </label>
      <label>
        Home
        <input
          data-glass="sunken"
          aria-label={`Leg ${index + 1} home`}
          value={leg.homeTeam ?? ''}
          onChange={(event) => set({ homeTeam: event.target.value || null })}
        />
      </label>
      <label>
        Player
        <input
          data-glass="sunken"
          aria-label={`Leg ${index + 1} player`}
          value={leg.player ?? ''}
          onChange={(event) => set({ player: event.target.value || null })}
        />
      </label>
      <label>
        Market
        <select
          data-glass="sunken"
          aria-label={`Leg ${index + 1} market`}
          value={leg.market}
          onChange={(event) => set({ market: event.target.value as Leg['market'] })}
        >
          {MARKETS.map((market) => (
            <option key={market} value={market}>
              {market}
            </option>
          ))}
        </select>
      </label>
      <label>
        Side
        <input
          data-glass="sunken"
          aria-label={`Leg ${index + 1} side`}
          value={leg.side ?? ''}
          onChange={(event) => set({ side: event.target.value || null })}
        />
      </label>
      <LineField leg={leg} index={index} onChange={onChange} />
      <label>
        American price
        <input
          data-glass="sunken"
          aria-label={`Leg ${index + 1} price`}
          value={leg.effectiveAmericanPrice ?? ''}
          onChange={(event) => set(pricePatch(event.target.value))}
        />
      </label>
      <label>
        Kickoff
        <input
          data-glass="sunken"
          aria-label={`Leg ${index + 1} kickoff`}
          value={leg.kickoff ?? ''}
          onChange={(event) =>
            set({
              kickoff: event.target.value || null,
              kickoffLabel: event.target.value ? kickoffLabel(event.target.value) || null : null,
            })
          }
        />
      </label>
      <label className={styles.wide}>
        Selection
        <input
          data-glass="sunken"
          aria-label={`Leg ${index + 1} selection`}
          value={leg.selectionLabel}
          onChange={(event) => set({ selectionLabel: event.target.value }, false)}
        />
      </label>
    </div>
  );
}

function composed(leg: Leg) {
  if (leg.player && leg.side)
    return `${leg.player} ${leg.side}${leg.point == null ? '' : ` ${leg.point}`}`.replace(/\s+/g, ' ').trim();
  if (leg.market === 'total' && leg.side) return `${leg.side}${leg.point == null ? '' : ` ${leg.point}`}`.trim();
  if (leg.market === 'spread' && leg.side && leg.point != null)
    return `${leg.side} ${leg.point > 0 ? '+' : ''}${leg.point}`;
  if (leg.side) return leg.side;
  return leg.selectionLabel;
}

function applyLeg(leg: Leg, partial: Partial<Leg>, relabel: boolean): Leg {
  const next = { ...leg, ...partial };
  if (next.awayTeam && next.homeTeam) next.matchup = `${next.awayTeam} @ ${next.homeTeam}`;
  // A side that names one of the clubs is that club: the heading and the Jev
  // claim follow the team, not the side.
  if (next.side && (next.market === 'moneyline' || next.market === 'spread')) {
    const side = next.side.trim().toLowerCase();
    if (next.homeTeam && side === next.homeTeam.trim().toLowerCase()) next.team = next.homeTeam;
    else if (next.awayTeam && side === next.awayTeam.trim().toLowerCase()) next.team = next.awayTeam;
  }
  if (relabel) next.selectionLabel = composed(next);
  next.status = ready({ ...next, status: 'resolved' }) ? 'resolved' : 'needs-edit';
  return next;
}

function pricePatch(raw: string): Partial<Leg> {
  const price = Number(raw);
  if (!raw.trim() || !Number.isFinite(price) || price === 0) {
    return {
      effectiveAmericanPrice: null,
      liveAmericanPrice: null,
      rawImpliedProb: null,
      fairWinProb: null,
      probMethod: 'unknown',
    };
  }
  // The browser does not hold the market's other posted prices, so an edited leg
  // keeps the raw, vig-included probability; the server devigs both sides on save.
  const probability = price < 0 ? -price / (-price + 100) : 100 / (price + 100);
  return {
    effectiveAmericanPrice: price,
    liveAmericanPrice: price,
    rawImpliedProb: probability,
    fairWinProb: null,
    probMethod: 'raw-onesided',
  };
}

function blankLeg(index: number): ResolvedLegDto {
  return {
    legId: `leg_local_${index}_${Date.now()}`,
    selectionRef: null,
    sport: null,
    league: null,
    oddsKey: null,
    eventId: null,
    matchup: 'Unknown matchup',
    homeTeam: null,
    awayTeam: null,
    kickoff: null,
    kickoffLabel: null,
    market: 'other',
    statKey: null,
    selectionLabel: 'New leg',
    team: null,
    player: null,
    side: null,
    point: null,
    sharedAmericanPrice: null,
    liveAmericanPrice: null,
    effectiveAmericanPrice: null,
    effectiveBook: null,
    bestPrice: null,
    rawImpliedProb: null,
    fairWinProb: null,
    probMethod: 'unknown',
    status: 'needs-edit',
    note: 'Add the selection and the American price.',
  };
}
