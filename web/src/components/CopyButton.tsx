import { useEffect, useRef, useState } from 'react';
import { detectBook } from '../../../shared/share-link.js';
import { trackUsage } from '../telemetry/usage';
import { Button } from './Button';
import styles from './copy.module.css';

export function CopyButton({
  text,
  label = 'Copy ticket text',
  className,
  glass,
}: {
  text: string;
  label?: string;
  className?: string;
  glass?: boolean;
}) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<number | null>(null);
  const empty = text.trim() === '' || text.trim() === 'Pass';

  useEffect(
    () => () => {
      if (timer.current != null) window.clearTimeout(timer.current);
    },
    [],
  );

  async function copy() {
    if (empty) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard is not available.');
      await navigator.clipboard.writeText(text);
      if (detectBook(text)) trackUsage('share_link_copied', {});
      setState('copied');
      if (timer.current != null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setState('idle'), 1800);
    } catch {
      if (timer.current != null) window.clearTimeout(timer.current);
      setState('failed');
    }
  }

  const live = state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed. The text was not copied.' : '';
  const idle = empty ? 'No slip to copy' : label;
  return (
    <span className={styles.copy}>
      <Button variant="ghost" className={className} glass={glass} onClick={() => void copy()} disabled={empty}>
        {state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : idle}
      </Button>
      <span className={styles.live} aria-live="polite">
        {live}
      </span>
    </span>
  );
}
