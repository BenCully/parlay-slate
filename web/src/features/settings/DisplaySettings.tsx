import { useEffect, useRef, useState } from 'react';
import { useBootstrap } from '../../app/AppShell';
import { formatRailClock } from '../../app/rail-clock';
import { Badge } from '../../components/Badge';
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
import { useDeveloperMode } from './developer-mode';
import { type Density, type TransparencySetting, useDisplayPrefs } from './display-prefs';
import styles from './settings.module.css';
import { developerModeAvailable } from './ui-lab-gate';

// Diagnostics ride the shared CapabilitiesDto contract (optional field);
// read them straight off the bootstrap payload.

function MotionPreview({
  setting,
  resolved,
  paused,
}: {
  setting: MotionSetting;
  resolved: ResolvedMotion;
  paused: boolean;
}) {
  const previewRef = useRef<HTMLDivElement | null>(null);
  const [replays, setReplays] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: replays is the replay trigger incremented by the Replay preview button
  useEffect(() => {
    if (previewRef.current) fadeRise(previewRef.current, resolved, 0, paused);
  }, [resolved, paused, replays]);

  const caption =
    resolved === 'reduced'
      ? 'Previewing: Reduced motion — highlights do not move.'
      : setting === 'system'
        ? 'Previewing: Full motion (System resolves to Full on this device).'
        : 'Previewing: Full motion.';

  return (
    <div className={styles.motionPreviewWrap}>
      <div ref={previewRef} data-glass="" className={styles.motionPreview} aria-hidden="true">
        <p className={styles.previewTitle}>Sample highlight</p>
        <p>First preview line.</p>
        <p>Second preview line.</p>
      </div>
      <div className={styles.previewRow}>
        <p className={styles.previewCaption}>{caption}</p>
        <Button variant="ghost" onClick={() => setReplays((count) => count + 1)}>
          Replay motion preview
        </Button>
      </div>
    </div>
  );
}

function BankrollField({ bankroll, onBankroll }: { bankroll: number; onBankroll: (value: number) => void }) {
  const [text, setText] = useState(() => String(bankroll));
  return (
    <Field label="Bankroll">
      <input
        className={fieldControlClass}
        data-glass="sunken"
        type="text"
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        aria-label="Bankroll"
        value={text}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          const parsed = Number(next);
          if (Number.isFinite(parsed) && parsed > 0) onBankroll(parsed);
        }}
        onBlur={() => {
          const parsed = Number(text);
          if (!Number.isFinite(parsed) || parsed <= 0) {
            onBankroll(100);
            setText('100');
            return;
          }
          onBankroll(parsed);
          setText(String(parsed));
        }}
      />
    </Field>
  );
}

export function SettingsPage() {
  const boot = useBootstrap();
  const motion = useMotion();
  const display = useDisplayPrefs();
  const [developerMode, setDeveloperMode] = useDeveloperMode();
  const offerDeveloperMode = developerModeAvailable();
  const [zone, setZone] = useState<TimeSetting>(readTimeSetting);
  const [now, setNow] = useState(() => new Date());
  const [resetNotice, setResetNotice] = useState('');

  useEffect(() => {
    let timer = 0;
    const tick = () => {
      setNow(new Date());
      timer = window.setTimeout(tick, 1000 - (Date.now() % 1000));
    };
    timer = window.setTimeout(tick, 1000 - (Date.now() % 1000));
    return () => window.clearTimeout(timer);
  }, []);

  const clockZone = zone === 'local' ? viewerTimeZone() : 'America/New_York';
  const caps = boot.data;
  const diagnostics = caps?.diagnostics;
  const storageValue = caps?.storage === 'ready' ? 'Ready' : 'Unavailable';
  const oddsNewest = diagnostics?.oddsCacheNewestAt
    ? savedClock(diagnostics.oddsCacheNewestAt, clockZone)
    : 'No cached prices yet';
  const espnNewest = diagnostics?.espnCacheNewestAt
    ? savedClock(diagnostics.espnCacheNewestAt, clockZone)
    : 'No cached data yet';
  const reviewReady = caps?.actions.includes('review') ?? false;

  const resetPreferences = () => {
    motion.setSetting('system');
    motion.setPaused(false);
    display.setTransparency('system');
    display.setDensity('comfortable');
    clearTimeSetting();
    setZone('et');
    setResetNotice(
      'Preferences reset: Eastern time, System transparency, Comfortable density, System motion, motion on.',
    );
  };

  return (
    <section>
      <h1 className={shell.pageTitle}>Settings</h1>
      <p className={`${shell.help} ${styles.intro}`}>
        Display and motion preferences for this browser only. They apply immediately, are saved in this browser, and do
        not change the server, a run, or the terminal settings file.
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
              <option value="et">Eastern Time (slate day)</option>
              <option value="local">Local time (this device)</option>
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
              semantics="radio"
              value={display.transparencySetting}
              options={[
                { value: 'system', label: 'System' },
                { value: 'reduced', label: 'Reduced' },
                { value: 'full', label: 'Full' },
              ]}
              onChange={(value) => display.setTransparency(value as TransparencySetting)}
            />
            <p className={shell.help}>
              System follows your operating system. On this device it currently resolves to{' '}
              {display.resolvedTransparency === 'reduced' ? 'Reduced transparency' : 'Full transparency'}.
            </p>
          </div>
          <div className={styles.control}>
            <p className={styles.controlLabel}>Density</p>
            <TabBar
              variant="segment"
              label="Density"
              semantics="radio"
              value={display.density}
              options={[
                { value: 'comfortable', label: 'Comfortable' },
                { value: 'compact', label: 'Compact' },
              ]}
              onChange={(value) => display.setDensity(value as Density)}
            />
            <p className={shell.help}>Compact tightens spacing. Controls stay at least 44px tall.</p>
          </div>
          <BankrollField bankroll={display.bankroll} onBankroll={display.setBankroll} />
          <label className={shell.check}>
            <input
              type="checkbox"
              role="switch"
              aria-checked={display.kelly}
              checked={display.kelly}
              onChange={(event) => display.setKelly(event.target.checked)}
            />
            Suggested stake
          </label>
          <p className={shell.help}>
            Quarter-Kelly using the model check as if it were the true chance. Off unless you turn it on. It is not
            saved with a run.
          </p>
        </section>
        <section className={styles.group} data-pane="">
          <h2>Motion</h2>
          <TabBar
            variant="segment"
            label="Motion"
            semantics="radio"
            value={motion.setting}
            options={[
              { value: 'system', label: 'System' },
              { value: 'reduced', label: 'Reduced' },
              { value: 'full', label: 'Full' },
            ]}
            onChange={(value) => motion.setSetting(value as MotionSetting)}
          />
          <p className={shell.help}>
            Reduced turns off animation. System currently resolves to{' '}
            {motion.resolved === 'reduced' ? 'Reduced' : 'Full'} motion on this device.
          </p>
          <div className={styles.pauseRow}>
            <Button variant="ghost" aria-pressed={motion.paused} onClick={motion.togglePaused}>
              {motion.paused ? 'Resume motion highlights' : 'Pause motion highlights'}
            </Button>
            <p className={shell.help}>Pause stops motion highlights for this visit only. It does not stop a run.</p>
          </div>
          <MotionPreview setting={motion.setting} resolved={motion.resolved} paused={motion.paused} />
        </section>
        <div className={styles.resetRow}>
          <Button variant="ghost" onClick={resetPreferences}>
            Reset display, motion, and time preferences
          </Button>
          <p className="sr" aria-live="polite">
            {resetNotice}
          </p>
        </div>
        {offerDeveloperMode ? (
          <section className={styles.group} data-pane="">
            <h2>Developer</h2>
            <label className={shell.check}>
              <input
                type="checkbox"
                role="switch"
                aria-checked={developerMode}
                checked={developerMode}
                onChange={(event) => setDeveloperMode(event.target.checked)}
              />
              Developer mode
            </label>
            <p className={shell.help}>
              Shows the UI lab in Utilities on this browser. It starts off, and it does not change a run.
            </p>
          </section>
        ) : null}
        <section className={styles.group} data-pane="">
          <h2>Diagnostics</h2>
          {boot.isPending && !caps ? (
            <Skeleton label="Loading diagnostics." />
          ) : !caps ? (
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
          ) : (
            <>
              <div className={styles.diagnosticsMeta}>
                <p className={styles.checked}>Checked {savedClock(caps.serverTime, clockZone)}</p>
                <Button variant="ghost" onClick={() => void boot.refetch()}>
                  Refresh
                </Button>
              </div>
              <dl className={styles.diagnostics}>
                <dt>Storage</dt>
                <dd>
                  <Badge size="sm">{storageValue}</Badge>
                  {diagnostics?.dataRootName ? ` · ${diagnostics.dataRootName}` : null}
                </dd>
                {diagnostics ? (
                  <>
                    <dt>Odds cache newest</dt>
                    <dd>{oddsNewest}</dd>
                    <dt>ESPN cache newest</dt>
                    <dd>{espnNewest}</dd>
                  </>
                ) : null}
                <dt>Review database</dt>
                <dd>
                  <Badge size="sm">{reviewReady ? 'Ready' : 'Not found'}</Badge>
                </dd>
                <dt>Active run</dt>
                <dd>
                  {caps.activeRunId ? (
                    <a className={styles.monoId} href={`/runs/${caps.activeRunId}`}>
                      {caps.activeRunId}
                    </a>
                  ) : (
                    'None'
                  )}
                </dd>
                <dt>Latest run</dt>
                <dd>
                  {caps.latestRunId ? (
                    <a className={styles.monoId} href={`/runs/${caps.latestRunId}`}>
                      {caps.latestRunId}
                    </a>
                  ) : (
                    'None'
                  )}
                </dd>
                <dt>Curl for BetMGM</dt>
                <dd>
                  <Badge size="sm">{caps.curl === 'present' ? 'Found' : 'Not found'}</Badge>
                </dd>
                <dt>Playwright</dt>
                <dd>
                  <Badge size="sm">{caps.playwright === 'present' ? 'Found' : 'Not found'}</Badge>
                </dd>
                <dt>Models</dt>
                <dd>
                  <ul className={styles.modelList}>
                    {caps.models.map((model) => (
                      <li key={model.id}>
                        {model.configured
                          ? `${model.label} — configured.`
                          : model.missing.length > 0
                            ? `${model.label} — not configured. Missing ${model.missing.join(', ')} in .env; restart the server after editing.`
                            : `${model.label} — not configured.`}
                      </li>
                    ))}
                  </ul>
                </dd>
              </dl>
            </>
          )}
        </section>
      </div>
    </section>
  );
}
