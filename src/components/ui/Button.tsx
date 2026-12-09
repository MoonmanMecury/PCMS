'use client';

import React from 'react';
import { clsx } from 'clsx';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'outline' | 'link';
  size?: 'sm' | 'md' | 'lg' | 'icon';
  loading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  fullWidth?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = 'primary',
      size = 'md',
      loading = false,
      leftIcon,
      rightIcon,
      fullWidth = false,
      className = '',
      disabled,
      children,
      ...props
    },
    ref
  ) => {
    const baseStyles = `
      inline-flex items-center justify-center font-medium transition-all duration-180
      focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-bg-primary
      disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98]
      select-none
      relative
    `;

    const variantStyles = {
      primary: `
        bg-brand-primary text-text-inverse hover:bg-brand-600
        focus-visible:ring-brand-primary/50 shadow-md shadow-brand-500/20
      `,
      secondary: `
        bg-bg-tertiary text-text-primary hover:bg-bg-tertiary/80
        border border-border-primary focus-visible:ring-border-secondary/50
      `,
      ghost: `
        bg-transparent text-text-secondary hover:bg-bg-tertiary/50 hover:text-text-primary
        focus-visible:ring-border-secondary/50
      `,
      danger: `
        bg-error text-text-inverse hover:bg-error/90
        focus-visible:ring-error/50 shadow-md shadow-error/20
      `,
      success: `
        bg-success text-text-inverse hover:bg-success/90
        focus-visible:ring-success/50 shadow-md shadow-success/20
      `,
      outline: `
        bg-transparent border-2 border-border-secondary text-text-secondary
        hover:bg-bg-tertiary hover:text-text-primary hover:border-border-focus
        focus-visible:ring-border-focus/50
      `,
      link: `
        bg-transparent text-brand-primary hover:text-brand-600 hover:underline
        focus-visible:ring-brand-primary/50
        px-0 h-auto
      `,
    };

    const sizeStyles = {
      sm: 'px-2.5 py-1.5 text-xs gap-1.5 rounded-lg',
      md: 'px-4 py-2 text-sm gap-2 rounded-xl',
      lg: 'px-5 py-2.5 text-base gap-2.5 rounded-xl',
      icon: 'p-2 text-base rounded-xl',
    };

    const isLink = variant === 'link';

    return (
      <button
        ref={ref}
        className={clsx(baseStyles, variantStyles[variant], sizeStyles[size], fullWidth && 'w-full', !isLink && 'font-medium', className)}
        disabled={disabled || loading}
        aria-busy={loading}
        aria-disabled={disabled || loading}
        {...props}
      >
        {loading ? (
          <svg
            className="animate-spin h-4 w-4"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="3"
            />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
            />
          </svg>
        ) : leftIcon ? (
          <span className="flex-shrink-0" aria-hidden="true">{leftIcon}</span>
        ) : null}
        <span className={clsx(loading && 'sr-only')}>{children}</span>
        {rightIcon && !loading && <span className="flex-shrink-0" aria-hidden="true">{rightIcon}</span>}
      </button>
    );
  }
);

Button.displayName = 'Button';