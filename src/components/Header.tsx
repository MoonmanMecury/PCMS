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
        setShowNotifications(false);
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
        setShowNotifications(false);
        setShowUserDropdown(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onCommandPalette]);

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
      <div className="w-full min-h-[56px] flex items-center justify-between gap-2 sm:gap-3 rounded-2xl border border-border-primary/80 bg-bg-secondary/90 px-3 py-2.5 sm:px-4 shadow-[0_8px_28px_rgba(38,49,35,0.06)] backdrop-blur-xl">
        {/* Left: Mobile Menu Button & Breadcrumb */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <button type="button" onClick={onMobileMenuClick} className="lg:hidden h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-xl border border-border-primary bg-bg-tertiary/70 text-text-secondary hover:bg-bg-tertiary" aria-label="Open navigation menu">
            <Menu className="h-4 w-4" />
          </button>
          <div className="lg:hidden h-9 w-9 shrink-0 rounded-xl bg-[#D4F53C] text-[#0B0F14] flex items-center justify-center font-black shadow-sm">P</div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] text-text-muted">
              <span className="hidden sm:inline font-medium">{activeGroupLabel || 'Overview'}</span>
              <span className="hidden sm:inline text-text-muted/50">/</span>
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
            'hidden md:flex items-center justify-between gap-3 w-72 lg:w-96 px-3 py-1.5 rounded-xl border text-xs transition-all duration-180 cursor-pointer',
            commandPaletteOpen
              ? 'bg-bg-input border-brand-primary/40 text-text-primary shadow-sm shadow-brand-primary/10'
              : 'bg-bg-input/60 border-border-primary text-text-muted hover:border-border-secondary hover:text-text-secondary'
          )}
          aria-label="Open command palette (⌘K)"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="w-3.5 h-3.5 text-text-muted flex-shrink-0" />
            <span className="truncate">Search parcels, manifests, actions...</span>
          </span>
          <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-bg-tertiary border border-border-primary rounded text-text-muted">
            ⌘K
          </kbd>
        </button>

        {/* Right Section: Branch Context, Online, PWA, Theme, Notifications, Profile */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {/* Branch Context Selector (editable for HO_ADMIN/SYS_ADMIN, locked for branch staff per DEC-004) */}
          <div className="hidden xl:flex items-center gap-2 bg-bg-tertiary/50 border border-border-primary px-2.5 py-1.5 rounded-xl text-xs">
            <Building2 className="w-3.5 h-3.5 text-brand-primary flex-shrink-0" />
            {isGlobalAdmin && onBranchChange ? (
              <select
                value={effectiveBranchId}
                onChange={e => onBranchChange(e.target.value)}
                className="bg-transparent text-text-primary font-semibold text-xs focus:outline-none cursor-pointer"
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
            aria-label="Search (⌘K)"
          >
            <Search className="w-4 h-4" />
          </Button>

          {/* Online Status Pill */}
          <div className="hidden sm:flex items-center gap-1.5 text-[11px] font-medium text-success bg-success-bg border border-success-border px-2.5 py-1 rounded-lg">
            <Wifi className="w-3 h-3" />
            <span>Online</span>
          </div>

          {/* Notification Centre */}
          <div className="relative" ref={notifRef}>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setShowNotifications(s => !s)}
              aria-label="Notification centre"
              className={clsx('relative', notifications.length > 0 && 'text-brand-primary')}
            >
              <Bell className="w-4 h-4" />
              {notifications.length > 0 && (
                <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-brand-primary ring-2 ring-bg-secondary animate-pulse-soft" aria-hidden="true" />
              )}
            </Button>

            {showNotifications && (
              <div className="absolute right-0 mt-2 w-[min(22rem,calc(100vw-1.5rem))] bg-bg-card border border-border-primary rounded-2xl shadow-elevated py-2 z-50 text-xs animate-slide-in-from-top">
                <div className="px-3.5 py-2 border-b border-border-primary flex items-center justify-between">
                  <span className="font-bold text-text-primary">Notification Centre</span>
                  <span className="text-[10px] font-mono bg-brand-primary/15 text-brand-primary px-1.5 py-0.5 rounded-full">
                    {notifications.length} alert{notifications.length !== 1 ? 's' : ''}
                  </span>
                </div>
                <div className="max-h-80 overflow-y-auto divide-y divide-border-primary/60">
                  {notifications.length === 0 ? (
                    <div className="p-6 text-center text-text-muted">
                      <CheckCircle2 className="w-6 h-6 mx-auto mb-1.5 text-success" />
                      <p>All operations nominal. No active alerts.</p>
                    </div>
                  ) : (
                    notifications.map(item => (
                      <button
                        key={item.id}
                        onClick={() => {
                          onNavigate?.(item.targetView);
                          setShowNotifications(false);
                        }}
                        className="w-full px-3.5 py-2.5 text-left hover:bg-bg-tertiary/50 flex items-start gap-2.5 transition-colors duration-150 cursor-pointer"
                      >
                        {item.severity === 'error' || item.severity === 'warning' ? (
                          <AlertTriangle className={clsx('w-4 h-4 flex-shrink-0 mt-0.5', item.severity === 'error' ? 'text-error' : 'text-warning')} />
                        ) : (
                          <Truck className="w-4 h-4 flex-shrink-0 mt-0.5 text-info" />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-text-primary truncate">{item.title}</p>
                          <p className="text-[11px] text-text-muted mt-0.5">{item.description}</p>
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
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
              <div className="text-left hidden md:block">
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
