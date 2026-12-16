import { Button } from './Button';
import { StateView } from './StateView';

export function Retry({ label, onRetry }: { label: string; onRetry: () => void }) {
  return (
    <StateView
      kind="error"
      heading="p"
      title={label}
      action={
        <Button variant="ghost" onClick={onRetry}>
          Try again
        </Button>
      }
    />
  );
}
