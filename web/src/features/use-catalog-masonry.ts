import { useCallback, useLayoutEffect, useRef, useState } from 'react';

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
  // The catalog can mount a render after itemCount is already final. FieldSwap
  // defers its pending flag, so the grid is not in the tree on the render that
  // changes the count. Watching only itemCount then leaves every card on one
  // 2px row, and the next card paints on top of the one above it.
  const [mounted, setMounted] = useState(0);
  // Count a new grid node only. React calls this with null and then the
  // same node again when the callback identity changes; counting that
  // would re-run the layout effect. The empty dependency list keeps the
  // identity stable on an ordinary render.
  const attached = useRef<HTMLDivElement | null>(null);
  const setRef = useCallback((node: HTMLDivElement | null) => {
    ref.current = node;
    if (!node || node === attached.current) return;
    attached.current = node;
    setMounted((count) => count + 1);
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: itemCount and mount re-attach the observer when the catalog or its children are replaced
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
  }, [itemCount, mounted]);
  return setRef;
}
