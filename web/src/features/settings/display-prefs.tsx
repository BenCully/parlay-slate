import { createContext, type ReactNode, useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react';

export type TransparencySetting = 'system' | 'reduced' | 'full';
type ResolvedTransparency = 'reduced' | 'full';
export type Density = 'comfortable' | 'compact';

const TRANSPARENCY_KEY = 'parlay-transparency';
const DENSITY_KEY = 'parlay-density';
const BANKROLL_KEY = 'parlay-bankroll';
const KELLY_KEY = 'parlay-kelly';
const DEFAULT_BANKROLL = 100;

export type DisplayPrefsState = {
  transparencySetting: TransparencySetting;
  resolvedTransparency: ResolvedTransparency;
  setTransparency: (value: TransparencySetting) => void;
  density: Density;
  setDensity: (value: Density) => void;
  /** Dollars. Non-finite or non-positive stored values read as 100. */
  bankroll: number;
  setBankroll: (value: number) => void;
  /** Suggested stake. Off until this browser turns it on. */
  kelly: boolean;
  setKelly: (on: boolean) => void;
};

type KellyPrefs = {
  enabled: boolean;
  bankroll: number;
  setEnabled: (on: boolean) => void;
  setBankroll: (value: number) => void;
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

function readBankroll(): number {
  try {
    const raw = localStorage.getItem(BANKROLL_KEY);
    if (raw == null || raw === '') return DEFAULT_BANKROLL;
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0) return DEFAULT_BANKROLL;
    return value;
  } catch {
    /* Storage can be blocked. $100 stays the default. */
  }
  return DEFAULT_BANKROLL;
}

function readKelly(): boolean {
  try {
    return localStorage.getItem(KELLY_KEY) === 'on';
  } catch {
    /* Storage can be blocked. The suggestion stays off. */
  }
  return false;
}

function storedBankroll(value: number) {
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_BANKROLL;
}

function systemReducedTransparency() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-transparency: reduce)').matches;
}

export function DisplayPrefsProvider({ children }: { children: ReactNode }) {
  const [transparencySetting, setTransparencyState] = useState<TransparencySetting>(readTransparency);
  const [density, setDensityState] = useState<Density>(readDensity);
  const [bankroll, setBankrollState] = useState(readBankroll);
  const [kelly, setKellyState] = useState(readKelly);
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
      bankroll,
      setBankroll: (value) => {
        const next = storedBankroll(value);
        setBankrollState(next);
        try {
          localStorage.setItem(BANKROLL_KEY, String(next));
        } catch {
          /* The in-memory choice still applies for this session. */
        }
      },
      kelly,
      setKelly: (on) => {
        setKellyState(on);
        try {
          localStorage.setItem(KELLY_KEY, on ? 'on' : 'off');
        } catch {
          /* The in-memory choice still applies for this session. */
        }
      },
    }),
    [transparencySetting, density, resolved, bankroll, kelly],
  );

  return <DisplayPrefsContext.Provider value={api}>{children}</DisplayPrefsContext.Provider>;
}

export function useDisplayPrefs(): DisplayPrefsState {
  const value = useContext(DisplayPrefsContext);
  if (!value) throw new Error('useDisplayPrefs must be used inside DisplayPrefsProvider');
  return value;
}

/** Stake settings. Outside the provider, reads this mount's stored values and does not write. */
export function useKellyPrefs(): KellyPrefs {
  const value = useContext(DisplayPrefsContext);
  const [enabled] = useState(readKelly);
  const [bankroll] = useState(readBankroll);
  if (value) {
    return {
      enabled: value.kelly,
      bankroll: value.bankroll,
      setEnabled: value.setKelly,
      setBankroll: value.setBankroll,
    };
  }
  return {
    enabled,
    bankroll,
    setEnabled: () => {},
    setBankroll: () => {},
  };
}
