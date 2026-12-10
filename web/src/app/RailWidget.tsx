import { useEffect, useRef, useState } from 'react';
import type { RailScene } from '../three/rail-scene';
import { nextOrbTint, orbTintHex, orbTintName } from '../three/rail-orb';
import { useMotion } from '../motion/preferences';
import { displayTimeZone } from '../features/format';
import { formatRailClock, railClockName } from './rail-clock';
import styles from '../styles/ui.module.css';

/** Three stacked tabs, including the 4px gaps between them. */
export const RAIL_WIDGET_HEIGHT = 44 * 3 + 4 * 2;

export function RailWidget() {
  const { resolved, threeD, paused } = useMotion();
  const [now, setNow] = useState(() => new Date());
  const [hidden, setHidden] = useState(typeof document !== 'undefined' && document.hidden);
  const [offscreen, setOffscreen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [tint, setTint] = useState(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<RailScene | null>(null);
  const moving = threeD && !failed && resolved !== 'reduced' && !paused && !hidden && !offscreen;
  const movingRef = useRef(moving);
  movingRef.current = moving;

  useEffect(() => {
    let timer = 0;
    const tick = () => {
      setNow(new Date());
      timer = window.setTimeout(tick, 1000 - (Date.now() % 1000));
    };
    timer = window.setTimeout(tick, 1000 - (Date.now() % 1000));
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const onVis = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  useEffect(() => {
    if (!threeD) {
      setFailed(false);
      setReady(false);
    }
  }, [threeD]);

  useEffect(() => {
    if (!threeD || failed) return undefined;
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return undefined;
    let disposed = false;
    let scene: RailScene | null = null;
    let observer: ResizeObserver | null = null;
    let intersection: IntersectionObserver | null = null;
    const resize = () => {
      const rect = stage.getBoundingClientRect();
      scene?.resize(Math.max(1, Math.floor(rect.width)), Math.max(1, Math.floor(rect.height)), Math.min(window.devicePixelRatio || 1, 1.5));
    };
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => resize());
      observer.observe(stage);
    }
    if (typeof IntersectionObserver !== 'undefined') {
      intersection = new IntersectionObserver((entries) => {
        setOffscreen(!entries.some((entry) => entry.isIntersecting));
      });
      intersection.observe(stage);
    }
    void import('../three/rail-scene').then((mod) => {
      if (disposed) return;
      try {
        scene = mod.mountRailScene(canvas, {
          onReady: () => {
            if (!disposed) setReady(true);
          },
          onFailure: () => {
            if (!disposed) setFailed(true);
          },
        });
        sceneRef.current = scene;
        resize();
        scene.setMoving(movingRef.current);
      } catch {
        if (!disposed) setFailed(true);
      }
    }).catch(() => {
      if (!disposed) setFailed(true);
    });
    return () => {
      disposed = true;
      observer?.disconnect();
      intersection?.disconnect();
      scene?.dispose();
      sceneRef.current = null;
      setReady(false);
    };
  }, [threeD, failed]);

  useEffect(() => {
    sceneRef.current?.setMoving(moving);
  }, [moving]);

  useEffect(() => {
    sceneRef.current?.setTint(tint);
  }, [tint, ready]);

  const zone = displayTimeZone();
  const clock = formatRailClock(now, zone);
  const clockName = railClockName(zone, now);
  const showCanvas = threeD && !failed;
  const tintName = orbTintName(tint);

  return (
    <div className={styles.railWidget} data-pane="" style={{ height: RAIL_WIDGET_HEIGHT }}>
      <div className={styles.railStage} ref={stageRef}>
        {!showCanvas || !ready ? <OrbStill color={orbTintHex(tint)} /> : null}
        {showCanvas ? <canvas ref={canvasRef} className={styles.railCanvas} /> : null}
      </div>
      <button
        type="button"
        className={styles.railTouch}
        aria-label={`${tintName === 'glass' ? 'Glass orb' : `${tintName} glass orb`}. Touch to change its color.`}
        onClick={() => setTint((index) => nextOrbTint(index))}
      />
      <time className={styles.railClock} dateTime={now.toISOString()} aria-label={`Current time, ${clockName}`}>{clock}</time>
    </div>
  );
}

function OrbStill({ color }: { color: string }) {
  return (
    <svg className={styles.railStill} viewBox="0 0 200 140" aria-hidden="true">
      <defs>
        <radialGradient id="rail-orb-still" cx="42%" cy="38%" r="60%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.9" />
          <stop offset="42%" stopColor={color} stopOpacity="0.45" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="78" cy="58" rx="34" ry="10" fill="none" stroke={color} strokeOpacity="0.35" transform="rotate(-28 78 58)" />
      <ellipse cx="122" cy="70" rx="40" ry="11" fill="none" stroke={color} strokeOpacity="0.28" transform="rotate(24 122 70)" />
      <circle cx="100" cy="62" r="28" fill="url(#rail-orb-still)" stroke="rgba(243,247,250,0.7)" strokeWidth="1.4" />
    </svg>
  );
}
