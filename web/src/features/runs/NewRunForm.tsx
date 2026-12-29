import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { CapabilitiesDto, RunRequest } from '../../../../shared/contracts.js';
import { RISK_PRESETS, resolveRiskPolicy, riskTier } from '../../../../shared/risk.js';
import { easternDay } from '../../../../shared/time.js';
import { useBootstrap } from '../../app/AppShell';
import { ApiError, currentSubmissionKey, rotateSubmissionKey, startRun } from '../../app/api';
import { Button, ButtonLink } from '../../components/Button';
import { Skeleton } from '../../components/Skeleton';
import { StateView } from '../../components/StateView';
import shell from '../../styles/ui.module.css';
import { trackUsage } from '../../telemetry/usage';
import styles from './runs.module.css';

type Mode = 'current' | 'day' | 'odds-replay';

const MODE_OPTIONS: Array<{ value: Mode; title: string; hint: string }> = [
  { value: 'current', title: 'Current slate', hint: "Today's games, each sport's usual window." },
  {
    value: 'day',
    title: 'One Eastern day',
    hint: 'One calendar day in Eastern time, midnight to midnight — pick the day below.',
  },
  {
    value: 'odds-replay',
    title: 'Saved odds replay',
    hint: 'Reads saved prices; evidence is current — not a backtest.',
  },
];

function initialMode(value: string | null): Mode {
  if (value === 'day' || value === 'odds-replay') return value;
  return 'current';
}

function modeLabel(mode: Mode) {
  if (mode === 'day') return 'One Eastern day';
  if (mode === 'odds-replay') return 'Saved odds replay';
  return 'Current slate';
}

function leagueKey(sport: string, league: string) {
  return `${sport}/${league}`;
}

/**
 * Empty selection is the whole slate. A non-empty set posts the leagues in
 * capabilities order, so the same leftovers always serialize the same way.
 */
function leagueScope(selected: ReadonlySet<string>, sports: CapabilitiesDto['sports']): RunRequest['scope'] {
  if (selected.size === 0) return { type: 'all' };
  const leagues = sports.flatMap((sport) =>
    sport.leagues
      .filter((league) => selected.has(leagueKey(sport.label, league.label)))
      .map((league) => ({ sport: sport.label, league: league.label })),
  );
  return leagues.length ? { type: 'leagues', leagues } : { type: 'all' };
}

function visibleSources(caps: CapabilitiesDto, mode: Mode) {
  return caps.sources.filter((item) => item.live || mode === 'odds-replay');
}

function ScopePicker({
  sports,
  selected,
  onToggle,
}: {
  sports: CapabilitiesDto['sports'];
  selected: ReadonlySet<string>;
  onToggle: (key: string, checked: boolean) => void;
}) {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const groups = sports
    .map((sport) => ({
      sport,
      leagues: sport.leagues.filter(
        (league) =>
          !needle || sport.label.toLowerCase().includes(needle) || league.label.toLowerCase().includes(needle),
      ),
    }))
    .filter((group) => group.leagues.length > 0);

  const scopeText =
    selected.size === 0
      ? 'Scope: All sports'
      : `Scope: ${selected.size} ${selected.size === 1 ? 'league' : 'leagues'} picked`;
  return (
    <details className={`${shell.field} ${styles.span} ${styles.scopeDetails}`}>
      <summary>{scopeText}</summary>
      <input
        data-glass="sunken"
        type="search"
        aria-label="Search leagues"
        placeholder="Search leagues"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className={styles.scopeGroups}>
        {groups.map(({ sport, leagues }) => (
          <div key={sport.label}>
            <p className={styles.scopeSport}>{sport.label}</p>
            <div className={styles.scopeList}>
              {leagues.map((league) => {
                const key = leagueKey(sport.label, league.label);
                return (
                  <label key={key} className={`${shell.check} ${styles.scopeCheck}`}>
                    <input
                      className={styles.checkInput}
                      type="checkbox"
                      checked={selected.has(key)}
                      onChange={(event) => onToggle(key, event.target.checked)}
                    />
                    {league.label}
                  </label>
                );
              })}
            </div>
          </div>
        ))}
        {groups.length === 0 ? <p className={shell.help}>No leagues match that search.</p> : null}
      </div>
      <p className={shell.help}>
        {selected.size === 0 ? 'All sports' : `${selected.size} ${selected.size === 1 ? 'league' : 'leagues'} selected`}
      </p>
    </details>
  );
}

export function NewRunPage() {
  const boot = useBootstrap();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [mode, setMode] = useState<Mode>(initialMode(params.get('mode')));
  const [day, setDay] = useState(params.get('day') ?? '');
  const [oddsDay, setOddsDay] = useState(params.get('oddsDay') ?? '');
  // FLOW-02: non-risk fields restore from (and write back to) the URL so a
  // refresh/share keeps the form. Risk NEVER syncs: it starts at the server
  // default on every mount and ignores any ?risk= prefill.
  const initialModel = params.get('model');
  const [model, setModel] = useState<'jev' | 'tail-jev'>(initialModel === 'tail-jev' ? 'tail-jev' : 'jev');
  const [source, setSource] = useState(params.get('source') ?? 'books');
  const [includeProps, setIncludeProps] = useState(params.get('props') !== '0');
  const [fresh, setFresh] = useState(params.get('fresh') === '1');
  const [weather, setWeather] = useState(params.get('weather') === '1');
  const [propContext, setPropContext] = useState(params.get('propContext') === '1');
  const [scopeSet, setScopeSet] = useState<ReadonlySet<string>>(
    () => new Set((params.get('scope') ?? '').split(',').filter(Boolean)),
  );
  const riskErrorId = useId();
  const modelNoteId = useId();
  const caps = boot.data;
  const capsReady = caps != null;
  // The select and summary show the effective source; URL sync must write that
  // same value instead of a stale or unsupported ?source= param.
  const choices = caps ? visibleSources(caps, mode) : [];
  const sourceId = choices.some((item) => item.id === source) ? source : (choices[0]?.id ?? 'books');
  useEffect(() => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('risk');
        if (mode === 'current') next.delete('mode');
        else next.set('mode', mode);
        if (model === 'jev') next.delete('model');
        else next.set('model', model);
        if (capsReady) {
          if (sourceId === 'books') next.delete('source');
          else next.set('source', sourceId);
        }
        if (mode === 'day' && day) next.set('day', day);
        else next.delete('day');
        if (mode === 'odds-replay' && oddsDay) next.set('oddsDay', oddsDay);
        else if (mode !== 'odds-replay') next.delete('oddsDay');
        if (includeProps) next.delete('props');
        else next.set('props', '0');
        if (fresh) next.set('fresh', '1');
        else next.delete('fresh');
        if (weather) next.set('weather', '1');
        else next.delete('weather');
        if (propContext) next.set('propContext', '1');
        else next.delete('propContext');
        if (scopeSet.size) next.set('scope', [...scopeSet].join(','));
        else next.delete('scope');
        return next;
      },
      { replace: true },
    );
  }, [mode, model, capsReady, sourceId, day, oddsDay, includeProps, fresh, weather, propContext, scopeSet, setParams]);
  // Risk is the user's choice only: the form starts at the server default and ignores any ?risk= link prefill.
  const [risk, setRisk] = useState('');
  const riskTouched = useRef(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const urlDay = params.get('day');
  const urlOddsDay = params.get('oddsDay');

  // An empty day field defaults to today's Eastern day. A link that passed a day keeps its own value.
  useEffect(() => {
    if (mode === 'day' && day === '' && urlDay == null) setDay(easternDay());
    if (mode === 'odds-replay' && oddsDay === '' && urlOddsDay == null) setOddsDay(easternDay());
  }, [mode, day, oddsDay, urlDay, urlOddsDay]);

  useEffect(() => {
    // Only the initial empty field takes the server default. A user-cleared
    // blank field stays blank and reads as invalid instead of silently snapping.
    if (caps && risk === '' && !riskTouched.current) setRisk(String(caps.riskDefault));
  }, [caps, risk]);
  // FLOW-02: URL-restored scope keys the current catalog does not know drop out.
  useEffect(() => {
    if (!caps) return;
    const known = new Set(
      caps.sports.flatMap((sport) => sport.leagues.map((league) => leagueKey(sport.label, league.label))),
    );
    setScopeSet((current) => {
      const next = new Set([...current].filter((key) => known.has(key)));
      return next.size === current.size ? current : next;
    });
  }, [caps]);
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

  const riskNumber = Number(risk);
  const riskValid =
    caps != null && risk.trim() !== '' && Number.isInteger(riskNumber) && riskNumber >= 0 && riskNumber <= caps.riskMax;
  const body = useMemo<RunRequest | null>(() => {
    if (!caps) return null;
    const common = {
      model,
      source: sourceId as RunRequest['source'],
      scope: leagueScope(scopeSet, caps.sports),
      includeProps,
      risk: riskValid ? riskNumber : caps.riskDefault,
      ...(weather ? { weather: true as const } : {}),
      ...(propContext ? { propContext: true as const } : {}),
    };
    if (mode === 'day') return { mode, day, ...common, fresh };
    if (mode === 'odds-replay') return { mode, oddsDay, ...common };
    return { mode: 'current', ...common, fresh };
  }, [
    caps,
    mode,
    day,
    oddsDay,
    model,
    sourceId,
    includeProps,
    fresh,
    weather,
    propContext,
    scopeSet,
    riskValid,
    riskNumber,
  ]);

  if (boot.isPending || !caps || !body) {
    return (
      <section>
        <h1 className={shell.pageTitle}>New run</h1>
        <p className={shell.help}>
          Opening or editing this form does not spend a model call. Start analysis can use model tokens. The scope is
          shown before you submit.
        </p>
        {boot.isPending ? (
          <Skeleton label="Loading the run form." />
        ) : (
          <StateView
            kind="error"
            title="The API is disconnected."
            body="Start it with npm run dev:web or npm run web."
            action={
              <Button variant="ghost" onClick={() => void boot.refetch()}>
                Try again
              </Button>
            }
          />
        )}
      </section>
    );
  }

  const selectedModel = caps.models.find((item) => item.id === model);
  const modelUnconfigured = Boolean(selectedModel && !selectedModel.configured);
  const policy = riskValid ? resolveRiskPolicy(riskNumber) : null;
  const tierLabel = (n: number) => {
    const tier = riskTier(n);
    return tier === 'conservative'
      ? 'Conservative'
      : tier === 'balanced'
        ? 'Balanced'
        : tier === 'aggressive'
          ? 'Aggressive'
          : 'Unknown';
  };
  const presetLabel =
    riskValid && riskNumber === RISK_PRESETS.conservative
      ? 'Conservative'
      : riskValid && riskNumber === RISK_PRESETS.balanced
        ? 'Balanced'
        : riskValid && riskNumber === RISK_PRESETS.aggressive
          ? 'Aggressive'
          : null;
  const sourceLabel = caps.sources.find((item) => item.id === sourceId)?.label ?? sourceId;
  const scopeLabel =
    scopeSet.size === 0 ? 'All sports' : `${scopeSet.size} ${scopeSet.size === 1 ? 'league' : 'leagues'} selected`;
  const tokenLine = model === 'tail-jev' ? 'May use Tail-Jev tokens.' : 'May use Jev tokens.';
  const activeId = caps.activeRunId ?? busyId;

  const toggleLeague = (key: string, checked: boolean) => {
    setScopeSet((current) => {
      const next = new Set(current);
      if (checked) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  const summaryRows: Array<[string, string]> = [
    ['Mode', modeLabel(mode)],
    ['Model', selectedModel?.label ?? model],
    ['Source', sourceLabel],
    ['Scope', scopeLabel],
    ['Risk', riskValid ? (presetLabel ? `${riskNumber} · ${presetLabel}` : String(riskNumber)) : 'Invalid'],
    ['Props', includeProps ? 'On' : 'Off'],
    ['Weather', weather ? 'On' : 'Off'],
    ['Prop context', propContext ? 'On' : 'Off'],
  ];

  return (
    <section>
      <h1 className={shell.pageTitle}>New run</h1>
      <p className={shell.help}>
        Opening or editing this form does not spend a model call. Start analysis can use model tokens. The scope is
        shown before you submit.
      </p>
      {activeId ? (
        <p>
          <ButtonLink to={`/runs/${activeId}`} variant="ghost">
            Attach to the active run
          </ButtonLink>
        </p>
      ) : null}
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          if (mutation.isPending || caps.activeRunId) return;
          setError('');
          setBusyId(null);
          const sportCount =
            body.scope.type === 'all'
              ? caps.sports.length
              : new Set(body.scope.leagues.map((league) => league.sport)).size;
          trackUsage('run_started', {
            mode: body.mode,
            sport_count: Math.min(24, Math.max(0, sportCount)),
            weather: body.weather === true,
            prop_context: body.propContext === true,
            props: body.includeProps,
          });
          mutation.mutate(body);
        }}
      >
        <div className={styles.mainFields}>
          <div className={`${shell.field} ${styles.span}`}>
            <span>Mode</span>
            <div role="radiogroup" aria-label="Mode" className={styles.modeCards}>
              {MODE_OPTIONS.map((option) => (
                <label key={option.value} className={styles.modeCard}>
                  <input
                    type="radio"
                    name="mode"
                    value={option.value}
                    checked={mode === option.value}
                    onChange={() => setMode(option.value)}
                  />
                  <span className={styles.modeTitle}>{option.title}</span>
                  <span className={styles.modeHint}>{option.hint}</span>
                </label>
              ))}
            </div>
          </div>
          {mode === 'day' ? (
            <label className={shell.field}>
              Eastern day
              <input
                data-glass="sunken"
                required
                type="date"
                aria-label="Eastern day"
                value={day}
                onChange={(event) => setDay(event.target.value)}
              />
            </label>
          ) : null}
          {mode === 'odds-replay' ? (
            <label className={shell.field}>
              Odds save day
              <input
                data-glass="sunken"
                required
                type="date"
                aria-label="Odds save day"
                value={oddsDay}
                onChange={(event) => setOddsDay(event.target.value)}
              />
            </label>
          ) : null}
          <label className={shell.field}>
            Model
            <select
              data-glass="sunken"
              aria-label="Model"
              value={model}
              onChange={(event) => setModel(event.target.value as 'jev' | 'tail-jev')}
            >
              {caps.models.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                  {item.configured ? '' : ` (missing ${item.missing.join(', ')})`}
                </option>
              ))}
            </select>
          </label>
          <label className={shell.field}>
            Source
            <select
              data-glass="sunken"
              aria-label="Source"
              value={sourceId}
              onChange={(event) => setSource(event.target.value)}
            >
              {choices.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                  {item.live ? '' : ' (replay only)'}
                </option>
              ))}
            </select>
          </label>
          <ScopePicker sports={caps.sports} selected={scopeSet} onToggle={toggleLeague} />
          <label className={shell.field}>
            Risk
            <input
              data-glass="sunken"
              type="number"
              aria-label="Risk"
              min={0}
              max={caps.riskMax}
              step={1}
              value={risk}
              aria-invalid={!riskValid || undefined}
              aria-describedby={!riskValid ? riskErrorId : undefined}
              onChange={(event) => {
                riskTouched.current = true;
                setRisk(event.target.value);
              }}
            />
          </label>
          {policy ? (
            <p className={`${shell.help} ${styles.span}`}>
              Risk {policy.riskPct} ({tierLabel(policy.riskPct)}): stricter favorites, {policy.maxTickets} tickets of{' '}
              {policy.ticketSizes.length === 1
                ? `${policy.ticketSizes[0]} legs`
                : `${policy.ticketSizes[0]}–${policy.ticketSizes[policy.ticketSizes.length - 1]} legs`}
              . Risk 50 (Balanced) is the usual setting; changing it never carries over to your next run.
            </p>
          ) : null}
          <p className={`${shell.help} ${styles.span}`}>
            Risk starts at Balanced 50 by design — set it again to move the gates.
          </p>
          <div className={`${styles.presets} ${styles.span}`}>
            {(
              [
                ['conservative', RISK_PRESETS.conservative, 'Conservative'],
                ['balanced', RISK_PRESETS.balanced, 'Balanced'],
                ['aggressive', RISK_PRESETS.aggressive, 'Aggressive'],
              ] as const
            ).map(([, value, label]) => (
              <Button
                key={label}
                variant="ghost"
                className={riskValid && riskNumber === value ? styles.presetOn : undefined}
                aria-pressed={riskValid && riskNumber === value}
                disabled={value > caps.riskMax}
                onClick={() => {
                  riskTouched.current = true;
                  setRisk(String(value));
                }}
              >
                {label} {value}
              </Button>
            ))}
          </div>
          {!riskValid ? (
            <p id={riskErrorId} className={`${shell.error} ${styles.span}`} role="alert">
              Risk must be a whole number from 0 to {caps.riskMax}.
            </p>
          ) : null}
          <label className={shell.check}>
            <input
              className={styles.checkInput}
              type="checkbox"
              checked={includeProps}
              onChange={(event) => setIncludeProps(event.target.checked)}
            />
            Include props
          </label>
          <label className={shell.check}>
            <input
              className={styles.checkInput}
              type="checkbox"
              checked={weather}
              onChange={(event) => {
                setWeather(event.target.checked);
                trackUsage('weather_toggled', { on: event.target.checked });
              }}
            />
            Factor weather into decisions
          </label>
          <label className={shell.check}>
            <input
              className={styles.checkInput}
              type="checkbox"
              checked={propContext}
              onChange={(event) => {
                setPropContext(event.target.checked);
                trackUsage('prop_context_toggled', { on: event.target.checked });
              }}
            />
            Factor prop context into decisions
          </label>
          {mode === 'odds-replay' ? (
            <p className={`${shell.help} ${styles.span}`}>
              Prices are the saved odds. Evidence may be current. This is not a frozen backtest. Formula 1 still reads
              FanDuel.
            </p>
          ) : (
            <label className={shell.check}>
              <input
                className={styles.checkInput}
                type="checkbox"
                checked={fresh}
                onChange={(event) => setFresh(event.target.checked)}
              />
              Read books again
            </label>
          )}
        </div>
        <aside className={styles.summary} data-pane="" data-sticky="" aria-label="Run summary">
          <h2 className={styles.summaryHeading}>Summary</h2>
          <dl className={styles.summaryList}>
            {summaryRows.map(([term, value]) => (
              <div key={term} className={styles.summaryRow}>
                <dt>{term}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <p className={shell.help}>{tokenLine}</p>
          {selectedModel && !selectedModel.configured ? (
            <p id={modelNoteId} className={styles.summaryLine}>
              {selectedModel.label} isn&apos;t set up on this server yet (missing {selectedModel.missing.join(', ')}).
              Start is disabled until it is.
            </p>
          ) : null}
          <Button
            type="submit"
            disabled={mutation.isPending || Boolean(caps.activeRunId) || !riskValid || modelUnconfigured}
            aria-busy={mutation.isPending}
            aria-describedby={
              [modelUnconfigured ? modelNoteId : null, !riskValid ? riskErrorId : null].filter(Boolean).join(' ') ||
              undefined
            }
          >
            {mutation.isPending ? 'Starting analysis' : 'Start analysis'}
          </Button>
        </aside>
        {mutation.isPending ? (
          <p className={`${shell.help} ${styles.span}`} role="status">
            Starting the run.
          </p>
        ) : null}
        {error ? (
          <p className={`${shell.error} ${styles.span}`} role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </section>
  );
}
