'use client';

import React from 'react';
import { clsx } from 'clsx';
import { LucideIcon } from 'lucide-react';

export interface ActivityItem {
  id: string;
  user: {
    name: string;
    initials: string;
    role: string;
  };
  action: string;
  target: string;
  timestamp: string;
  icon?: React.ComponentType<{ className?: string }>;
  iconBg?: 'brand' | 'success' | 'info' | 'warning' | 'error' | 'collection';
  link?: {
    label: string;
    onClick: () => void;
  };
}

export interface ActivityFeedProps {
  items: ActivityItem[];
  title?: string;
  subtitle?: string;
  maxItems?: number;
  showMore?: {
    label: string;
    onClick: () => void;
  };
  className?: string;
}

const iconBgStyles = {
  brand: 'bg-brand-primary/10 text-brand-primary',
  success: 'bg-success-bg text-success',
  info: 'bg-info-bg text-info',
  warning: 'bg-warning-bg text-warning',
  error: 'bg-error-bg text-error',
  collection: 'bg-collection-bg text-collection',
};

export const ActivityFeed: React.FC<ActivityFeedProps> = ({
  items,
  title = 'Branch Log',
  subtitle = 'Recent operational activity',
  maxItems = 5,
  showMore,
  className = '',
}) => {
  const displayItems = items.slice(0, maxItems);

  return (
    <div className={clsx('bg-bg-card border border-border-primary rounded-2xl p-5', className)}>
      <div className="flex items-start justify-between mb-4">
        <div>
          <h3 className="text-sm font-bold text-text-primary">{title}</h3>
          {subtitle && <p className="text-[11px] text-text-muted mt-0.5">{subtitle}</p>}
        </div>
        {showMore && (
          <button
            onClick={showMore.onClick}
            className="text-xs text-brand-primary hover:text-brand-primary-hover font-medium flex items-center gap-1 transition-colors"
          >
            {showMore.label}
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </button>
        )}
      </div>

      {displayItems.length === 0 ? (
        <div className="text-center py-8 text-text-muted">
          <svg className="w-8 h-8 mx-auto mb-2 text-text-muted/50" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
          <p className="text-sm font-medium text-text-secondary">No recent activity</p>
          <p className="text-[11px] mt-1">Activity will appear here</p>
        </div>
      ) : (
        <div className="space-y-3" role="feed" aria-label={title}>
          {displayItems.map((item, index) => (
            <div
              key={item.id}
              className={clsx(
                'flex items-start gap-3 p-3 rounded-xl transition-colors',
                index === 0 ? 'bg-bg-secondary/50' : 'hover:bg-bg-tertiary/50'
              )}
            >
              <div
                className={clsx(
                  'p-2 rounded-xl flex-shrink-0',
                  iconBgStyles[item.iconBg || 'brand']
                )}
              >
                {item.icon ? (
                  <item.icon className="w-5 h-5" />
                ) : (
                  <div className="w-5 h-5" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-start gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-text-primary text-sm">{item.user.name}</span>
                    <span className="text-[10px] text-text-muted font-mono bg-bg-tertiary px-1.5 py-0.5 rounded">
                      {item.user.role}
                    </span>
                  </div>
                  <span className="text-[10px] text-text-muted font-mono whitespace-nowrap">
                    {formatRelativeTime(item.timestamp)}
                  </span>
                </div>
                <p className="text-sm text-text-secondary mt-1">
                  <span className="font-medium text-text-primary">{item.action}</span>
                  {' '}
                  <span className="font-mono text-brand-primary">{item.target}</span>
                </p>
                {item.link && (
                  <button
                    onClick={item.link.onClick}
                    className="mt-2 text-xs text-brand-primary hover:text-brand-primary-hover font-medium flex items-center gap-1 transition-colors"
                  >
                    {item.link.label}
                    <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 8l4 4m0 0l-4 4m4-4H3" />
                    </svg>
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

function formatRelativeTime(timestamp: string): string {
  const date = new Date(timestamp);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export function createDemoActivities(): ActivityItem[] {
  return [
    {
      id: 'act-1',
      user: { name: 'Grace Mwamba', initials: 'GM', role: 'Counter Clerk' },
      action: 'Registered new parcel',
      target: 'PLT-20261122-00003',
      timestamp: '2026-11-22T09:55:00.000Z',
      iconBg: 'brand',
    },
    {
      id: 'act-2',
      user: { name: 'Chimwemwe Phiri', initials: 'CP', role: 'Dispatch Clerk' },
      action: 'Dispatched manifest',
      target: 'MAN-20261122-LUS-KWE-01',
      timestamp: '2026-11-22T09:40:00.000Z',
      iconBg: 'info',
    },
    {
      id: 'act-3',
      user: { name: 'Mutale Chanda', initials: 'MC', role: 'Receiving Clerk' },
      action: 'Verified inbound parcel',
      target: 'PLT-20261121-00012',
      timestamp: '2026-11-22T09:10:00.000Z',
      iconBg: 'success',
    },
    {
      id: 'act-4',
      user: { name: 'Natasha Siame', initials: 'NS', role: 'Collection Clerk' },
      action: 'Released parcel to recipient',
      target: 'PLT-20261121-00008',
      timestamp: '2026-11-22T08:00:00.000Z',
      iconBg: 'collection',
    },
    {
      id: 'act-5',
      user: { name: 'Joseph Banda', initials: 'JB', role: 'Branch Manager' },
      action: 'Approved variance override',
      target: 'Shift-20261122-LUS',
      timestamp: '2026-11-22T06:00:00.000Z',
      iconBg: 'warning',
    },
  ];
}