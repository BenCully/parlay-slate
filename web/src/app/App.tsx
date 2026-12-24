import { lazy, Suspense, useEffect, ViewTransition } from 'react';
import { Outlet, Route, Routes, useParams } from 'react-router-dom';
import { AccountPage } from '../features/auth/AccountPage';
import { ConfirmEmailPage } from '../features/auth/ConfirmEmailPage';
import { ForgotPasswordPage } from '../features/auth/ForgotPasswordPage';
import { LoginPage } from '../features/auth/LoginPage';
import { RegisterPage } from '../features/auth/RegisterPage';
import { ResetPasswordPage } from '../features/auth/ResetPasswordPage';
import { OddsPage } from '../features/odds/SavedOddsView';
import { ResultsSwitch } from '../features/results/ResultsSwitch';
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
const UiLabPage = import.meta.env.DEV
  ? lazy(() => import('../features/settings/UiLabPage').then((mod) => ({ default: mod.UiLabPage })))
  : null;

import { Button } from '../components/Button';
import { Skeleton } from '../components/Skeleton';
import { StateView } from '../components/StateView';
import { DisplayPrefsProvider } from '../features/settings/display-prefs';
import { MotionProvider } from '../motion/preferences';
import shell from '../styles/ui.module.css';
import { trackUsage } from '../telemetry/usage';
import { AppShell, SPORT_TITLE, useBootstrap } from './AppShell';

function RouteWait({ title, label, resultsSwitch = false }: { title: string; label: string; resultsSwitch?: boolean }) {
  return (
    <section className={shell.scrollPage}>
      {resultsSwitch ? <ResultsSwitch /> : null}
      <h1 className={shell.pageTitle}>{title}</h1>
      <Skeleton label={label} />
    </section>
  );
}

function SportAnalyticsWait() {
  const { sportId = '' } = useParams();
  const title = SPORT_TITLE[sportId] ?? 'Analytics';
  return <RouteWait title={title} label="Loading sport analytics." resultsSwitch />;
}

function HomePage() {
  const boot = useBootstrap();
  useEffect(() => {
    if (boot.data?.latestRunId) trackUsage('saved_run_opened', { source: 'home' });
  }, [boot.data?.latestRunId]);
  if (boot.isPending) {
    return (
      <section>
        <h1 className={shell.pageTitle}>Slate</h1>
        <Skeleton label="Loading the saved slate." />
      </section>
    );
  }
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
  if (boot.isPending) {
    return (
      <section>
        <h1 className={shell.pageTitle}>Slate</h1>
        <Skeleton label="Loading the saved slate." />
      </section>
    );
  }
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
                <ViewTransition default="field-fade">
                  <Suspense fallback={<RouteWait title="Parlay intelligence" label="Loading parlay intelligence." />}>
                    <ParlayIntelligencePage />
                  </Suspense>
                </ViewTransition>
              }
            />
            <Route
              path="/parlay-intelligence/:slipId"
              element={
                <ViewTransition default="field-fade">
                  <Suspense fallback={<RouteWait title="Parlay intelligence" label="Loading parlay intelligence." />}>
                    <ParlayIntelligencePage />
                  </Suspense>
                </ViewTransition>
              }
            />
            <Route path="/runs" element={<RunsPage />} />
            <Route path="/runs/new" element={<NewRunPage />} />
            <Route path="/runs/:runId" element={<RunPage />} />
            <Route
              path="/compare"
              element={
                <ViewTransition default="field-fade">
                  <Suspense fallback={<RouteWait title="Compare" label="Loading compare." />}>
                    <ComparePage />
                  </Suspense>
                </ViewTransition>
              }
            />
            <Route path="/saved-odds" element={<OddsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            {UiLabPage ? (
              <Route
                path="/settings/ui-lab"
                element={
                  <Suspense fallback={null}>
                    <UiLabPage />
                  </Suspense>
                }
              />
            ) : null}
            <Route path="/account" element={<AccountPage />} />
            <Route
              path="/review"
              element={
                <ViewTransition default="field-fade">
                  <Suspense fallback={<RouteWait title="Review" label="Loading review." resultsSwitch />}>
                    <ReviewPage />
                  </Suspense>
                </ViewTransition>
              }
            />
            <Route
              path="/review/runs/:runId"
              element={
                <ViewTransition default="field-fade">
                  <Suspense fallback={<RouteWait title="Review" label="Loading the run review." resultsSwitch />}>
                    <ReviewRunRoute />
                  </Suspense>
                </ViewTransition>
              }
            />
            <Route
              path="/analytics"
              element={
                <ViewTransition default="field-fade">
                  <Suspense fallback={<RouteWait title="Analytics" label="Loading analytics." resultsSwitch />}>
                    <AnalyticsPage />
                  </Suspense>
                </ViewTransition>
              }
            />
            <Route
              path="/user-analytics"
              element={
                <ViewTransition default="field-fade">
                  <Suspense fallback={<RouteWait title="User analytics" label="Loading user analytics." />}>
                    <UsagePage />
                  </Suspense>
                </ViewTransition>
              }
            />
            <Route
              path="/analytics/:sportId"
              element={
                <ViewTransition default="field-fade">
                  <Suspense fallback={<SportAnalyticsWait />}>
                    <SportAnalyticsPage />
                  </Suspense>
                </ViewTransition>
              }
            />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </DisplayPrefsProvider>
    </MotionProvider>
  );
}
