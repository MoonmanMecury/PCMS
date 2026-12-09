'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { clsx } from 'clsx';
import {
  Search,
  ChevronRight,
  PackagePlus,
  Truck,
  ArrowDownToLine,
  CheckCircle2,
  ReceiptText,
  FileSpreadsheet,
  Building2,
  Boxes,
  Users,
  CreditCard,
  ShieldCheck,
  History,
  Settings,
  UserCircle,
  Zap,
  FileText,
  AlertTriangle,
  Eye,
  ExternalLink,
} from 'lucide-react';

export interface CommandPaletteItem {
  id: string;
  label: string;
  description?: string;
  icon?: React.ComponentType<{ className?: string }>;
  category: 'favourites' | 'parcels' | 'manifests' | 'people' | 'finance' | 'pages' | 'actions';
  shortcut?: string;
  onSelect: () => void;
  keywords?: string[];
}

export interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  onSearch?: (query: string) => void;
  items: CommandPaletteItem[];
  placeholder?: string;
}

const CATEGORY_CONFIG = {
  favourites: { label: 'Favourites', icon: Zap, order: 1 },
  parcels: { label: 'Parcels', icon: Boxes, order: 2 },
  manifests: { label: 'Manifests', icon: Truck, order: 3 },
  people: { label: 'People', icon: Users, order: 4 },
  finance: { label: 'Finance', icon: CreditCard, order: 5 },
  pages: { label: 'Go to', icon: ExternalLink, order: 6 },
  actions: { label: 'Actions', icon: Zap, order: 7 },
} as const;

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  onClose,
  onSearch,
  items,
  placeholder = 'Search parcels, manifests, borrowers...',
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [searchHistory, setSearchHistory] = useState<string[]>(() => {
    try {
      const stored = JSON.parse(localStorage.getItem('pcms_command_palette_history') || '[]');
      return Array.isArray(stored) ? stored.filter(item => typeof item === 'string') : [];
    } catch {
      return [];
    }
  });
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const filteredItems = useMemo(() => {
    if (!query.trim()) {
      return items.filter(item => item.category === 'favourites').slice(0, 8);
    }

    const q = query.toLowerCase();
    return items
      .filter((item) => {
        const searchText = [
          item.label,
          item.description,
          ...(item.keywords || []),
        ].join(' ').toLowerCase();
        return searchText.includes(q);
      })
      .sort((a, b) => {
        const aExact = a.label.toLowerCase().startsWith(q);
        const bExact = b.label.toLowerCase().startsWith(q);
        if (aExact && !bExact) return -1;
        if (!aExact && bExact) return 1;
        return CATEGORY_CONFIG[a.category].order - CATEGORY_CONFIG[b.category].order;
      })
      .slice(0, 12);
  }, [query, items]);

  const groupedItems = useMemo(() => {
    const groups: Record<string, CommandPaletteItem[]> = {};
    filteredItems.forEach((item) => {
      if (!groups[item.category]) groups[item.category] = [];
      groups[item.category].push(item);
    });
    return groups;
  }, [filteredItems]);

  const handleSelect = (item: CommandPaletteItem) => {
    item.onSelect();
    const newHistory = [item.label, ...searchHistory.filter(h => h !== item.label)].slice(0, 10);
    setSearchHistory(newHistory);
    try {
      localStorage.setItem('pcms_command_palette_history', JSON.stringify(newHistory));
    } catch {}
    onClose();
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setQuery(e.target.value);
    setSelectedIndex(0);
    onSearch?.(e.target.value);
  };

  useEffect(() => {
    if (!isOpen) return;
    inputRef.current?.focus();
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSelectedIndex((i) => Math.min(i + 1, filteredItems.length - 1));
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSelectedIndex((i) => Math.max(i - 1, 0));
        } else if (e.key === 'Enter') {
          e.preventDefault();
          if (filteredItems[selectedIndex]) {
            filteredItems[selectedIndex].onSelect();
            onClose();
          }
        }
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }
  }, [isOpen, filteredItems, onClose, selectedIndex]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-16 px-4">
      <div
        onClick={onClose}
        className="absolute inset-0 bg-bg-primary/80 backdrop-blur-sm transition-opacity duration-180"
        aria-hidden="true"
      />

      <div
        ref={listRef}
        className="relative w-full max-w-2xl bg-bg-card border border-border-primary rounded-2xl shadow-elevated overflow-hidden animate-scale-in"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
      >
        <div className="p-4 border-b border-border-primary bg-bg-secondary/50">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-text-muted" aria-hidden="true" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={handleInputChange}
              placeholder={placeholder}
              className="w-full bg-bg-input border border-border-primary rounded-xl pl-10 pr-10 py-3 text-sm text-text-primary placeholder:text-text-muted focus:border-border-focus focus:ring-2 focus:ring-border-focus/20 focus:outline-none"
              autoComplete="off"
              spellCheck={false}
            />
            <kbd className="absolute right-3 top-1/2 -translate-y-1/2 px-2 py-0.5 text-[10px] text-text-muted bg-bg-tertiary border border-border-primary rounded">
              ⌘K
            </kbd>
          </div>
        </div>

        <div className="max-h-[60vh] overflow-y-auto">
          {Object.entries(groupedItems).length === 0 ? (
            <div className="p-8 text-center text-text-muted">
              <svg className="w-10 h-10 mx-auto mb-3 text-text-muted/50" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <p className="text-sm font-medium text-text-secondary">No results found</p>
              <p className="text-[11px] mt-1">Try a different search term</p>
            </div>
          ) : (
            <>
              {Object.entries(groupedItems)
                .sort(([a], [b]) => CATEGORY_CONFIG[a as keyof typeof CATEGORY_CONFIG].order - CATEGORY_CONFIG[b as keyof typeof CATEGORY_CONFIG].order)
                .map(([category, catItems]) => {
                  const CategoryIcon = CATEGORY_CONFIG[category as keyof typeof CATEGORY_CONFIG].icon;
                  return (
                    <div key={category} className="border-t border-border-primary/50">
                      <div className="px-4 py-2 text-[10px] font-semibold uppercase tracking-wider text-text-muted bg-bg-secondary/50 flex items-center gap-2">
                        <CategoryIcon className="w-3.5 h-3.5" aria-hidden="true" />
                        {CATEGORY_CONFIG[category as keyof typeof CATEGORY_CONFIG].label}
                        <span className="text-text-muted/50 font-mono">{catItems.length}</span>
                      </div>
                      <div className="divide-y divide-border-primary/50">
                        {catItems.map((item, idx) => (
                          <button
                            key={item.id}
                            onClick={() => handleSelect(item)}
                            className={clsx(
                              'w-full px-4 py-3 text-left flex items-center gap-3 transition-colors duration-150',
                              selectedIndex === idx ? 'bg-brand-primary/12' : 'hover:bg-bg-tertiary/50'
                            )}
                            tabIndex={-1}
                          >
                            {item.icon && (
                              <item.icon
                                className={clsx(
                                  'w-5 h-5 flex-shrink-0',
                                  selectedIndex === idx ? 'text-brand-primary' : 'text-text-muted'
                                )}
                                aria-hidden="true"
                              />
                            )}
                            <div className="flex-1 min-w-0">
                              <p className={clsx(
                                'text-sm font-medium truncate',
                                selectedIndex === idx ? 'text-brand-primary' : 'text-text-primary'
                              )}>
                                {item.label}
                              </p>
                              {item.description && (
                                <p className="text-[11px] text-text-muted truncate">{item.description}</p>
                              )}
                            </div>
                            {item.shortcut && (
                              <kbd className="px-2 py-0.5 text-[10px] text-text-muted bg-bg-tertiary border border-border-primary rounded font-mono">
                                {item.shortcut}
                              </kbd>
                            )}
                            {selectedIndex === idx && (
                              <ChevronRight className="w-4 h-4 text-brand-primary flex-shrink-0" aria-hidden="true" />
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
            </>
          )}

          <div className="px-4 py-3 border-t border-border-primary bg-bg-secondary/50 flex items-center justify-between text-[10px] text-text-muted">
            <div className="flex items-center gap-3">
              <kbd className="px-1.5 py-0.5 bg-bg-tertiary border border-border-primary rounded">↑</kbd>
              <kbd className="px-1.5 py-0.5 bg-bg-tertiary border border-border-primary rounded">↓</kbd>
              <span>Navigate</span>
              <kbd className="px-1.5 py-0.5 bg-bg-tertiary border border-border-primary rounded">↵</kbd>
              <span>Select</span>
              <kbd className="px-1.5 py-0.5 bg-bg-tertiary border border-border-primary rounded">Esc</kbd>
              <span>Close</span>
            </div>
            <span className="font-mono text-text-muted/50">PCMS Command Palette</span>
          </div>
        </div>
      </div>
    </div>
  );
};

export function createCommandPaletteItems(actions: {
  navigate: (view: string) => void;
  newParcel: () => void;
  newManifest: () => void;
  printWaybill: (ref: string) => void;
  printManifest: (id: string) => void;
}): CommandPaletteItem[] {
  return [
    {
      id: 'new-parcel',
      label: 'New Parcel Intake',
      description: 'Register a new consignment and print waybill',
      icon: PackagePlus,
      category: 'favourites',
      shortcut: '⌘N',
      keywords: ['booking', 'intake', 'register', 'create'],
      onSelect: actions.newParcel,
    },
    {
      id: 'new-manifest',
      label: 'Create Dispatch Manifest',
      description: 'Bundle ready parcels for vehicle dispatch',
      icon: Truck,
      category: 'favourites',
      shortcut: '⌘M',
      keywords: ['dispatch', 'manifest', 'vehicle', 'seal'],
      onSelect: actions.newManifest,
    },
    {
      id: 'view-roster',
      label: 'Parcel Roster',
      description: 'Browse all consignments with filters',
      icon: Boxes,
      category: 'parcels',
      shortcut: 'R',
      keywords: ['inventory', 'list', 'search', 'track'],
      onSelect: () => actions.navigate('roster'),
    },
    {
      id: 'track-parcel',
      label: 'Track Parcel',
      description: 'Search by tracking reference',
      icon: Eye,
      category: 'parcels',
      shortcut: 'T',
      keywords: ['tracking', 'find', 'lookup', 'status'],
      onSelect: () => actions.navigate('tracking'),
    },
    {
      id: 'view-manifests',
      label: 'Manifests & Dispatch',
      description: 'View and manage transit manifests',
      icon: Truck,
      category: 'manifests',
      shortcut: 'M',
      keywords: ['dispatch', 'vehicle', 'seal', 'driver'],
      onSelect: () => actions.navigate('manifests'),
    },
    {
      id: 'receiving',
      label: 'Receiving & Verification',
      description: 'Scan inbound parcels piece-by-piece',
      icon: ArrowDownToLine,
      category: 'manifests',
      shortcut: 'V',
      keywords: ['verify', 'scan', 'arrival', 'inbound'],
      onSelect: () => actions.navigate('receiving'),
    },
    {
      id: 'collections',
      label: 'OTP Collection',
      description: 'Verify recipient OTP and release parcels',
      icon: CheckCircle2,
      category: 'people',
      shortcut: 'C',
      keywords: ['collect', 'handover', 'recipient', 'proxy'],
      onSelect: () => actions.navigate('collection'),
    },
    {
      id: 'branches',
      label: 'Branch Network',
      description: 'View all branches and hub status',
      icon: Building2,
      category: 'people',
      shortcut: 'B',
      keywords: ['depot', 'hub', 'network', 'directory'],
      onSelect: () => actions.navigate('branches'),
    },
    {
      id: 'reconciliation',
      label: 'Cashier Reconciliation',
      description: 'End-of-day cash count and shift balancing',
      icon: ReceiptText,
      category: 'finance',
      shortcut: '$',
      keywords: ['cashier', 'shift', 'balance', 'audit'],
      onSelect: () => actions.navigate('reconciliation'),
    },
    {
      id: 'tariffs',
      label: 'Tariff Schedule',
      description: 'View and calculate freight rates',
      icon: FileSpreadsheet,
      category: 'finance',
      keywords: ['rates', 'pricing', 'volumetric', 'insurance'],
      onSelect: () => actions.navigate('tariffs'),
    },
    {
      id: 'dashboard',
      label: 'Dashboard',
      description: 'Operations overview and KPIs',
      icon: ExternalLink,
      category: 'pages',
      shortcut: 'D',
      keywords: ['overview', 'home', 'metrics', 'kpi'],
      onSelect: () => actions.navigate('dashboard'),
    },
    {
      id: 'reports',
      label: 'Reports',
      description: 'Operational and financial reports',
      icon: FileText,
      category: 'pages',
      keywords: ['export', 'analytics', 'branch', 'head-office'],
      onSelect: () => actions.navigate('reports'),
    },
    {
      id: 'settings',
      label: 'Settings',
      description: 'User preferences and system config',
      icon: Settings,
      category: 'pages',
      shortcut: ',',
      keywords: ['preferences', 'profile', 'notifications'],
      onSelect: () => actions.navigate('settings'),
    },
    {
      id: 'refresh',
      label: 'Refresh Data',
      description: 'Reload all data from server',
      icon: Zap,
      category: 'actions',
      shortcut: '⌘R',
      keywords: ['reload', 'sync', 'update'],
      onSelect: () => window.location.reload(),
    },
  ];
}