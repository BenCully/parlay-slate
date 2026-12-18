/** Glass rim. The room lamps stay fixed. Only the control under the pointer takes a highlight. */

export function sheenTravelAllowed(dataset: { motion?: string; paused?: string }, prefersReduced: boolean) {
  if (dataset.paused === 'on' || dataset.motion === 'reduced') return false;
  if (dataset.motion !== 'full' && prefersReduced) return false;
  return true;
}

/** CSS conic angle: 0 is up, clockwise. */
export function rimAngle(dx: number, dy: number) {
  if (dx === 0 && dy === 0) return -18;
  return Math.atan2(dx, dy === 0 ? 0 : -dy) * (180 / Math.PI);
}

/** Point on the element border in the direction of the pointer. */
export function edgePoint(width: number, height: number, dx: number, dy: number) {
  if (dx === 0 && dy === 0) return { x: width / 2, y: 0 };
  const tx = dx === 0 ? Number.POSITIVE_INFINITY : width / 2 / Math.abs(dx);
  const ty = dy === 0 ? Number.POSITIVE_INFINITY : height / 2 / Math.abs(dy);
  const scale = Math.min(tx, ty);
  return { x: width / 2 + dx * scale, y: height / 2 + dy * scale };
}

function paintGlass(target: EventTarget | null, clientX: number, clientY: number) {
  let node = target instanceof Element ? target : null;
  while (node) {
    if (node instanceof HTMLElement && node.hasAttribute('data-glass')) {
      const rect = node.getBoundingClientRect();
      const dx = clientX - (rect.left + rect.width / 2);
      const dy = clientY - (rect.top + rect.height / 2);
      const edge = edgePoint(rect.width, rect.height, dx, dy);
      node.style.setProperty('--ex', `${edge.x}px`);
      node.style.setProperty('--ey', `${edge.y}px`);
      node.style.setProperty('--rim', `${rimAngle(dx, dy)}deg`);
    }
    node = node.parentElement;
  }
}

export function bindSheen(doc: Document) {
  const root = doc.documentElement;
  const view = doc.defaultView;

  const travelOn = () => {
    const prefersReduced = view?.matchMedia('(prefers-reduced-motion: reduce)').matches ?? false;
    return sheenTravelAllowed(root.dataset, prefersReduced);
  };

  // One paint per frame (UI-POLISH-PASS-PLAN M1): pointer events can arrive
  // faster than the display refreshes, and every paint reads layout through
  // getBoundingClientRect. The newest position wins; a paused/reduced toggle
  // between event and frame still parks the rim.
  let pending: { x: number; y: number; target: EventTarget | null } | null = null;
  let frame = 0;
  const flush = () => {
    frame = 0;
    const next = pending;
    pending = null;
    if (!next || !travelOn()) return;
    paintGlass(next.target, next.x, next.y);
  };
  const onMove = (event: PointerEvent) => {
    if (!travelOn()) return;
    pending = { x: event.clientX, y: event.clientY, target: event.target };
    if (frame === 0 && view) frame = view.requestAnimationFrame(flush);
  };

  doc.addEventListener('pointermove', onMove, { passive: true });
  return () => {
    if (frame && view) view.cancelAnimationFrame(frame);
    frame = 0;
    pending = null;
    doc.removeEventListener('pointermove', onMove);
  };
}
