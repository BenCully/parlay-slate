import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { AnalyzedLegDto, ParlayAnalysisDto, ParlaySlipDto, ResolvedLegDto } from '../../../../shared/contracts.js';
import { formatAmerican, formatMoney, formatPercent, gradeRank, quoteSlip, type SlipQuote } from '../../../../shared/parlay-math.js';
import { BOOK_LABEL, detectBook } from '../../../../shared/share-link.js';
import { kickoffLabel } from '../../../../shared/time.js';
import { ApiError, analyzeParlaySlip, getParlaySlip, listParlaySlips, resolveParlayLink } from '../../app/api';
import { useBootstrap } from '../../app/AppShell';
import { Badge, type BadgeTone } from '../../components/Badge';
import { Button } from '../../components/Button';
import shell from '../../styles/ui.module.css';
import styles from './intelligence.module.css';

type Leg = ResolvedLegDto | AnalyzedLegDto;

const TONE: Record<string, BadgeTone> = { take: 'take', lean: 'lean', pass: 'pass', fade: 'call', 'no-call': 'call' };
const MARKETS = ['moneyline', 'spread', 'total', 'prop', 'other'] as const;

function isAnalyzed(leg: Leg): leg is AnalyzedLegDto {
  return 'headline' in leg;
}

function priced(leg: Leg) {
  return leg.status === 'resolved' && leg.effectiveAmericanPrice != null;
}

function ready(leg: Leg) {
  return leg.status !== 'needs-edit'
    && leg.effectiveAmericanPrice != null
    && leg.market !== 'other'
    && Boolean(leg.selectionLabel)
    && Boolean(leg.league);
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
  const saved = useQuery({
    queryKey: ['parlay-slip', slipId],
    queryFn: () => getParlaySlip(slipId),
    enabled: /^slip_[a-f0-9]{16}$/.test(slipId),
  });
  const recent = useQuery({ queryKey: ['parlay-slips'], queryFn: listParlaySlips });

  useEffect(() => {
    if (!saved.data) return;
    setSlip(saved.data.slip);
    setAnalysis(saved.data.analysis);
    const next = saved.data.analysis?.legs ?? saved.data.slip.legs;
    setLegs(next);
    setChecked(Object.fromEntries(next.map((leg) => [leg.legId, true])));
    setText('');
    setPasteOpen(false);
    setError('');
  }, [saved.data]);

  const resolve = useMutation({
    mutationFn: () => resolveParlayLink(text),
    onSuccess: async (next) => {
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
        legs: checkedLegs.filter(ready).map((leg) => ({
          legId: leg.legId,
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
      setAnalysis(next);
      setLegs(next.legs);
      setChecked(Object.fromEntries(next.legs.map((leg) => [leg.legId, true])));
      setError('');
      await queryClient.invalidateQueries({ queryKey: ['parlay-slip', next.slipId] });
      await queryClient.invalidateQueries({ queryKey: ['parlay-slips'] });
    },
    onError: (reason) => setError(reason instanceof ApiError ? reason.message : 'The parlay was not analyzed.'),
  });

  const quote = useMemo(() => quoteSlip(legs.map((leg) => ({
    legId: leg.legId,
    label: leg.selectionLabel,
    american: leg.effectiveAmericanPrice,
    fairWinProb: leg.fairWinProb,
    rawImpliedProb: leg.rawImpliedProb,
    included: checked[leg.legId] !== false && priced(leg),
    gradeRank: isAnalyzed(leg) ? gradeRank(leg.grade) : 0,
  }))), [legs, checked]);

  const book = detectBook(text);
  const selectedModel = boot.data?.models.find((item) => item.id === model);
  const display = analysis && analysis.slipId === slip?.slipId ? analysis : null;
  const resolvedCount = legs.filter(priced).length;
  const headline = display?.summary.overallHeadline ?? previewHeadline(quote);
  const analyzeName = analyzable ? 'Analyze parlay' : 'Analyze parlay, complete each checked leg first';

  return (
    <section>
      <div className={styles.header}>
        <div>
          <h1 className={shell.pageTitle}>Parlay intelligence</h1>
          <p className={shell.help}>Paste a share link from DraftKings, Hard Rock Bet, BetMGM, or FanDuel. Previewing the slip is free. Analyzing picks uses Jev.</p>
        </div>
      </div>
      {pasteOpen || !slip ? (
        <form className={styles.paste} data-pane="" aria-busy={resolve.isPending} onSubmit={(event) => { event.preventDefault(); resolve.mutate(); }}>
          <label className={shell.help} htmlFor="share-link">Share link</label>
          <div className={styles.row}>
            <textarea id="share-link" className={styles.field} data-glass="sunken" value={text} onChange={(event) => setText(event.target.value)} placeholder="Paste a share link or message" />
            <Button className={styles.load} type="submit" disabled={text.trim().length < 8 || resolve.isPending}>
              {resolve.isPending ? `Reading ${book ? BOOK_LABEL[book] : 'the book'}` : 'Load slip'}
            </Button>
          </div>
          <p className={styles.books}>
            <span>DraftKings · Hard Rock Bet · BetMGM · FanDuel</span>
            {book ? <span className={styles.badge}>{BOOK_LABEL[book]}</span> : null}
          </p>
          {error ? <p className={shell.error} role="alert">{error}</p> : null}
        </form>
      ) : (
        <div className={styles.collapsed} data-pane="">
          <p className={styles.note}>Loaded from {slip.bookLabel}.</p>
          <Button variant="ghost" type="button" onClick={() => { setPasteOpen(true); setError(''); }}>Paste another link</Button>
        </div>
      )}
      {saved.isError ? <p className={shell.error} role="alert">That saved slip could not be opened.</p> : null}
      {slip ? (
        <section className={styles.summary} data-pane="" aria-label="Extracted slip">
          {resolvedCount ? (
            <div className={styles.titleRow}>
              <h2>{slip.bookLabel} · {resolvedCount === 1 ? '1-leg parlay' : `${resolvedCount}-leg parlay`}</h2>
            </div>
          ) : null}
          <p className={styles.source}>{slip.bookLabel} · {kickoffLabel(slip.createdAt) || slip.createdAt}</p>
          {slip.sourceUrl ? <p className={styles.source}>{slip.sourceUrl}</p> : null}
          {resolvedCount ? (
            <>
              <div className={styles.metrics}>
                {slip.sharedParlayAmerican != null ? <span>Quoted <strong>{formatAmerican(slip.sharedParlayAmerican)}</strong></span> : null}
                {quote.calculatedAmerican != null ? <span>Combined <strong>{formatAmerican(quote.calculatedAmerican)}</strong></span> : null}
                {quote.tenPayout != null ? <span>$10 pays <strong>{formatMoney(quote.tenPayout)}</strong></span> : null}
                {quote.hundredPayout != null ? <span>$100 pays <strong>{formatMoney(quote.hundredPayout)}</strong></span> : null}
                {quote.fairCombinedWinProb != null ? <span>Fair hit chance <strong>{formatPercent(quote.fairCombinedWinProb)}</strong></span> : null}
                {quote.rawCombinedImpliedProb != null ? <span>Vig break-even <strong>{formatPercent(quote.rawCombinedImpliedProb)}</strong></span> : null}
              </div>
              <p className={styles.headline}>{headline}</p>
            </>
          ) : (
            <p className={styles.headline}>{slip.notice ?? 'The link did not include a readable line.'}</p>
          )}
          <div className={styles.actions}>
            <label className={styles.model}>
              Model
              <select data-glass="sunken" aria-label="Model" value={model} onChange={(event) => setModel(event.target.value as 'jev' | 'tail-jev')}>
                <option value="jev">Jev</option>
                <option value="tail-jev">Tail-Jev</option>
              </select>
            </label>
            <Button variant={analyzable ? 'primary' : 'ghost'} type="button" aria-label={analyzeName} disabled={!analyzable || analyze.isPending} onClick={() => analyze.mutate()}>
              {analyze.isPending ? 'Analyzing' : 'Analyze parlay'}
            </Button>
            {selectedModel && !selectedModel.configured ? <p className={shell.help}>Set {selectedModel.missing.join(' and ')} in .env before {selectedModel.label} can analyze.</p> : null}
          </div>
          {!analyzable && !analyze.isPending ? <p className={shell.help}>Add a price to each checked leg before analyzing.</p> : null}
          {resolvedCount && slip.notice ? <p className={styles.note}>{slip.notice}</p> : null}
          {(display?.summary.sameGameGroups ?? slip.summary.sameGameGroups).map((group) => (
            <p key={group.matchup} className={styles.note}>{group.matchup}: {group.note}</p>
          ))}
          {quote.dropWeakest ? <p className={styles.note}>Dropping {quote.dropWeakest.legLabel} leaves a {formatPercent(quote.dropWeakest.newFairWinProb)} fair hit chance at {formatAmerican(quote.dropWeakest.newAmericanPrice)}.</p> : null}
        </section>
      ) : null}
      {legs.map((leg, index) => (
        <LegCard
          key={leg.legId}
          leg={leg}
          index={index}
          checked={checked[leg.legId] !== false}
          onChecked={(value) => setChecked((current) => ({ ...current, [leg.legId]: value }))}
          onChange={(next) => setLegs((current) => current.map((item) => item.legId === leg.legId ? next : item))}
          onRemove={() => {
            setLegs((current) => current.filter((item) => item.legId !== leg.legId));
          }}
        />
      ))}
      {slip ? (
        <div className={styles.addRow}>
          <Button variant="ghost" type="button" onClick={() => setLegs((current) => [...current, blankLeg(current.length + 1)])}>Add leg</Button>
        </div>
      ) : null}
      <section className={styles.history} aria-label="Recent slips">
        <h2>Recent slips</h2>
        <ul className={styles.historyList}>
          {(recent.data?.slips ?? []).slice(0, 10).map((item) => {
            const count = historyCount(item);
            const state = historyState(item);
            const current = item.slipId === slip?.slipId;
            return (
              <li key={item.slipId}>
                <Link className={current ? styles.current : styles.historyLink} data-glass="" aria-current={current ? 'page' : undefined} to={`/parlay-intelligence/${item.slipId}`}>
                  <span>{item.bookLabel} · {count} · {state}</span>
                  <span className={styles.historyMeta}>{kickoffLabel(item.createdAt) || item.createdAt}</span>
                  <span className={styles.historyMeta}>{item.headline}</span>
                </Link>
              </li>
            );
          })}
        </ul>
        {recent.data && recent.data.slips.length === 0 ? <p className={shell.help}>No saved slips yet.</p> : null}
      </section>
    </section>
  );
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

function LegCard({ leg, index, checked, onChecked, onChange, onRemove }: {
  leg: Leg;
  index: number;
  checked: boolean;
  onChecked: (value: boolean) => void;
  onChange: (leg: Leg) => void;
  onRemove: () => void;
}) {
  const analyzed = isAnalyzed(leg) && leg.grade != null;
  const longshot = leg.fairWinProb != null && leg.fairWinProb < 0.4;
  const title = leg.league ? `Leg ${index + 1} · ${leg.league}` : `Leg ${index + 1}`;
  const who = leg.player || leg.team || leg.selectionLabel;
  const line = leg.point == null ? '' : ` ${leg.point > 0 && leg.market === 'spread' ? '+' : ''}${leg.point}`;
  return (
    <article className={`${styles.leg} ${checked ? '' : styles.dim}`} data-glass="">
      <div className={styles.legTop}>
        <label className={styles.check}>
          <input type="checkbox" checked={checked} onChange={(event) => onChecked(event.target.checked)} />
          <span>{title}</span>
        </label>
        <span className={styles.badges}>
          {longshot ? <Badge tone="lean">Longshot leg</Badge> : null}
          {analyzed ? <Badge tone={TONE[leg.grade] ?? 'neutral'}>{leg.gradeLabel}</Badge> : null}
          {leg.status !== 'resolved' ? <Badge tone="call">{leg.status === 'expired' ? 'Expired' : 'Needs edit'}</Badge> : null}
        </span>
      </div>
      {leg.status === 'resolved' ? (
        <>
          <p className={styles.pick}>{who}{leg.market !== 'other' ? ` · ${leg.market}${line}` : ''}{leg.effectiveAmericanPrice != null ? ` · ${formatAmerican(leg.effectiveAmericanPrice)}` : ''}</p>
          <p className={styles.sub}>{leg.matchup}{leg.kickoffLabel ? ` · ${leg.kickoffLabel}` : ''}</p>
          {leg.fairWinProb != null ? <p className={styles.line}>Fair {formatPercent(leg.fairWinProb)}</p> : null}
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
          {leg.bullets.map((bullet) => <li key={bullet.label} className={styles[bullet.tone]}>{bullet.tone === 'positive' ? '+' : bullet.tone === 'negative' ? '−' : '~'} {bullet.label}: {bullet.text}</li>)}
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
        <Button variant="ghost" type="button" onClick={onRemove}>Remove leg</Button>
      </div>
      {analyzed && leg.verdict ? (
        <details className={styles.details}>
          <summary>Show model details</summary>
          <p>Verdict {leg.verdict}{leg.confidence != null ? ` at ${(leg.confidence * 100).toFixed(0)}%` : ''}.</p>
          {leg.probabilities ? <p>Supported {(leg.probabilities.supported * 100).toFixed(0)}% · contradicted {(leg.probabilities.contradicted * 100).toFixed(0)}% · unsupported {(leg.probabilities.unsupported * 100).toFixed(0)}%.</p> : null}
          {leg.rawEvidenceBrief ? <p>{leg.rawEvidenceBrief}</p> : null}
          <p>Devig {leg.probMethod}. Raw implied {leg.rawImpliedProb == null ? 'unknown' : formatPercent(leg.rawImpliedProb)}.</p>
        </details>
      ) : null}
    </article>
  );
}

function Editor({ leg, index, onChange }: { leg: Leg; index: number; onChange: (leg: Leg) => void }) {
  const set = (partial: Partial<Leg>, label = true) => onChange(applyLeg(leg, partial, label));
  return (
    <div className={styles.editor}>
      <label>Sport<input data-glass="sunken" aria-label={`Leg ${index + 1} sport`} value={leg.sport ?? ''} onChange={(event) => set({ sport: event.target.value || null })} /></label>
      <label>League<input data-glass="sunken" aria-label={`Leg ${index + 1} league`} value={leg.league ?? ''} onChange={(event) => set({ league: event.target.value || null })} /></label>
      <label>Away<input data-glass="sunken" aria-label={`Leg ${index + 1} away`} value={leg.awayTeam ?? ''} onChange={(event) => set({ awayTeam: event.target.value || null })} /></label>
      <label>Home<input data-glass="sunken" aria-label={`Leg ${index + 1} home`} value={leg.homeTeam ?? ''} onChange={(event) => set({ homeTeam: event.target.value || null })} /></label>
      <label>Player<input data-glass="sunken" aria-label={`Leg ${index + 1} player`} value={leg.player ?? ''} onChange={(event) => set({ player: event.target.value || null })} /></label>
      <label>Market
        <select data-glass="sunken" aria-label={`Leg ${index + 1} market`} value={leg.market} onChange={(event) => set({ market: event.target.value as Leg['market'] })}>
          {MARKETS.map((market) => <option key={market} value={market}>{market}</option>)}
        </select>
      </label>
      <label>Side<input data-glass="sunken" aria-label={`Leg ${index + 1} side`} value={leg.side ?? ''} onChange={(event) => set({ side: event.target.value || null })} /></label>
      <label>Line<input data-glass="sunken" aria-label={`Leg ${index + 1} line`} value={leg.point ?? ''} onChange={(event) => set({ point: event.target.value === '' ? null : Number(event.target.value) })} /></label>
      <label>American price<input data-glass="sunken" aria-label={`Leg ${index + 1} price`} value={leg.effectiveAmericanPrice ?? ''} onChange={(event) => set(pricePatch(event.target.value))} /></label>
      <label>Kickoff<input data-glass="sunken" aria-label={`Leg ${index + 1} kickoff`} value={leg.kickoff ?? ''} onChange={(event) => set({ kickoff: event.target.value || null, kickoffLabel: event.target.value ? kickoffLabel(event.target.value) || null : null })} /></label>
      <label className={styles.wide}>Selection<input data-glass="sunken" aria-label={`Leg ${index + 1} selection`} value={leg.selectionLabel} onChange={(event) => set({ selectionLabel: event.target.value }, false)} /></label>
    </div>
  );
}

function composed(leg: Leg) {
  if (leg.player && leg.side) return `${leg.player} ${leg.side}${leg.point == null ? '' : ` ${leg.point}`}`.replace(/\s+/g, ' ').trim();
  if (leg.market === 'total' && leg.side) return `${leg.side}${leg.point == null ? '' : ` ${leg.point}`}`.trim();
  if (leg.market === 'spread' && leg.side && leg.point != null) return `${leg.side} ${leg.point > 0 ? '+' : ''}${leg.point}`;
  if (leg.side) return leg.side;
  return leg.selectionLabel;
}

function applyLeg(leg: Leg, partial: Partial<Leg>, relabel: boolean): Leg {
  const next = { ...leg, ...partial };
  if (next.awayTeam && next.homeTeam) next.matchup = `${next.awayTeam} @ ${next.homeTeam}`;
  if (relabel) next.selectionLabel = composed(next);
  next.status = ready({ ...next, status: 'resolved' }) ? 'resolved' : 'needs-edit';
  return next;
}

function pricePatch(raw: string): Partial<Leg> {
  const price = Number(raw);
  if (!raw.trim() || !Number.isFinite(price) || price === 0) {
    return { effectiveAmericanPrice: null, rawImpliedProb: null, fairWinProb: null, probMethod: 'unknown' };
  }
  const probability = price < 0 ? -price / (-price + 100) : 100 / (price + 100);
  return { effectiveAmericanPrice: price, liveAmericanPrice: price, rawImpliedProb: probability, fairWinProb: null, probMethod: 'raw-onesided' };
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
