import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SceneState } from './contract';
import { mountScene } from './runtime';

type FakeControl = {
  constructed: number;
  renders: number;
  disposed: number;
  pixelRatio: number;
  width: number;
  height: number;
  throwOnCreate: boolean;
  nullContext: boolean;
  lost: boolean;
};

function control() {
  return (globalThis as unknown as { __sceneFake: FakeControl }).__sceneFake;
}

vi.mock('three', async () => {
  const actual = await vi.importActual<typeof import('three')>('three');
  class FakeRenderer {
    domElement: HTMLCanvasElement;
    constructor(options: { canvas: HTMLCanvasElement }) {
      this.domElement = options.canvas;
      const stats = (globalThis as { __sceneFake?: FakeControl }).__sceneFake;
      if (!stats) throw new Error('Fake renderer was not initialized');
      stats.constructed += 1;
      if (stats.throwOnCreate) throw new Error('WebGL unavailable');
    }
    setPixelRatio(value: number) {
      control().pixelRatio = value;
    }
    setSize(width: number, height: number) {
      control().width = width;
      control().height = height;
    }
    setClearColor() {}
    render() {
      control().renders += 1;
    }
    dispose() {
      control().disposed += 1;
    }
    getContext() {
      const stats = control();
      if (stats.nullContext || stats.lost) return stats.nullContext ? null : { isContextLost: () => true };
      return { isContextLost: () => false };
    }
  }
  return { ...actual, WebGLRenderer: FakeRenderer };
});

function sceneState(overrides: Partial<SceneState> = {}): SceneState {
  const { motion, ...rest } = overrides;
  return {
    mode: 'sport',
    sport: 'football',
    ticket: null,
    selectedLegId: null,
    motion: { mode: 'full', paused: false, enabled: true, ...motion },
    quality: 'desktop',
    introToken: 0,
    resetToken: 0,
    yawSteps: 0,
    seed: 1,
    ...rest,
  };
}

describe('mountScene', () => {
  const frames: FrameRequestCallback[] = [];
  let now = 0;

  beforeEach(() => {
    now = 0;
    frames.length = 0;
    (globalThis as unknown as { __sceneFake: FakeControl }).__sceneFake = {
      constructed: 0,
      renders: 0,
      disposed: 0,
      pixelRatio: 0,
      width: 0,
      height: 0,
      throwOnCreate: false,
      nullContext: false,
      lost: false,
    };
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function canvas() {
    return document.createElement('canvas');
  }

  it('reports a missing WebGL context and can dispose twice', () => {
    control().throwOnCreate = true;
    const reasons: string[] = [];
    let ready = false;
    const handle = mountScene(canvas(), sceneState(), {
      onFailure: (reason) => reasons.push(reason),
      onSelectLeg: () => {},
      onReady: () => {
        ready = true;
      },
    });
    expect(reasons).toEqual(['WebGL unavailable']);
    expect(ready).toBe(false);
    expect(frames).toHaveLength(0);
    expect(() => {
      handle.setState(sceneState());
      handle.resize(10, 10, 1);
      handle.dispose();
      handle.dispose();
    }).not.toThrow();
  });

  it('reports a null context and a lost context', () => {
    control().nullContext = true;
    const reasons: string[] = [];
    const hooks = {
      onFailure: (reason: string) => reasons.push(reason),
      onSelectLeg: () => {},
      onReady: () => {},
    };
    const missing = mountScene(canvas(), sceneState({ motion: { mode: 'reduced', paused: false, enabled: true } }), hooks);
    expect(reasons.at(-1)).toBe('WebGL context missing');
    missing.dispose();

    control().nullContext = false;
    control().lost = false;
    reasons.length = 0;
    const element = canvas();
    const handle = mountScene(element, sceneState({ motion: { mode: 'reduced', paused: false, enabled: true } }), hooks);
    expect(reasons).toEqual([]);
    element.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    expect(reasons).toEqual(['WebGL context lost']);
    expect(() => handle.dispose()).not.toThrow();
    expect(control().disposed).toBeGreaterThan(0);
  });

  it('does not schedule a looping render when reduced or paused', () => {
    const reduced = mountScene(canvas(), sceneState({ motion: { mode: 'reduced', paused: false, enabled: true } }), {
      onFailure: () => {},
      onSelectLeg: () => {},
      onReady: () => {},
    });
    expect(frames).toHaveLength(0);
    expect(control().renders).toBe(1);
    reduced.setState(sceneState({
      motion: { mode: 'reduced', paused: false, enabled: true },
      yawSteps: 2,
    }));
    reduced.resize(240, 120, 1.25);
    expect(frames).toHaveLength(0);
    expect(control().pixelRatio).toBe(1.25);
    expect(control().width).toBe(240);
    expect(control().height).toBe(120);
    reduced.dispose();
    reduced.dispose();

    frames.length = 0;
    const paused = mountScene(canvas(), sceneState({ motion: { mode: 'full', paused: true, enabled: true } }), {
      onFailure: () => {},
      onSelectLeg: () => {},
      onReady: () => {},
    });
    expect(frames).toHaveLength(0);
    paused.setState(sceneState({ motion: { mode: 'full', paused: true, enabled: true }, introToken: 3 }));
    expect(frames).toHaveLength(0);
    paused.dispose();
  });

  it('runs a full intro and then stops requesting frames', () => {
    let ready = 0;
    const handle = mountScene(canvas(), sceneState(), {
      onFailure: () => {
        throw new Error('unexpected failure');
      },
      onSelectLeg: () => {},
      onReady: () => {
        ready += 1;
      },
    });
    expect(ready).toBe(1);
    handle.setState(sceneState({ introToken: 1 }));
    expect(frames.length).toBeGreaterThan(0);
    let guard = 0;
    while (frames.length > 0 && guard < 40) {
      const callback = frames.shift();
      now += 50;
      callback?.(now);
      guard += 1;
    }
    expect(guard).toBeLessThan(40);
    expect(frames).toHaveLength(0);
    const renders = control().renders;
    handle.setState(sceneState({ introToken: 1 }));
    expect(frames).toHaveLength(0);
    expect(control().renders).toBeGreaterThanOrEqual(renders);
    handle.dispose();
    const pending = frames.splice(0, frames.length);
    for (const callback of pending) callback(now + 50);
    expect(frames).toHaveLength(0);
    expect(control().disposed).toBe(1);
  });
});
