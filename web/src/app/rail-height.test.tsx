import { cleanup, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { AppShell } from './AppShell';
import { MotionProvider } from '../motion/preferences';
import { observeRailHeight } from './rail-height';

type Entry = { contentRect: { height: number } };
type Cb = (entries: Entry[]) => void;

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, 'matchMedia');
  document.documentElement.style.removeProperty('--rail-h');
});

function installMatchMedia(matches: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: () => ({
      matches,
      media: '(max-width: 799px)',
      addEventListener() {},
      removeEventListener() {},
    }),
  });
}

describe('rail height', () => {
  it('measures the rail into --rail-h and keeps it in step with resizes', () => {
    const rail = document.createElement('nav');
    document.body.appendChild(rail);
    const state: { cb: Cb | null } = { cb: null };
    let disconnected = false;
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
      constructor(cb: Cb) {
        state.cb = cb;
      }
      observe() {}
      disconnect() {
        disconnected = true;
      }
    };
    const stop = observeRailHeight(rail);
    // jsdom reports zero, and a zero height leaves the variable unset.
    expect(document.documentElement.style.getPropertyValue('--rail-h')).toBe('');
    state.cb?.([{ contentRect: { height: 84 } }]);
    expect(document.documentElement.style.getPropertyValue('--rail-h')).toBe('84px');
    state.cb?.([{ contentRect: { height: 92.4 } }]);
    expect(document.documentElement.style.getPropertyValue('--rail-h')).toBe('92px');
    stop();
    expect(disconnected).toBe(true);
    expect(document.documentElement.style.getPropertyValue('--rail-h')).toBe('');
  });

  it('AppShell wires the rail to the observer only while it is the phone bar', () => {
    installMatchMedia(true);
    const observers: Cb[] = [];
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
      constructor(cb: Cb) {
        observers.push(cb);
      }
      observe() {}
      disconnect() {}
    };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MotionProvider>
          <MemoryRouter>
            <AppShell>{null}</AppShell>
          </MemoryRouter>
        </MotionProvider>
      </QueryClientProvider>,
    );
    expect(observers.length).toBeGreaterThan(0);
    observers[observers.length - 1]?.([{ contentRect: { height: 96 } }]);
    expect(document.documentElement.style.getPropertyValue('--rail-h')).toBe('96px');
    delete (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
  });

  it('leaves --rail-h unset when the rail is the desktop sidebar', () => {
    installMatchMedia(false);
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
      observe() {}
      disconnect() {}
    };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MotionProvider>
          <MemoryRouter>
            <AppShell>{null}</AppShell>
          </MemoryRouter>
        </MotionProvider>
      </QueryClientProvider>,
    );
    expect(document.documentElement.style.getPropertyValue('--rail-h')).toBe('');
    delete (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
  });
});
