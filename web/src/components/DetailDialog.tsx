import { useEffect, useRef, type ReactNode } from 'react';
import { fadeOut, fadeRise } from '../motion/animate';
import { useMotion } from '../motion/preferences';
import styles from './dialog.module.css';

export function DetailDialog({
  open,
  titleId,
  title,
  meta,
  onClose,
  children,
}: {
  open: boolean;
  titleId: string;
  title: ReactNode;
  meta?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const onCloseRef = useRef(onClose);
  const closeRef = useRef<() => void>(() => {});
  const { resolved } = useMotion();
  const resolvedRef = useRef(resolved);
  onCloseRef.current = onClose;
  resolvedRef.current = resolved;

  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return undefined;
    if (!dialog.open) dialog.showModal();
    fadeRise(dialog, resolvedRef.current);
    let closing = false;
    const finish = () => {
      if (closing) return;
      closing = true;
      onCloseRef.current();
    };
    const playOut = () => {
      if (closing) return;
      const animation = fadeOut(dialog, resolvedRef.current);
      if (!animation) {
        if (dialog.open) dialog.close();
        finish();
        return;
      }
      animation.onfinish = () => {
        if (dialog.open) dialog.close();
        finish();
      };
    };
    closeRef.current = playOut;
    const onCancel = (event: Event) => {
      event.preventDefault();
      playOut();
    };
    dialog.addEventListener('cancel', onCancel);
    dialog.addEventListener('close', finish);
    return () => {
      dialog.removeEventListener('cancel', onCancel);
      dialog.removeEventListener('close', finish);
      if (dialog.open) dialog.close();
    };
  }, [open]);

  if (!open) return null;
  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      data-pane=""
      aria-labelledby={titleId}
      onClick={(event) => {
        // A click on the backdrop is a click on the dialog element itself, so the target is the dialog.
        if (event.target === ref.current) closeRef.current();
      }}
    >
      <div className={styles.head}>
        <div className={styles.heading}>
          {title}
          {meta ? <div className={styles.headMetaSlot}>{meta}</div> : null}
        </div>
        <button type="button" className={styles.close} data-glass="still" onClick={() => closeRef.current()}>Close</button>
      </div>
      <div className={styles.body}>{children}</div>
    </dialog>
  );
}
