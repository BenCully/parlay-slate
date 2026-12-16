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

import { applyLeg, composed, isAnalyzed, type Leg, MARKETS, pricePatch, TONE } from './leg-model';

export function LegCard({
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

export function Editor({ leg, index, onChange }: { leg: Leg; index: number; onChange: (leg: Leg) => void }) {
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
