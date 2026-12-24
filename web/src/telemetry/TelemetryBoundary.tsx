import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '../components/Button';
import { StateView } from '../components/StateView';
import { reportBoundaryError } from './errors';

type Props = { children: ReactNode };
type State = { failed: boolean };

/**
 * Renders children with no element of its own. Mount this only when the
 * telemetry meta tag is present, so a crash while telemetry is off still
 * follows React's own path.
 */
export class TelemetryBoundary extends Component<Props, State> {
  override state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    reportBoundaryError(error, info);
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <StateView
        kind="error"
        title="Something went wrong."
        action={<Button onClick={() => window.location.reload()}>Reload</Button>}
      />
    );
  }
}
