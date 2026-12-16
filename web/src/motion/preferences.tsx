import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type MotionSetting = 'system' | 'reduced' | 'full';
export type ResolvedMotion = 'full' | 'reduced';

export const MOTION_SETTING_KEY = 'parlay-motion';

export type MotionState = {
  setting: MotionSetting;
  resolved: ResolvedMotion;
  paused: boolean;
  setSetting: (value: MotionSetting) => void;
  setPaused: (value: boolean) => void;
  togglePaused: () => void;
};

const MotionContext = createContext<MotionState | null>(null);

function readSetting(): MotionSetting {
  try {
    const value = localStorage.getItem(MOTION_SETTING_KEY);
    if (value === 'reduced' || value === 'full' || value === 'system') return value;
  } catch {
    /* Storage can be blocked. System stays the default. */
  }
  return 'system';
}

function systemReduced() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function MotionProvider({ children }: { children: ReactNode }) {
  const [setting, setSettingState] = useState<MotionSetting>(readSetting);
  const [paused, setPaused] = useState(false);
  const [system, setSystem] = useState(systemReduced);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setSystem(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  const resolved: ResolvedMotion = setting === 'system' ? (system ? 'reduced' : 'full') : setting;

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.motion = resolved;
    root.dataset.paused = paused ? 'on' : 'off';
    root.style.scrollBehavior = resolved === 'reduced' ? 'auto' : '';
    try {
      localStorage.removeItem('parlay-3d');
    } catch {
      /* An old 3D flag can stay if storage is blocked. Nothing reads it. */
    }
  }, [resolved, paused]);

  const api = useMemo<MotionState>(
    () => ({
      setting,
      resolved,
      paused,
      setSetting: (value) => {
        setSettingState(value);
        try {
          localStorage.setItem(MOTION_SETTING_KEY, value);
        } catch {
          /* The in-memory choice still applies for this session. */
        }
      },
      setPaused,
      togglePaused: () => setPaused((value) => !value),
    }),
    [setting, resolved, paused],
  );

  return <MotionContext.Provider value={api}>{children}</MotionContext.Provider>;
}

export function useMotion(): MotionState {
  const value = useContext(MotionContext);
  if (!value) throw new Error('useMotion must be used inside MotionProvider');
  return value;
}
