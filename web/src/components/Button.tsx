import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import styles from './button.module.css';

type Variant = 'primary' | 'ghost';

export function Button({
  variant = 'primary',
  className,
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type={type}
      data-glass={variant === 'ghost' ? '' : undefined}
      className={`${styles.button} ${styles[variant]} ${className ?? ''}`}
      {...props}
    />
  );
}

export function ButtonLink({
  to,
  variant = 'primary',
  children,
}: {
  to: string;
  variant?: Variant;
  children: ReactNode;
}) {
  return (
    <NavLink
      to={to}
      data-glass={variant === 'ghost' ? '' : undefined}
      className={`${styles.button} ${styles[variant]}`}
    >
      {children}
    </NavLink>
  );
}
