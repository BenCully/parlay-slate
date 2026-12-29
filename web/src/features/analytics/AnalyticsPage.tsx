import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ApiError,
  analyticsBreakdowns,
  analyticsExportUrl,
  analyticsFilters,
  analyticsGate,
  analyticsOverview,
  importReview,
} from '../../app/api';
import { Button, ButtonLink } from '../../components/Button';
import { FieldMark, FieldSwap } from '../../components/FieldMark';
import { StateView } from '../../components/StateView';
import shell from '../../styles/ui.module.css';
import { ResultsSwitch } from '../results/ResultsSwitch';
import { sharedSearch } from '../results/search-params';
import { AnalyticsFilterBar } from './AnalyticsFilterBar';
import styles from './analytics.module.css';
import { clvSummaryLines, pct, record, units, unitsLong, verdictText } from './analytics-format';
import { HitCell, LowSampleChip, ScrollRegion } from './charts';
import { SportTable } from './SportTable';

const ACTION_LABEL = { take: 'Take', lean: 'Lean', pass: 'Pass', dropped: 'Dropped' };
const RISK_LABEL: Record<string, string> = {
  conservative: 'Conservative (0\u201334)',
  balanced: 'Balanced (35\u201364)',
  aggressive: 'Aggressive (65\u2013100)',
  'pre-risk': 'Pre-risk (no risk block)',
};

const DIMENSIONS = [
  { value: 'market', label: 'Market' },
  { value: 'market_key', label: 'Market key' },
  { value: 'confidence_tier', label: 'Confidence tier' },
  { value: 'odds_bucket', label: 'Odds bucket' },
  { value: 'league', label: 'League' },
  { value: 'model', label: 'Model' },
  { value: 'prompt_version', label: 'Prompt version' },
  { value: 'model_prompt', label: 'Model + prompt' },
  { value: 'action', label: 'Action' },
  { value: 'book', label: 'Book' },
  { value: 'clv_sign', label: 'CLV sign' },
  { value: 'weather', label: 'Weather' },
  { value: 'context', label: 'Context' },
  { value: 'back_to_back', label: 'Back-to-back' },
] as const;

function searchOf(params: URLSearchParams) {
  const next = sharedSearch(params, ['scope', 'groupBy', 'promptVersion', 'risk', 'mergePreRisk']);
  // The analytics API has no `sport` query key (sport is the overview's own
  // grouping) and 400s on unknown keys, so keep only its allowlist here.
  // promptVersion, risk, and mergePreRisk are on the server allowlist (OVERVIEW_KEYS).
  next.delete('sport');
  next.set('groupBy', 'league');
  return next.toString();
}

function AnalyticsEmpty({ onDone }: { onDone: () => void }) {
  const client = useQueryClient();
  const rescan = useMutation({
    mutationFn: () => importReview(),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['analytics'] });
      await client.invalidateQueries({ queryKey: ['review'] });
      onDone();
    },
  });
  return (
    <section className={styles.page}>
      <ResultsSwitch />
      <h1 className={shell.pageTitle}>Analytics</h1>
      <StateView
        kind="empty"
        title="No runs have been imported for analysis yet."
        action={
          <Button variant="ghost" disabled={rescan.isPending} onClick={() => rescan.mutate()}>
            Rescan
          </Button>
        }
      >
        <p>
          Import saved runs in Review, then return here. Rescan re-imports saved slates from disk; it does not grade
          games.
        </p>
        {rescan.isError ? (
          <p className={shell.error} role="alert">
            {rescan.error instanceof Error ? rescan.error.message : 'Rescan could not be completed.'}
          </p>
        ) : null}
      </StateView>
    </section>
  );
}

export function AnalyticsPage() {
  const [params, setParams] = useSearchParams();
  const search = searchOf(params);
  // FLOW-05: the breakdown dimension is URL-backed so refresh, share, and
  // rail round-trips restore it.
  const dimensionParam = params.get('dimension') ?? 'market';
  const dimension = (DIMENSIONS as readonly { value: string }[]).some((item) => item.value === dimensionParam)
    ? dimensionParam
    : 'market';
  const setDimension = (value: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value === 'market') next.delete('dimension');
        else next.set('dimension', value);
        return next;
      },
      { replace: true },
    );
  const filters = useQuery({
    queryKey: ['analytics', 'filters'],
    queryFn: () => analyticsFilters(),
  });
  const overview = useQuery({
    queryKey: ['analytics', 'overview', search],
    queryFn: () => analyticsOverview(search),
  });
  const gate = useQuery({
    queryKey: ['analytics', 'gate', search],
    queryFn: () => analyticsGate(search),
    enabled: overview.isSuccess,
  });
  const breakdowns = useQuery({
    queryKey: ['analytics', 'breakdowns', dimension, search],
    queryFn: () => analyticsBreakdowns(search, dimension),
    enabled: overview.isSuccess,
  });
  const [live, setLive] = useState('');

  function update(values: Record<string, string>) {
    const next = new URLSearchParams(params);
    for (const [name, value] of Object.entries(values)) {
      if (value) next.set(name, value);
      else next.delete(name);
    }
    setParams(next, { replace: true });
    setLive('Filters updated.');
  }

  if (overview.error instanceof ApiError && overview.error.status === 503) {
    return (
      <StateView
        kind="error"
        title="Analytics is unavailable until the review database exists."
        body={
          <p>
            The review database has not been created on this server. Check Settings {'\u2192'} Diagnostics, create it by
            starting the server once (npm run dev:web), then try again.
          </p>
        }
        action={
          <Button variant="ghost" onClick={() => void overview.refetch()}>
            Try again
          </Button>
        }
        secondaryAction={
          <ButtonLink to="/settings" variant="ghost">
            Open Settings
          </ButtonLink>
        }
      />
    );
  }
  if (overview.error instanceof ApiError && overview.error.status === 400) {
    // A field-specific validation error keeps the filter bar so the dates can
    // be corrected; retrying the same invalid request would repeat the 400.
    const filterModels = filters.data?.models?.length ? filters.data.models : ['jev', 'tail-jev'];
    const filterPrompts = filters.data?.promptVersions ?? [];
    const model = params.get('model') ?? '';
    const promptVersion = params.get('promptVersion') ?? '';
    return (
      <section className={styles.page}>
        <ResultsSwitch />
        <h1 className={shell.pageTitle}>Analytics</h1>
        <AnalyticsFilterBar
          from={params.get('from') ?? ''}
          to={params.get('to') ?? ''}
          minDay={filters.data?.minDay ?? null}
          maxDay={filters.data?.maxDay ?? null}
          modelOptions={model && !filterModels.includes(model) ? [...filterModels, model] : filterModels}
          currentModel={model}
          promptOptions={
            promptVersion && !filterPrompts.includes(promptVersion) ? [promptVersion, ...filterPrompts] : filterPrompts
          }
          currentPrompt={promptVersion}
          scope={params.get('scope') ?? 'picks'}
          risk={params.get('risk') ?? ''}
          mergePreRisk={params.get('mergePreRisk') === '1'}
          exportHref={analyticsExportUrl(search)}
          onUpdate={update}
        />
        <StateView kind="error" title="Those filters are not valid.">
          <p>{overview.error.message}</p>
          <p>Correct the dates above; the page reloads after the filter changes.</p>
        </StateView>
      </section>
    );
  }
  if (!overview.isPending && !overview.data)
    return (
      <StateView
        kind="error"
        title="Analytics could not be loaded."
        action={
          <Button variant="ghost" onClick={() => void overview.refetch()}>
            Try again
          </Button>
        }
      />
    );
  const data = overview.data;
  // Import empty only when the unfiltered totals are empty — a filtered zero
  // keeps the chrome so the user can clear filters or merge pre-risk runs.
  // While the unfiltered totals are loading, show neither empty state.
  const filteredEmpty = Boolean(data && data.graded === 0 && data.totals.pending === 0);
  const waiting = overview.isPending || (filteredEmpty && filters.isPending);
  if (filteredEmpty && filters.isError) {
    return (
      <StateView
        kind="error"
        title="Filter totals could not be loaded."
        action={
          <Button
            variant="ghost"
            onClick={() => {
              void filters.refetch();
              void overview.refetch();
            }}
          >
            Try again
          </Button>
        }
      />
    );
  }
  if (filters.data && filters.data.graded === 0 && filters.data.pending === 0) {
    return <AnalyticsEmpty onDone={() => void overview.refetch()} />;
  }

  const modelOptions = filters.data?.models?.length ? filters.data.models : ['jev', 'tail-jev'];
  const currentModel = params.get('model') ?? '';
  const modelSelectValues =
    currentModel && !modelOptions.includes(currentModel) ? [...modelOptions, currentModel] : modelOptions;
  const promptOptions = filters.data?.promptVersions ?? [];
  const currentPrompt = params.get('promptVersion') ?? '';
  const promptSelectValues =
    currentPrompt && !promptOptions.includes(currentPrompt) ? [currentPrompt, ...promptOptions] : promptOptions;
  const dimensionLabel = DIMENSIONS.find((item) => item.value === dimension)?.label ?? 'Market';
  const breakdownRows = breakdowns.data?.rows ?? [];
  const totals = data?.totals;
  const totalsRecord = totals
    ? `${totals.w}W\u2013${totals.l}L\u2013${totals.p}P${totals.pending ? ` (+${totals.pending} pending)` : ''}${totals.v ? ` (+${totals.v} ${totals.v === 1 ? 'void' : 'voids'})` : ''}`
    : '';
  const totalsSentence = totals
    ? `All sports: record ${totalsRecord} \u00b7 hit ratio ${pct(totals.hit)} \u00b7 ${verdictText(totals.verdict).toLowerCase()} \u00b7 ${unitsLong(totals.netUnits)}`
    : '';

  return (
    <section className={styles.page}>
      <ResultsSwitch />
      <h1 className={shell.pageTitle}>Analytics</h1>
      <p className={styles.help}>
        How graded picks did, by sport. Hit ratio = wins ÷ (wins + losses). Pushes, voids, and pending picks are shown
        separately and never count toward the hit ratio.
      </p>
      <AnalyticsFilterBar
        from={params.get('from') ?? ''}
        to={params.get('to') ?? ''}
        minDay={filters.data?.minDay ?? null}
        maxDay={filters.data?.maxDay ?? null}
        modelOptions={modelSelectValues}
        currentModel={currentModel}
        promptOptions={promptSelectValues}
        currentPrompt={currentPrompt}
        scope={params.get('scope') ?? 'picks'}
        risk={params.get('risk') ?? ''}
        mergePreRisk={params.get('mergePreRisk') === '1'}
        exportHref={analyticsExportUrl(search)}
        onUpdate={update}
      />
      {filters.data ? (
        <p className={styles.help}>
          Catalog totals (all actions, all time): Graded {filters.data.graded} · Pending {filters.data.pending}
        </p>
      ) : null}
      <FieldSwap pending={waiting} label="Loading analytics.">
        {data && !waiting ? (
          <>
            <p className={styles.live}>{totalsSentence}</p>
            <p className="sr" aria-live="polite">
              {live ? `Filters updated. Showing ${totalsSentence}.` : ''}
            </p>
            {data.totals.lowSample && data.totals.n > 0 ? (
              <p>
                <LowSampleChip n={data.totals.n} />
              </p>
            ) : null}
            <section aria-labelledby="clv-title">
              <h2 id="clv-title">Closing line value</h2>
              {clvSummaryLines(data.clv).map((line) => (
                <p key={line} className={styles.help}>
                  {line}
                </p>
              ))}
            </section>
            {filteredEmpty ? (
              <StateView
                kind="empty"
                title="No graded picks match these filters."
                body={<p>Try a wider date range or clear a filter.</p>}
                action={
                  <Button
                    onClick={() =>
                      update({ from: '', to: '', model: '', promptVersion: '', scope: '', risk: '', mergePreRisk: '' })
                    }
                  >
                    Clear filters
                  </Button>
                }
                secondaryAction={
                  params.get('risk') === 'balanced' && params.get('mergePreRisk') !== '1' ? (
                    <Button variant="ghost" onClick={() => update({ mergePreRisk: '1' })}>
                      Merge pre-risk runs
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <>
                <SportTable sports={data.sports} sparklines={data.sparklines} search={search} />
                {data.leagues.length > 0 ? (
                  <section aria-labelledby="league-table-title">
                    <h2 id="league-table-title">Leagues</h2>
                    <ScrollRegion>
                      <table className={styles.table}>
                        <caption className={styles.srOnly}>Leagues</caption>
                        <thead>
                          <tr>
                            <th scope="col">League</th>
                            <th scope="col">Sport</th>
                            <th scope="col">Record (W–L–P)</th>
                            <th scope="col">Hit</th>
                            <th scope="col">n</th>
                            <th scope="col">Units</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.leagues.map((league) => (
                            <tr key={`${league.sportId}-${league.key}`}>
                              <td>{league.label}</td>
                              <td>
                                {data.sports.find((sport) => sport.key === league.sportId)?.label ?? league.sportId}
                              </td>
                              <td>{record(league)}</td>
                              <td>
                                <HitCell row={league} />
                              </td>
                              <td>{league.n}</td>
                              <td>{units(league.netUnits)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </ScrollRegion>
                  </section>
                ) : null}
                <section aria-labelledby="parlays-title">
                  <h2 id="parlays-title">Parlays</h2>
                  <p className={styles.help}>
                    Parlay tickets (moneyline Takes only). Date, model, prompt, and risk filters apply; market, action,
                    and scope filters do not.
                  </p>
                  <ScrollRegion>
                    <table className={styles.table}>
                      <caption className={styles.srOnly}>Parlays</caption>
                      <thead>
                        <tr>
                          <th scope="col">Scope</th>
                          <th scope="col">Record</th>
                          <th scope="col">Pending</th>
                          <th scope="col">Hit</th>
                          <th scope="col">Units</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...data.parlays, data.cross].map((row) => (
                          <tr key={row.scope}>
                            <td>{row.label}</td>
                            <td>{row.empty ? '—' : `${row.w}-${row.l}`}</td>
                            <td>{row.pending}</td>
                            <td>
                              <span className={styles.hitLine}>
                                {row.empty ? '\u2014' : pct(row.hit)}
                                {row.lowSample && !row.empty ? <LowSampleChip n={row.n} /> : null}
                              </span>
                            </td>
                            <td>{units(row.netUnits)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </ScrollRegion>
                </section>
                {gate.data ? (
                  <section aria-labelledby="gate-title">
                    <h2 id="gate-title">What if the verify bar were different?</h2>
                    <p className={styles.banner}>{gate.data.banner}</p>
                    <ScrollRegion>
                      <table className={styles.table}>
                        <caption>Actions</caption>
                        <thead>
                          <tr>
                            <th scope="col">Action</th>
                            <th scope="col">Record (W–L–P)</th>
                            <th scope="col">Hit</th>
                            <th scope="col">n</th>
                            <th scope="col">Units</th>
                          </tr>
                        </thead>
                        <tbody>
                          {gate.data.actions.map((row) => (
                            <tr key={row.key}>
                              <td>{ACTION_LABEL[row.key as keyof typeof ACTION_LABEL] ?? row.label}</td>
                              <td>{record(row)}</td>
                              <td>
                                <HitCell row={row} />
                              </td>
                              <td>{row.n}</td>
                              <td>{units(row.netUnits)}</td>
                            </tr>
                          ))}
                          <tr>
                            <td>Flip (derived)</td>
                            <td>{record(gate.data.flipTakes)}</td>
                            <td>
                              <HitCell row={gate.data.flipTakes} />
                            </td>
                            <td>{gate.data.flipTakes.n}</td>
                            <td>{units(gate.data.flipTakes.netUnits)}</td>
                          </tr>
                        </tbody>
                      </table>
                    </ScrollRegion>
                    <ScrollRegion>
                      <table className={styles.table}>
                        <caption>
                          Cutoffs re-score the same graded picks at different verify bars. Rows are not independent
                          samples.
                        </caption>
                        <thead>
                          <tr>
                            <th scope="col">Cutoff</th>
                            <th scope="col">Record (W–L–P)</th>
                            <th scope="col">Hit</th>
                            <th scope="col">n</th>
                            <th scope="col">Units</th>
                          </tr>
                        </thead>
                        <tbody>
                          {gate.data.cutoffs.map((row) => {
                            const recorded = (gate.data?.recordedGates ?? []).some(
                              (value) => Math.round(value * 100) === Math.round(row.cutoff * 100),
                            );
                            return (
                              <tr key={row.cutoff} className={recorded ? styles.gateCurrent : undefined}>
                                <td>{recorded ? `${row.cutoff.toFixed(2)} (recorded gate)` : row.cutoff.toFixed(2)}</td>
                                <td>{record(row)}</td>
                                <td>
                                  <HitCell row={row} />
                                </td>
                                <td>{row.n}</td>
                                <td>{units(row.netUnits)}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </ScrollRegion>
                  </section>
                ) : null}
                <section aria-labelledby="breakdowns-title">
                  <h2 id="breakdowns-title">Breakdowns</h2>
                  <label className={styles.field}>
                    Dimension
                    <select
                      aria-label="Dimension"
                      value={dimension}
                      onChange={(event) => setDimension(event.target.value)}
                    >
                      {DIMENSIONS.map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {breakdowns.isPending ? <FieldMark label="Loading breakdown." size="compact" /> : null}
                  {breakdowns.isError ? (
                    <StateView
                      kind="error"
                      heading="p"
                      title="Breakdown could not be loaded."
                      action={
                        <Button variant="ghost" onClick={() => void breakdowns.refetch()}>
                          Try again
                        </Button>
                      }
                    />
                  ) : null}
                  {breakdownRows.length ? (
                    <ScrollRegion>
                      <table className={styles.table}>
                        <caption>{dimensionLabel} breakdown</caption>
                        <thead>
                          <tr>
                            <th scope="col">{dimensionLabel}</th>
                            <th scope="col">Record (W–L–P)</th>
                            <th scope="col">Hit</th>
                            <th scope="col">n</th>
                            <th scope="col">Units</th>
                          </tr>
                        </thead>
                        <tbody>
                          {breakdownRows.map((row) => (
                            <tr key={row.key}>
                              <td>{row.label}</td>
                              <td>{record(row)}</td>
                              <td>
                                <HitCell row={row} />
                              </td>
                              <td>{row.n}</td>
                              <td>{units(row.netUnits)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </ScrollRegion>
                  ) : breakdowns.isPending || breakdowns.isError ? null : (
                    <p>No breakdown rows in this range.</p>
                  )}
                </section>
                <section aria-labelledby="risk-title">
                  <h2 id="risk-title">Risk tiers</h2>
                  <p className={styles.help}>
                    Pre-risk runs have no risk block and stay apart from Balanced unless you merge them.
                  </p>
                  {data.riskTiers.length ? (
                    <ScrollRegion>
                      <table className={styles.table}>
                        <caption className={styles.srOnly}>Risk tiers</caption>
                        <thead>
                          <tr>
                            <th scope="col">Risk tier</th>
                            <th scope="col">Record (W–L–P)</th>
                            <th scope="col">Hit</th>
                            <th scope="col">n</th>
                            <th scope="col">Units</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.riskTiers.map((row) => (
                            <tr key={row.key}>
                              <td>{RISK_LABEL[row.key] ?? row.label}</td>
                              <td>{record(row)}</td>
                              <td>
                                <HitCell row={row} />
                              </td>
                              <td>{row.n}</td>
                              <td>{units(row.netUnits)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </ScrollRegion>
                  ) : (
                    <p>No risk tiers in this range.</p>
                  )}
                </section>
              </>
            )}
          </>
        ) : null}
      </FieldSwap>
    </section>
  );
}
