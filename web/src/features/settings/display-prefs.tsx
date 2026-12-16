import { createContext, type ReactNode, useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react';

export type TransparencySetting = 'system' | 'reduced' | 'full';
export type ResolvedTransparency = 'reduced' | 'full';
export type Density = 'comfortable' | 'compact';

const TRANSPARENCY_KEY = 'parlay-transparency';
const DENSITY_KEY = 'parlay-density';

export type DisplayPrefsState = {
  transparencySetting: TransparencySetting;
  resolvedTransparency: ResolvedTransparency;
  setTransparency: (value: TransparencySetting) => void;
  density: Density;
  setDensity: (value: Density) => void;
};

const DisplayPrefsContext = createContext<DisplayPrefsState | null>(null);

function readTransparency(): TransparencySetting {
  try {
    const value = localStorage.getItem(TRANSPARENCY_KEY);
    if (value === 'reduced' || value === 'full' || value === 'system') return value;
  } catch {
    /* Storage can be blocked. System stays the default. */
  }
  return 'system';
}

function readDensity(): Density {
  try {
    const value = localStorage.getItem(DENSITY_KEY);
    if (value === 'compact' || value === 'comfortable') return value;
  } catch {
    /* Storage can be blocked. Comfortable stays the default. */
  }
  return 'comfortable';
}

function systemReducedTransparency() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-transparency: reduce)').matches;
}

export function DisplayPrefsProvider({ children }: { children: ReactNode }) {
  const [transparencySetting, setTransparencyState] = useState<TransparencySetting>(readTransparency);
  const [density, setDensityState] = useState<Density>(readDensity);
  const [systemReduced, setSystemReduced] = useState(systemReducedTransparency);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const media = window.matchMedia('(prefers-reduced-transparency: reduce)');
    const onChange = () => setSystemReduced(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  const resolved: ResolvedTransparency =
    transparencySetting === 'reduced'
      ? 'reduced'
      : transparencySetting === 'full'
        ? 'full'
        : systemReduced
          ? 'reduced'
          : 'full';

  useLayoutEffect(() => {
    document.documentElement.dataset.transparency = resolved;
    document.documentElement.dataset.density = density;
  }, [resolved, density]);

  const api = useMemo<DisplayPrefsState>(
    () => ({
      transparencySetting,
      resolvedTransparency: resolved,
      setTransparency: (value) => {
        setTransparencyState(value);
        try {
          localStorage.setItem(TRANSPARENCY_KEY, value);
        } catch {
          /* The in-memory choice still applies for this session. */
        }
      },
      density,
      setDensity: (value) => {
        setDensityState(value);
        try {
          localStorage.setItem(DENSITY_KEY, value);
        } catch {
          /* The in-memory choice still applies for this session. */
        }
      },
    }),
    [transparencySetting, density, resolved],
  );

  return <DisplayPrefsContext.Provider value={api}>{children}</DisplayPrefsContext.Provider>;
}

export function useDisplayPrefs(): DisplayPrefsState {
  const value = useContext(DisplayPrefsContext);
  if (!value) throw new Error('useDisplayPrefs must be used inside DisplayPrefsProvider');
  return value;
}
