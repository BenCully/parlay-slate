import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import styles from './button.module.css';

type Variant = 'primary' | 'ghost';

export function Button({
  variant = 'primary',
  className,
  type = 'button',
  glass,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; glass?: boolean }) {
  const glassy = glass ?? variant === 'ghost';
  return (
    <button
      type={type}
      data-glass={glassy ? '' : undefined}
      className={`${styles.button} ${styles[variant]} ${className ?? ''}`}
      {...props}
    />
  );
}

export function ButtonLink({
  to,
  variant = 'primary',
  className,
  glass,
  children,
  onClick,
}: {
  to: string;
  variant?: Variant;
  className?: string;
  glass?: boolean;
  children: ReactNode;
  onClick?: () => void;
}) {
  const glassy = glass ?? variant === 'ghost';
  return (
    <NavLink
      to={to}
      data-glass={glassy ? '' : undefined}
      className={`${styles.button} ${styles[variant]} ${className ?? ''}`}
      onClick={onClick}
    >
      {children}
    </NavLink>
  );
}
