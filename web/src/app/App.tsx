import { lazy, Suspense } from 'react';
import { Outlet, Route, Routes } from 'react-router-dom';
import { AccountPage } from '../features/auth/AccountPage';
import { ConfirmEmailPage } from '../features/auth/ConfirmEmailPage';
import { ForgotPasswordPage } from '../features/auth/ForgotPasswordPage';
import { LoginPage } from '../features/auth/LoginPage';
import { RegisterPage } from '../features/auth/RegisterPage';
import { ResetPasswordPage } from '../features/auth/ResetPasswordPage';
import { OddsPage } from '../features/odds/SavedOddsView';
import { NewRunPage } from '../features/runs/NewRunForm';
import { RunsPage } from '../features/runs/RunHistory';
import { SettingsPage } from '../features/settings/DisplaySettings';
import { NoSlate, SlateRoute } from '../features/slate/SlateRoute';
import { NotFoundPage } from './NotFoundPage';

const loadIntelligence = () =>
  import('../features/intelligence/ParlayIntelligenceView').then((mod) => ({ default: mod.ParlayIntelligencePage }));
const loadCompare = () => import('../features/compare/ComparePage').then((mod) => ({ default: mod.ComparePage }));
const loadReview = () => import('../features/review/ReviewPage').then((mod) => ({ default: mod.ReviewPage }));
const loadRunReview = () => import('../features/review/RunReviewPage').then((mod) => ({ default: mod.RunReviewPage }));
const loadAnalytics = () =>
  import('../features/analytics/AnalyticsPage').then((mod) => ({ default: mod.AnalyticsPage }));
const loadUsage = () => import('../features/usage/UsagePage').then((mod) => ({ default: mod.UsagePage }));
const loadSportAnalytics = () =>
  import('../features/analytics/SportAnalyticsPage').then((mod) => ({ default: mod.SportAnalyticsPage }));

const ParlayIntelligencePage = lazy(loadIntelligence);
const ComparePage = lazy(loadCompare);
const ReviewPage = lazy(loadReview);
const RunReviewPage = lazy(loadRunReview);
const AnalyticsPage = lazy(loadAnalytics);
const UsagePage = lazy(loadUsage);
const SportAnalyticsPage = lazy(loadSportAnalytics);

import { useParams } from 'react-router-dom';
import { Button } from '../components/Button';
import { Skeleton } from '../components/Skeleton';
import { StateView } from '../components/StateView';
import { DisplayPrefsProvider } from '../features/settings/display-prefs';
import { MotionProvider } from '../motion/preferences';
import { AppShell, useBootstrap } from './AppShell';

function HomePage() {
  const boot = useBootstrap();
  if (boot.isPending) return <Skeleton variant="slate" label="Loading the saved slate." />;
  if (boot.isError || !boot.data)
    return (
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
    );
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
  if (boot.isError || !boot.data)
    return (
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
    );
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
      <DisplayPrefsProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/confirm-email" element={<ConfirmEmailPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route element={<ShellLayout />}>
            <Route path="/" element={<HomePage />} />
            <Route
              path="/parlay-intelligence"
              element={
                <Suspense fallback={<Skeleton variant="list" label="Loading parlay intelligence." />}>
                  <ParlayIntelligencePage />
                </Suspense>
              }
            />
            <Route
              path="/parlay-intelligence/:slipId"
              element={
                <Suspense fallback={<Skeleton variant="list" label="Loading parlay intelligence." />}>
                  <ParlayIntelligencePage />
                </Suspense>
              }
            />
            <Route path="/runs" element={<RunsPage />} />
            <Route path="/runs/new" element={<NewRunPage />} />
            <Route path="/runs/:runId" element={<RunPage />} />
            <Route
              path="/compare"
              element={
                <Suspense fallback={<Skeleton variant="compare" label="Loading compare." />}>
                  <ComparePage />
                </Suspense>
              }
            />
            <Route path="/saved-odds" element={<OddsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/account" element={<AccountPage />} />
            <Route
              path="/review"
              element={
                <Suspense fallback={<Skeleton variant="list" label="Loading review." />}>
                  <ReviewPage />
                </Suspense>
              }
            />
            <Route
              path="/review/runs/:runId"
              element={
                <Suspense fallback={<Skeleton variant="list" label="Loading the run review." />}>
                  <ReviewRunRoute />
                </Suspense>
              }
            />
            <Route
              path="/analytics"
              element={
                <Suspense fallback={<Skeleton variant="list" label="Loading analytics." />}>
                  <AnalyticsPage />
                </Suspense>
              }
            />
            <Route
              path="/user-analytics"
              element={
                <Suspense fallback={<Skeleton variant="list" label="Loading user analytics." />}>
                  <UsagePage />
                </Suspense>
              }
            />
            <Route
              path="/analytics/:sportId"
              element={
                <Suspense fallback={<Skeleton variant="list" label="Loading sport analytics." />}>
                  <SportAnalyticsPage />
                </Suspense>
              }
            />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </DisplayPrefsProvider>
    </MotionProvider>
  );
}
