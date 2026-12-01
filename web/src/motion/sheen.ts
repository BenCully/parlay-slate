/** Pointer sheen. Sets --px and --py on the glass element under the pointer. */

export function sheenTravelAllowed(dataset: { motion?: string; paused?: string }, prefersReduced: boolean) {
  if (dataset.paused === 'on' || dataset.motion === 'reduced') return false;
  if (dataset.motion !== 'full' && prefersReduced) return false;
  return true;
}

export function bindSheen(doc: Document) {
  const onMove = (event: PointerEvent) => {
    const view = doc.defaultView;
    const prefersReduced = view?.matchMedia('(prefers-reduced-motion: reduce)').matches ?? false;
    if (!sheenTravelAllowed(doc.documentElement.dataset, prefersReduced)) return;
    const target = event.target instanceof Element ? event.target.closest('[data-glass]') : null;
    if (!(target instanceof HTMLElement)) return;
    const rect = target.getBoundingClientRect();
    target.style.setProperty('--px', `${event.clientX - rect.left}px`);
    target.style.setProperty('--py', `${event.clientY - rect.top}px`);
  };
  doc.addEventListener('pointermove', onMove);
  return () => doc.removeEventListener('pointermove', onMove);
}
