import { useEffect, useMemo, useRef, useState } from 'react';
import type { MountScene, SceneHostProps, SceneState } from './contract';
import { SportFallback } from './fallback';
import styles from './host.module.css';

type Handle = ReturnType<MountScene>;

/** Lazy scene slot. Readable UI does not wait on this, and 3D off never imports the runtime. */
export function SceneHost(props: SceneHostProps) {
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(props.presentation !== 'collapsed');
  const [introToken, setIntroToken] = useState(0);
  const [resetToken, setResetToken] = useState(0);
  const [yawSteps, setYawSteps] = useState(0);
  const [hidden, setHidden] = useState(typeof document !== 'undefined' && document.hidden);
  const [offscreen, setOffscreen] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hostRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<Handle | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    setOpen(props.presentation !== 'collapsed');
  }, [props.presentation]);

  useEffect(() => {
    const onVis = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  useEffect(() => {
    if (props.motion.enabled) setFailed(false);
  }, [props.motion.enabled]);

  const active = props.motion.enabled && open && !failed;
  const state = useMemo<SceneState>(() => ({
    mode: props.mode,
    sport: props.sport,
    ticket: props.ticket,
    selectedLegId: props.selectedLegId,
    motion: {
      mode: props.motion.mode,
      enabled: props.motion.enabled,
      paused: props.motion.paused || hidden || offscreen,
    },
    quality: props.quality,
    introToken,
    resetToken,
    yawSteps,
    seed: 1,
  }), [
    props.mode,
    props.sport,
    props.ticket,
    props.selectedLegId,
    props.motion.mode,
    props.motion.enabled,
    props.motion.paused,
    props.quality,
    hidden,
    offscreen,
    introToken,
    resetToken,
    yawSteps,
  ]);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    if (!active) {
      setReady(false);
      return undefined;
    }
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return undefined;
    let disposed = false;
    let handle: Handle | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let intersectionObserver: IntersectionObserver | null = null;
    const resize = () => {
      const rect = stage.getBoundingClientRect();
      const width = Math.max(1, Math.floor(rect.width));
      const height = Math.max(1, Math.floor(rect.height));
      const cap = stateRef.current.quality === 'mobile' ? 1 : 1.5;
      const pixelRatio = Math.min(window.devicePixelRatio || 1, cap);
      handle?.resize(width, height, pixelRatio);
    };
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => resize());
      resizeObserver.observe(stage);
    }
    if (typeof IntersectionObserver !== 'undefined') {
      intersectionObserver = new IntersectionObserver((entries) => {
        setOffscreen(!entries.some((entry) => entry.isIntersecting));
      });
      intersectionObserver.observe(stage);
    }
    void import('./runtime').then((mod) => {
      if (disposed) return;
      try {
        handle = mod.mountScene(canvas, stateRef.current, {
          onFailure: (reason) => {
            if (disposed) return;
            setFailed(true);
            propsRef.current.onFailure?.(reason);
          },
          onSelectLeg: (legId) => propsRef.current.onSelectLeg?.(legId),
          onReady: () => {
            if (disposed) return;
            setReady(true);
            propsRef.current.onReady?.();
          },
        });
        handleRef.current = handle;
        resize();
      } catch (error) {
        setFailed(true);
        propsRef.current.onFailure?.(error instanceof Error ? error.message : 'Scene failed');
      }
    }).catch((error: unknown) => {
      if (disposed) return;
      setFailed(true);
      propsRef.current.onFailure?.(error instanceof Error ? error.message : 'Scene failed to load');
    });
    return () => {
      disposed = true;
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
      handle?.dispose();
      handleRef.current = null;
      setReady(false);
    };
  }, [active]);

  useEffect(() => {
    handleRef.current?.setState(state);
  }, [state]);

  const showCanvas = active;
  const collapsedClosed = props.presentation === 'collapsed' && !open;
  return (
    <section
      ref={hostRef}
      className={styles.host}
      data-pane=""
      data-scene=""
      data-collapsed={collapsedClosed ? '' : undefined}
      aria-label={props.mode === 'ticket' ? 'Ticket scene' : 'Sport showcase'}
      data-scene-ready={ready ? 'yes' : 'no'}
      data-scene-failed={failed ? 'yes' : 'no'}
    >
      {collapsedClosed ? null : (
        <div className={styles.stage} ref={stageRef}>
          {!showCanvas || !ready ? (
            <div className={styles.fallback}>
              <SportFallback sport={props.sport} mode={props.mode} ticket={props.ticket} />
            </div>
          ) : null}
          {showCanvas ? (
            <canvas
              ref={canvasRef}
              className={styles.canvas}
              aria-hidden={props.mode === 'ticket' ? undefined : true}
              aria-label={props.mode === 'ticket' ? 'Selected ticket diagram. The leg list next to this scene has the same selection.' : undefined}
            />
          ) : null}
        </div>
      )}
      <div className={styles.controls} hidden={props.presentation !== 'collapsed' && !showCanvas}>
        {props.presentation === 'collapsed' ? (
          <button
            type="button"
            className={styles.control}
            data-glass=""
            onClick={() => {
              if (open && !failed) {
                setOpen(false);
                return;
              }
              setFailed(false);
              setOpen(true);
            }}
          >
            {open && !failed ? 'Hide 3D preview' : 'Show 3D preview'}
          </button>
        ) : null}
        {showCanvas && props.mode === 'sport' ? (
          <button type="button" className={styles.control} data-glass="" onClick={() => setIntroToken((value) => value + 1)}>Play intro</button>
        ) : null}
        {showCanvas ? (
          <>
            <button type="button" className={styles.control} data-glass="" onClick={() => setYawSteps((value) => value - 1)}>Rotate left</button>
            <button type="button" className={styles.control} data-glass="" onClick={() => setYawSteps((value) => value + 1)}>Rotate right</button>
            <button type="button" className={styles.control} data-glass="" onClick={() => { setYawSteps(0); setResetToken((value) => value + 1); }}>Reset view</button>
          </>
        ) : null}
      </div>
    </section>
  );
}
