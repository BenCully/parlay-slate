import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { NotFoundPage } from '../../app/NotFoundPage';
import { Button } from '../../components/Button';
import { FieldMark, FieldOverlay, FieldSwap, fieldResultsClass } from '../../components/FieldMark';
import shell from '../../styles/ui.module.css';
import { ResultsSwitch } from '../results/ResultsSwitch';
import { RunProgressPanel } from '../runs/RunProgress';
import { useDeveloperMode } from './developer-mode';
import styles from './ui-lab.module.css';
import { RetiredBars } from './ui-lab-bars';
import { showUiLab } from './ui-lab-gate';

const BUTTON_WAITS = [
  'Starting analysis',
  'Reading FanDuel',
  'Analyzing',
  'Rescanning…',
  'Fetching pending…',
  'Saving status…',
  'Validating…',
  'Signing in',
  'Creating account',
  'Sending code',
  'Confirming',
  'Resetting password',
  'Saving picture',
  'Removing picture',
  'Saving',
  'Changing password',
  'Disabling',
  'Verifying',
  'Starting setup',
] as const;

export const UI_LAB_LOADERS = [
  {
    id: 'field-default',
    group: 'Point field',
    label: 'Field mark, default',
    where: 'In use. Page wells and the Skeleton stand-in. About 168 by 64.',
  },
  {
    id: 'field-compact',
    group: 'Point field',
    label: 'Field mark, compact',
    where: 'In use. Analytics breakdown and sport calibration. About 48 pixels tall.',
  },
  {
    id: 'field-overlay',
    group: 'Point field',
    label: 'Field overlay',
    where: 'In use. Compare, while a comparison already on screen refetches.',
  },
  {
    id: 'field-swap',
    group: 'Point field',
    label: 'Field swap cross-fade',
    where: 'In use. Runs, analytics, user analytics, intelligence, and compare. About 180ms.',
  },
  {
    id: 'route-wait',
    group: 'Page waits',
    label: 'Lazy route wait',
    where: 'In use. Suspense fallback for Parlay intelligence, Compare, and User analytics.',
  },
  {
    id: 'route-wait-results',
    group: 'Page waits',
    label: 'Lazy route wait with results switch',
    where: 'In use. Suspense fallback for Analytics, Review, and a sport page.',
  },
  {
    id: 'bars-list',
    group: 'Retired grey bars',
    label: 'List bars',
    where: 'Removed. This was the default skeleton for lists and most pages.',
  },
  {
    id: 'bars-form',
    group: 'Retired grey bars',
    label: 'Form bars',
    where: 'Removed. Shorter bar stack used for forms.',
  },
  {
    id: 'bars-slate',
    group: 'Retired grey bars',
    label: 'Slate bars',
    where: 'Removed. Held the board shape: title, context, tabs, group head, rows.',
  },
  {
    id: 'bars-compare',
    group: 'Retired grey bars',
    label: 'Compare cards',
    where: 'Removed. Two comparison cards, each with a pill, a note, and two sides.',
  },
  {
    id: 'bars-scene',
    group: 'Retired grey bars',
    label: 'Scene bar',
    where: 'Never mounted. The stylesheet had a 96-pixel scene bar and no screen used it.',
  },
  {
    id: 'run-progress',
    group: 'Run status',
    label: 'Run progress panel',
    where: 'In use on a live run. Real status, not a point field. This sample does not start a run.',
  },
  {
    id: 'run-banner',
    group: 'Run status',
    label: 'Run in progress banner',
    where: 'In use in the shell while a run is active and this page is not that run.',
  },
  {
    id: 'button-labels',
    group: 'Button waits',
    label: 'Button label changes',
    where: 'In use. Auth, analyze, start, and review actions. No point field on a button.',
  },
] as const;

export type UiLabLoaderId = (typeof UI_LAB_LOADERS)[number]['id'];

function LoaderStage({ id }: { id: UiLabLoaderId }) {
  const [swapped, setSwapped] = useState(false);
  if (id === 'field-default') return <FieldMark label="Loading the saved slate." />;
  if (id === 'field-compact') return <FieldMark label="Loading breakdown." size="compact" />;
  if (id === 'field-overlay') {
    return (
      <div className={fieldResultsClass}>
        <p className={styles.sample}>A comparison already on screen.</p>
        <FieldOverlay show label="Loading the comparison." />
      </div>
    );
  }
  if (id === 'field-swap') {
    return (
      <div>
        <FieldSwap pending={!swapped} label="Loading history.">
          <p className={styles.sample}>Loaded block. The slot cross-fades when this replaces the field.</p>
        </FieldSwap>
        <p className={styles.note}>
          <Button variant="ghost" onClick={() => setSwapped((on) => !on)}>
            {swapped ? 'Show the field' : 'Show the loaded block'}
          </Button>
        </p>
      </div>
    );
  }
  if (id === 'route-wait' || id === 'route-wait-results') {
    return (
      <div>
        {id === 'route-wait-results' ? <ResultsSwitch /> : null}
        <h2 className={shell.pageTitle}>Analytics</h2>
        <FieldMark label="Loading analytics." />
      </div>
    );
  }
  if (id === 'bars-list') return <RetiredBars variant="list" />;
  if (id === 'bars-form') return <RetiredBars variant="form" />;
  if (id === 'bars-slate') return <RetiredBars variant="slate" />;
  if (id === 'bars-compare') return <RetiredBars variant="compare" />;
  if (id === 'bars-scene') return <RetiredBars variant="scene" />;
  if (id === 'run-progress') {
    return (
      <RunProgressPanel
        status="running"
        progress={{
          message: 'Ranking favorites.',
          stage: 'rank',
          sport: 'Football',
          league: 'NFL',
          completed: 1,
          total: 4,
        }}
        disconnected={false}
        cancelPending={false}
        cancelError=""
        onCancel={() => undefined}
        roster={['Football/NFL', 'Football/NCAA', 'Soccer/EPL']}
        startedAt={new Date(Date.now() - 75_000).toISOString()}
        leagues={
          new Map([
            ['Football/NFL', 'saved'],
            ['Football/NCAA', 'building'],
          ])
        }
      />
    );
  }
  if (id === 'run-banner') {
    return (
      <div className={`${shell.banner} ${shell.bannerRun}`} data-pane="" role="status">
        <div>
          <span>A run is in progress. Opening this page did not start it.</span>
          <p className={shell.bannerSport}>Football · NFL</p>
        </div>
        <NavLink className={shell.navLink} data-glass="" to="/settings/ui-lab">
          Attach to run
        </NavLink>
      </div>
    );
  }
  return (
    <div>
      <div className={styles.buttons}>
        {BUTTON_WAITS.map((label) => (
          <Button key={label} disabled aria-busy="true">
            {label}
          </Button>
        ))}
      </div>
      <p className={`${shell.help} ${styles.note}`} role="status">
        Starting the run.
      </p>
    </div>
  );
}

export function UiLabPage() {
  const [developerMode] = useDeveloperMode();
  const [id, setId] = useState<UiLabLoaderId>('field-default');
  if (!showUiLab(undefined, undefined, developerMode)) return <NotFoundPage />;
  const current = UI_LAB_LOADERS.find((item) => item.id === id) ?? UI_LAB_LOADERS[0];
  const groups = [...new Set(UI_LAB_LOADERS.map((item) => item.group))];
  return (
    <section className={shell.scrollPage}>
      <h1 className={shell.pageTitle}>UI lab</h1>
      <p className={styles.intro}>
        Local scratch pad for loaders. It is absent from the production build, and it is not linked from an automated
        browser. Pause motion highlights on Settings freezes the waves and the grey bars.
      </p>
      <label className={styles.picker}>
        Loader
        <select
          aria-label="Loader"
          data-glass="sunken"
          value={current.id}
          onChange={(event) => setId(event.target.value as UiLabLoaderId)}
        >
          {groups.map((group) => (
            <optgroup key={group} label={group}>
              {UI_LAB_LOADERS.filter((item) => item.group === group).map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <p className={styles.where}>{current.where}</p>
      <div className={styles.stage} data-pane="" data-loader={current.id}>
        <LoaderStage key={current.id} id={current.id} />
      </div>
    </section>
  );
}
