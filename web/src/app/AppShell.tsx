import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Button } from '../components/Button';
import { fadeRise } from '../motion/animate';
import { useMotion } from '../motion/preferences';
import { bindSheen } from '../motion/sheen';
import styles from '../styles/ui.module.css';
import { bootstrap, rememberSession } from './api';

export function useBootstrap() {
  return useQuery({
    queryKey: ['bootstrap'],
    queryFn: async () => {
      const body = await bootstrap();
      rememberSession(body.csrfToken);
      return body;
    },
  });
}

const LINKS = [
  { to: '/', label: 'Slate', end: true },
  { to: '/parlay-intelligence', label: 'Parlay intelligence', end: false },
  { to: '/runs', label: 'Runs', end: true },
  { to: '/compare', label: 'Compare', end: true },
  { to: '/saved-odds', label: 'Saved odds', end: true },
  { to: '/settings', label: 'Settings', end: true },
];

export function AppShell({ children }: { children: ReactNode }) {
  const boot = useBootstrap();
  const location = useLocation();
  const regionRef = useRef<HTMLDivElement>(null);
  const { resolved, paused, togglePaused } = useMotion();
  const active = boot.data?.activeRunId;
  const onActiveRun = Boolean(active && location.pathname === `/runs/${active}`);

  useEffect(() => {
    if (regionRef.current) fadeRise(regionRef.current, resolved);
  }, [location.pathname, resolved]);

  useEffect(() => bindSheen(document), []);

  return (
    <>
      <a className={styles.skip} href="#content">Skip to content</a>
      <div className={styles.shell}>
        <nav className={styles.rail} data-pane="" data-frost="" aria-label="Primary">
          <div className={styles.brandRow}>
            <Mark />
            <p className={styles.brand}>Parlay Slate</p>
          </div>
          {LINKS.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              end={link.end}
              className={({ isActive }) => `${styles.navLink} ${isActive ? styles.active : ''}`}
              data-glass=""
            >
              {link.to === '/parlay-intelligence' ? (
                <>
                  <span className={styles.navFull}>{link.label}</span>
                  <span className={styles.navShort}>Parlays</span>
                </>
              ) : link.label}
            </NavLink>
          ))}
          <Button variant="ghost" className={styles.pause} aria-pressed={paused} onClick={togglePaused}>
            {paused ? 'Paused' : 'Pause'}
          </Button>
        </nav>
        <main id="content" tabIndex={-1} className={styles.main}>
          <div className={styles.workspace}>
            {boot.isError ? <p className={styles.banner} data-pane="" role="alert">The API is disconnected. Start it with npm run dev:web or npm run web.</p> : null}
            {active && !onActiveRun ? (
              <div className={styles.banner} data-pane="" role="status">
                <span>A run is in progress. Opening this page did not start it.</span>
                <NavLink className={styles.navLink} data-glass="" to={`/runs/${active}`}>Attach to run</NavLink>
              </div>
            ) : null}
            <div ref={regionRef} className={styles.page}>{children}</div>
          </div>
        </main>
      </div>
    </>
  );
}

function Mark() {
  return (
    <svg className={styles.mark} viewBox="0 0 32 32" aria-hidden="true">
      <rect x="3" y="3" width="26" height="26" rx="6" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M8 21c3.2-7 5.2-7 8-2.2C18.8 14 20.8 14 24 21" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}
