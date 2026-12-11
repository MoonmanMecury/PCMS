'use client';

import React, { useState, useEffect, useRef } from 'react';
import { clsx } from 'clsx';
import { NavView, User } from '@/types';
import { BRANCHES } from '@/lib/constants';
import {
  Shield,
  Building2,
  UserCircle,
  Wifi,
  Download,
  ChevronDown,
  Search,
  Bell,
  AlertTriangle,
  Truck,
  CheckCircle2,
  ChevronRight,
  Settings as SettingsIcon,
  X,
  Menu
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Moon, Sun } from 'lucide-react';

export interface HeaderNotification {
  id: string;
  title: string;
  description: string;
  severity: 'info' | 'warning' | 'error' | 'success';
  targetView: NavView;
}

interface HeaderProps {
  darkMode: boolean;
  onToggleTheme: () => void;
  currentUser: User;
  onSignOut: () => void;
  activeBranchId?: string;
  onBranchChange?: (branchId: string) => void;
  activeViewTitle?: string;
  activeGroupLabel?: string;
  onNavigate?: (view: NavView) => void;
  onCommandPalette?: () => void;
  commandPaletteOpen?: boolean;
  notifications?: HeaderNotification[];
  onMobileMenuClick?: () => void;
}

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const Header: React.FC<HeaderProps> = ({
  darkMode,
  onToggleTheme,
  currentUser,
  onSignOut,
  activeBranchId,
  onBranchChange,
  activeViewTitle,
  activeGroupLabel,
  onNavigate,
  onCommandPalette,
  commandPaletteOpen,
  notifications = [],
  onMobileMenuClick,
}) => {
  const [deferredPrompt, setDeferredPrompt] = useState<InstallPromptEvent | null>(null);
  const [isInstallable, setIsInstallable] = useState(false);
  const [showUserDropdown, setShowUserDropdown] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);

  const dropdownRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const notificationPanel = useRef<HTMLDialogElement>(null);
  const closeNotificationButton = useRef<HTMLButtonElement>(null);

  const effectiveBranchId = activeBranchId || currentUser.homeBranchId;
  const currentBranch = BRANCHES.find(b => b.id === effectiveBranchId);
  const isGlobalAdmin = currentUser.role === 'SYS_ADMIN' || currentUser.role === 'HO_ADMIN';

  useEffect(() => {
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as InstallPromptEvent);
      setIsInstallable(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setShowUserDropdown(false);
      }
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        notificationPanel.current?.close();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        onCommandPalette?.();
      }
      if (e.key === 'Escape') {
        setShowUserDropdown(false);
        if (!notificationPanel.current?.matches(':modal')) notificationPanel.current?.close();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onCommandPalette]);

  useEffect(() => {
    const mobile = window.matchMedia('(max-width: 639px)');
    const closeOnLayoutChange = () => notificationPanel.current?.close();
    mobile.addEventListener('change', closeOnLayoutChange);
    return () => mobile.removeEventListener('change', closeOnLayoutChange);
  }, []);

  function toggleNotifications() {
    const panel = notificationPanel.current;
    if (!panel) return;
    if (panel.open) {
      panel.close();
      return;
    }
    setShowUserDropdown(false);
    if (window.matchMedia('(max-width: 639px)').matches) panel.showModal();
    else panel.show();
    setShowNotifications(true);
    closeNotificationButton.current?.focus();
  }

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstallable(false);
    }
    setDeferredPrompt(null);
  };

  return (
    <header
      className={clsx(
        'sticky top-0 z-30 bg-transparent px-3 pt-3 sm:px-4 sm:pt-4 lg:px-6 lg:pt-5',
        'pb-1'
      )}
    >
      <div className="w-full min-h-[56px] flex items-center justify-between gap-2 sm:gap-3 rounded-2xl border border-border-primary bg-bg-card/95 px-3 py-2 sm:px-4 backdrop-blur-md">
        {/* Left: Mobile Menu Button & Breadcrumb */}
        <div className="flex items-center gap-2 min-w-0 lg:flex-[1_1_12rem]">
          <button type="button" onClick={onMobileMenuClick} className="lg:hidden h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-xl border border-border-primary bg-bg-tertiary/70 text-text-secondary hover:bg-bg-tertiary" aria-label="Open navigation menu">
            <Menu className="h-4 w-4" />
          </button>
          <div className="hidden size-9 shrink-0 items-center justify-center rounded-lg bg-[#D4F53C] font-semibold text-[#0B0F14] sm:flex lg:hidden" aria-hidden="true">P</div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] text-text-muted">
              <span className="hidden 2xl:inline font-medium shrink-0">{activeGroupLabel || 'Overview'}</span>
              <span className="hidden 2xl:inline text-text-muted/50">/</span>
              <span className="font-bold text-text-primary text-[13px] sm:text-sm truncate">
                {activeViewTitle || 'Dashboard'}
              </span>
            </div>
          </div>
        </div>

        {/* Center: Command Palette Search Trigger */}
        <button
          type="button"
          onClick={onCommandPalette}
          className={clsx(
            'hidden md:flex items-center justify-between gap-2 min-w-0 flex-[1_1_16rem] max-w-sm px-3 py-2 rounded-lg border text-sm transition-colors duration-180 cursor-pointer',
            commandPaletteOpen
              ? 'bg-bg-input border-brand-primary/40 text-text-primary'
              : 'bg-bg-input/60 border-border-primary text-text-muted hover:border-border-secondary hover:text-text-secondary'
          )}
          aria-label="Open command palette (⌘K)"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="w-3.5 h-3.5 text-text-muted flex-shrink-0" />
            <span className="truncate">Search workspace</span>
          </span>
          <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-bg-tertiary border border-border-primary rounded text-text-muted">
            ⌘K
          </kbd>
        </button>

        {/* Right Section: Branch Context, Online, PWA, Theme, Notifications, Profile */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {/* Branch Context Selector (editable for HO_ADMIN/SYS_ADMIN, locked for branch staff per DEC-004) */}
          <div className="hidden xl:flex items-center gap-2 bg-bg-secondary border border-border-primary px-3 py-2 rounded-lg text-xs">
            <Building2 className="w-3.5 h-3.5 text-brand-primary flex-shrink-0" />
            {isGlobalAdmin && onBranchChange ? (
              <select
                value={effectiveBranchId}
                onChange={e => onBranchChange(e.target.value)}
                className="max-w-44 bg-transparent text-text-primary font-medium text-xs cursor-pointer"
                aria-label="Select branch context"
              >
                <option value="ALL">All Network Branches</option>
                {BRANCHES.map(b => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            ) : (
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-text-primary truncate max-w-[140px]">
                  {currentBranch?.city || 'Central'}
                </span>
                <span className="text-[10px] bg-bg-secondary text-brand-primary font-mono px-1.5 py-0.5 rounded border border-border-primary">
                  {currentBranch?.code}
                </span>
              </div>
            )}
          </div>

          {isInstallable && (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Download className="w-3.5 h-3.5" />}
              onClick={handleInstallClick}
            >
              Install
            </Button>
          )}

          {/* Mobile Search Icon */}
          <Button
            variant="ghost"
            size="icon"
            onClick={onCommandPalette}
            className="md:hidden"
            aria-label="Search workspace"
          >
            <Search className="w-4 h-4" />
          </Button>

          {/* Online Status Pill */}
          <div className="hidden sm:flex items-center gap-1.5 text-[11px] font-medium text-success bg-success-bg border border-success-border px-2.5 py-1 rounded-lg">
            <Wifi className="w-3 h-3" />
            <span>Online</span>
          </div>

          <div className="relative" ref={notifRef}>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={toggleNotifications}
              aria-label="Notification centre"
              aria-haspopup="dialog"
              aria-controls="notification-panel"
              aria-expanded={showNotifications}
              className={clsx('relative max-sm:min-h-11 max-sm:min-w-11', notifications.length > 0 && 'text-brand-primary')}
            >
              <Bell className="size-4" aria-hidden="true" />
              {notifications.length > 0 && (
                <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-brand-primary ring-2 ring-bg-secondary" aria-hidden="true" />
              )}
            </Button>

            <dialog
              id="notification-panel"
              ref={notificationPanel}
              aria-labelledby="notification-title"
              className="notification-panel border border-border-primary bg-bg-card text-text-primary shadow-elevated"
              onClose={() => setShowNotifications(false)}
              onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
            >
              <div className="flex min-h-0 flex-col">
                <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border-primary px-4 py-3">
                  <div>
                    <h2 id="notification-title" className="text-base font-semibold">Notifications</h2>
                    <p className="mt-0.5 text-xs text-text-secondary">{notifications.length} active {notifications.length === 1 ? 'alert' : 'alerts'}</p>
                  </div>
                  <Button type="button" variant="ghost" size="icon" ref={closeNotificationButton}
                    className="max-sm:min-h-11 max-sm:min-w-11" aria-label="Close notifications"
                    onClick={() => notificationPanel.current?.close()}>
                    <X className="size-5" aria-hidden="true" />
                  </Button>
                </div>
                <div className="min-h-0 overflow-y-auto overscroll-contain">
                  {notifications.length === 0 ? (
                    <div className="px-5 py-9 text-center">
                      <CheckCircle2 className="mx-auto mb-2 size-6 text-success" aria-hidden="true" />
                      <p className="text-sm font-semibold">You’re all caught up</p>
                      <p className="mt-1 text-sm text-text-secondary">There are no active alerts.</p>
                    </div>
                  ) : (
                    <ul className="divide-y divide-border-primary">
                      {notifications.map(item => (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => {
                              notificationPanel.current?.close();
                              onNavigate?.(item.targetView);
                            }}
                            className="flex min-h-16 w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-bg-tertiary/60 focus-visible:bg-bg-tertiary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-primary"
                          >
                            {item.severity === 'error' || item.severity === 'warning' ? (
                              <AlertTriangle aria-hidden="true" className={clsx('mt-0.5 size-4 shrink-0', item.severity === 'error' ? 'text-error' : 'text-warning')} />
                            ) : (
                              <Truck className="mt-0.5 size-4 shrink-0 text-info" aria-hidden="true" />
                            )}
                            <span className="min-w-0 flex-1 break-words">
                              <span className="block text-sm font-semibold">{item.title}</span>
                              <span className="mt-1 block text-sm leading-snug text-text-secondary">{item.description}</span>
                            </span>
                            <ChevronRight className="mt-0.5 size-4 shrink-0 text-text-muted" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </dialog>
          </div>

          {/* User & Role Switcher */}
          <Button type="button" variant="ghost" size="icon" onClick={onToggleTheme}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}>
            {darkMode ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
          </Button>
          <div className="relative" ref={dropdownRef}>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowUserDropdown(s => !s)}
              className="gap-2"
              leftIcon={<UserCircle className="w-4 h-4 text-brand-primary" />}
            >
              <div className="text-left hidden 2xl:block">
                <span className="font-semibold text-text-primary block text-xs leading-tight">
                  {currentUser.fullName}
                </span>
                <span className="text-[10px] text-brand-primary font-mono leading-tight block">
                  {currentUser.role}
                </span>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-text-muted" />
            </Button>

            {showUserDropdown && (
              <div className="absolute right-0 mt-2 w-[min(18rem,calc(100vw-1.5rem))] bg-bg-card border border-border-primary rounded-2xl shadow-elevated py-2 z-50 text-xs animate-slide-in-from-top">
                <Button variant="ghost" fullWidth onClick={onSignOut}>Sign out</Button>
                {onNavigate && (
                  <div className="border-t border-border-primary mt-1 pt-1.5 px-2 flex gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      fullWidth
                      leftIcon={<UserCircle className="w-3.5 h-3.5" />}
                      onClick={() => {
                        onNavigate('profile');
                        setShowUserDropdown(false);
                      }}
                    >
                      Profile
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      fullWidth
                      leftIcon={<SettingsIcon className="w-3.5 h-3.5" />}
                      onClick={() => {
                        onNavigate('settings');
                        setShowUserDropdown(false);
                      }}
                    >
                      Settings
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
