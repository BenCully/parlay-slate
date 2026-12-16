import { useEffect, useId, useRef, useState } from 'react';
import { DetailDialog } from '../../components/DetailDialog';
import { Button } from '../../components/Button';
import styles from './review.module.css';

const CHOICES = [
  { value: 'win', label: 'Win' },
  { value: 'loss', label: 'Loss' },
  { value: 'push', label: 'Push' },
  { value: 'void', label: 'Void' },
] as const;

export function OutcomeDialog({
  open,
  team,
  autoResult,
  onClose,
  onSave,
  onReset,
  returnFocus,
}: {
  open: boolean;
  team: string;
  autoResult: string | null;
  onClose: () => void;
  onSave: (result: string, note: string) => void;
  onReset?: () => void;
  returnFocus?: HTMLElement | null;
}) {
  const titleId = useId();
  const errorId = useId();
  const graded = CHOICES.find((choice) => choice.value === autoResult);
  const initial = graded?.value ?? 'loss';
  const [result, setResult] = useState(initial);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const groupRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open && returnFocus) returnFocus.focus();
  }, [open, returnFocus]);

  function move(next: number) {
    const choice = CHOICES[(next + CHOICES.length) % CHOICES.length];
    if (!choice) return;
    setResult(choice.value);
    groupRef.current?.querySelector<HTMLInputElement>(`input[value="${choice.value}"]`)?.focus();
  }

  function onKey(event: React.KeyboardEvent) {
    const index = CHOICES.findIndex((choice) => choice.value === result);
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      move(index + 1);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      move(index - 1);
    }
  }

  return (
    <DetailDialog open={open} titleId={titleId} title={<h2 id={titleId}>Set result for {team}</h2>} onClose={onClose}>
      <div ref={groupRef} role="radiogroup" aria-label="Result" onKeyDown={onKey}>
        {CHOICES.map((choice) => (
          <label key={choice.value} className={styles.field}>
            <input
              type="radio"
              name="result"
              value={choice.value}
              checked={result === choice.value}
              onChange={() => setResult(choice.value)}
            />
            {choice.label}
          </label>
        ))}
      </div>
      {autoResult ? <p>Automatic result: {autoResult}</p> : null}
      <label className={styles.field}>
        Note, required
        <textarea
          className={styles.note}
          value={note}
          maxLength={400}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => setNote(event.target.value)}
        />
        <span>{note.length}/400</span>
      </label>
      {error ? (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      ) : null}
      <div className={styles.row}>
        <Button
          onClick={() => {
            if (note.trim().length < 1) {
              setError('A note is required.');
              return;
            }
            setError('');
            onSave(result, note.trim());
          }}
        >
          Save result
        </Button>
        {onReset ? (
          <Button variant="ghost" onClick={onReset}>
            Reset to automatic
          </Button>
        ) : null}
      </div>
    </DetailDialog>
  );
}
