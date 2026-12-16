import { useEffect, useRef, type ReactNode } from 'react';
import { fadeOut, fadeRise, MOTION } from '../motion/animate';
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
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  const closeRef = useRef<() => void>(() => {});
  const { resolved, paused } = useMotion();
  const resolvedRef = useRef(resolved);
  const pausedRef = useRef(paused);
  onCloseRef.current = onClose;
  resolvedRef.current = resolved;
  pausedRef.current = paused;

  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return undefined;
    if (!dialog.open) dialog.showModal();
    const scrollY = window.scrollY;
    const root = document.documentElement;
    const body = document.body;
    const scrollbarGap = Math.max(0, window.innerWidth - root.clientWidth);
    const previousPadding = body.style.paddingRight;
    root.classList.add('dialog-open');
    // overflow: hidden does not stop a wheel over the dialog in Chromium.
    // Pinning the body keeps the page where it was, and the padding replaces
    // a classic scrollbar so the board does not widen behind the dialog.
    body.style.position = 'fixed';
    body.style.top = `-${scrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    if (scrollbarGap > 0) body.style.paddingRight = `${scrollbarGap}px`;
    closeButtonRef.current?.focus();
    fadeRise(dialog, resolvedRef.current, 0, pausedRef.current);
    let closing = false;
    let exitTimer = 0;
    const finish = () => {
      if (closing) return;
      closing = true;
      window.clearTimeout(exitTimer);
      onCloseRef.current();
    };
    const playOut = () => {
      if (closing) return;
      // Mark it immediately so a second Escape, or cancel plus keydown, cannot
      // start another fade that cancels this one before onfinish.
      closing = true;
      const animation = fadeOut(dialog, resolvedRef.current, pausedRef.current);
      const duration = (resolvedRef.current === 'reduced' ? 80 : MOTION.exit) + 40;
      let settled = false;
      const shut = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(exitTimer);
        if (dialog.open) dialog.close();
        onCloseRef.current();
      };
      // onfinish is skipped when the exit animation is cancelled. The timer
      // still closes the dialog, including when Escape never reaches `cancel`.
      exitTimer = window.setTimeout(shut, animation ? duration : 0);
      if (animation) animation.onfinish = shut;
    };
    closeRef.current = playOut;
    const onCancel = (event: Event) => {
      event.preventDefault();
      playOut();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      playOut();
    };
    dialog.addEventListener('cancel', onCancel);
    dialog.addEventListener('keydown', onKeyDown);
    dialog.addEventListener('close', finish);
    return () => {
      window.clearTimeout(exitTimer);
      body.style.position = '';
      body.style.top = '';
      body.style.left = '';
      body.style.right = '';
      body.style.paddingRight = previousPadding;
      root.classList.remove('dialog-open');
      window.scrollTo(0, scrollY);
      dialog.removeEventListener('cancel', onCancel);
      dialog.removeEventListener('keydown', onKeyDown);
      dialog.removeEventListener('close', finish);
      // Do not call dialog.close() here. The close event can land after the next
      // effect subscribes and would dismiss a dialog the user just opened.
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
        <button
          ref={closeButtonRef}
          type="button"
          className={styles.close}
          data-glass="still"
          onClick={() => closeRef.current()}
        >
          Close
        </button>
      </div>
      <div className={styles.body}>{children}</div>
    </dialog>
  );
}
