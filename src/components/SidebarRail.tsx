'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NavView, User, UserRole } from '@/types';
import { BRANCHES } from '@/lib/constants';
import {
  LayoutDashboard,
  PackagePlus,
  Search,
  Truck,
  ArrowDownToLine,
  CheckCircle2,
  AlertTriangle,
  CreditCard,
  ReceiptText,
  FileSpreadsheet,
  Boxes,
  Building2,
  Users,
  CarFront,
  BarChart3,
  ShieldCheck,
  Settings,
  UserCircle,
  PanelLeftClose,
  PanelLeftOpen,
  X,
  ChevronRight,
  DollarSign,
  type LucideIcon,
} from 'lucide-react';

type BadgeKey = 'ready' | 'transit' | 'collection' | 'exceptions' | 'roster';

export interface SidebarRailProps {
  activeView: NavView;
  onSelectView: (view: NavView) => void;
  isMobileOpen: boolean;
  onMobileClose: () => void;
  currentUser: User;
  activeBranchId?: string;
  badgeCounts: Record<BadgeKey, number>;
}

export type SectionNavItem = {
  isSection: true;
  sectionLabel: string;
};

export type LinkNavItem = {
  isSection?: false;
  id: NavView;
  label: string;
  icon: LucideIcon;
  badgeKey?: BadgeKey;
  allowedRoles?: UserRole[];
};

export type RailNavItem = SectionNavItem | LinkNavItem;

export interface NavGroup {
  name: string;
  items: RailNavItem[];
}

export const railNavItems: RailNavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { isSection: true, sectionLabel: 'Operations' },
  { id: 'booking', label: 'Parcel Registration', icon: PackagePlus, allowedRoles: ['COUNTER_CLERK', 'BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN'] },
  { id: 'tracking', label: 'Parcel Tracking', icon: Search },
  { id: 'manifests', label: 'Manifests & Dispatch', icon: Truck, badgeKey: 'ready', allowedRoles: ['DISPATCH_CLERK', 'BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN'] },
  { id: 'receiving', label: 'Inbound Receiving', icon: ArrowDownToLine, badgeKey: 'transit', allowedRoles: ['RECEIVING_CLERK', 'BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN'] },
  { id: 'collection', label: 'Customer Collections', icon: CheckCircle2, badgeKey: 'collection', allowedRoles: ['COLLECTION_CLERK', 'BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN'] },
  { id: 'exceptions', label: 'Returns & Exceptions', icon: AlertTriangle, badgeKey: 'exceptions', allowedRoles: ['RECEIVING_CLERK', 'COLLECTION_CLERK', 'BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN'] },
  { id: 'roster', label: 'Branch Inventory', icon: Boxes, badgeKey: 'roster' },
  { isSection: true, sectionLabel: 'Finance' },
  { id: 'payments', label: 'Payments & Receipts', icon: CreditCard, allowedRoles: ['COUNTER_CLERK', 'BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN'] },
  { id: 'reconciliation', label: 'Cashier Reconciliation', icon: ReceiptText, allowedRoles: ['COUNTER_CLERK', 'BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN'] },
  { id: 'billing', label: 'Billing & Invoices', icon: DollarSign, badgeKey: 'collection', allowedRoles: ['BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN'] },
  { id: 'tariffs', label: 'Tariff Matrix', icon: FileSpreadsheet },
  { isSection: true, sectionLabel: 'Management' },
  { id: 'branches', label: 'Branches', icon: Building2 },
  { id: 'employees', label: 'Employees', icon: Users, allowedRoles: ['BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN'] },
  { id: 'vehicles', label: 'Vehicles & Drivers', icon: CarFront, allowedRoles: ['DISPATCH_CLERK', 'BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN'] },
  { id: 'reports', label: 'Reports & Exports', icon: BarChart3, allowedRoles: ['BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN'] },
  { id: 'audit', label: 'Audit Logs', icon: ShieldCheck, allowedRoles: ['BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN'] },
  { isSection: true, sectionLabel: 'System' },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'profile', label: 'Profile & Account', icon: UserCircle },
];

export const NAV_ITEMS = railNavItems;

export const NAV_GROUPS: NavGroup[] = railNavItems.reduce<NavGroup[]>(
  (groups, item) => {
    if (item.isSection) {
      groups.push({ name: item.sectionLabel, items: [] });
    } else {
      groups[groups.length - 1].items.push(item);
    }
    return groups;
  },
  [{ name: 'Overview', items: [] }]
);

function isLinkItem(item: RailNavItem): item is LinkNavItem {
  return item.isSection !== true;
}

/** Group label for a view (used by the header breadcrumb). */
export function getViewGroup(view: NavView): string {
  const group = NAV_GROUPS.find(g => g.items.some(item => isLinkItem(item) && item.id === view));
  return group?.name ?? 'Overview';
}

export function canRoleAccessView(role: UserRole, view: NavView): boolean {
  const item = railNavItems.find(i => isLinkItem(i) && i.id === view);
  if (!item || item.isSection) return true;
  return item.allowedRoles?.includes(role) ?? true;
}

const ROLE_LABELS: Partial<Record<UserRole, string>> = {
  COUNTER_CLERK: 'Counter clerk',
  DISPATCH_CLERK: 'Dispatch clerk',
  RECEIVING_CLERK: 'Receiving clerk',
  COLLECTION_CLERK: 'Collection clerk',
  BRANCH_MGR: 'Branch manager',
  HO_ADMIN: 'Head office admin',
  SYS_ADMIN: 'System admin',
};

const roleLabel = (role: UserRole) =>
  ROLE_LABELS[role] ??
  role
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/^\w/, c => c.toUpperCase());

const initialsOf = (fullName: string) =>
  fullName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase() ?? '')
    .join('');

const STORAGE_KEY = 'platinum.rail.collapsed';

// useLayoutEffect warns during SSR; fall back to useEffect on the server.
const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

type Tip = { label: string; hint?: string; x: number; y: number };

export const SidebarRail: React.FC<SidebarRailProps> = ({
  activeView,
  onSelectView,
  isMobileOpen,
  onMobileClose,
  currentUser,
  activeBranchId,
  badgeCounts,
}) => {
  const [collapsed, setCollapsed] = useState<boolean>(false);
  const [closedGroups, setClosedGroups] = useState<string[]>([]);
  function toggleGroup(name: string) {
    setClosedGroups(groups => groups.includes(name) ? groups.filter(group => group !== name) : [...groups, name]);
  }
  const mobileMenu = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = mobileMenu.current;
    if (isMobileOpen && dialog && !dialog.open) dialog.showModal();
    if (!isMobileOpen && dialog?.open) dialog.close();
  }, [isMobileOpen]);
  const [tip, setTip] = useState<Tip | null>(null);

  const effectiveBranchId = activeBranchId || currentUser.homeBranchId;
  const currentBranch = BRANCHES.find(b => b.id === effectiveBranchId);
  const canBook = canRoleAccessView(currentUser.role, 'booking');

  /* ---- collapse state: restore, persist, and publish to <html> ---------- */
  // Restore the saved choice before first paint (state starts expanded so the
  // server and client markup match).
  useIsoLayoutEffect(() => {
    try {
      if (window.localStorage.getItem(STORAGE_KEY) === '1') setCollapsed(true);
    } catch {
      /* storage unavailable — stay expanded */
    }
  }, []);

  // CSS reads html[data-rail] to size the rail AND the page offset (.app-shell),
  // so the content can never overlap the rail after a collapse.
  useIsoLayoutEffect(() => {
    document.documentElement.dataset.rail = collapsed ? 'collapsed' : 'expanded';
  }, [collapsed]);

  useEffect(() => {
    return () => {
      delete document.documentElement.dataset.rail;
    };
  }, []);

  const applyCollapsed = useCallback((next: boolean) => {
    setCollapsed(next);
    setTip(null);
    try {
      window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, []);

  const onToggleCollapse = () => applyCollapsed(!collapsed);

  // "[" or Ctrl/Cmd+B toggles the rail (ignored while typing in a field).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      const isBracket = e.key === '[' && !e.metaKey && !e.ctrlKey && !e.altKey;
      const isCtrlB = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b';
      if (isBracket || isCtrlB) {
        e.preventDefault();
        applyCollapsed(!collapsed);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [collapsed, applyCollapsed]);

  /* ---- tooltips for the icon-only rail ---------------------------------- */
  const showTip = (e: React.SyntheticEvent<HTMLElement>, label: string, hint?: string) => {
    if (!collapsed) return;
    // Keyboard focus only — a mouse click already has the pointer tooltip.
    if (e.type === 'focus' && !e.currentTarget.matches(':focus-visible')) return;
    const r = e.currentTarget.getBoundingClientRect();
    setTip({ label, hint, x: r.right + 12, y: r.top + r.height / 2 });
  };
  const hideTip = () => setTip(null);

  const tabs = [
    { id: 'dashboard' as NavView, label: 'Dashboard', icon: LayoutDashboard },
    ...(canBook ? [{ id: 'booking' as NavView, label: 'Register', icon: PackagePlus }] : []),
    { id: 'tracking' as NavView, label: 'Tracking', icon: Search },
    { id: 'manifests' as NavView, label: 'Dispatch', icon: Truck },
    { id: 'settings' as NavView, label: 'Settings', icon: Settings },
  ].filter(tab => canRoleAccessView(currentUser.role, tab.id));

  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose;

  return (
    <>
      <dialog ref={mobileMenu} aria-labelledby="mobile-sections-title" onClose={onMobileClose} className="pcms-mobile-menu">
        <div className="flex items-center justify-between border-b border-border-primary pl-2">
          <h2 id="mobile-sections-title" className="text-sm font-semibold">Workspace navigation</h2>
          <button type="button" aria-label="Close navigation menu"
            className="grid size-11 place-items-center rounded-lg text-brand-primary hover:bg-bg-tertiary"
            onClick={onMobileClose}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <nav aria-label="All workspace sections">
          {NAV_GROUPS.map(group => {
            const items = group.items.filter(isLinkItem).filter(item => canRoleAccessView(currentUser.role, item.id));
            const overview = group.name === 'Overview';
            const open = overview || !closedGroups.includes(group.name);
            const id = 'mobile-group-' + group.name.toLowerCase();
            return items.length > 0 && <section key={group.name} className="mt-1">
              {!overview && <button type="button" aria-expanded={open} aria-controls={id}
                onClick={() => toggleGroup(group.name)} className="nav-group-toggle flex min-h-11 w-full items-center justify-between rounded-lg px-2.5 text-left text-sm font-semibold text-text-secondary hover:bg-bg-tertiary">
                {group.name}<ChevronRight size={15} aria-hidden="true" />
              </button>}
              <div id={id} hidden={!open} className="nav-group-items">
              {items.map(({id, label, icon: Icon}) => <button key={id} type="button"
                aria-current={activeView === id ? 'page' : undefined}
                className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm aria-[current=page]:bg-brand-primary-light aria-[current=page]:text-brand-primary"
                onClick={() => { onSelectView(id); onMobileClose(); }}>
                <Icon size={17} aria-hidden="true" />{label}
              </button>)}
              </div>
            </section>;
          })}
        </nav>
      </dialog>
      {/* ---------------------------------------------------------------- */}
      {/* Desktop rail — floating glass panel; width driven by --rail-w     */}
      {/* ---------------------------------------------------------------- */}
      <aside
        className="app-rail hidden lg:flex flex-col fixed z-30"
        data-collapsed={collapsed ? 'true' : 'false'}
        aria-label="Main navigation"
      >
        {/* Head: brand + collapse toggle */}
        <div className="rail-head">
          <button
            type="button"
            onClick={() => onSelectView('dashboard')}
            className="rail-brand cursor-pointer"
            title={collapsed ? 'Platinum — Dashboard' : undefined}
            aria-label="Platinum — Dashboard"
          >
            <span className="rail-logo" aria-hidden="true">
              P
            </span>
            <span className="rail-text">
              <span className="rail-brand-name">Platinum</span>
              <span className="rail-brand-sub">Courier &amp; Logistics</span>
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleCollapse}
            onMouseEnter={e => showTip(e, 'Expand', '[')}
            onMouseLeave={hideTip}
            onFocus={e => showTip(e, 'Expand', '[')}
            onBlur={hideTip}
            className="rail-toggle cursor-pointer"
            aria-expanded={!collapsed}
            aria-controls="app-rail-nav"
            aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'}
            title={collapsed ? undefined : 'Collapse navigation ( [ )'}
          >
            <ToggleIcon strokeWidth={1.6} aria-hidden="true" />
          </button>
        </div>

        {/* Navigation */}
        <nav id="app-rail-nav" className="rail-nav" aria-label="Sections" onScroll={hideTip}>
          {NAV_GROUPS.map(group => {
            const visible = group.items
              .filter(isLinkItem)
              .filter(item => !item.allowedRoles || item.allowedRoles.includes(currentUser.role));
            if (visible.length === 0) return null;
            const overview = group.name === 'Overview';
            const open = overview || collapsed || !closedGroups.includes(group.name);
            const id = 'rail-group-' + group.name.toLowerCase();

            return (
              <React.Fragment key={group.name}>
                {!overview && (collapsed ? <div className="rail-section" aria-hidden="true" /> :
                  <button type="button" className="rail-group-toggle nav-group-toggle"
                    aria-expanded={open} aria-controls={id} onClick={() => toggleGroup(group.name)}>
                    <span>{group.name}</span><ChevronRight size={14} aria-hidden="true" />
                  </button>
                )}

                <div id={id} hidden={!open} className="nav-group-items rail-group-items">
                {visible.map(item => {
                  const isActive = activeView === item.id;
                  const count = item.badgeKey ? badgeCounts[item.badgeKey] : 0;
                  const Icon = item.icon;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectView(item.id)}
                      onMouseEnter={e => showTip(e, item.label)}
                      onMouseLeave={hideTip}
                      onFocus={e => showTip(e, item.label)}
                      onBlur={hideTip}
                      data-active={isActive ? 'true' : undefined}
                      aria-current={isActive ? 'page' : undefined}
                      aria-label={count > 0 ? `${item.label}, ${count} pending` : item.label}
                      className="rail-item cursor-pointer"
                    >
                      <Icon className="rail-icon" strokeWidth={1.6} aria-hidden="true" />
                      <span className="rail-text rail-label">{item.label}</span>
                      {count > 0 && (
                        <span className="rail-badge" aria-hidden="true">
                          {count > 99 ? '99+' : count}
                        </span>
                      )}
                    </button>
                  );
                })}
                </div>
              </React.Fragment>
            );
          })}
        </nav>

        {/* Footer: who is signed in */}
        <div className="rail-foot">
          <div
            className="rail-user"
            title={collapsed ? `${currentUser.fullName} · ${roleLabel(currentUser.role)}` : undefined}
          >
            <span className="rail-avatar" aria-hidden="true">
              {initialsOf(currentUser.fullName)}
            </span>
            <span className="rail-text">
              <span className="rail-user-name">{currentUser.fullName}</span>
              <span className="rail-user-role">
                {roleLabel(currentUser.role)}
                {currentBranch?.code ? ` · ${currentBranch.code}` : ''}
              </span>
            </span>
          </div>
        </div>
      </aside>

      {/* Tooltip lives outside the <aside>: its backdrop-filter would make it the
          containing block for position: fixed and mis-place the tooltip. */}
      {collapsed && tip && (
        <div className="rail-tip" style={{ left: tip.x, top: tip.y }} role="tooltip">
          <span>{tip.label}</span>
          {tip.hint && <kbd>{tip.hint}</kbd>}
        </div>
      )}

      {/* ---------------------------------------------------------------- */}
      {/* Mobile tab bar                                                    */}
      {/* ---------------------------------------------------------------- */}
      <nav
        className="app-tabbar lg:hidden fixed z-40 flex items-center justify-around px-1.5"
        aria-label="Quick navigation"
      >
        {tabs.map(tab => {
          const isActive = activeView === tab.id;
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectView(tab.id)}
              data-active={isActive ? 'true' : undefined}
              aria-current={isActive ? 'page' : undefined}
              aria-label={tab.label}
              className="tab-item cursor-pointer"
            >
              <Icon className="h-5 w-5" strokeWidth={1.6} aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
};
