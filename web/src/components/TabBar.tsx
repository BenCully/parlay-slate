import { type CSSProperties, type KeyboardEvent, type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import styles from './tab-bar.module.css';

export type TabOption = { value: string; label: string; accent?: string; panelId?: string };

type Variant = 'sport' | 'league' | 'segment';

export function TabBar({
  label,
  value,
  options,
  onChange,
  variant,
  renderLabel,
  semantics = 'tabs',
}: {
  label: string;
  value: string;
  options: readonly TabOption[];
  onChange: (value: string) => void;
  variant: Variant;
  renderLabel?: (option: TabOption) => ReactNode;
  /**
   * A11Y-06 split: sport/league/view switchers are tabs (panelId wires
   * aria-controls); preference toggles (System/Reduced/Full, Cards/Table)
   * are a radiogroup.
   */
  semantics?: 'tabs' | 'radio';
}) {
  const isRadio = semantics === 'radio';
  const barRef = useRef<HTMLDivElement>(null);
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const [box, setBox] = useState({ x: 0, y: 0, w: 0, h: 0 });
  const selectedIndex = options.findIndex((option) => option.value === value);
  const selectedOption = options[selectedIndex];
  const tabbable = Math.max(selectedIndex, 0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: options is an intentional re-measure trigger when the option list is replaced
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return undefined;
    const measure = () => {
      const current = refs.current[selectedIndex];
      if (!current) return;
      const parent = bar.getBoundingClientRect();
      let rect = current.getBoundingClientRect();
      // On a narrow phone row the sport bar scrolls horizontally; a deep-linked
      // selected tab can sit off-screen, so bring it into view without scrolling
      // the page itself.
      if (variant === 'sport') {
        if (rect.left < parent.left) bar.scrollLeft -= parent.left - rect.left;
        else if (rect.right > parent.right) bar.scrollLeft += rect.right - parent.right;
        rect = current.getBoundingClientRect();
      }
      setBox({
        x: rect.left - parent.left + bar.scrollLeft,
        y: rect.top - parent.top + bar.scrollTop,
        w: rect.width,
        h: rect.height,
      });
    };
    if (variant === 'league') return undefined;
    measure();
    const current = refs.current[selectedIndex];
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(measure);
      observer.observe(bar);
      if (current) observer.observe(current);
    }
    let cancelled = false;
    void document.fonts?.ready.then(() => {
      if (!cancelled) measure();
    });
    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [selectedIndex, options, variant]);

  function move(index: number) {
    const option = options[index];
    if (!option) return;
    onChange(option.value);
    refs.current[index]?.focus();
  }

  function onKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      move((index + 1) % options.length);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      move((index - 1 + options.length) % options.length);
    } else if (event.key === 'Home') {
      event.preventDefault();
      move(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      move(options.length - 1);
    }
  }

  const markerClass =
    variant === 'league' ? styles.leagueMarker : variant === 'segment' ? styles.segmentMarker : styles.sportMarker;
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: role is tablist/radiogroup (dynamic), and aria-label is supported on both
    <div
      ref={barRef}
      role={isRadio ? 'radiogroup' : 'tablist'}
      aria-label={label}
      className={styles[variant]}
      data-pane={variant === 'segment' ? 'sunken' : undefined}
      style={
        {
          ['--x' as string]: `${box.x}px`,
          ['--y' as string]: `${box.y}px`,
          ['--w' as string]: `${box.w}px`,
          ['--h' as string]: `${box.h}px`,
          ...(selectedOption?.accent ? { ['--sport-accent' as string]: selectedOption.accent } : {}),
        } as CSSProperties
      }
    >
      {variant === 'league' ? null : <span className={markerClass} aria-hidden="true" />}
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          // biome-ignore lint/a11y/useAriaPropsSupportedByRole: role is radio in radio semantics, where aria-checked is supported (tab semantics use aria-selected)
          <button
            key={option.value}
            ref={(node) => {
              refs.current[index] = node;
            }}
            type="button"
            role={isRadio ? 'radio' : 'tab'}
            aria-checked={isRadio ? selected : undefined}
            aria-selected={isRadio ? undefined : selected}
            aria-controls={isRadio ? undefined : option.panelId}
            tabIndex={index === tabbable ? 0 : -1}
            className={styles.tab}
            data-glass="still"
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => onKey(event, index)}
          >
            <span className={styles.face} style={{ ['--i' as string]: index }}>
              {renderLabel ? renderLabel(option) : option.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
