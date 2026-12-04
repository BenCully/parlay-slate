/**
 * Keeps `--rail-h` in step with the rail so a sticky column head sits below the
 * phone bar instead of under it. The height is measured, never hardcoded.
 */
export function observeRailHeight(rail: HTMLElement): () => void {
  const root = document.documentElement;
  const apply = (height: number) => {
    if (height > 0) root.style.setProperty('--rail-h', `${Math.round(height)}px`);
  };
  apply(rail.getBoundingClientRect().height);
  if (typeof ResizeObserver === 'undefined') return () => {};
  const observer = new ResizeObserver((entries) => {
    const entry = entries[0];
    if (entry) apply(entry.contentRect.height);
  });
  observer.observe(rail);
  return () => {
    observer.disconnect();
    root.style.removeProperty('--rail-h');
  };
}
