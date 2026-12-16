import { lazy, Suspense } from 'react';
import { Outlet, Route, Routes } from 'react-router-dom';
import { ComparePage } from '../features/compare/CompareView';
import { ParlayIntelligencePage } from '../features/intelligence/ParlayIntelligenceView';
import { OddsPage } from '../features/odds/SavedOddsView';
import { NewRunPage } from '../features/runs/NewRunForm';
import { RunsPage } from '../features/runs/RunHistory';
import { SettingsPage } from '../features/settings/DisplaySettings';
import { NoSlate, SlateRoute } from '../features/slate/SlateRoute';
import { NotFoundPage } from './NotFoundPage';
import { AccountPage } from '../features/auth/AccountPage';
import { ConfirmEmailPage } from '../features/auth/ConfirmEmailPage';
import { ForgotPasswordPage } from '../features/auth/ForgotPasswordPage';
import { LoginPage } from '../features/auth/LoginPage';
import { RegisterPage } from '../features/auth/RegisterPage';
import { ResetPasswordPage } from '../features/auth/ResetPasswordPage';

const ReviewPage = lazy(() => import('../features/review/ReviewPage').then((mod) => ({ default: mod.ReviewPage })));
const RunReviewPage = lazy(() => import('../features/review/RunReviewPage').then((mod) => ({ default: mod.RunReviewPage })));
const AnalyticsPage = lazy(() => import('../features/analytics/AnalyticsPage').then((mod) => ({ default: mod.AnalyticsPage })));
const SportAnalyticsPage = lazy(() => import('../features/analytics/SportAnalyticsPage').then((mod) => ({ default: mod.SportAnalyticsPage })));
import { Skeleton } from '../components/Skeleton';
import { MotionProvider } from '../motion/preferences';
import { AppShell, useBootstrap } from './AppShell';
import { useParams } from 'react-router-dom';

function HomePage() {
  const boot = useBootstrap();
  if (boot.isPending) return <Skeleton variant="slate" label="Loading the saved slate." />;
  if (!boot.data) return <p>Waiting for the local API.</p>;
  if (!boot.data.latestRunId) return <NoSlate caps={boot.data} />;
  return <SlateRoute runId={boot.data.latestRunId} serverTime={boot.data.serverTime} />;
}

function ReviewRunRoute() {
  const { runId = '' } = useParams();
  return <RunReviewPage key={runId} />;
}

function RunPage() {
  const { runId = '' } = useParams();
  const boot = useBootstrap();
  if (boot.isPending) return <Skeleton variant="slate" label="Loading the saved slate." />;
  if (!boot.data) return <p>Waiting for the local API.</p>;
  return <SlateRoute runId={runId} serverTime={boot.data.serverTime} showAllRuns />;
}

function ShellLayout() {
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}

export function App() {
  return (
    <MotionProvider>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/confirm-email" element={<ConfirmEmailPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route element={<ShellLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/parlay-intelligence" element={<ParlayIntelligencePage />} />
          <Route path="/parlay-intelligence/:slipId" element={<ParlayIntelligencePage />} />
          <Route path="/runs" element={<RunsPage />} />
          <Route path="/runs/new" element={<NewRunPage />} />
          <Route path="/runs/:runId" element={<RunPage />} />
          <Route path="/compare" element={<ComparePage />} />
          <Route path="/saved-odds" element={<OddsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/account" element={<AccountPage />} />
          <Route path="/review" element={<Suspense fallback={<Skeleton variant="list" label="Loading review." />}><ReviewPage /></Suspense>} />
          <Route path="/review/runs/:runId" element={<Suspense fallback={<Skeleton variant="list" label="Loading the run review." />}><ReviewRunRoute /></Suspense>} />
          <Route path="/analytics" element={<Suspense fallback={<Skeleton variant="list" label="Loading analytics." />}><AnalyticsPage /></Suspense>} />
          <Route path="/analytics/:sportId" element={<Suspense fallback={<Skeleton variant="list" label="Loading sport analytics." />}><SportAnalyticsPage /></Suspense>} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </MotionProvider>
  );
}
