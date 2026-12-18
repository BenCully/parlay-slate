import { useLayoutEffect, useRef } from 'react';

/** How many masonry rows a card needs, including the gap before the next card. */
export function masonrySpan(height: number, row: number, gap: number) {
  const step = row + gap;
  if (step <= 0) return 1;
  return Math.max(1, Math.ceil((height + gap) / step));
}

/**
 * Coalesces rapid calls into one pass per animation frame (UI-POLISH-PASS-PLAN
 * M2): a ResizeObserver on every card fires a storm of callbacks, and each
 * `place()` pass reads every card's rect. Without this the pass cost is
 * O(cards^2) per frame; with it, one pass per frame.
 */
export function frameCoalescer(place: () => void) {
  let frame = 0;
  const schedule = () => {
    if (frame) return;
    if (typeof requestAnimationFrame !== 'function') {
      place();
      return;
    }
    frame = requestAnimationFrame(() => {
      frame = 0;
      place();
    });
  };
  const cancel = () => {
    if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
    frame = 0;
  };
  return { schedule, cancel };
}

/**
 * Packs the catalog into a masonry grid. Browsers with `display: grid-lanes`
 * already pack, so this leaves those cards alone. The row size is the catalog's
 * `grid-auto-rows`.
 */
export function useCatalogMasonry(itemCount: number) {
  const ref = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: itemCount re-attaches the observer when catalog children are replaced
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root || typeof ResizeObserver === 'undefined') return undefined;
    const place = () => {
      const styles = getComputedStyle(root);
      if (styles.display === 'grid-lanes') {
        for (const child of root.children) {
          if (child instanceof HTMLElement) child.style.gridRowEnd = '';
        }
        return;
      }
      const row = parseFloat(styles.gridAutoRows);
      const gap = parseFloat(styles.rowGap);
      if (!Number.isFinite(row) || row <= 0) return;
      const rowGap = Number.isFinite(gap) ? gap : 0;
      for (const child of root.children) {
        if (!(child instanceof HTMLElement)) continue;
        const span = masonrySpan(child.getBoundingClientRect().height, row, rowGap);
        const next = `span ${span}`;
        if (child.style.gridRowEnd !== next) child.style.gridRowEnd = next;
      }
    };
    place();
    const coalescer = frameCoalescer(place);
    const observer = new ResizeObserver(() => coalescer.schedule());
    observer.observe(root);
    for (const child of root.children) observer.observe(child);
    return () => {
      coalescer.cancel();
      observer.disconnect();
    };
  }, [itemCount]);
  return ref;
}
