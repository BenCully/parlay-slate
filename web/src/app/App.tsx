import { Route, Routes } from 'react-router-dom';
import { ComparePage } from '../features/compare/CompareView';
import { ParlayIntelligencePage } from '../features/intelligence/ParlayIntelligenceView';
import { OddsPage } from '../features/odds/SavedOddsView';
import { NewRunPage } from '../features/runs/NewRunForm';
import { RunsPage } from '../features/runs/RunHistory';
import { SettingsPage } from '../features/settings/DisplaySettings';
import { NoSlate, SlateRoute } from '../features/slate/SlateRoute';
import { NotFoundPage } from './NotFoundPage';
import { Skeleton } from '../components/Skeleton';
import { ButtonLink } from '../components/Button';
import { MotionProvider } from '../motion/preferences';
import shell from '../styles/ui.module.css';
import { AppShell, useBootstrap } from './AppShell';
import { useParams } from 'react-router-dom';

function HomePage() {
  const boot = useBootstrap();
  if (boot.isPending) return <Skeleton variant="slate" label="Loading the saved slate." />;
  if (!boot.data) return <p>Waiting for the local API.</p>;
  if (!boot.data.latestRunId) return <NoSlate caps={boot.data} />;
  return <SlateRoute runId={boot.data.latestRunId} serverTime={boot.data.serverTime} />;
}

function RunPage() {
  const { runId = '' } = useParams();
  const boot = useBootstrap();
  if (boot.isPending) return <Skeleton variant="slate" label="Loading the saved slate." />;
  if (!boot.data) return <p>Waiting for the local API.</p>;
  return (
    <>
      <div className={shell.backRow}>
        <ButtonLink to="/runs" variant="ghost">All runs</ButtonLink>
      </div>
      <SlateRoute runId={runId} serverTime={boot.data.serverTime} />
    </>
  );
}

export function App() {
  return (
    <MotionProvider>
      <AppShell>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/parlay-intelligence" element={<ParlayIntelligencePage />} />
          <Route path="/parlay-intelligence/:slipId" element={<ParlayIntelligencePage />} />
          <Route path="/runs" element={<RunsPage />} />
          <Route path="/runs/new" element={<NewRunPage />} />
          <Route path="/runs/:runId" element={<RunPage />} />
          <Route path="/compare" element={<ComparePage />} />
          <Route path="/saved-odds" element={<OddsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </AppShell>
    </MotionProvider>
  );
}
