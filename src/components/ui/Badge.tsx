'use client';

import React from 'react';
import { clsx } from 'clsx';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'default' | 'brand' | 'success' | 'info' | 'warning' | 'error' | 'collection' | 'neutral';
  size?: 'sm' | 'md' | 'lg';
  dot?: boolean;
  dotColor?: string;
}

export const Badge: React.FC<BadgeProps> = ({
  variant = 'default',
  size = 'md',
  dot = false,
  dotColor,
  className = '',
  children,
  ...props
}) => {
  const variantStyles = {
    default: 'bg-bg-tertiary text-text-secondary border border-border-primary',
    brand: 'bg-brand-primary/15 text-brand-primary border border-brand-primary/30',
    success: 'bg-success-bg text-success-light border border-success-border',
    info: 'bg-info-bg text-info-light border border-info-border',
    warning: 'bg-warning-bg text-warning border border-warning-border',
    error: 'bg-error-bg text-error-light border border-error-border',
    collection: 'bg-info-bg text-info-light border border-info-border',
    neutral: 'bg-bg-tertiary text-text-secondary border border-border-secondary',
  };

  const sizeStyles = {
    sm: 'px-1.5 py-0.5 text-[10px] gap-0.5',
    md: 'px-2 py-0.5 text-[11px] gap-1',
    lg: 'px-2.5 py-1 text-xs gap-1.5',
  };

  return (
    <span
      className={clsx(
        'inline-flex items-center font-semibold uppercase tracking-wider rounded-full border',
        variantStyles[variant],
        sizeStyles[size],
        className
      )}
      {...props}
    >
      {dot && (
        <span
          className={clsx('w-1.5 h-1.5 rounded-full', dotColor)}
          style={dotColor ? { backgroundColor: dotColor } : undefined}
          aria-hidden="true"
        />
      )}
      {children}
    </span>
  );
};

export interface StatusBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  status: string;
  size?: 'sm' | 'md' | 'lg';
}

const statusConfig: Record<string, { variant: BadgeProps['variant']; label: string }> = {
  // Parcel statuses
  REGISTERED: { variant: 'neutral', label: 'Registered' },
  READY_FOR_DISPATCH: { variant: 'brand', label: 'Ready for Dispatch' },
  MANIFESTED: { variant: 'info', label: 'Manifested' },
  DISPATCHED: { variant: 'info', label: 'Dispatched' },
  IN_TRANSIT: { variant: 'info', label: 'In Transit' },
  ARRIVED_AT_BRANCH: { variant: 'collection', label: 'Arrived at Branch' },
  RECEIVED: { variant: 'success', label: 'Received' },
  IN_STORAGE: { variant: 'collection', label: 'In Storage' },
  AWAITING_COLLECTION: { variant: 'collection', label: 'Awaiting Collection' },
  COLLECTED: { variant: 'success', label: 'Collected' },
  OVERDUE: { variant: 'error', label: 'Overdue' },
  RETURN_INITIATED: { variant: 'warning', label: 'Return Initiated' },
  RETURN_DISPATCHED: { variant: 'warning', label: 'Return Dispatched' },
  RETURNED_TO_SENDER: { variant: 'neutral', label: 'Returned to Sender' },
  DAMAGED: { variant: 'error', label: 'Damaged' },
  MISSING: { variant: 'error', label: 'Missing' },
  DISPOSED: { variant: 'neutral', label: 'Disposed' },
  VOID: { variant: 'neutral', label: 'Void' },
  // Manifest statuses
  OPEN: { variant: 'brand', label: 'Open' },
  SEALED: { variant: 'brand', label: 'Sealed' },
  ARRIVED: { variant: 'collection', label: 'Arrived' },
  VERIFYING: { variant: 'info', label: 'Verifying' },
  CLOSED_VERIFIED: { variant: 'success', label: 'Closed Verified' },
  DISCREPANT: { variant: 'error', label: 'Discrepant' },
  // Payment statuses
  PAID: { variant: 'success', label: 'Paid' },
  PENDING: { variant: 'warning', label: 'Pending' },
  REVERSED_REFUND: { variant: 'error', label: 'Reversed' },
  // Shift statuses
  SUBMITTED: { variant: 'info', label: 'Submitted' },
  BALANCED: { variant: 'success', label: 'Balanced' },
  VARIANCE_UNRESOLVED: { variant: 'error', label: 'Variance Unresolved' },
  VARIANCE_APPROVED: { variant: 'warning', label: 'Variance Approved' },
  // Collection modes
  STANDARD: { variant: 'success', label: 'Standard' },
  PROXY: { variant: 'info', label: 'Proxy' },
  MANAGER_OVERRIDE: { variant: 'error', label: 'Manager Override' },
};

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  status,
  size = 'md',
  className = '',
  ...props
}) => {
  const config = statusConfig[status] || { variant: 'neutral', label: status.replace(/_/g, ' ') };
  return (
    <Badge variant={config.variant} size={size} className={className} {...props}>
      {config.label}
    </Badge>
  );
};

export interface CountBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  count: number;
  variant?: BadgeProps['variant'];
  showZero?: boolean;
}

export const CountBadge: React.FC<CountBadgeProps> = ({
  count,
  variant = 'brand',
  showZero = false,
  className = '',
  ...props
}) => {
  if (count === 0 && !showZero) return null;
  return (
    <Badge variant={variant} size="sm" className={clsx('font-mono', className)} {...props}>
      {count > 99 ? '99+' : count}
    </Badge>
  );
};