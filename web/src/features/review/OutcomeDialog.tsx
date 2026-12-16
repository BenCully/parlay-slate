import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../../components/Button';
import { DetailDialog } from '../../components/DetailDialog';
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
  summary,
  autoResult,
  error,
  busy,
  onClose,
  onSave,
  onReset,
  returnFocus,
}: {
  open: boolean;
  team: string;
  summary?: string;
  autoResult: string | null;
  error?: string | null;
  busy?: boolean;
  onClose: () => void;
  onSave: (result: string, note: string) => void;
  onReset?: () => void;
  returnFocus?: HTMLElement | null;
}) {
  const titleId = useId();
  const errorId = useId();
  const saveHintId = useId();
  const graded = CHOICES.find((choice) => choice.value === autoResult);
  const initial = graded?.value ?? '';
  const [result, setResult] = useState<string>(initial);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState('');
  const groupRef = useRef<HTMLDivElement>(null);
  const saveError = error
    ? error.startsWith('Result not saved') || error.startsWith('Automatic result not restored')
      ? error
      : `Result not saved — ${error.replace(/\.$/, '')}. Try again.`
    : null;

  useEffect(() => {
    if (!open && returnFocus) returnFocus.focus();
  }, [open, returnFocus]);

  function move(next: number) {
    const choice = CHOICES[((next % CHOICES.length) + CHOICES.length) % CHOICES.length];
    if (!choice) return;
    setResult(choice.value);
    groupRef.current?.querySelector<HTMLInputElement>(`input[value="${choice.value}"]`)?.focus();
  }

  function onKey(event: React.KeyboardEvent) {
    // Move from the focused radio, not the checked state: with nothing
    // preselected, focus can sit on an unchecked radio whose neighbours
    // are the arrow-key targets.
    const focused = (event.target as HTMLElement).closest('input')?.getAttribute('value');
    const focusedIndex = CHOICES.findIndex((choice) => choice.value === focused);
    const index = focusedIndex >= 0 ? focusedIndex : CHOICES.findIndex((choice) => choice.value === result);
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      move(index < 0 ? 0 : index + 1);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      move(index < 0 ? CHOICES.length - 1 : index - 1);
    }
  }

  return (
    <DetailDialog
      open={open}
      titleId={titleId}
      title={<h2 id={titleId}>Set result for {team}</h2>}
      meta={summary ? <p className={styles.help}>{summary}</p> : undefined}
      onClose={onClose}
      initialFocusSelector='input[name="result"]'
    >
      <div ref={groupRef} role="radiogroup" aria-label="Result" onKeyDown={onKey}>
        {CHOICES.map((choice) => (
          <label key={choice.value} className={styles.radioRow}>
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
          aria-invalid={noteError ? true : undefined}
          aria-describedby={noteError ? errorId : undefined}
          onChange={(event) => {
            setNote(event.target.value);
            if (noteError) setNoteError('');
          }}
        />
        <span>{note.length}/400</span>
      </label>
      {noteError ? (
        <p id={errorId} className={styles.error}>
          {noteError}
        </p>
      ) : null}
      {saveError ? (
        <p role="alert" className={styles.error}>
          {saveError}
        </p>
      ) : null}
      {!result ? (
        <p id={saveHintId} className={styles.help}>
          Choose a result to enable Save.
        </p>
      ) : null}
      <div className={styles.row}>
        <Button
          disabled={!result || busy}
          aria-describedby={!result ? saveHintId : undefined}
          onClick={() => {
            if (!result) return;
            if (note.trim().length < 1) {
              setNoteError('A note is required.');
              return;
            }
            setNoteError('');
            onSave(result, note.trim());
          }}
        >
          Save result
        </Button>
        {onReset && graded ? (
          <Button variant="ghost" disabled={busy} onClick={onReset}>
            Reset to automatic
          </Button>
        ) : null}
      </div>
    </DetailDialog>
  );
}
