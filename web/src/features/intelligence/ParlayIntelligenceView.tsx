import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { AnalyzedLegDto, ParlayAnalysisDto, ParlaySlipDto, ResolvedLegDto } from '../../../../shared/contracts.js';
import { formatAmerican, formatMoney, formatPercent, gradeRank, quoteSlip } from '../../../../shared/parlay-math.js';
import { BOOK_LABEL, detectBook } from '../../../../shared/share-link.js';
import { ApiError, analyzeParlaySlip, getParlaySlip, listParlaySlips, resolveParlayLink } from '../../app/api';
import { useBootstrap } from '../../app/AppShell';
import { Badge, type BadgeTone } from '../../components/Badge';
import { Button } from '../../components/Button';
import shell from '../../styles/ui.module.css';
import styles from './intelligence.module.css';

type Leg = ResolvedLegDto | AnalyzedLegDto;

const TONE: Record<string, BadgeTone> = { take: 'take', lean: 'lean', pass: 'pass', fade: 'call', 'no-call': 'call' };

function isAnalyzed(leg: Leg): leg is AnalyzedLegDto {
  return 'headline' in leg;
}

export function ParlayIntelligencePage() {
  const { slipId = '' } = useParams();
  const navigate = useNavigate();
  const boot = useBootstrap();
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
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
    setError('');
  }, [saved.data]);

  const resolve = useMutation({
    mutationFn: () => resolveParlayLink(text),
    onSuccess: async (next) => {
      setError('');
      await queryClient.invalidateQueries({ queryKey: ['parlay-slips'] });
      navigate(`/parlay-intelligence/${next.slipId}`);
    },
    onError: (reason) => setError(reason instanceof Error ? reason.message : 'The link could not be read.'),
  });

  const analyze = useMutation({
    mutationFn: () => {
      if (!slip) throw new Error('Load a slip first.');
      return analyzeParlaySlip({
        slipId: slip.slipId,
        model,
        legs: legs.map((leg) => ({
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
    included: checked[leg.legId] !== false && leg.effectiveAmericanPrice != null && leg.status !== 'expired',
    gradeRank: isAnalyzed(leg) ? gradeRank(leg.grade) : 0,
  }))), [legs, checked]);

  const book = detectBook(text);
  const selectedModel = boot.data?.models.find((item) => item.id === model);
  const display = analysis && analysis.slipId === slip?.slipId ? analysis : null;

  return (
    <section>
      <div className={styles.header}>
        <div>
          <h1 className={shell.pageTitle}>Parlay intelligence</h1>
          <p className={shell.help}>Paste a share link from DraftKings, Hard Rock Bet, BetMGM, or FanDuel. Previewing the slip is free. Analyzing picks uses Jev.</p>
        </div>
        <label className={styles.model}>
          Model
          <select data-glass="sunken" aria-label="Model" value={model} onChange={(event) => setModel(event.target.value as 'jev' | 'tail-jev')}>
            <option value="jev">Jev</option>
            <option value="tail-jev">Tail-Jev</option>
          </select>
        </label>
      </div>
      {selectedModel && !selectedModel.configured ? <p className={shell.help}>Set {selectedModel.missing.join(' and ')} in .env before {selectedModel.label} can analyze.</p> : null}
      <form className={styles.paste} data-pane="" onSubmit={(event) => { event.preventDefault(); resolve.mutate(); }}>
        <label className={shell.help} htmlFor="share-link">Share link</label>
        <div className={styles.row}>
          <textarea id="share-link" className={styles.field} data-glass="sunken" value={text} onChange={(event) => setText(event.target.value)} placeholder="Paste a share link or message" />
          <Button type="submit" disabled={text.trim().length < 8 || resolve.isPending}>{resolve.isPending ? 'Loading slip' : 'Load slip'}</Button>
        </div>
        <p className={styles.books}>Supported: DraftKings · Hard Rock Bet · BetMGM · FanDuel{book ? ` · Detected ${BOOK_LABEL[book]}` : ''}</p>
      </form>
      {error ? <p role="alert">{error}</p> : null}
      {saved.isError ? <p role="alert">That saved slip could not be opened.</p> : null}
      {slip ? (
        <section className={styles.summary} data-pane="" aria-label="Extracted slip">
          <div className={styles.titleRow}>
            <h2>Extracted slip · {slip.bookLabel} · {legs.length}-leg parlay</h2>
            <Button type="button" disabled={analyze.isPending || !legs.length} onClick={() => analyze.mutate()}>{analyze.isPending ? 'Analyzing' : 'Analyze parlay'}</Button>
          </div>
          <p className={styles.headline}>{display?.summary.overallHeadline ?? slip.summary.overallHeadline}</p>
          <div className={styles.metrics}>
            {slip.sharedParlayAmerican != null ? <span>Quoted <strong>{formatAmerican(slip.sharedParlayAmerican)}</strong></span> : null}
            {quote.calculatedAmerican != null ? <span>Combined <strong>{formatAmerican(quote.calculatedAmerican)}</strong>{quote.calculatedDecimal != null ? ` (${quote.calculatedDecimal.toFixed(2)}x)` : ''}</span> : null}
            {quote.tenPayout != null ? <span>$10 pays <strong>{formatMoney(quote.tenPayout)}</strong></span> : null}
            {quote.hundredPayout != null ? <span>$100 pays <strong>{formatMoney(quote.hundredPayout)}</strong></span> : null}
            {quote.fairCombinedWinProb != null ? <span>Fair hit chance <strong>{formatPercent(quote.fairCombinedWinProb)}</strong>{quote.oneInN != null ? ` (~1 in ${quote.oneInN})` : ''}</span> : null}
            {quote.rawCombinedImpliedProb != null ? <span>Vig break-even <strong>{formatPercent(quote.rawCombinedImpliedProb)}</strong></span> : null}
          </div>
          {slip.notice ? <p className={styles.note}>{slip.notice}</p> : null}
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
        />
      ))}
      {slip ? <Button variant="ghost" type="button" onClick={() => setLegs((current) => [...current, blankLeg(current.length + 1)])}>Add leg</Button> : null}
      <section className={styles.history} data-pane="" aria-label="Recent slips">
        <h2>Recent slips</h2>
        <ul className={styles.historyList}>
          {(recent.data?.slips ?? []).slice(0, 10).map((item) => (
            <li key={item.slipId}><Link to={`/parlay-intelligence/${item.slipId}`}>{item.bookLabel} · {item.legCount} legs</Link></li>
          ))}
        </ul>
        {recent.data && recent.data.slips.length === 0 ? <p className={shell.help}>No saved slips yet.</p> : null}
      </section>
    </section>
  );
}

function LegCard({ leg, index, checked, onChecked, onChange }: {
  leg: Leg;
  index: number;
  checked: boolean;
  onChecked: (value: boolean) => void;
  onChange: (leg: Leg) => void;
}) {
  const analyzed = isAnalyzed(leg);
  const longshot = leg.fairWinProb != null && leg.fairWinProb < 0.4;
  return (
    <article className={styles.leg} data-pane="">
      <div className={styles.legTop}>
        <label className={styles.check}>
          <input type="checkbox" checked={checked} onChange={(event) => onChecked(event.target.checked)} />
          <span>Leg {index + 1} · {leg.league || leg.sport || 'Sport'}{leg.kickoffLabel ? ` · ${leg.kickoffLabel}` : ''}</span>
        </label>
        <span>
          {longshot ? <Badge tone="lean">Longshot leg</Badge> : null}
          {analyzed ? <Badge tone={TONE[leg.grade] ?? 'neutral'}>{leg.gradeLabel}</Badge> : null}
          {leg.status !== 'resolved' ? <Badge tone="call">{leg.status === 'expired' ? 'Expired' : 'Needs edit'}</Badge> : null}
        </span>
      </div>
      <p className={styles.line}>{leg.selectionLabel}{leg.effectiveAmericanPrice != null ? ` (${formatAmerican(leg.effectiveAmericanPrice)})` : ''} · {leg.matchup}</p>
      {leg.fairWinProb != null ? <p className={styles.line}>Fair {formatPercent(leg.fairWinProb)}{leg.rawImpliedProb != null ? ` · posted ${formatPercent(leg.rawImpliedProb)} with vig` : ''}</p> : leg.rawImpliedProb != null ? <p className={styles.line}>Posted {formatPercent(leg.rawImpliedProb)} with vig</p> : null}
      {analyzed ? <p className={styles.headline}>{leg.headline}</p> : null}
      {analyzed && leg.bullets.length ? (
        <ul className={styles.bullets}>
          {leg.bullets.map((bullet) => <li key={bullet.label} className={styles[bullet.tone]}>{bullet.tone === 'positive' ? '+' : bullet.tone === 'negative' ? '−' : '~'} {bullet.label}: {bullet.text}</li>)}
        </ul>
      ) : null}
      {leg.note ? <p className={styles.note}>{leg.note}</p> : null}
      {leg.status !== 'resolved' ? (
        <div className={styles.editor}>
          <label className={styles.wide}>Selection<input data-glass="sunken" aria-label={`Leg ${index + 1} selection`} value={leg.selectionLabel} onChange={(event) => onChange({ ...leg, selectionLabel: event.target.value })} /></label>
          <label>Team<input data-glass="sunken" aria-label={`Leg ${index + 1} team`} value={leg.team ?? ''} onChange={(event) => onChange({ ...leg, team: event.target.value || null })} /></label>
          <label>Price<input data-glass="sunken" aria-label={`Leg ${index + 1} price`} value={leg.effectiveAmericanPrice ?? ''} onChange={(event) => onChange(reprice(leg, event.target.value))} /></label>
          <label>Line<input data-glass="sunken" aria-label={`Leg ${index + 1} line`} value={leg.point ?? ''} onChange={(event) => onChange({ ...leg, point: event.target.value === '' ? null : Number(event.target.value) })} /></label>
          <label>Market
            <select data-glass="sunken" aria-label={`Leg ${index + 1} market`} value={leg.market} onChange={(event) => onChange({ ...leg, market: event.target.value as Leg['market'] })}>
              <option value="moneyline">Moneyline</option>
              <option value="spread">Spread</option>
              <option value="total">Total</option>
              <option value="prop">Prop</option>
              <option value="other">Other</option>
            </select>
          </label>
        </div>
      ) : (
        <details className={styles.details}>
          <summary>Edit leg</summary>
          <div className={styles.editor}>
            <label className={styles.wide}>Selection<input data-glass="sunken" aria-label={`Leg ${index + 1} selection`} value={leg.selectionLabel} onChange={(event) => onChange({ ...leg, selectionLabel: event.target.value })} /></label>
            <label>Price<input data-glass="sunken" aria-label={`Leg ${index + 1} price`} value={leg.effectiveAmericanPrice ?? ''} onChange={(event) => onChange(reprice(leg, event.target.value))} /></label>
          </div>
        </details>
      )}
      {analyzed ? (
        <details className={styles.details}>
          <summary>Show model details</summary>
          <p>Verdict {leg.verdict ?? 'none'}{leg.confidence != null ? ` at ${(leg.confidence * 100).toFixed(0)}%` : ''}. Evidence {leg.evidenceStrength ?? 'not scored'}.</p>
          {leg.probabilities ? <p>Supported {(leg.probabilities.supported * 100).toFixed(0)}% · contradicted {(leg.probabilities.contradicted * 100).toFixed(0)}% · unsupported {(leg.probabilities.unsupported * 100).toFixed(0)}%.</p> : null}
          {leg.rawEvidenceBrief ? <p>{leg.rawEvidenceBrief}</p> : null}
          <p>Devig {leg.probMethod}. Raw implied {leg.rawImpliedProb == null ? 'unknown' : formatPercent(leg.rawImpliedProb)}.</p>
        </details>
      ) : null}
    </article>
  );
}

function reprice(leg: Leg, raw: string): Leg {
  const price = Number(raw);
  if (!raw.trim() || !Number.isFinite(price) || price === 0) {
    return { ...leg, effectiveAmericanPrice: null, rawImpliedProb: null, fairWinProb: null, probMethod: 'unknown', status: 'needs-edit' };
  }
  const probability = price < 0 ? -price / (-price + 100) : 100 / (price + 100);
  return { ...leg, effectiveAmericanPrice: price, liveAmericanPrice: price, rawImpliedProb: probability, fairWinProb: null, probMethod: 'raw-onesided', status: 'resolved' };
}

function blankLeg(index: number): ResolvedLegDto {
  return {
    legId: `leg_local_${index}`,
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
