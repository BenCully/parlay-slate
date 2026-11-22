import { useEffect, useRef } from 'react';
import styles from '../styles/ui.module.css';
import { mountStage } from './stage-scene';

const TICKER = ['−150', '+120', 'O 47.5', '−110', 'ML 60%', '−220', '+105', 'U 8.5', '−175', '+140'];

/** Three.js night field. Pointer streamers sit behind the slate. */
export function Stage() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    return mountStage(canvas);
  }, []);

  return (
    <div className={styles.stage} aria-hidden="true">
      <canvas ref={canvasRef} className={styles.webgl} />
      <div className={styles.ticker}>
        <span>{TICKER.concat(TICKER).join('    ·    ')}</span>
      </div>
      <div className={styles.grain} />
      <div className={styles.vignette} />
    </div>
  );
}
