import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import type { WhatIfDto } from '../../../../shared/review-contracts.js';
import { ApiError, reviewWhatIf, type WhatIfBody } from '../../app/api';
import { Button } from '../../components/Button';
import styles from './review.module.css';

type RuleType = WhatIfBody['rule']['type'];

const RULES: { value: RuleType; label: string }[] = [
  { value: 'exclude-slice', label: 'Exclude a slice' },
  { value: 'min-confidence', label: 'Minimum confidence' },
  { value: 'max-legs', label: 'Maximum legs' },
  { value: 'exclude-high-vig', label: 'Exclude high vig' },
  { value: 'require-fresh-price', label: 'Require fresh price' },
];

function pct(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return '—';
  return `${Math.round(value * 100)}%`;
}

function unitsText(value: number) {
  return `${value >= 0 ? '+' : ''}${value.toFixed(1)}u`;
}

function deltaPct(before: number | null | undefined, after: number | null | undefined) {
  if (before == null || after == null || !Number.isFinite(before) || !Number.isFinite(after)) return '—';
  const delta = after - before;
  return `${delta > 0 ? '+' : ''}${Math.round(delta * 100)}%`;
}

function deltaUnits(before: number, after: number) {
  const delta = after - before;
  return `${delta > 0 ? '+' : ''}${delta.toFixed(1)}u`;
}

function deltaBrier(before: number | null | undefined, after: number | null | undefined) {
  if (before == null || after == null || !Number.isFinite(before) || !Number.isFinite(after)) return '—';
  const delta = after - before;
  return `${delta > 0 ? '+' : ''}${delta.toFixed(3)}`;
}

function deltaRecord(before: WhatIfDto['before'], after: WhatIfDto['before']) {
  const signed = (value: number) => `${value > 0 ? '+' : ''}${value}`;
  return `${signed(after.wins - before.wins)}W, ${signed(after.losses - before.losses)}L`;
}

function scoreRows(before: WhatIfDto['before'], after: WhatIfDto['before']) {
  return [
    ['Hit rate', pct(before.hitRate), pct(after.hitRate), deltaPct(before.hitRate, after.hitRate)],
    ['Net units', unitsText(before.netUnits), unitsText(after.netUnits), deltaUnits(before.netUnits, after.netUnits)],
    ['ROI', pct(before.roi), pct(after.roi), deltaPct(before.roi, after.roi)],
    [
      'Brier score (lower is better)',
      before.brierModel == null ? '—' : before.brierModel.toFixed(3),
      after.brierModel == null ? '—' : after.brierModel.toFixed(3),
      deltaBrier(before.brierModel, after.brierModel),
    ],
    ['W-L', `${before.wins}-${before.losses}`, `${after.wins}-${after.losses}`, deltaRecord(before, after)],
  ] as const;
}

export function WhatIfExplorer() {
  const [ruleType, setRuleType] = useState<RuleType>('exclude-slice');
  const [sport, setSport] = useState('');
  const [league, setLeague] = useState('');
  const [market, setMarket] = useState('');
  const [impliedMin, setImpliedMin] = useState('');
  const [impliedMax, setImpliedMax] = useState('');
  const [minConfidence, setMinConfidence] = useState('0.8');
  const [maxLegs, setMaxLegs] = useState('3');
  const [holdMin, setHoldMin] = useState('0.05');
  const [maxAgeHours, setMaxAgeHours] = useState('24');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [holdoutDate, setHoldoutDate] = useState('');

  function buildBody(): WhatIfBody {
    let rule: WhatIfBody['rule'];
    if (ruleType === 'exclude-slice') {
      const slice: Extract<WhatIfBody['rule'], { type: 'exclude-slice' }> = {
        type: 'exclude-slice',
      };
      if (sport.trim()) slice.sport = sport.trim();
      if (league.trim()) slice.league = league.trim();
      if (market.trim()) slice.market = market.trim();
      if (impliedMin !== '') {
        const value = Number(impliedMin);
        if (Number.isFinite(value)) slice.impliedMin = value;
      }
      if (impliedMax !== '') {
        const value = Number(impliedMax);
        if (Number.isFinite(value)) slice.impliedMax = value;
      }
      rule = slice;
    } else if (ruleType === 'min-confidence') {
      rule = { type: 'min-confidence', min: Number(minConfidence) || 0 };
    } else if (ruleType === 'max-legs') {
      rule = { type: 'max-legs', max: Number.parseInt(maxLegs, 10) || 3 };
    } else if (ruleType === 'exclude-high-vig') {
      rule = { type: 'exclude-high-vig', holdMin: Number(holdMin) || 0 };
    } else {
      rule = { type: 'require-fresh-price', maxAgeHours: Number(maxAgeHours) || 0 };
    }
    const body: WhatIfBody = { rule };
    if (from) body.from = from;
    if (to) body.to = to;
    if (holdoutDate) body.holdoutDate = holdoutDate;
    return body;
  }

  const fieldError =
    ruleType === 'min-confidence' &&
    (minConfidence.trim() === '' ||
      !Number.isFinite(Number(minConfidence)) ||
      Number(minConfidence) < 0 ||
      Number(minConfidence) > 1)
      ? 'Minimum confidence must be 0–1.'
      : null;
  const run = useMutation({ mutationFn: () => reviewWhatIf(buildBody()) });
  const result = run.data;

  return (
    <section aria-labelledby="whatif-title" className={styles.whatif}>
      <h3 id="whatif-title">What if</h3>
      <p className={styles.whatifBanner}>Simulation only — past legs are re-scored; recorded gates never change.</p>
      <div className={styles.bar}>
        <label className={styles.field}>
          Rule
          <select aria-label="Rule" value={ruleType} onChange={(event) => setRuleType(event.target.value as RuleType)}>
            {RULES.map((rule) => (
              <option key={rule.value} value={rule.value}>
                {rule.label}
              </option>
            ))}
          </select>
        </label>
        {ruleType === 'exclude-slice' ? (
          <>
            <label className={styles.field}>
              Sport
              <input
                aria-label="Sport"
                placeholder="e.g. Football"
                type="text"
                value={sport}
                onChange={(event) => setSport(event.target.value)}
              />
            </label>
            <label className={styles.field}>
              League
              <input
                aria-label="League"
                placeholder="e.g. NFL"
                type="text"
                value={league}
                onChange={(event) => setLeague(event.target.value)}
              />
            </label>
            <label className={styles.field}>
              Market
              <input
                aria-label="Market"
                placeholder="e.g. moneyline"
                type="text"
                value={market}
                onChange={(event) => setMarket(event.target.value)}
              />
            </label>
            <label className={styles.field}>
              Implied chance min (0–1)
              <input
                aria-label="Implied chance min (0–1)"
                type="number"
                min="0"
                max="1"
                step="0.01"
                value={impliedMin}
                onChange={(event) => setImpliedMin(event.target.value)}
              />
            </label>
            <label className={styles.field}>
              Implied chance max (0–1)
              <input
                aria-label="Implied chance max (0–1)"
                type="number"
                min="0"
                max="1"
                step="0.01"
                value={impliedMax}
                onChange={(event) => setImpliedMax(event.target.value)}
              />
            </label>
          </>
        ) : null}
        {ruleType === 'min-confidence' ? (
          <label className={styles.field}>
            Minimum confidence (0–1)
            <input
              aria-label="Minimum confidence (0–1)"
              type="number"
              min="0"
              max="1"
              step="0.01"
              value={minConfidence}
              onChange={(event) => setMinConfidence(event.target.value)}
            />
          </label>
        ) : null}
        {ruleType === 'max-legs' ? (
          <label className={styles.field}>
            Maximum legs
            <select aria-label="Maximum legs" value={maxLegs} onChange={(event) => setMaxLegs(event.target.value)}>
              {[1, 2, 3, 4, 5, 6].map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {ruleType === 'exclude-high-vig' ? (
          <label className={styles.field}>
            Minimum book hold (vig), e.g. 0.05
            <input
              aria-label="Minimum book hold (vig), e.g. 0.05"
              type="number"
              min="0"
              max="1"
              step="0.01"
              value={holdMin}
              onChange={(event) => setHoldMin(event.target.value)}
            />
          </label>
        ) : null}
        {ruleType === 'require-fresh-price' ? (
          <label className={styles.field}>
            Max quote age (hours)
            <input
              aria-label="Max quote age (hours)"
              type="number"
              min="0"
              max="168"
              step="1"
              value={maxAgeHours}
              onChange={(event) => setMaxAgeHours(event.target.value)}
            />
          </label>
        ) : null}
        <label className={styles.field}>
          From
          <input aria-label="From" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
        </label>
        <label className={styles.field}>
          To
          <input aria-label="To" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
        </label>
        <label className={styles.field}>
          Holdout date
          <input
            aria-label="Holdout date"
            type="date"
            value={holdoutDate}
            onChange={(event) => setHoldoutDate(event.target.value)}
          />
        </label>
      </div>
      {fieldError ? (
        <p role="alert" className={styles.error}>
          {fieldError}
        </p>
      ) : null}
      <Button disabled={run.isPending || fieldError != null} onClick={() => run.mutate()}>
        Run what-if
      </Button>
      {run.isError ? (
        <p role="alert" className={styles.error}>
          {run.error instanceof ApiError ? run.error.message : 'That what-if could not be run.'}
        </p>
      ) : null}
      {result ? (
        <div>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Metric</th>
                <th>Before</th>
                <th>After</th>
                <th>Δ</th>
              </tr>
            </thead>
            <tbody>
              {scoreRows(result.before, result.after).map(([label, before, after, delta]) => (
                <tr key={label}>
                  <td data-label="Metric">{label}</td>
                  <td data-label="Before">{before}</td>
                  <td data-label="After">{after}</td>
                  <td data-label="Δ">{delta}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>{result.nAffected} affected</p>
          <p>
            Parlays before {result.parlaysBefore.wins}-{result.parlaysBefore.losses} · after {result.parlaysAfter.wins}-
            {result.parlaysAfter.losses}
          </p>
          {result.holdout ? (
            <div>
              <h4>Holdout</h4>
              <p>
                Holdout hit rate {pct(result.holdout.before.hitRate)} → {pct(result.holdout.after.hitRate)} ·{' '}
                {result.holdout.helped ? 'held up on later games' : 'did not hold up on later games'} ·{' '}
                {result.holdout.affected} changed, {result.holdout.decided} with a result
              </p>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
