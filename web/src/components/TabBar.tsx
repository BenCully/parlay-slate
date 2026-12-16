import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import styles from './tab-bar.module.css';

export type TabOption = { value: string; label: string; accent?: string };

type Variant = 'sport' | 'league' | 'segment';

export function TabBar({
  label,
  value,
  options,
  onChange,
  variant,
  renderLabel,
}: {
  label: string;
  value: string;
  options: readonly TabOption[];
  onChange: (value: string) => void;
  variant: Variant;
  renderLabel?: (option: TabOption) => ReactNode;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const [box, setBox] = useState({ x: 0, y: 0, w: 0, h: 0 });
  const selectedIndex = options.findIndex((option) => option.value === value);
  const selectedOption = options[selectedIndex];
  const tabbable = selectedIndex >= 0 ? selectedIndex : 0;

  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return undefined;
    const measure = () => {
      const current = refs.current[selectedIndex];
      if (!current) return;
      const parent = bar.getBoundingClientRect();
      const rect = current.getBoundingClientRect();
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
    <div
      ref={barRef}
      role="tablist"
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
          <button
            key={option.value}
            ref={(node) => {
              refs.current[index] = node;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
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
