import { useEffect, useState } from 'react';

function useMedia(query: string) {
  const [matches, setMatches] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia(query).matches;
  });
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const media = window.matchMedia(query);
    const apply = () => setMatches(media.matches);
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [query]);
  return matches;
}

export function useMinWidth(width: number) {
  return useMedia(`(min-width: ${width}px)`);
}

export function useMinHeight(height: number) {
  return useMedia(`(min-height: ${height}px)`);
}
