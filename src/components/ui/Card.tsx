'use client';

import React from 'react';
import { clsx } from 'clsx';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'elevated' | 'outlined' | 'interactive' | 'filled';
  padding?: 'none' | 'sm' | 'md' | 'lg' | 'xl';
  hoverable?: boolean;
}

export const Card = React.forwardRef<HTMLDivElement, CardProps>(
  (
    {
      variant = 'default',
      padding = 'md',
      hoverable = false,
      className = '',
      children,
      ...props
    },
    ref
  ) => {
    const variantStyles = {
      default: 'bg-bg-card border border-border-primary shadow-sm',
      elevated: 'bg-bg-card shadow-lg shadow-elevated border border-transparent',
      outlined: 'bg-transparent border-2 border-border-secondary',
      interactive: 'bg-bg-card border border-border-primary hover:border-brand-primary/40 hover:shadow-md hover:shadow-brand-primary/10 transition-all duration-180 cursor-pointer',
      filled: 'bg-bg-tertiary border border-transparent',
    };

    const paddingStyles = {
      none: '',
      sm: 'p-3',
      md: 'p-4',
      lg: 'p-5',
      xl: 'p-6',
    };

    return (
      <div
        ref={ref}
        className={clsx(
          'rounded-2xl',
          variantStyles[variant],
          paddingStyles[padding],
          hoverable && 'transition-all duration-180 hover:shadow-lg hover:-translate-y-0.5',
          className
        )}
        {...props}
      >
        {children}
      </div>
    );
  }
);

Card.displayName = 'Card';

export interface CardHeaderProps extends React.HTMLAttributes<HTMLDivElement> {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
  iconColor?: 'brand' | 'success' | 'info' | 'warning' | 'error' | 'collection';
  badge?: React.ReactNode;
}

export const CardHeader: React.FC<CardHeaderProps> = ({
  title,
  subtitle,
  action,
  icon,
  iconColor = 'brand',
  badge,
  className = '',
  children,
  ...props
}) => {
  const iconBgStyles = {
    brand: 'bg-brand-primary/15 text-brand-primary border border-brand-primary/30',
    success: 'bg-success-bg text-success-light border border-success-border',
    info: 'bg-info-bg text-info-light border border-info-border',
    warning: 'bg-warning-bg text-warning border border-warning-border',
    error: 'bg-error-bg text-error-light border border-error-border',
    collection: 'bg-info-bg text-info-light border border-info-border',
  };

  return (
    <div className={clsx('flex items-start justify-between gap-4 mb-4', className)} {...props}>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2.5 mb-1.5">
          {icon && (
            <div className={clsx('p-2 rounded-lg', iconBgStyles[iconColor])}>
              {icon}
            </div>
          )}
          <h3 className="text-sm font-semibold text-text-primary truncate">{title}</h3>
          {badge && (
            <span className="ml-2">{badge}</span>
          )}
        </div>
        {subtitle && <p className="text-[11px] text-text-muted">{subtitle}</p>}
      </div>
      {action && <div className="flex-shrink-0 ml-4">{action}</div>}
      {children}
    </div>
  );
};

export type CardContentProps = React.HTMLAttributes<HTMLDivElement>;

export const CardContent: React.FC<CardContentProps> = ({ className = '', children, ...props }) => (
  <div className={clsx('', className)} {...props}>{children}</div>
);

export type CardFooterProps = React.HTMLAttributes<HTMLDivElement>;

export const CardFooter: React.FC<CardFooterProps> = ({ className = '', children, ...props }) => (
  <div className={clsx('pt-4 mt-4 border-t border-border-primary flex items-center justify-end gap-2', className)} {...props}>
    {children}
  </div>
);