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
import { Editor, LegCard } from './LegEditor';
import {
  blankLeg,
  editDrafts,
  isAnalyzed,
  type Leg,
  MARKETS,
  previewHeadline,
  priced,
  readClipboard,
  ready,
  slipNotFound,
  TONE,
} from './leg-model';
import { RecentSlips } from './RecentSlips';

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
