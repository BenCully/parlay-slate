import { useCallback, useEffect, useRef } from 'react';
import { useLocation, useNavigationType, useSearchParams } from 'react-router-dom';

export type ParamUpdate = (current: URLSearchParams) => URLSearchParams;

function bare(search: string) {
  return search.startsWith('?') ? search.slice(1) : search;
}

/**
 * The next search string, starting from the last one this view asked for.
 * BrowserRouter commits history inside startTransition, so a second click can
 * still be holding the previous params. Chaining from `pending` keeps the
 * later click.
 */
export function nextSearch(pending: string | null, fallback: string, mutator: ParamUpdate) {
  const next = mutator(new URLSearchParams(bare(pending ?? fallback)));
  return next.toString();
}

/**
 * Search updates that do not read a stale `useSearchParams` closure.
 * Back and forward drop the pending string and trust the router.
 */
export function useSlateParams() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigationType = useNavigationType();
  const pendingRef = useRef<string | null>(null);
  const pathRef = useRef(location.pathname);
  const paramsKey = params.toString();

  const fallbackSearch = useCallback(() => {
    // The document URL can be ahead of React state. MemoryRouter tests do not
    // write window.location, so a different pathname keeps the router params.
    if (typeof window !== 'undefined' && window.location.pathname === location.pathname) {
      return bare(window.location.search);
    }
    return paramsKey;
  }, [location.pathname, paramsKey]);

  useEffect(() => {
    // A run switch is a new pathname. The previous run's pending string must
    // not build the next click on the run that just opened.
    if (pathRef.current !== location.pathname) {
      pendingRef.current = null;
      pathRef.current = location.pathname;
    }
    if (navigationType === 'POP') {
      pendingRef.current = null;
      return;
    }
    if (pendingRef.current != null && pendingRef.current === paramsKey) pendingRef.current = null;
  }, [navigationType, paramsKey, location.pathname]);

  const update = useCallback(
    (mutator: ParamUpdate, options?: { replace?: boolean }) => {
      const nextKey = nextSearch(pendingRef.current, fallbackSearch(), mutator);
      pendingRef.current = nextKey;
      setParams(new URLSearchParams(nextKey), options);
    },
    [fallbackSearch, setParams],
  );

  return { params, update, pendingRef };
}
