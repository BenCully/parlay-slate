import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { NavLink, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { CapabilitiesDto, RunRequest } from '../../../shared/contracts.js';
import { SlateView } from '../features/SlateView';
import styles from '../styles/ui.module.css';
import { ApiError, bootstrap, cancelRun, compare, currentSubmissionKey, rememberSession, rotateSubmissionKey, runs, savedOdds, slate, startRun } from './api';
import { Stage } from './Stage';

function useBootstrap() {
  return useQuery({
    queryKey: ['bootstrap'],
    queryFn: async () => {
      const body = await bootstrap();
      rememberSession(body.csrfToken);
      return body;
    },
  });
}

function Mark() {
  return (
    <svg className={styles.mark} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff6df" />
          <stop offset="0.5" stopColor="#e7b85a" />
          <stop offset="1" stopColor="#8d6420" />
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="28" fill="none" stroke="url(#gold)" strokeWidth="2" />
      <path d="M14 40c8-16 12-16 18-4 6-12 10-12 18 4" fill="none" stroke="url(#gold)" strokeWidth="2.4" />
      <circle cx="32" cy="24" r="3" fill="#f3dd9a" />
    </svg>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const boot = useBootstrap();
  const location = useLocation();
  return (
    <>
      <Stage />
      <div className={styles.shell}>
      <nav className={styles.rail} aria-label="Primary">
        <Mark />
        <p className={styles.brand}>Parlay Slate</p>
        <NavLink className={({ isActive }) => `${styles.navLink} ${isActive ? styles.active : ''}`} to="/">Slate</NavLink>
        <NavLink className={({ isActive }) => `${styles.navLink} ${isActive ? styles.active : ''}`} to="/runs">Runs</NavLink>
        <NavLink className={({ isActive }) => `${styles.navLink} ${isActive ? styles.active : ''}`} to="/compare">Compare</NavLink>
        <NavLink className={({ isActive }) => `${styles.navLink} ${isActive ? styles.active : ''}`} to="/saved-odds">Saved odds</NavLink>
        <NavLink className={({ isActive }) => `${styles.navLink} ${isActive ? styles.active : ''}`} to="/settings">Settings</NavLink>
      </nav>
      <main className={styles.main}>
        {boot.data?.activeRunId ? (
          <div className={styles.banner} role="status">
            <span>A run is in progress. Opening this page did not start it.</span>
            <NavLink className={styles.button} to={`/runs/${boot.data.activeRunId}`}>Attach to run</NavLink>
          </div>
        ) : null}
        {boot.isError ? <p className={styles.error} role="alert">The API is disconnected. Start it with npm run dev:web or npm run web.</p> : null}
        <div key={location.pathname} className={styles.page}>{children}</div>
      </main>
    </div>
    </>
  );
}

function HomePage() {
  const boot = useBootstrap();
  if (boot.isLoading) return <p className={styles.pulse}>Loading the saved slate.</p>;
  if (!boot.data) return <p>Waiting for the local API.</p>;
  if (!boot.data.latestRunId) return <EmptyState caps={boot.data} />;
  return <RunSlate runId={boot.data.latestRunId} caps={boot.data} />;
}

function EmptyState({ caps }: { caps: CapabilitiesDto }) {
  const missing = caps.models.flatMap((model) => model.missing.map((name) => `${model.label}: ${name}`));
  return (
    <section className={styles.panel}>
      <h1>No slate saved yet</h1>
      <p>Reading this page does not call a book or a model. Start an analysis when you want a new slate.</p>
      {missing.length ? <p>Missing server configuration: {missing.join(', ')}. Values stay in .env.</p> : <p>Jev is configured on the server.</p>}
      <NavLink className={styles.button} to="/runs/new">New run</NavLink>
    </section>
  );
}

function RunSlate({ runId, caps }: { runId: string; caps: CapabilitiesDto }) {
  const [params, setParams] = useSearchParams();
  const zone = localStorage.getItem('parlay-time') === 'local' ? 'local' : 'et';
  const query = useQuery({ queryKey: ['slate', runId, zone], queryFn: () => slate(runId, zone) });
  if (query.isLoading) return <p>Loading the saved slate.</p>;
  if (query.error instanceof ApiError && query.error.code === 'SAVED_DATA_INVALID') {
    return <p className={styles.error} role="alert">This saved file is corrupt and was not shown as a slate.</p>;
  }
  if (!query.data) return <p className={styles.error}>The slate could not be read.</p>;
  const data = query.data;
  const sport = params.get('sport') || data.sports[0]?.label || '';
  const leagueNames = data.sports.find((item) => item.label === sport)?.leagues.map((item) => item.label) ?? [];
  const league = params.get('league') || leagueNames[0] || '';
  const view = params.get('view') || 'games';
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next);
  };
  return (
    <section>
      <header className={styles.header}>
        <div>
          <p className={styles.kicker}>{data.status}</p>
          <h1>{data.modelLabel ?? 'Saved slate'}</h1>
          <p className={styles.meta}>
            {data.oddsSourceLabel ? `Odds source: ${data.oddsSourceLabel}` : 'Odds source not recorded'}
            {data.oddsDay ? ` · Odds day ${data.oddsDay} Eastern` : ''}
            {zone === 'local' ? ' · times shown in local time' : ' · times shown in Eastern time'}
          </p>
        </div>
        <NavLink className={styles.button} to="/runs/new">New run</NavLink>
      </header>
      {data.status === 'partial' || data.status === 'cancelled' || data.status === 'interrupted' || data.status === 'failed' ? (
        <p className={styles.help}>This run is {data.status}. Completed boards stay visible. It was not marked complete.</p>
      ) : null}
      {!data.sports.some((sportItem) => sportItem.leagues.some((leagueItem) => leagueItem.games.rows.length || leagueItem.games.tickets.length)) ? (
        <p>No qualifying favorite produced a ticket. The 0.60 price gate and the 0.80 support gate both still apply.</p>
      ) : null}
      <SlateView
        slate={data}
        sport={sport}
        league={league}
        view={view}
        query={params.get('q') ?? ''}
        action={params.get('action') ?? ''}
        onSport={(value) => set('sport', value)}
        onLeague={(value) => set('league', value)}
        onView={(value) => set('view', value)}
        onQuery={(value) => set('q', value)}
        onAction={(value) => set('action', value)}
      />
      <p className={styles.help}>Server time at load: {caps.serverTime}</p>
    </section>
  );
}

function RunPage() {
  const { runId = '' } = useParams();
  const boot = useBootstrap();
  const queryClient = useQueryClient();
  const [progress, setProgress] = useState('Waiting for progress.');
  const [disconnected, setDisconnected] = useState(false);
  useEffect(() => {
    if (!/^run_/.test(runId)) return;
    const source = new EventSource(`/api/v1/runs/${runId}/events`);
    source.addEventListener('progress', (event) => {
      setDisconnected(false);
      const body = JSON.parse((event as MessageEvent).data) as { message?: string; stage?: string; terminal?: boolean };
      setProgress(body.message || body.stage || 'Working');
      if (body.terminal) {
        void queryClient.invalidateQueries({ queryKey: ['slate', runId] });
        void queryClient.invalidateQueries({ queryKey: ['bootstrap'] });
        source.close();
      }
    });
    source.addEventListener('reset', () => {
      void queryClient.invalidateQueries({ queryKey: ['slate', runId] });
    });
    source.onerror = () => setDisconnected(true);
    return () => source.close();
  }, [runId, queryClient]);
  const cancel = useMutation({
    mutationFn: () => cancelRun(runId),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['bootstrap'] }),
  });
  if (!boot.data) return <p>Loading.</p>;
  return (
    <section>
      <div className={styles.banner}>
        <div>
          <strong>Run progress</strong>
          <p className={styles.help}>{progress}</p>
          {disconnected ? <p className={styles.error}>Progress connection lost. The worker is not marked stopped because the browser disconnected.</p> : null}
        </div>
        <button type="button" className={styles.ghost} onClick={() => cancel.mutate()} disabled={cancel.isPending}>Cancel run</button>
      </div>
      <RunSlate runId={runId} caps={boot.data} />
    </section>
  );
}

function NewRunPage() {
  const boot = useBootstrap();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [mode, setMode] = useState(params.get('mode') === 'odds-replay' ? 'odds-replay' : params.get('mode') === 'day' ? 'day' : 'current');
  const [day, setDay] = useState(params.get('day') ?? '');
  const [oddsDay, setOddsDay] = useState(params.get('oddsDay') ?? '');
  const [model, setModel] = useState<'jev' | 'tail-jev'>('jev');
  const [source, setSource] = useState(params.get('source') ?? 'books');
  const [includeProps, setIncludeProps] = useState(true);
  const [fresh, setFresh] = useState(false);
  const [scope, setScope] = useState('all');
  const [error, setError] = useState('');
  const mutation = useMutation({
    mutationFn: async (body: RunRequest) => {
      const serialized = JSON.stringify(body);
      const key = currentSubmissionKey(serialized);
      return startRun(body, key);
    },
    onSuccess: (result) => {
      rotateSubmissionKey();
      navigate(`/runs/${result.runId}`);
    },
    onError: (reason) => {
      if (reason instanceof ApiError && reason.code === 'RUN_BUSY' && reason.runId) {
        setError('A run is already active.');
        return;
      }
      if (reason instanceof ApiError && reason.status !== 0) rotateSubmissionKey();
      setError(reason instanceof Error ? reason.message : 'The run was not started.');
    },
  });
  const caps = boot.data;
  const body = useMemo<RunRequest | null>(() => {
    if (!caps) return null;
    const common = {
      model,
      source: source as RunRequest['source'],
      scope: scope === 'all' ? { type: 'all' as const } : {
        type: 'leagues' as const,
        leagues: scope.split(',').filter(Boolean).map((pair) => {
          const [sport, league] = pair.split('/');
          return { sport: sport ?? '', league: league ?? '' };
        }),
      },
      includeProps,
    };
    if (mode === 'day') return { mode, day, ...common, fresh };
    if (mode === 'odds-replay') return { mode, oddsDay, ...common };
    return { mode: 'current', ...common, fresh };
  }, [caps, mode, day, oddsDay, model, source, includeProps, fresh, scope]);
  if (!caps) return <p>Loading the run form.</p>;
  return (
    <section>
      <h1>New run</h1>
      <p className={styles.help}>Opening or editing this form does not spend a model call. Start analysis can use Jev tokens. The scope is shown before you submit.</p>
      {caps.activeRunId ? <p><NavLink to={`/runs/${caps.activeRunId}`}>Attach to the active run</NavLink> instead of starting another.</p> : null}
      <form className={styles.grid2} onSubmit={(event) => {
        event.preventDefault();
        if (!body || mutation.isPending || caps.activeRunId) return;
        setError('');
        mutation.mutate(body);
      }}>
        <label className={styles.field}>Mode
          <select value={mode} onChange={(event) => setMode(event.target.value)}>
            <option value="current">Current slate</option>
            <option value="day">One Eastern day</option>
            <option value="odds-replay">Saved odds replay</option>
          </select>
        </label>
        {mode === 'day' ? <label className={styles.field}>Eastern day<input required type="date" value={day} onChange={(event) => setDay(event.target.value)} /></label> : null}
        {mode === 'odds-replay' ? <label className={styles.field}>Odds save day<input required type="date" value={oddsDay} onChange={(event) => setOddsDay(event.target.value)} /></label> : null}
        <label className={styles.field}>Model
          <select value={model} onChange={(event) => setModel(event.target.value as 'jev' | 'tail-jev')}>
            {caps.models.map((item) => <option key={item.id} value={item.id}>{item.label}{item.configured ? '' : ` (missing ${item.missing.join(', ')})`}</option>)}
          </select>
        </label>
        <label className={styles.field}>Source
          <select value={source} onChange={(event) => setSource(event.target.value)}>
            {caps.sources.filter((item) => item.live || mode === 'odds-replay').map((item) => <option key={item.id} value={item.id}>{item.label}{item.live ? '' : ' (replay only)'}</option>)}
          </select>
        </label>
        <label className={styles.field}>Scope
          <select value={scope} onChange={(event) => setScope(event.target.value)}>
            <option value="all">All sports</option>
            {caps.sports.flatMap((sport) => sport.leagues.map((league) => <option key={`${sport.label}/${league.label}`} value={`${sport.label}/${league.label}`}>{sport.label} · {league.label}</option>))}
          </select>
        </label>
        <label className={styles.field}><input type="checkbox" checked={includeProps} onChange={(event) => setIncludeProps(event.target.checked)} /> Include props</label>
        {mode === 'odds-replay' ? <p className={styles.help}>Prices are the saved odds. Evidence may be current. This is not a frozen backtest. Formula 1 still reads FanDuel.</p> : (
          <label className={styles.field}><input type="checkbox" checked={fresh} onChange={(event) => setFresh(event.target.checked)} /> Read books again</label>
        )}
        {error ? <p className={styles.error} role="alert">{error}</p> : null}
        <div className={styles.actions}>
          <button className={styles.button} type="submit" disabled={mutation.isPending || Boolean(caps.activeRunId)}>Start analysis</button>
        </div>
      </form>
    </section>
  );
}

function RunsPage() {
  const query = useQuery({ queryKey: ['runs'], queryFn: runs });
  if (!query.data) return <p>Loading history.</p>;
  return (
    <section>
      <h1>Runs</h1>
      <p className={styles.help}>Immutable run ids stay after a same-day snapshot is replaced. Archived files stay in this list.</p>
      <div className={styles.list}>
        {query.data.runs.map((run) => (
          <article key={run.id} className={styles.card}>
            <h2>{run.modelLabel ?? 'Saved'} · {run.status}</h2>
            <p className={styles.sub}>{run.scopeLabel} · {run.sourceLabel ?? 'Source not recorded'} · {run.oddsDay ?? run.savedAt ?? 'time not recorded'}</p>
            <p className={styles.help}>{run.alias ? `Alias ${run.alias}` : 'Immutable id'} · {run.immutable ? 'kept' : 'current alias'} · Usage {run.usageKnown ? 'recorded' : 'not recorded'}</p>
            {run.invalid ? <p className={styles.error}>This file is corrupt.</p> : <NavLink to={`/runs/${run.id}`}>Open</NavLink>}
          </article>
        ))}
        {!query.data.runs.length ? <p>No saved runs yet.</p> : null}
      </div>
    </section>
  );
}

function ComparePage() {
  const list = useQuery({ queryKey: ['runs'], queryFn: runs });
  const [left, setLeft] = useState('');
  const [right, setRight] = useState('');
  const query = useQuery({
    queryKey: ['compare', left, right],
    queryFn: () => compare(left, right),
    enabled: Boolean(left && right),
  });
  return (
    <section>
      <h1>Compare</h1>
      <p className={styles.help}>Comparing saved runs is free. Agreement is shown only when the selection, line, and stored evidence identity match.</p>
      <form className={styles.filters}>
        <label>Left
          <select value={left} onChange={(event) => setLeft(event.target.value)} aria-label="Left run">
            <option value="">Choose</option>
            {list.data?.runs.filter((run) => !run.invalid).map((run) => <option key={run.id} value={run.id}>{run.modelLabel} {run.savedAt}</option>)}
          </select>
        </label>
        <label>Right
          <select value={right} onChange={(event) => setRight(event.target.value)} aria-label="Right run">
            <option value="">Choose</option>
            {list.data?.runs.filter((run) => !run.invalid).map((run) => <option key={run.id} value={run.id}>{run.modelLabel} {run.savedAt}</option>)}
          </select>
        </label>
      </form>
      {query.data ? (
        <div>
          {query.data.inputMismatch.map((line) => <p key={line}>{line}</p>)}
          <p>{query.data.agreement.reason ?? `Agreement ${(query.data.agreement.rate ?? 0) * 100}% of ${query.data.agreement.comparable} comparable rows.`}</p>
          <div className={styles.list}>
            {query.data.rows.slice(0, 80).map((row) => (
              <article key={row.key} className={styles.card}>
                <strong>{row.state}</strong>
                <p>{row.note}</p>
                <p>{row.left?.label ?? 'Missing'} {row.left?.action ?? ''} {row.left?.priceText ?? ''}</p>
                <p>{row.right?.label ?? 'Missing'} {row.right?.action ?? ''} {row.right?.priceText ?? ''}</p>
              </article>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function OddsPage() {
  const query = useQuery({ queryKey: ['odds'], queryFn: savedOdds });
  if (!query.data) return <p>Loading saved odds. This does not call a book.</p>;
  return (
    <section>
      <h1>Saved odds</h1>
      <div className={styles.list}>
        {query.data.days.map((day) => (
          <article key={`${day.day}-${day.source}`} className={styles.card}>
            <h2>{day.day} · {day.sourceLabel}</h2>
            <p>{day.slates.map((slate) => `${slate.sport} ${slate.games}`).join(', ') || 'No slate files'} · {day.props} prop files</p>
            <p className={styles.help}>{day.f1Note}</p>
            <NavLink to={`/runs/new?mode=odds-replay&oddsDay=${day.day}&source=${day.source}`}>Open replay form</NavLink>
          </article>
        ))}
        {!query.data.days.length ? <p>No saved odds yet. A slate run stores prices in the local cache.</p> : null}
      </div>
    </section>
  );
}

function SettingsPage() {
  const boot = useBootstrap();
  const [zone, setZone] = useState(localStorage.getItem('parlay-time') === 'local' ? 'local' : 'et');
  if (!boot.data) return <p>Loading status.</p>;
  return (
    <section>
      <h1>Settings</h1>
      <p className={styles.help}>This page does not call a book or a model, and it does not edit server credentials or the terminal settings file.</p>
      <div className={styles.panel}>
        <p>Storage: {boot.data.storage}. Curl for BetMGM: {boot.data.curl}.</p>
        <p>Active run: {boot.data.activeRunId ?? 'none'}.</p>
        <ul>
          {boot.data.models.map((model) => <li key={model.id}>{model.label}: {model.configured ? 'configured' : `missing ${model.missing.join(', ')}`}</li>)}
        </ul>
        <label className={styles.field}>Display times
          <select value={zone} aria-label="Display times" onChange={(event) => {
            const value = event.target.value;
            setZone(value);
            localStorage.setItem('parlay-time', value);
          }}>
            <option value="et">Eastern time, the slate day</option>
            <option value="local">Local time, display only</option>
          </select>
        </label>
      </div>
    </section>
  );
}

export function App() {
  return (
    <Shell>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/runs" element={<RunsPage />} />
        <Route path="/runs/new" element={<NewRunPage />} />
        <Route path="/runs/:runId" element={<RunPage />} />
        <Route path="/compare" element={<ComparePage />} />
        <Route path="/saved-odds" element={<OddsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Routes>
    </Shell>
  );
}
