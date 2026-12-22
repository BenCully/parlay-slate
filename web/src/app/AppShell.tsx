import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { ProfilePicture } from '../features/auth/ProfilePicture';
import { useRunEvents } from '../features/runs/use-run-events';
import { useDeveloperMode } from '../features/settings/developer-mode';
import { showUiLab, UI_LAB_PATH } from '../features/settings/ui-lab-gate';
import { readSlateReturn } from '../features/slate/last-view';
import { fadeRise } from '../motion/animate';
import { useMotion } from '../motion/preferences';
import { bindSheen } from '../motion/sheen';
import { RailWidget } from './RailWidget';

/** PERF-01: warm lazy route chunks on rail hover/focus (same import paths as App.tsx loaders, so the bundler shares chunks). */
function preloadRoutePath(pathname: string): void {
  if (pathname === '/compare') void import('../features/compare/ComparePage');
  else if (pathname.startsWith('/review/runs/')) void import('../features/review/RunReviewPage');
  else if (pathname === '/review' || pathname.startsWith('/review/')) void import('../features/review/ReviewPage');
  else if (pathname === '/analytics' || pathname.startsWith('/analytics/'))
    void import('../features/analytics/AnalyticsPage');
  else if (pathname === '/user-analytics') void import('../features/usage/UsagePage');
  else if (import.meta.env.DEV && pathname === UI_LAB_PATH) void import('../features/settings/UiLabPage');
  else if (pathname.startsWith('/parlay-intelligence')) void import('../features/intelligence/ParlayIntelligenceView');
}

import styles from '../styles/ui.module.css';
import { bootstrap, rememberSession, signOut } from './api';
import { observeRailHeight } from './rail-height';

export function useBootstrap() {
  return useQuery({
    queryKey: ['bootstrap'],
    queryFn: async () => {
      const body = await bootstrap();
      rememberSession(body.csrfToken);
      return body;
    },
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
}

const NAV_GROUPS = [
  {
    id: 'slate',
    label: 'Slate',
    links: [
      { to: '/', label: 'Slate', end: true, icon: 'slate' },
      {
        to: '/parlay-intelligence',
        label: 'Parlay intelligence',
        short: 'Parlays',
        end: false,
        icon: 'parlays',
      },
      { to: '/runs', label: 'Runs', end: true, icon: 'runs' },
      { to: '/compare', label: 'Compare', end: true, icon: 'compare' },
      { to: '/saved-odds', label: 'Saved odds', end: true, icon: 'odds' },
    ],
  },
  {
    id: 'results',
    label: 'Results',
    links: [
      {
        to: '/analytics',
        label: 'Analytics',
        hint: 'Hit ratio by sport',
        end: false,
        icon: 'analytics',
      },
      {
        to: '/user-analytics',
        label: 'User analytics',
        hint: 'By account',
        end: true,
        icon: 'users',
      },
      { to: '/review', label: 'Review', hint: 'Grade runs & lessons', end: false, icon: 'review' },
    ],
  },
  {
    id: 'utilities',
    label: 'Utilities',
    links: [
      { to: '/settings', label: 'Settings', end: true, icon: 'settings' },
      { to: UI_LAB_PATH, label: 'UI lab', end: true, icon: 'lab' },
    ],
  },
] as const;

type NavIconName =
  'slate' | 'parlays' | 'runs' | 'compare' | 'odds' | 'analytics' | 'users' | 'review' | 'settings' | 'lab';

export const SPORT_TITLE: Record<string, string> = {
  football: 'Football',
  soccer: 'Soccer',
  hockey: 'Hockey',
  basketball: 'Basketball',
  baseball: 'Baseball',
  f1: 'Formula 1',
};

/** Routes whose page replaces the disconnected banner with its own StateView. */
export function isBootGated(pathname: string): boolean {
  return pathname === '/' || pathname === '/settings' || pathname === '/runs/new' || /^\/runs\/[^/]+$/.test(pathname);
}

/** One line for the browser tab. A history run shows the short form of its id. */
export function pageTitle(pathname: string): string {
  if (pathname === '/') return 'Slate';
  if (pathname === '/parlay-intelligence' || /^\/parlay-intelligence\/[^/]+$/.test(pathname))
    return 'Parlay intelligence';
  if (pathname === '/runs') return 'Runs';
  if (pathname === '/runs/new') return 'New run';
  const runId = /^\/runs\/([^/]+)$/.exec(pathname)?.[1];
  if (runId) return `Run ${runId.slice(-6)}`;
  if (pathname === '/compare') return 'Compare';
  if (pathname === '/saved-odds') return 'Saved odds';
  if (pathname === '/settings') return 'Settings';
  if (pathname === UI_LAB_PATH) return 'UI lab';
  if (pathname === '/account') return 'Account';
  if (pathname === '/analytics') return 'Analytics';
  if (pathname === '/user-analytics') return 'User analytics';
  const sport = /^\/analytics\/([^/]+)$/.exec(pathname);
  if (sport && SPORT_TITLE[sport[1] ?? '']) return `Analytics · ${SPORT_TITLE[sport[1] ?? '']}`;
  if (pathname === '/review') return 'Review';
  const reviewed = /^\/review\/runs\/([^/]+)$/.exec(pathname);
  if (reviewed) return `Review · run ${reviewed[1]?.slice(-6) ?? ''}`;
  return 'Page not found';
}

export function AppShell({ children }: { children: ReactNode }) {
  const boot = useBootstrap();
  const location = useLocation();
  const regionRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const { resolved, paused } = useMotion();
  const [developerMode] = useDeveloperMode();
  const uiLab = showUiLab(undefined, undefined, developerMode);
  const accountUser = boot.data?.user ?? null;
  const accountName = accountUser?.displayName || accountUser?.email || boot.data?.accountEmail || null;
  const accountEmailLine = accountUser?.displayName ? accountUser.email : null;
  const active = boot.data?.activeRunId;
  const onActiveRun = Boolean(active && location.pathname === `/runs/${active}`);
  // The banner names the sport while the worker moves. On the run page the page's own
  // stream is already open, so the shell's stays closed.
  const events = useRunEvents(active ?? '', Boolean(active) && !onActiveRun);
  const workingLabel = events.progress.sport
    ? `${events.progress.sport}${events.progress.league ? ` · ${events.progress.league}` : ''}`
    : null;

  // Before paint, so a page that knows more (a missing run) can replace it
  // from useEffect without this write landing last.
  useLayoutEffect(() => {
    document.title = `${pageTitle(location.pathname)} · Parlay Slate`;
  }, [location.pathname]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: location.pathname is the trigger; the effect resets menu and scroll on navigation
  useEffect(() => {
    setMenuOpen(false);
    window.scrollTo(0, 0);
    const main = document.getElementById('content');
    if (main) {
      main.scrollTop = 0;
      main.focus({ preventScroll: true });
    }
  }, [location.pathname]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const menu = menuRef.current;
    const button = menuButtonRef.current;
    menu?.querySelector<HTMLElement>('a[href], button:not([disabled])')?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMenuOpen(false);
        button?.focus();
        return;
      }
      if (event.key !== 'Tab') return;
      const nodes = [
        button,
        ...Array.from(menu?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])') ?? []),
      ].filter((node): node is HTMLElement => Boolean(node));
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (menu?.contains(target) || button?.contains(target)) return;
      setMenuOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [menuOpen]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: location.pathname replays the page entrance on navigation
  useEffect(() => {
    if (regionRef.current) fadeRise(regionRef.current, resolved, 0, paused);
  }, [location.pathname, resolved, paused]);

  useEffect(() => bindSheen(document), []);

  // The rail becomes the phone bar on narrow windows; sticky heads sit below it.
  // Desktop does not publish --rail-h. That height is the whole sidebar, and
  // scroll-padding would use it to jump focus.
  const railRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const rail = railRef.current;
    if (!rail || typeof window.matchMedia !== 'function') return undefined;
    const media = window.matchMedia('(max-width: 799px)');
    let stop = () => {};
    const apply = () => {
      stop();
      if (!media.matches) {
        document.documentElement.style.removeProperty('--rail-h');
        stop = () => {};
        return;
      }
      stop = observeRailHeight(rail);
    };
    apply();
    media.addEventListener('change', apply);
    return () => {
      media.removeEventListener('change', apply);
      stop();
    };
  }, []);

  // The busy banner reads activeRunId from bootstrap. While a run is active, a
  // route change refetches so the banner appears or clears right away.
  // biome-ignore lint/correctness/useExhaustiveDependencies: location.pathname is the refetch trigger on navigation
  useEffect(() => {
    if (active) void boot.refetch();
  }, [location.pathname, active, boot.refetch]);

  return (
    <>
      <a className={styles.skip} href="#content">
        Skip to content
      </a>
      <div className={styles.shell}>
        <nav ref={railRef} className={styles.rail} data-pane="" data-frost="" aria-label="Primary">
          <div className={styles.brandRow}>
            <Mark />
            <p className={styles.brand}>Parlay Slate</p>
            <button
              ref={menuButtonRef}
              type="button"
              className={styles.menuButton}
              aria-expanded={menuOpen}
              aria-controls="primary-menu"
              onClick={() => setMenuOpen((open) => !open)}
            >
              Menu
              <span className={styles.menuChevron} aria-hidden="true" />
            </button>
          </div>
          <RailWidget />
          <div
            id="primary-menu"
            ref={menuRef}
            className={menuOpen ? `${styles.primaryMenu} ${styles.menuOpen}` : styles.primaryMenu}
          >
            {NAV_GROUPS.map((group) => {
              const actions = boot.data?.actions ?? [];
              const reviewOff = Boolean(boot.data) && !actions.includes('review') && !actions.includes('analytics');
              const links = group.links.filter((link) => {
                if (group.id === 'results') {
                  if (link.to === '/review') return actions.includes('review');
                  if (link.to === '/analytics') return actions.includes('analytics');
                  // The report lists every account's email and sign-ins; members cannot read it.
                  if (link.to === '/user-analytics') return boot.data?.user?.role !== 'user';
                }
                if (link.to === UI_LAB_PATH) return uiLab;
                return true;
              });
              return (
                // biome-ignore lint/a11y/useSemanticElements: nav link grouping is not a form control group; fieldset would need UA style resets (see web polish plan)
                <div
                  key={group.id}
                  role="group"
                  aria-labelledby={`nav-${group.id}`}
                  className={
                    group.id === 'results'
                      ? styles.resultsGroup
                      : group.id === 'utilities'
                        ? `${styles.navGroup} ${styles.utilitiesGroup}`
                        : styles.navGroup
                  }
                >
                  <p id={`nav-${group.id}`} className={styles.navGroupLabel}>
                    {group.label}
                  </p>
                  <div className={group.id === 'results' ? styles.resultsLinks : styles.navLinks}>
                    {group.id === 'results' && reviewOff ? (
                      <p className={styles.navHint}>Review database is off</p>
                    ) : null}
                    {links.map((link) => (
                      <NavLink
                        key={link.to}
                        to={link.to === '/' && active ? (readSlateReturn(active) ?? '/') : link.to}
                        end={link.end}
                        aria-label={'hint' in link ? `${link.label}. ${link.hint}` : undefined}
                        className={({ isActive }) => `${styles.navLink} ${isActive ? styles.active : ''}`}
                        data-glass=""
                        onMouseEnter={() => preloadRoutePath(link.to)}
                        onFocus={() => preloadRoutePath(link.to)}
                      >
                        <NavIcon name={link.icon} />
                        {link.to === '/parlay-intelligence' ? (
                          <>
                            <span className={styles.navFull}>{link.label}</span>
                            <span className={styles.navShort}>Parlays</span>
                          </>
                        ) : (
                          <span>{link.label}</span>
                        )}
                        {'hint' in link ? <span className={styles.navHint}>{link.hint}</span> : null}
                      </NavLink>
                    ))}
                  </div>
                </div>
              );
            })}
            <div className={styles.navFooter}>
              {accountName ? (
                <div className={styles.account}>
                  {accountUser ? (
                    <ProfilePicture
                      name={accountUser.displayName || accountUser.email}
                      revision={accountUser.avatarRevision}
                      size={32}
                      alt=""
                    />
                  ) : null}
                  <p className={styles.accountEmail}>{accountName}</p>
                  {accountEmailLine ? <p className={styles.accountEmail}>{accountEmailLine}</p> : null}
                  <NavLink
                    to="/account"
                    className={({ isActive }) => `${styles.navLink} ${isActive ? styles.active : ''}`}
                    data-glass=""
                  >
                    <span>Account</span>
                  </NavLink>
                  <button
                    type="button"
                    className={`${styles.navLink} ${styles.signOut}`}
                    onClick={() => {
                      void signOut();
                    }}
                  >
                    Sign out
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </nav>
        <main id="content" tabIndex={-1} className={styles.main}>
          <div className={styles.workspace}>
            {boot.isError && !isBootGated(location.pathname) ? (
              <p className={styles.banner} data-pane="" role="alert">
                The API is disconnected. Start it with npm run dev:web or npm run web.
              </p>
            ) : null}
            {active && !onActiveRun ? (
              <div className={`${styles.banner} ${styles.bannerRun}`} data-pane="" role="status">
                <div>
                  <span>A run is in progress. Opening this page did not start it.</span>
                  {workingLabel ? <p className={styles.bannerSport}>{workingLabel}</p> : null}
                </div>
                <NavLink className={styles.navLink} data-glass="" to={`/runs/${active}`}>
                  Attach to run
                </NavLink>
              </div>
            ) : null}
            <div ref={regionRef} className={styles.page}>
              {children}
            </div>
          </div>
        </main>
      </div>
    </>
  );
}

function NavIcon({ name }: { name: NavIconName }) {
  return (
    <svg className={styles.navIcon} viewBox="0 0 24 24" aria-hidden="true">
      {name === 'slate' ? (
        <g fill="none" stroke="currentColor" strokeWidth="1.6">
          <rect x="4" y="4" width="16" height="16" rx="2" />
          <path d="M8 9h8M8 13h8M8 17h5" />
        </g>
      ) : null}
      {name === 'parlays' ? (
        <g fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M8 4.5h6.2L18 8.2V18a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 7 18V6A1.5 1.5 0 0 1 8.5 4.5H8z" />
          <path d="M14 4.5V8h3.6M10 12h5M10 15.5h3.5" />
        </g>
      ) : null}
      {name === 'runs' ? (
        <g fill="none" stroke="currentColor" strokeWidth="1.6">
          <circle cx="12" cy="12" r="7" />
          <path d="M12 8v4.5l3 2" />
        </g>
      ) : null}
      {name === 'compare' ? (
        <g fill="none" stroke="currentColor" strokeWidth="1.6">
          <rect x="4" y="6" width="6.5" height="12" rx="1.5" />
          <rect x="13.5" y="6" width="6.5" height="12" rx="1.5" />
        </g>
      ) : null}
      {name === 'odds' ? (
        <g fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M7 4.5h10a1 1 0 0 1 1 1V20l-6-3.2L6 20V5.5a1 1 0 0 1 1-1z" />
        </g>
      ) : null}
      {name === 'settings' ? (
        <g fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M4 8h16M4 16h16" />
          <circle cx="9" cy="8" r="2" />
          <circle cx="15" cy="16" r="2" />
        </g>
      ) : null}
      {name === 'lab' ? (
        <g fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
          <path d="M9 3.5h6" />
          <path d="M10 3.5v5.4L5.2 17.4A2.6 2.6 0 0 0 7.5 21h9a2.6 2.6 0 0 0 2.3-3.6L14 8.9V3.5" />
          <path d="M7.2 15h9.6" />
        </g>
      ) : null}
      {name === 'analytics' ? (
        <g fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M5 19h14M7.5 16v-4M12 16V8M16.5 16v-6.5" />
        </g>
      ) : null}
      {name === 'users' ? (
        <g fill="none" stroke="currentColor" strokeWidth="1.6">
          <circle cx="9" cy="9" r="2.2" />
          <circle cx="16" cy="10" r="1.8" />
          <path d="M4.8 17.5c.6-2.2 2.2-3.3 4.2-3.3s3.6 1.1 4.2 3.3" />
          <path d="M13.2 17.2c.4-1.5 1.5-2.3 2.8-2.3 1.2 0 2.2.7 2.6 2" />
        </g>
      ) : null}
      {name === 'review' ? (
        <g fill="none" stroke="currentColor" strokeWidth="1.6">
          <rect x="4.5" y="5" width="15" height="14" rx="2" />
          <path d="M8.5 12.2l2.3 2.3 4.7-4.7" />
        </g>
      ) : null}
    </svg>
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
