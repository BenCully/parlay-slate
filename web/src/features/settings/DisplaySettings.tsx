import { useEffect, useRef, useState } from 'react';
import { useBootstrap } from '../../app/AppShell';
import { formatRailClock } from '../../app/rail-clock';
import { Button } from '../../components/Button';
import { Field, fieldControlClass } from '../../components/Field';
import { Skeleton } from '../../components/Skeleton';
import { StateView } from '../../components/StateView';
import { TabBar } from '../../components/TabBar';
import { fadeRise } from '../../motion/animate';
import type { MotionSetting, ResolvedMotion } from '../../motion/preferences';
import { useMotion } from '../../motion/preferences';
import shell from '../../styles/ui.module.css';
import {
  clearTimeSetting,
  readTimeSetting,
  savedClock,
  type TimeSetting,
  viewerTimeZone,
  writeTimeSetting,
} from '../format';
import { type Density, type TransparencySetting, useDisplayPrefs } from './display-prefs';
import styles from './settings.module.css';

// Diagnostics ride the shared CapabilitiesDto contract (optional field);
// read them straight off the bootstrap payload.

function MotionPreview({ resolved, paused }: { resolved: ResolvedMotion; paused: boolean }) {
  const previewRef = useRef<HTMLDivElement | null>(null);
  const [replays, setReplays] = useState(0);

  useEffect(() => {
    if (previewRef.current) fadeRise(previewRef.current, resolved, 0, paused);
  }, [resolved, paused, replays]);

  return (
    <div className={styles.previewRow}>
      <div ref={previewRef} data-glass="" className={styles.motionPreview}>
        <span className="sr">Motion preview</span>
      </div>
      <Button variant="ghost" onClick={() => setReplays((count) => count + 1)}>
        Replay motion preview
      </Button>
    </div>
  );
}

export function SettingsPage() {
  const boot = useBootstrap();
  const motion = useMotion();
  const display = useDisplayPrefs();
  const [zone, setZone] = useState<TimeSetting>(readTimeSetting);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let timer = 0;
    const tick = () => {
      setNow(new Date());
      timer = window.setTimeout(tick, 1000 - (Date.now() % 1000));
    };
    timer = window.setTimeout(tick, 1000 - (Date.now() % 1000));
    return () => window.clearTimeout(timer);
  }, []);

  if (boot.isPending) return <Skeleton variant="form" label="Loading status." />;
  if (boot.isError || !boot.data)
    return (
      <StateView
        kind="error"
        title="The API is disconnected."
        body="Start it with npm run dev:web or npm run web."
        action={
          <Button variant="ghost" onClick={() => void boot.refetch()}>
            Try again
          </Button>
        }
      />
    );

  const caps = boot.data;
  const diagnostics = caps.diagnostics;
  const clockZone = zone === 'local' ? viewerTimeZone() : 'America/New_York';
  const storageValue = diagnostics?.dataRootName ? `${caps.storage} · ${diagnostics.dataRootName}` : caps.storage;
  const oddsNewest = diagnostics?.oddsCacheNewestAt
    ? savedClock(diagnostics.oddsCacheNewestAt, clockZone)
    : 'No cached prices yet';
  const espnNewest = diagnostics?.espnCacheNewestAt
    ? savedClock(diagnostics.espnCacheNewestAt, clockZone)
    : 'No cached data yet';
  const reviewReady = caps.actions.includes('review');

  const resetDisplayPreferences = () => {
    motion.setSetting('system');
    motion.setPaused(false);
    display.setTransparency('system');
    display.setDensity('comfortable');
    clearTimeSetting();
    setZone('et');
  };

  return (
    <section>
      <h1 className={shell.pageTitle}>Settings</h1>
      <p className={`${shell.help} ${styles.intro}`}>
        This page does not call a book or a model, and it does not edit server credentials or the terminal settings
        file.
      </p>
      <div className={styles.groups}>
        <section className={styles.group} data-pane="">
          <h2>Display</h2>
          <Field label="Display times">
            <select
              className={fieldControlClass}
              data-glass="sunken"
              value={zone}
              aria-label="Display times"
              onChange={(event) => {
                const value = event.target.value as TimeSetting;
                setZone(value);
                writeTimeSetting(value);
              }}
            >
              <option value="et">Eastern time, the slate day</option>
              <option value="local">Local time, display only</option>
            </select>
          </Field>
          <p className={styles.timePreview}>
            Current time: <time dateTime={now.toISOString()}>{formatRailClock(now, clockZone)}</time>
          </p>
          <div className={styles.control}>
            <p className={styles.controlLabel}>Transparency</p>
            <TabBar
              variant="segment"
              label="Transparency"
              value={display.transparencySetting}
              options={[
                { value: 'system', label: 'System' },
                { value: 'reduced', label: 'Reduced' },
                { value: 'full', label: 'Full' },
              ]}
              onChange={(value) => display.setTransparency(value as TransparencySetting)}
            />
          </div>
          <div className={styles.control}>
            <p className={styles.controlLabel}>Density</p>
            <TabBar
              variant="segment"
              label="Density"
              value={display.density}
              options={[
                { value: 'comfortable', label: 'Comfortable' },
                { value: 'compact', label: 'Compact' },
              ]}
              onChange={(value) => display.setDensity(value as Density)}
            />
          </div>
          <p className={shell.help}>
            Browser only. Transparency, density, and display times stay in this browser. They do not change the server,
            a run, or the terminal settings.
          </p>
          <div>
            <Button variant="ghost" onClick={resetDisplayPreferences}>
              Reset display preferences
            </Button>
          </div>
        </section>
        <section className={styles.group} data-pane="">
          <h2>Motion</h2>
          <TabBar
            variant="segment"
            label="Motion"
            value={motion.setting}
            options={[
              { value: 'system', label: 'System' },
              { value: 'reduced', label: 'Reduced' },
              { value: 'full', label: 'Full' },
            ]}
            onChange={(value) => motion.setSetting(value as MotionSetting)}
          />
          <div className={styles.pauseRow}>
            <Button variant="ghost" aria-pressed={motion.paused} onClick={motion.togglePaused}>
              {motion.paused ? 'Paused' : 'Pause'}
            </Button>
            <p className={shell.help}>
              Pause stops the moving highlights for this visit. It does not stop a run. Press it again to turn them back
              on.
            </p>
          </div>
          <MotionPreview resolved={motion.resolved} paused={motion.paused} />
        </section>
        <section className={styles.group} data-pane="">
          <h2>Setup</h2>
          <details className={styles.details}>
            <summary>Diagnostics</summary>
            <dl className={styles.diagnostics}>
              <dt>Storage</dt>
              <dd>{storageValue}</dd>
              {diagnostics ? (
                <>
                  <dt>Odds cache newest</dt>
                  <dd>{oddsNewest}</dd>
                  <dt>ESPN cache newest</dt>
                  <dd>{espnNewest}</dd>
                </>
              ) : null}
              <dt>Review database</dt>
              <dd>{reviewReady ? 'Ready' : 'Off'}</dd>
              <dt>Active run</dt>
              <dd className={caps.activeRunId ? styles.monoId : undefined}>{caps.activeRunId ?? 'None'}</dd>
              <dt>Latest run</dt>
              <dd className={caps.latestRunId ? styles.monoId : undefined}>{caps.latestRunId ?? 'None'}</dd>
              <dt>Curl for BetMGM</dt>
              <dd>{caps.curl}</dd>
              <dt>Playwright</dt>
              <dd>{caps.playwright}</dd>
              <dt>Models</dt>
              <dd>
                <ul className={styles.modelList}>
                  {caps.models.map((model) => (
                    <li key={model.id}>
                      {model.label}: {model.configured ? 'configured' : `missing ${model.missing.join(', ')}`}
                    </li>
                  ))}
                </ul>
              </dd>
            </dl>
          </details>
        </section>
      </div>
    </section>
  );
}
