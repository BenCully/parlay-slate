import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './app/App';
import { startTelemetry, telemetryMetaOn } from './telemetry';
import { TelemetryBoundary } from './telemetry/TelemetryBoundary';
import './styles/tokens.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: true, staleTime: 5_000 },
    mutations: { retry: false },
  },
});

const root = document.getElementById('root');
if (!root) throw new Error('Missing root');
const app = telemetryMetaOn() ? (
  <TelemetryBoundary>
    <App />
  </TelemetryBoundary>
) : (
  <App />
);
createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>{app}</BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
startTelemetry();
