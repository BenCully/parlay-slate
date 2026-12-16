import { useLayoutEffect, useRef } from 'react';

/** How many masonry rows a card needs, including the gap before the next card. */
export function masonrySpan(height: number, row: number, gap: number) {
  const step = row + gap;
  if (step <= 0) return 1;
  return Math.max(1, Math.ceil((height + gap) / step));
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
    const observer = new ResizeObserver(place);
    observer.observe(root);
    for (const child of root.children) observer.observe(child);
    return () => observer.disconnect();
  }, [itemCount]);
  return ref;
}
