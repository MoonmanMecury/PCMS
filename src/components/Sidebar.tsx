'use client';

import React from 'react';
import { clsx } from 'clsx';
import { NavView, User, UserRole } from '@/types';
import { BRANCHES } from '@/lib/constants';
import {
  LayoutDashboard,
  PackagePlus,
  Search,
  Boxes,
  Truck,
  ArrowDownToLine,
  CheckCircle2,
  AlertTriangle,
  CreditCard,
  ReceiptText,
  FileSpreadsheet,
  Building2,
  Users,
  CarFront,
  BarChart3,
  ShieldCheck,
  Settings,
  UserCircle,
  ChevronLeft,
  ChevronRight,
  X,
  Plus
} from 'lucide-react';

interface SidebarProps {
  activeView: NavView;
  onSelectView: (view: NavView) => void;
  isMobileOpen: boolean;
  onMobileClose: () => void;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  currentUser: User;
  activeBranchId?: string;
  badgeCounts: {
    ready: number;
    transit: number;
    collection: number;
    exceptions: number;
    roster: number;
  };
}

interface NavItemConfig {
  id: NavView;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  badgeKey?: 'ready' | 'transit' | 'collection' | 'exceptions' | 'roster';
  badgeColor?: string;
  group: 'overview' | 'operations' | 'finance' | 'management' | 'system';
  allowedRoles?: UserRole[];
}

export const NAV_ITEMS: NavItemConfig[] = [
  // Overview
  {
    id: 'dashboard',
    label: 'Dashboard',
    shortLabel: 'Dashboard',
    icon: LayoutDashboard,
    group: 'overview',
  },
  // Operations
  {
    id: 'booking',
    label: 'Parcel Registration',
    shortLabel: 'Register',
    icon: PackagePlus,
    group: 'operations',
    allowedRoles: ['COUNTER_CLERK', 'BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN'],
  },
  {
    id: 'tracking',
    label: 'Parcel Tracking',
    shortLabel: 'Tracking',
    icon: Search,
    group: 'operations',
  },
  {
    id: 'manifests',
    label: 'Manifests & Dispatch',
    shortLabel: 'Dispatch',
    icon: Truck,
    badgeKey: 'ready',
    badgeColor: 'bg-brand-primary/15 text-brand-primary border-brand-primary/30',
    group: 'operations',
    allowedRoles: ['DISPATCH_CLERK', 'BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN'],
  },
  {
    id: 'receiving',
    label: 'Inbound Receiving',
    shortLabel: 'Receiving',
    icon: ArrowDownToLine,
    badgeKey: 'transit',
    badgeColor: 'bg-info-bg text-info-light border-info-border',
    group: 'operations',
    allowedRoles: ['RECEIVING_CLERK', 'BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN'],
  },
  {
    id: 'collection',
    label: 'Customer Collections',
    shortLabel: 'Collection',
    icon: CheckCircle2,
    badgeKey: 'collection',
    badgeColor: 'bg-success-bg text-success-light border-success-border',
    group: 'operations',
    allowedRoles: ['COLLECTION_CLERK', 'BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN'],
  },
  {
    id: 'exceptions',
    label: 'Returns & Exceptions',
    shortLabel: 'Exceptions',
    icon: AlertTriangle,
    badgeKey: 'exceptions',
    badgeColor: 'bg-error-bg text-error-light border-error-border',
    group: 'operations',
    allowedRoles: ['RECEIVING_CLERK', 'COLLECTION_CLERK', 'BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN'],
  },
  {
    id: 'roster',
    label: 'Branch Inventory',
    shortLabel: 'Roster',
    icon: Boxes,
    badgeKey: 'roster',
    badgeColor: 'bg-bg-tertiary text-text-secondary border-border-primary',
    group: 'operations',
  },
  // Finance
  {
    id: 'payments',
    label: 'Payments & Receipts',
    shortLabel: 'Payments',
    icon: CreditCard,
    group: 'finance',
    allowedRoles: ['COUNTER_CLERK', 'BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN'],
  },
  {
    id: 'reconciliation',
    label: 'Cashier Reconciliation',
    shortLabel: 'Reconcile',
    icon: ReceiptText,
    group: 'finance',
    allowedRoles: ['COUNTER_CLERK', 'BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN'],
  },
  {
    id: 'tariffs',
    label: 'Tariff Matrix',
    shortLabel: 'Tariffs',
    icon: FileSpreadsheet,
    group: 'finance',
  },
  // Management
  {
    id: 'branches',
    label: 'Branches',
    shortLabel: 'Branches',
    icon: Building2,
    group: 'management',
  },
  {
    id: 'employees',
    label: 'Employees',
    shortLabel: 'Staff',
    icon: Users,
    group: 'management',
    allowedRoles: ['BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN'],
  },
  {
    id: 'vehicles',
    label: 'Vehicles & Drivers',
    shortLabel: 'Fleet',
    icon: CarFront,
    group: 'management',
    allowedRoles: ['DISPATCH_CLERK', 'BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN'],
  },
  {
    id: 'reports',
    label: 'Reports & Exports',
    shortLabel: 'Reports',
    icon: BarChart3,
    group: 'management',
    allowedRoles: ['BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN'],
  },
  {
    id: 'audit',
    label: 'Audit Logs',
    shortLabel: 'Audit',
    icon: ShieldCheck,
    group: 'management',
    allowedRoles: ['BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN'],
  },
  // System
  {
    id: 'settings',
    label: 'Settings',
    shortLabel: 'Settings',
    icon: Settings,
    group: 'system',
  },
  {
    id: 'profile',
    label: 'Profile & Account',
    shortLabel: 'Profile',
    icon: UserCircle,
    group: 'system',
  },
];

export function canRoleAccessView(role: UserRole, view: NavView): boolean {
  const item = NAV_ITEMS.find(i => i.id === view);
  if (!item || !item.allowedRoles) return true;
  return item.allowedRoles.includes(role);
}

const GROUP_LABELS: Record<string, string> = {
  overview: 'OVERVIEW',
  operations: 'OPERATIONS',
  finance: 'FINANCE',
  management: 'MANAGEMENT',
  system: 'SYSTEM',
};

export const Sidebar: React.FC<SidebarProps> = ({
  activeView,
  onSelectView,
  isMobileOpen,
  onMobileClose,
  isCollapsed,
  onToggleCollapse,
  currentUser,
  activeBranchId,
  badgeCounts,
}) => {
  const effectiveBranchId = activeBranchId || currentUser.homeBranchId;
  const currentBranch = BRANCHES.find(b => b.id === effectiveBranchId);
  const canBook = canRoleAccessView(currentUser.role, 'booking');

  const handleItemClick = (view: NavView) => {
    onSelectView(view);
    onMobileClose();
  };

  const renderNavGroup = (groupName: string, items: NavItemConfig[]) => {
    const permitted = items.filter(
      item => !item.allowedRoles || item.allowedRoles.includes(currentUser.role)
    );
    if (permitted.length === 0) return null;

    const groupLabel = GROUP_LABELS[groupName] || groupName.toUpperCase();

    return (
      <div className="space-y-1 mb-5" data-group={groupName}>
        {!isCollapsed && (
          <div className="px-3 mb-2.5">
            <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-text-muted/70 select-none">
              {groupLabel}
            </span>
          </div>
        )}
        {permitted.map(item => {
          const Icon = item.icon;
          const isActive = activeView === item.id;
          const count = item.badgeKey ? badgeCounts[item.badgeKey] : 0;

          return (
            <button
              key={item.id}
              onClick={() => handleItemClick(item.id)}
              title={isCollapsed ? item.label : undefined}
              className={clsx(
                'w-full group relative flex items-center gap-3 px-2.5 py-2 rounded-xl text-xs font-medium transition-all duration-180 cursor-pointer border',
                isActive
                  ? 'bg-brand-primary/12 text-brand-primary border-brand-primary/30 shadow-sm shadow-brand-primary/10'
                  : 'text-text-secondary hover:text-text-primary hover:bg-bg-tertiary/50 border-transparent',
                isCollapsed && 'justify-center px-2'
              )}
              style={{
                borderLeftWidth: isActive ? '3px' : '0',
                borderLeftStyle: 'solid',
                borderLeftColor: isActive ? 'var(--color-brand-primary)' : 'transparent',
              }}
            >
              {isActive && !isCollapsed && (
                <span className="absolute left-0 top-1 bottom-1 w-0.5 bg-brand-primary rounded-r-full" aria-hidden="true" />
              )}
              <Icon
                className={clsx(
                  'w-4.5 h-4.5 flex-shrink-0 transition-all duration-180',
                  isActive ? 'text-brand-primary' : 'text-text-muted group-hover:text-text-primary'
                )}
                aria-hidden="true"
              />

              {!isCollapsed && (
                <span className="flex-1 text-left truncate">{item.label}</span>
              )}

              {/* Badge Counter */}
              {count > 0 && !isCollapsed && (
                <span
                  className={clsx(
                    'text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded-full border',
                    item.badgeColor || 'bg-bg-tertiary text-text-secondary border-border-primary'
                  )}
                >
                  {count > 99 ? '99+' : count}
                </span>
              )}

              {/* Compact dot in collapsed mode */}
              {count > 0 && isCollapsed && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-brand-primary ring-2 ring-bg-secondary" aria-hidden="true" />
              )}
            </button>
          );
        })}
      </div>
    );
  };

  const overviewItems = NAV_ITEMS.filter(i => i.group === 'overview');
  const operationsItems = NAV_ITEMS.filter(i => i.group === 'operations');
  const financeItems = NAV_ITEMS.filter(i => i.group === 'finance');
  const managementItems = NAV_ITEMS.filter(i => i.group === 'management');
  const systemItems = NAV_ITEMS.filter(i => i.group === 'system');

  const sidebarContent = (
    <div className="flex flex-col h-full select-none bg-bg-secondary">
      {/* Brand & Header Section */}
      <div className="p-4 border-b border-border-primary flex items-center justify-between gap-3">
        <div
          onClick={() => handleItemClick('dashboard')}
          className="flex items-center gap-3 cursor-pointer group"
          role="button"
          tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') handleItemClick('dashboard'); }}
        >
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-brand-500 to-brand-600 flex items-center justify-center font-black text-text-inverse text-lg shadow-lg shadow-brand-500/25 group-hover:scale-105 transition-transform flex-shrink-0">
            P
          </div>
          {!isCollapsed && (
            <div className="overflow-hidden min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-sm tracking-wider text-text-primary uppercase">
                  Platinum
                </span>
                <span className="text-[9px] bg-brand-primary/15 text-brand-primary border border-brand-primary/30 px-1 py-0.2 rounded font-mono font-semibold">
                  PCMS
                </span>
              </div>
              <p className="text-[10px] text-text-muted truncate">Courier &amp; Logistics</p>
            </div>
          )}
        </div>

        <button
          onClick={onMobileClose}
          className="lg:hidden p-1.5 text-text-muted hover:text-text-primary hover:bg-bg-tertiary rounded-lg cursor-pointer transition-colors"
          aria-label="Close menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Quick Action Button: New Parcel Registration (only for permitted roles) */}
      {canBook && (
        <div className="p-3 border-b border-border-primary">
          <button
            onClick={() => handleItemClick('booking')}
            title={isCollapsed ? 'New Parcel Registration' : undefined}
            className={clsx(
              'w-full bg-brand-primary hover:bg-brand-600 text-text-inverse font-bold text-xs rounded-xl flex items-center justify-center gap-2 transition-all duration-180 shadow-md shadow-brand-500/20 active:scale-[0.98] cursor-pointer',
              isCollapsed ? 'p-2.5' : 'py-2.5 px-3'
            )}
          >
            <Plus className="w-4 h-4 flex-shrink-0 stroke-[2.5]" aria-hidden="true" />
            {!isCollapsed && <span>Register Parcel</span>}
          </button>
        </div>
      )}

      {/* Navigation Groups List (Scrollable) */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 pr-2" aria-label="Primary navigation">
        <div className="space-y-1">
          {renderNavGroup('overview', overviewItems)}
          {renderNavGroup('operations', operationsItems)}
          {renderNavGroup('finance', financeItems)}
          {renderNavGroup('management', managementItems)}
          {renderNavGroup('system', systemItems)}
        </div>
      </nav>

      {/* Footer Profile / Branch Context & Desktop Collapse Toggle */}
      <div className="p-3 border-t border-border-primary bg-bg-secondary/50 space-y-2.5">
        {!isCollapsed && (
          <div className="bg-bg-primary/60 border border-border-primary rounded-xl p-2.5">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[9px] uppercase tracking-wider text-text-muted font-semibold">
                Branch Context
              </span>
              <span className="text-[9px] bg-bg-tertiary text-brand-primary font-mono px-1.5 py-0.5 rounded">
                {currentBranch?.code}
              </span>
            </div>
            <p className="text-xs font-semibold text-text-primary truncate">
              {currentBranch?.name}
            </p>
            <div className="flex items-center gap-1.5 mt-1.5 text-[10px] text-text-muted">
              <span className="w-1.5 h-1.5 rounded-full bg-success animate-pulse" aria-hidden="true" />
              <span className="truncate">{currentUser.fullName}</span>
              <span aria-hidden="true">•</span>
              <span className="font-mono text-brand-primary/80 truncate">{currentUser.role}</span>
            </div>
          </div>
        )}

        {/* Desktop Collapse / Expand Toggle Button */}
        <button
          onClick={onToggleCollapse}
          className={clsx(
            'hidden lg:flex w-full items-center justify-center gap-2 py-2 text-text-muted hover:text-text-primary hover:bg-bg-tertiary/50 rounded-xl text-xs transition-colors duration-180 cursor-pointer border border-border-primary',
            isCollapsed ? 'px-2' : 'px-3'
          )}
          title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {isCollapsed ? (
            <ChevronRight className="w-4 h-4 text-brand-primary" aria-hidden="true" />
          ) : (
            <>
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              <span className="text-[11px] font-medium text-text-muted">Collapse sidebar</span>
            </>
          )}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile Backdrop Overlay */}
      {isMobileOpen && (
        <div
          onClick={onMobileClose}
          className="fixed inset-0 bg-bg-primary/80 backdrop-blur-sm z-40 lg:hidden transition-opacity duration-180"
          aria-hidden="true"
        />
      )}

      {/* Mobile Slide-Over Drawer */}
      <aside
        className={clsx(
          'fixed inset-y-0 left-0 z-50 w-72 bg-bg-secondary border-r border-border-primary shadow-2xl transform transition-transform duration-280 ease-out lg:hidden',
          isMobileOpen ? 'translate-x-0' : '-translate-x-full'
        )}
        aria-label="Mobile navigation"
      >
        {sidebarContent}
      </aside>

      {/* Desktop Fixed Sidebar */}
      <aside
        className={clsx(
          'hidden lg:flex flex-col fixed inset-y-0 left-0 z-30 bg-bg-secondary border-r border-border-primary transition-all duration-280 ease-out',
          isCollapsed ? 'w-20' : 'w-64'
        )}
        aria-label="Main navigation"
      >
        {sidebarContent}
      </aside>
    </>
  );
};