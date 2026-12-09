'use client';

import React from 'react';
import { clsx } from 'clsx';

export interface MetricCardProps {
  label: string;
  value: string | number;
  icon: React.ReactNode;
  iconBg: 'brand' | 'success' | 'info' | 'warning' | 'error' | 'collection';
  trend?: {
    value: string;
    label: string;
    positive?: boolean;
  } | null;
  action?: {
    label: string;
    onClick: () => void;
    icon?: React.ReactNode;
  } | null;
  clickable?: boolean;
  onClick?: () => void;
  className?: string;
}

const iconBgStyles = {
  brand: 'bg-brand-primary/15 text-brand-primary border border-brand-primary/30',
  success: 'bg-success-bg text-success-light border border-success-border',
  info: 'bg-info-bg text-info-light border border-info-border',
  warning: 'bg-warning-bg text-warning border border-warning-border',
  error: 'bg-error-bg text-error-light border border-error-border',
  collection: 'bg-info-bg text-info-light border border-info-border',
};

export const MetricCard: React.FC<MetricCardProps> = ({
  label,
  value,
  icon,
  iconBg = 'brand',
  trend = null,
  action = null,
  clickable = false,
  onClick,
  className = '',
}) => {
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if ((e.key === 'Enter' || e.key === ' ') && onClick) {
      e.preventDefault();
      onClick();
    }
  };

  return (
    <div
      className={clsx(
        'bg-bg-card border border-border-primary rounded-2xl p-4.5 shadow-sm',
        'transition-all duration-180',
        clickable && 'cursor-pointer hover:border-brand-primary/40 hover:shadow-md hover:shadow-brand-primary/10 motion-safe:active:scale-[0.985]',
        className
      )}
      onClick={onClick}
      onKeyDown={handleKeyDown}
      tabIndex={clickable ? 0 : undefined}
      role={clickable ? 'button' : undefined}
      aria-label={clickable ? `View ${label} details` : undefined}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1.5">
            <div className={clsx('p-2.5 rounded-xl', iconBgStyles[iconBg])}>
              {icon}
            </div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-text-muted truncate">
              {label}
            </p>
          </div>
          <p className="text-2xl font-bold text-text-primary font-mono truncate">{value}</p>
          {trend && (
            <div className="mt-2.5 flex items-center gap-1.5">
              <span className={clsx('text-xs font-bold font-mono', trend.positive ? 'text-success' : 'text-error')}>
                {trend.value}
              </span>
              <span className="text-[10px] text-text-muted">{trend.label}</span>
            </div>
          )}
        </div>
        {action && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              action.onClick();
            }}
            className="flex-shrink-0 p-2 text-text-muted hover:text-brand-primary hover:bg-bg-tertiary/50 rounded-xl transition-all duration-150"
            aria-label={action.label}
          >
            {action.icon}
          </button>
        )}
      </div>
    </div>
  );
};

export interface MetricCardGridProps {
  children: React.ReactNode;
  columns?: 2 | 3 | 4;
  gap?: number;
  className?: string;
}

export const MetricCardGrid: React.FC<MetricCardGridProps> = ({
  children,
  columns = 4,
  gap = 4,
  className = '',
}) => {
  const columnClasses = {
    2: 'grid-cols-1 sm:grid-cols-2',
    3: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3',
    4: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
  };

  return (
    <div className={clsx('metric-card-grid grid gap-4', columnClasses[columns], className)} style={{ gap: `${gap}px` }}>
      {children}
    </div>
  );
};
