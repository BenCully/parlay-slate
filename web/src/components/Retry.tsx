import { Button } from './Button';
import styles from './retry.module.css';

export function Retry({ label, onRetry }: { label: string; onRetry: () => void }) {
  return (
    <div className={styles.box} data-pane="" role="alert">
      <p>{label}</p>
      <Button variant="ghost" onClick={onRetry}>Try again</Button>
    </div>
  );
}
