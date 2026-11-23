import { act, cleanup, render, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MOTION_SETTING_KEY,
  MotionProvider,
  THREE_D_KEY,
  useMotion,
  type MotionSetting,
  type ResolvedMotion,
} from './preferences';

type MediaController = {
  setMatches: (matches: boolean) => void;
  listenerCount: () => number;
  queries: string[];
};

function installMatchMedia(initial: boolean): MediaController {
  let matches = initial;
  const listeners = new Set<() => void>();
  const queries: string[] = [];
  const media = {
    get matches() {
      return matches;
    },
    media: '(prefers-reduced-motion: reduce)',
    addEventListener(_type: string, listener: () => void) {
      listeners.add(listener);
    },
    removeEventListener(_type: string, listener: () => void) {
      listeners.delete(listener);
    },
  };
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => {
      queries.push(query);
      return media;
    },
  });
  return {
    queries,
    listenerCount: () => listeners.size,
    setMatches(next: boolean) {
      matches = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

function storageSnapshot() {
  const entries: Record<string, string> = {};
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (key) entries[key] = localStorage.getItem(key) ?? '';
  }
  return entries;
}

function clearRootMotion() {
  delete document.documentElement.dataset.motion;
  delete document.documentElement.dataset.threeD;
  delete document.documentElement.dataset.paused;
  document.documentElement.style.scrollBehavior = '';
}

describe('motion preferences', () => {
  beforeEach(() => {
    localStorage.clear();
    installMatchMedia(false);
    clearRootMotion();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
    Reflect.deleteProperty(window, 'matchMedia');
    clearRootMotion();
  });

  it('keeps the storage keys', () => {
    expect(MOTION_SETTING_KEY).toBe('parlay-motion');
    expect(THREE_D_KEY).toBe('parlay-3d');
  });

  it.each<{
    stored: string | null;
    reduce: boolean;
    setting: MotionSetting;
    resolved: ResolvedMotion;
  }>([
    { stored: null, reduce: false, setting: 'system', resolved: 'full' },
    { stored: null, reduce: true, setting: 'system', resolved: 'reduced' },
    { stored: 'system', reduce: false, setting: 'system', resolved: 'full' },
    { stored: 'system', reduce: true, setting: 'system', resolved: 'reduced' },
    { stored: 'reduced', reduce: false, setting: 'reduced', resolved: 'reduced' },
    { stored: 'reduced', reduce: true, setting: 'reduced', resolved: 'reduced' },
    { stored: 'full', reduce: false, setting: 'full', resolved: 'full' },
    { stored: 'full', reduce: true, setting: 'full', resolved: 'full' },
    { stored: 'sometimes', reduce: true, setting: 'system', resolved: 'reduced' },
  ])('stored $stored with reduce=$reduce resolves to $resolved', ({ stored, reduce, setting, resolved }) => {
    installMatchMedia(reduce);
    if (stored !== null) localStorage.setItem(MOTION_SETTING_KEY, stored);
    const { result } = renderHook(() => useMotion(), { wrapper: MotionProvider });
    expect(result.current.setting).toBe(setting);
    expect(result.current.resolved).toBe(resolved);
    expect(document.documentElement.dataset.motion).toBe(resolved);
    expect(document.documentElement.style.scrollBehavior).toBe(resolved === 'reduced' ? 'auto' : '');
  });

  it('updates system mode when the media query changes and stops after unmount', () => {
    const media = installMatchMedia(false);
    const { result, unmount } = renderHook(() => useMotion(), { wrapper: MotionProvider });
    expect(media.queries).toContain('(prefers-reduced-motion: reduce)');
    expect(media.listenerCount()).toBe(1);
    expect(result.current.resolved).toBe('full');

    act(() => media.setMatches(true));
    expect(result.current.setting).toBe('system');
    expect(result.current.resolved).toBe('reduced');
    expect(document.documentElement.dataset.motion).toBe('reduced');
    expect(document.documentElement.style.scrollBehavior).toBe('auto');

    act(() => media.setMatches(false));
    expect(result.current.resolved).toBe('full');
    expect(document.documentElement.style.scrollBehavior).toBe('');

    unmount();
    expect(media.listenerCount()).toBe(0);
    act(() => media.setMatches(true));
    expect(document.documentElement.dataset.motion).toBe('full');
  });

  it('lets an explicit choice override the OS value until the choice returns to system', () => {
    const media = installMatchMedia(true);
    const { result } = renderHook(() => useMotion(), { wrapper: MotionProvider });
    expect(result.current.resolved).toBe('reduced');

    act(() => result.current.setSetting('full'));
    expect(localStorage.getItem(MOTION_SETTING_KEY)).toBe('full');
    expect(result.current.resolved).toBe('full');
    expect(document.documentElement.style.scrollBehavior).toBe('');

    act(() => media.setMatches(false));
    act(() => media.setMatches(true));
    expect(result.current.setting).toBe('full');
    expect(result.current.resolved).toBe('full');

    act(() => result.current.setSetting('reduced'));
    expect(localStorage.getItem(MOTION_SETTING_KEY)).toBe('reduced');
    act(() => media.setMatches(false));
    expect(result.current.resolved).toBe('reduced');
    expect(document.documentElement.dataset.motion).toBe('reduced');

    act(() => result.current.setSetting('system'));
    expect(localStorage.getItem(MOTION_SETTING_KEY)).toBe('system');
    expect(result.current.resolved).toBe('full');
    act(() => media.setMatches(true));
    expect(result.current.resolved).toBe('reduced');
  });

  it('keeps one media listener when StrictMode remounts the provider', () => {
    const media = installMatchMedia(true);
    render(
      <StrictMode>
        <MotionProvider>
          <span>child</span>
        </MotionProvider>
      </StrictMode>,
    );
    expect(media.listenerCount()).toBe(1);
    expect(document.documentElement.dataset.motion).toBe('reduced');
  });

  it.each<{ stored: string | null; threeD: boolean }>([
    { stored: null, threeD: true },
    { stored: '0', threeD: false },
    { stored: '1', threeD: true },
    { stored: 'yes', threeD: true },
    { stored: '', threeD: true },
  ])('reads parlay-3d $stored as threeD=$threeD', ({ stored, threeD }) => {
    if (stored !== null) localStorage.setItem(THREE_D_KEY, stored);
    const { result } = renderHook(() => useMotion(), { wrapper: MotionProvider });
    expect(result.current.threeD).toBe(threeD);
    expect(document.documentElement.dataset.threeD).toBe(threeD ? 'on' : 'off');
  });

  it('persists 3D across mounts and does not change the motion choice', () => {
    localStorage.setItem(MOTION_SETTING_KEY, 'reduced');
    const { result, unmount } = renderHook(() => useMotion(), { wrapper: MotionProvider });
    expect(result.current.threeD).toBe(true);

    act(() => result.current.setThreeD(false));
    expect(localStorage.getItem(THREE_D_KEY)).toBe('0');
    expect(result.current.threeD).toBe(false);
    expect(result.current.resolved).toBe('reduced');
    expect(document.documentElement.dataset.threeD).toBe('off');
    unmount();

    const next = renderHook(() => useMotion(), { wrapper: MotionProvider });
    expect(next.result.current.threeD).toBe(false);
    expect(next.result.current.setting).toBe('reduced');
    act(() => next.result.current.setThreeD(true));
    expect(localStorage.getItem(THREE_D_KEY)).toBe('1');
    expect(document.documentElement.dataset.threeD).toBe('on');
    expect(next.result.current.resolved).toBe('reduced');
  });

  it('keeps pause in memory and starts the next mount unpaused', () => {
    localStorage.setItem(MOTION_SETTING_KEY, 'full');
    localStorage.setItem(THREE_D_KEY, '1');
    const before = storageSnapshot();
    const { result, unmount } = renderHook(() => useMotion(), { wrapper: MotionProvider });

    act(() => result.current.togglePaused());
    expect(result.current.paused).toBe(true);
    expect(document.documentElement.dataset.paused).toBe('on');
    expect(result.current.resolved).toBe('full');
    expect(result.current.threeD).toBe(true);
    expect(storageSnapshot()).toEqual(before);

    act(() => result.current.togglePaused());
    expect(result.current.paused).toBe(false);
    expect(document.documentElement.dataset.paused).toBe('off');
    act(() => result.current.setPaused(true));
    expect(result.current.paused).toBe(true);
    expect(storageSnapshot()).toEqual(before);
    expect(Object.keys(storageSnapshot()).some((key) => key.toLowerCase().includes('pause'))).toBe(false);

    unmount();
    const next = renderHook(() => useMotion(), { wrapper: MotionProvider });
    expect(next.result.current.paused).toBe(false);
    expect(document.documentElement.dataset.paused).toBe('off');
    expect(next.result.current.setting).toBe('full');
    expect(next.result.current.threeD).toBe(true);
    expect(storageSnapshot()).toEqual(before);
  });

  it('mounts when localStorage reads throw', () => {
    installMatchMedia(true);
    localStorage.setItem(MOTION_SETTING_KEY, 'full');
    localStorage.setItem(THREE_D_KEY, '0');
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const { result } = renderHook(() => useMotion(), { wrapper: MotionProvider });
    expect(result.current.setting).toBe('system');
    expect(result.current.resolved).toBe('reduced');
    expect(result.current.threeD).toBe(true);
    expect(result.current.paused).toBe(false);
  });

  it('keeps the in-memory choice when localStorage writes throw', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const { result } = renderHook(() => useMotion(), { wrapper: MotionProvider });
    expect(() => {
      act(() => {
        result.current.setSetting('reduced');
        result.current.setThreeD(false);
        result.current.setPaused(true);
      });
    }).not.toThrow();
    expect(result.current.setting).toBe('reduced');
    expect(result.current.resolved).toBe('reduced');
    expect(result.current.threeD).toBe(false);
    expect(result.current.paused).toBe(true);
    expect(document.documentElement.dataset.motion).toBe('reduced');
    expect(document.documentElement.dataset.threeD).toBe('off');
    expect(document.documentElement.dataset.paused).toBe('on');
    expect(document.documentElement.style.scrollBehavior).toBe('auto');
    expect(localStorage.getItem(MOTION_SETTING_KEY)).toBeNull();
    expect(localStorage.getItem(THREE_D_KEY)).toBeNull();
  });

  it('throws when useMotion is outside MotionProvider', () => {
    expect(() => renderHook(() => useMotion())).toThrow('useMotion must be used inside MotionProvider');
  });

  it('treats a missing matchMedia as full system motion', () => {
    Reflect.deleteProperty(window, 'matchMedia');
    const { result } = renderHook(() => useMotion(), { wrapper: MotionProvider });
    expect(result.current.setting).toBe('system');
    expect(result.current.resolved).toBe('full');
    expect(document.documentElement.dataset.motion).toBe('full');
    expect(document.documentElement.dataset.paused).toBe('off');
  });
});
