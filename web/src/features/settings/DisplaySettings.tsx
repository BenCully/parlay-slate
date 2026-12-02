import { useState } from 'react';
import type { MotionSetting } from '../../motion/preferences';
import { useMotion } from '../../motion/preferences';
import { Button } from '../../components/Button';
import { SegmentedControl } from '../../components/SegmentedControl';
import { Skeleton } from '../../components/Skeleton';
import shell from '../../styles/ui.module.css';
import { useBootstrap } from '../../app/AppShell';
import styles from './settings.module.css';

export function SettingsPage() {
  const boot = useBootstrap();
  const motion = useMotion();
  const [zone, setZone] = useState(localStorage.getItem('parlay-time') === 'local' ? 'local' : 'et');
  if (boot.isPending) return <Skeleton variant="form" label="Loading status." />;
  if (!boot.data) return <p>Waiting for the local API.</p>;
  return (
    <section>
      <h1 className={shell.pageTitle}>Settings</h1>
      <p className={shell.help}>This page does not call a book or a model, and it does not edit server credentials or the terminal settings file.</p>
      <div className={styles.groups}>
        <section className={styles.group} data-pane="">
          <h2>Display</h2>
          <label className={shell.field}>Display times
            <select data-glass="sunken" value={zone} aria-label="Display times" onChange={(event) => {
              const value = event.target.value;
              setZone(value);
              localStorage.setItem('parlay-time', value);
            }}>
              <option value="et">Eastern time, the slate day</option>
              <option value="local">Local time, display only</option>
            </select>
          </label>
        </section>
        <section className={styles.group} data-pane="">
          <h2>Motion</h2>
          <SegmentedControl
            label="Motion"
            value={motion.setting}
            options={[
              { value: 'system', label: 'System' },
              { value: 'reduced', label: 'Reduced' },
              { value: 'full', label: 'Full' },
            ]}
            onChange={(value) => motion.setSetting(value as MotionSetting)}
          />
          <div className={styles.checks}>
            <label className={shell.check}>
              <input type="checkbox" checked={motion.threeD} onChange={(event) => motion.setThreeD(event.target.checked)} />
              3D visuals
            </label>
          </div>
          <div className={styles.pauseRow}>
            <Button variant="ghost" aria-pressed={motion.paused} onClick={motion.togglePaused}>{motion.paused ? 'Paused' : 'Pause'}</Button>
            <p className={shell.help}>Pause stops the moving highlights and the 3D scene for this visit. It does not stop a run. Press it again to turn them back on.</p>
          </div>
        </section>
        <section className={styles.group} data-pane="">
          <h2>Setup</h2>
          <details className={styles.details}>
            <summary>Diagnostics</summary>
            <p>Storage: {boot.data.storage}. Curl for BetMGM: {boot.data.curl}.</p>
            <p>Active run: {boot.data.activeRunId ?? 'none'}.</p>
            <ul>
              {boot.data.models.map((model) => <li key={model.id}>{model.label}: {model.configured ? 'configured' : `missing ${model.missing.join(', ')}`}</li>)}
            </ul>
          </details>
        </section>
      </div>
    </section>
  );
}
