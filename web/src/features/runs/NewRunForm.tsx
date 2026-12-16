import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { CapabilitiesDto, RunRequest } from '../../../../shared/contracts.js';
import { RISK_PRESETS } from '../../../../shared/risk.js';
import { easternDay } from '../../../../shared/time.js';
import { Button, ButtonLink } from '../../components/Button';
import { Skeleton } from '../../components/Skeleton';
import shell from '../../styles/ui.module.css';
import { ApiError, currentSubmissionKey, rotateSubmissionKey, startRun } from '../../app/api';
import { useBootstrap } from '../../app/AppShell';
import styles from './runs.module.css';

type Mode = 'current' | 'day' | 'odds-replay';

function initialMode(value: string | null): Mode {
  if (value === 'day' || value === 'odds-replay') return value;
  return 'current';
}

function modeLabel(mode: Mode) {
  if (mode === 'day') return 'One Eastern day';
  if (mode === 'odds-replay') return 'Saved odds replay';
  return 'Current slate';
}

function leagueScope(value: string): RunRequest['scope'] {
  if (value === 'all') return { type: 'all' };
  const slash = value.indexOf('/');
  return {
    type: 'leagues',
    leagues: [{ sport: value.slice(0, slash), league: value.slice(slash + 1) }],
  };
}

function visibleSources(caps: CapabilitiesDto, mode: Mode) {
  return caps.sources.filter((item) => item.live || mode === 'odds-replay');
}

export function NewRunPage() {
  const boot = useBootstrap();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const [mode, setMode] = useState<Mode>(initialMode(params.get('mode')));
  const [day, setDay] = useState(params.get('day') ?? '');
  const [oddsDay, setOddsDay] = useState(params.get('oddsDay') ?? '');
  const [model, setModel] = useState<'jev' | 'tail-jev'>('jev');
  const [source, setSource] = useState(params.get('source') ?? 'books');
  const [includeProps, setIncludeProps] = useState(true);
  const [fresh, setFresh] = useState(false);
  const [scope, setScope] = useState('all');
  // Risk is the user's choice only: the form starts at the server default and ignores any ?risk= link prefill.
  const [risk, setRisk] = useState('');
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const urlDay = params.get('day');
  const urlOddsDay = params.get('oddsDay');

  // An empty day field defaults to today's Eastern day. A link that passed a day keeps its own value.
  useEffect(() => {
    if (mode === 'day' && day === '' && urlDay == null) setDay(easternDay());
    if (mode === 'odds-replay' && oddsDay === '' && urlOddsDay == null) setOddsDay(easternDay());
  }, [mode, day, oddsDay, urlDay, urlOddsDay]);

  const caps = boot.data;
  useEffect(() => {
    if (caps && risk === '') setRisk(String(caps.riskDefault));
  }, [caps, risk]);
  const mutation = useMutation({
    mutationFn: async (body: RunRequest) => startRun(body, currentSubmissionKey(JSON.stringify(body))),
    onSuccess: async (result) => {
      rotateSubmissionKey();
      // Home and the busy banner read bootstrap; make them see the new active run.
      await queryClient.invalidateQueries({ queryKey: ['bootstrap'] });
      navigate(`/runs/${result.runId}`);
    },
    onError: (reason) => {
      if (reason instanceof ApiError && reason.code === 'RUN_BUSY' && reason.runId) {
        setBusyId(reason.runId);
        setError('A run is already active.');
        return;
      }
      setBusyId(null);
      if (reason instanceof ApiError && reason.status !== 0) rotateSubmissionKey();
      setError(reason instanceof Error ? reason.message : 'The run was not started.');
    },
  });

  const choices = caps ? visibleSources(caps, mode) : [];
  const sourceId = choices.some((item) => item.id === source) ? source : choices[0]?.id ?? 'books';
  const riskNumber = Number(risk);
  const riskValid = caps != null && risk.trim() !== '' && Number.isInteger(riskNumber) && riskNumber >= 0 && riskNumber <= caps.riskMax;
  const body = useMemo<RunRequest | null>(() => {
    if (!caps) return null;
    const common = {
      model,
      source: sourceId as RunRequest['source'],
      scope: leagueScope(scope),
      includeProps,
      risk: riskValid ? riskNumber : caps.riskDefault,
    };
    if (mode === 'day') return { mode, day, ...common, fresh };
    if (mode === 'odds-replay') return { mode, oddsDay, ...common };
    return { mode: 'current', ...common, fresh };
  }, [caps, mode, day, oddsDay, model, sourceId, includeProps, fresh, scope, riskValid, riskNumber]);

  if (boot.isPending) return <Skeleton variant="form" label="Loading the run form." />;
  if (!caps || !body) return <p>Waiting for the local API.</p>;

  const selectedModel = caps.models.find((item) => item.id === model);
  const sourceLabel = caps.sources.find((item) => item.id === sourceId)?.label ?? sourceId;
  const scopeLabel = scope === 'all' ? 'All sports' : scope.replace('/', ' · ');
  const activeId = caps.activeRunId ?? busyId;

  return (
    <section>
      <h1 className={shell.pageTitle}>New run</h1>
      <p className={shell.help}>Opening or editing this form does not spend a model call. Start analysis can use Jev tokens. The scope is shown before you submit.</p>
      {activeId ? <p><ButtonLink to={`/runs/${activeId}`} variant="ghost">Attach to the active run</ButtonLink></p> : null}
      <form className={styles.form} onSubmit={(event) => {
        event.preventDefault();
        if (mutation.isPending || caps.activeRunId) return;
        setError('');
        setBusyId(null);
        mutation.mutate(body);
      }}>
        <label className={shell.field}>Mode
          <select data-glass="sunken" aria-label="Mode" value={mode} onChange={(event) => setMode(initialMode(event.target.value))}>
            <option value="current">Current slate</option>
            <option value="day">One Eastern day</option>
            <option value="odds-replay">Saved odds replay</option>
          </select>
        </label>
        {mode === 'day' ? (
          <label className={shell.field}>Eastern day
            <input data-glass="sunken" required type="date" aria-label="Eastern day" value={day} onChange={(event) => setDay(event.target.value)} />
          </label>
        ) : null}
        {mode === 'odds-replay' ? (
          <label className={shell.field}>Odds save day
            <input data-glass="sunken" required type="date" aria-label="Odds save day" value={oddsDay} onChange={(event) => setOddsDay(event.target.value)} />
          </label>
        ) : null}
        <label className={shell.field}>Model
          <select data-glass="sunken" aria-label="Model" value={model} onChange={(event) => setModel(event.target.value as 'jev' | 'tail-jev')}>
            {caps.models.map((item) => (
              <option key={item.id} value={item.id}>{item.label}{item.configured ? '' : ` (missing ${item.missing.join(', ')})`}</option>
            ))}
          </select>
        </label>
        <label className={shell.field}>Source
          <select data-glass="sunken" aria-label="Source" value={sourceId} onChange={(event) => setSource(event.target.value)}>
            {choices.map((item) => <option key={item.id} value={item.id}>{item.label}{item.live ? '' : ' (replay only)'}</option>)}
          </select>
        </label>
        <label className={shell.field}>Scope
          <select data-glass="sunken" aria-label="Scope" value={scope} onChange={(event) => setScope(event.target.value)}>
            <option value="all">All sports</option>
            {caps.sports.flatMap((sport) => sport.leagues.map((league) => (
              <option key={`${sport.label}/${league.label}`} value={`${sport.label}/${league.label}`}>{sport.label} · {league.label}</option>
            )))}
          </select>
        </label>
        <label className={shell.field}>Risk
          <input data-glass="sunken" type="number" aria-label="Risk" min={0} max={caps.riskMax} step={1} value={risk} onChange={(event) => setRisk(event.target.value)} />
        </label>
        <div className={`${styles.presets} ${styles.span}`}>
          {([
            ['conservative', RISK_PRESETS.conservative, 'Conservative'],
            ['balanced', RISK_PRESETS.balanced, 'Balanced'],
            ['aggressive', RISK_PRESETS.aggressive, 'Aggressive'],
          ] as const).map(([, value, label]) => (
            <Button key={label} variant="ghost" aria-pressed={riskValid && riskNumber === value} disabled={value > caps.riskMax} onClick={() => setRisk(String(value))}>
              {label} {value}
            </Button>
          ))}
        </div>
        {!riskValid ? <p className={`${shell.error} ${styles.span}`} role="alert">Risk must be a whole number from 0 to {caps.riskMax}.</p> : null}
        <label className={shell.check}>
          <input type="checkbox" checked={includeProps} onChange={(event) => setIncludeProps(event.target.checked)} />
          Include props
        </label>
        {mode === 'odds-replay' ? (
          <p className={`${shell.help} ${styles.span}`}>Prices are the saved odds. Evidence may be current. This is not a frozen backtest. Formula 1 still reads FanDuel.</p>
        ) : (
          <label className={shell.check}>
            <input type="checkbox" checked={fresh} onChange={(event) => setFresh(event.target.checked)} />
            Read books again
          </label>
        )}
        <div className={`${styles.summary} ${styles.span}`} data-pane="">
          <p>Mode {modeLabel(mode)}. Model {selectedModel?.label ?? model}. Source {sourceLabel}. Scope {scopeLabel}. Risk {riskValid ? riskNumber : 'invalid'}.</p>
          {selectedModel && !selectedModel.configured ? (
            <p>Missing server configuration: {selectedModel.missing.join(', ')}. Values stay in .env.</p>
          ) : null}
        </div>
        {mutation.isPending ? <p className={`${shell.help} ${styles.span}`} role="status">Starting the run.</p> : null}
        {error ? <p className={`${shell.error} ${styles.span}`} role="alert">{error}</p> : null}
        <div className={`${shell.actions} ${styles.span}`}>
          <Button type="submit" disabled={mutation.isPending || Boolean(caps.activeRunId) || !riskValid} aria-busy={mutation.isPending}>
            {mutation.isPending ? 'Starting analysis' : 'Start analysis'}
          </Button>
        </div>
      </form>
    </section>
  );
}
