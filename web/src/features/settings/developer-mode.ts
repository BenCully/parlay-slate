import { useSyncExternalStore } from 'react';

const KEY = 'parlay-developer-mode';

function readStorage(): boolean {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
}

let enabled = readStorage();
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function developerModeEnabled(): boolean {
  return enabled;
}

export function setDeveloperMode(on: boolean) {
  enabled = on;
  try {
    if (on) localStorage.setItem(KEY, 'on');
    else localStorage.removeItem(KEY);
  } catch {
    /* The in-memory choice still applies for this session. */
  }
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== KEY && event.key !== null) return;
    enabled = readStorage();
    emit();
  });
}

/** Off until this browser turns it on. The choice stays in local storage. */
export function useDeveloperMode(): readonly [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, developerModeEnabled, () => false);
  return [on, setDeveloperMode] as const;
}
