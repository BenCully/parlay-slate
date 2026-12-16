import { useEffect, useState } from 'react';
import { nextOrbTint, orbTintHex, orbTintName } from './rail-orb';
import { displayTimeZone } from '../features/format';
import { formatRailClock } from './rail-clock';
import styles from '../styles/ui.module.css';

/** Three stacked tabs, including the 4px gaps between them. */
export const RAIL_WIDGET_HEIGHT = 44 * 3 + 4 * 2;

/** Still glass orb and clock. Touch steps the tint. There is no WebGL scene. */
export function RailWidget() {
  const [now, setNow] = useState(() => new Date());
  const [tint, setTint] = useState(0);

  useEffect(() => {
    let timer = 0;
    const tick = () => {
      setNow(new Date());
      timer = window.setTimeout(tick, 1000 - (Date.now() % 1000));
    };
    timer = window.setTimeout(tick, 1000 - (Date.now() % 1000));
    return () => window.clearTimeout(timer);
  }, []);

  const zone = displayTimeZone();
  const clock = formatRailClock(now, zone);
  const tintName = orbTintName(tint);

  return (
    <div className={styles.railWidget} data-pane="" style={{ height: RAIL_WIDGET_HEIGHT }}>
      <div className={styles.railStage}>
        <OrbStill color={orbTintHex(tint)} />
      </div>
      <button
        type="button"
        className={styles.railTouch}
        aria-label={`${tintName === 'glass' ? 'Glass orb' : `${tintName} glass orb`}. Touch to change its color.`}
        onClick={() => setTint((index) => nextOrbTint(index))}
      />
      <time className={styles.railClock} dateTime={now.toISOString()}>
        {clock}
      </time>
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
      <ellipse
        cx="78"
        cy="58"
        rx="34"
        ry="10"
        fill="none"
        stroke={color}
        strokeOpacity="0.35"
        transform="rotate(-28 78 58)"
      />
      <ellipse
        cx="122"
        cy="70"
        rx="40"
        ry="11"
        fill="none"
        stroke={color}
        strokeOpacity="0.28"
        transform="rotate(24 122 70)"
      />
      <circle cx="100" cy="62" r="28" fill="url(#rail-orb-still)" stroke="rgba(243,247,250,0.7)" strokeWidth="1.4" />
    </svg>
  );
}
