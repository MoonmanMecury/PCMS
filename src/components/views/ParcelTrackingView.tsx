'use client';

import React, { useState, useMemo } from 'react';
import { Parcel, User } from '@/types';
import { BRANCHES } from '@/lib/constants';
import { Card, CardHeader } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { Search, MapPin, Package, Printer, CheckCircle2, Clock, ShieldCheck, ChevronLeft, ChevronRight } from 'lucide-react';

interface ParcelTrackingViewProps {
  parcels: Parcel[];
  currentUser: User;
  onSelectParcel: (parcel: Parcel) => void;
}

const LIFECYCLE_STEPS: Array<{ key: string; label: string }> = [
  { key: 'REGISTERED', label: 'Registered' },
  { key: 'READY_FOR_DISPATCH', label: 'Staged' },
  { key: 'MANIFESTED', label: 'Manifested' },
  { key: 'DISPATCHED', label: 'In Transit' },
  { key: 'ARRIVED_AT_BRANCH', label: 'Arrived' },
  { key: 'AWAITING_COLLECTION', label: 'Ready Pickup' },
  { key: 'COLLECTED', label: 'Collected' },
];

export const ParcelTrackingView: React.FC<ParcelTrackingViewProps> = ({
  parcels,
  currentUser,
  onSelectParcel,
}) => {
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(parcels[0]?.id || null);

  const isGlobal = currentUser.role === 'SYS_ADMIN' || currentUser.role === 'HO_ADMIN';
  const visibleParcels = useMemo(
    () =>
      parcels.filter(p => {
        if (!isGlobal) {
          const inBranch =
            p.originBranchId === currentUser.homeBranchId ||
            p.destinationBranchId === currentUser.homeBranchId ||
            p.currentCustodyBranchId === currentUser.homeBranchId;
          if (!inBranch) return false;
        }
        if (!query.trim()) return true;
        const q = query.toLowerCase();
        return (
          p.trackingReference.toLowerCase().includes(q) ||
          p.senderName.toLowerCase().includes(q) ||
          p.recipientName.toLowerCase().includes(q) ||
          p.recipientPhone.toLowerCase().includes(q)
        );
      }),
    [parcels, isGlobal, currentUser.homeBranchId, query]
  );

  const selected = visibleParcels.find(p => p.id === selectedId) || visibleParcels[0] || null;
  const selectedIndex = selected ? visibleParcels.indexOf(selected) : -1;

  const getStepIndex = (status: Parcel['currentStatus']) => {
    const idx = LIFECYCLE_STEPS.findIndex(s => s.key === status);
    if (idx >= 0) return idx;
    if (status === 'RECEIVED' || status === 'IN_STORAGE') return 4;
    return -1;
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left: Searchable Parcel List */}
      <div className="lg:col-span-4 lg:order-2">
        <Card variant="default" padding="md" className="space-y-4">
          <CardHeader
            title="Parcel Lookup"
            subtitle="Search by tracking ref, sender, or recipient"
            icon={<Search className="w-4 h-4" />}
          />
          <Input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="PLT-YYYYMMDD-NNNNN or phone..."
            leftIcon={<Search className="w-4 h-4" />}
          />

          <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
            {visibleParcels.length === 0 ? (
              <div className="py-10 text-center text-xs text-text-muted">
                No matching parcels found in your branch scope.
              </div>
            ) : (
              visibleParcels.map(p => {
                const orig = BRANCHES.find(b => b.id === p.originBranchId);
                const dest = BRANCHES.find(b => b.id === p.destinationBranchId);
                const isSelected = selected?.id === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedId(p.id)}
                    aria-pressed={isSelected}
                    className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-brand-primary/10 border-brand-primary/50 shadow-sm'
                        : 'bg-bg-primary/50 border-border-primary hover:border-border-secondary'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-xs text-brand-primary">{p.trackingReference}</span>
                      <StatusBadge status={p.currentStatus} size="sm" />
                    </div>
                    <p className="text-xs font-semibold text-text-primary mt-1.5">
                      {orig?.city} → {dest?.city}
                    </p>
                    <p className="text-[11px] text-text-secondary truncate">
                      {p.senderName} → {p.recipientName}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </Card>
      </div>

      {/* Right: Custody & Status Detail */}
      <div className="lg:col-span-8 lg:order-1">
        {!selected ? (
          <Card variant="default" padding="lg" className="text-center py-16">
            <Package className="w-10 h-10 text-text-muted mx-auto mb-3" />
            <p className="text-sm font-semibold text-text-primary">Select a consignment to inspect tracking & custody</p>
          </Card>
        ) : (
          <Card variant="default" padding="lg" className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border-primary">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Tracking Reference</p>
                <h2 className="text-xl font-mono font-black text-brand-primary mt-0.5">{selected.trackingReference}</h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={selected.currentStatus} size="lg" />
                <Button variant="secondary" size="sm" leftIcon={<Printer className="w-3.5 h-3.5" />} onClick={() => onSelectParcel(selected)}>
                  Waybill
                </Button>
              </div>
            </div>
            <nav aria-label="Parcel results" className="flex items-center justify-between gap-2 rounded-xl border border-border-primary bg-bg-tertiary/40 px-3 py-2">
              <Button variant="secondary" size="sm" disabled={selectedIndex <= 0} onClick={() => setSelectedId(visibleParcels[selectedIndex - 1].id)} leftIcon={<ChevronLeft size={14} />}>
                Previous
              </Button>
              <span className="text-xs tabular-nums text-text-secondary" aria-live="polite">
                {selectedIndex + 1} of {visibleParcels.length}
              </span>
              <Button variant="secondary" size="sm" disabled={selectedIndex >= visibleParcels.length - 1} onClick={() => setSelectedId(visibleParcels[selectedIndex + 1].id)} rightIcon={<ChevronRight size={14} />}>
                Next
              </Button>
            </nav>

            {/* Lifecycle Progress Stepper */}
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-text-muted mb-3">Transit Lifecycle</p>
              <div className="grid grid-cols-2 sm:grid-cols-7 gap-2">
                {LIFECYCLE_STEPS.map((step, i) => {
                  const currentIdx = getStepIndex(selected.currentStatus);
                  const completed = currentIdx >= i;
                  return (
                    <div
                      key={step.key}
                      className={`p-2 rounded-xl border text-center text-[10px] font-bold ${
                        completed
                          ? 'bg-success-bg border-success-border text-success-light'
                          : 'bg-bg-tertiary/40 border-border-primary text-text-muted'
                      }`}
                    >
                      {completed ? <CheckCircle2 className="w-3.5 h-3.5 mx-auto mb-1" /> : <Clock className="w-3.5 h-3.5 mx-auto mb-1 opacity-50" />}
                      <span className="block truncate">{step.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Custody & Location */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-bg-tertiary/40 border border-border-primary space-y-1.5">
                <p className="text-[10px] font-bold uppercase text-text-muted flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-brand-primary" /> Current Custody Holder
                </p>
                <p className="text-xs font-bold text-text-primary">{selected.currentCustodyHolderType.replace(/_/g, ' ')}</p>
                <p className="text-xs font-mono text-brand-primary">{selected.currentCustodyHolderId}</p>
                {selected.storageLocationCode && (
                  <p className="text-[11px] text-text-secondary">Bin / Rack: <strong className="font-mono">{selected.storageLocationCode}</strong></p>
                )}
              </div>

              <div className="p-4 rounded-xl bg-bg-tertiary/40 border border-border-primary space-y-1.5">
                <p className="text-[10px] font-bold uppercase text-text-muted flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-info" /> Route & Custody Branch
                </p>
                <p className="text-xs font-semibold text-text-primary">
                  Origin: {BRANCHES.find(b => b.id === selected.originBranchId)?.name}
                </p>
                <p className="text-xs font-semibold text-text-primary">
                  Destination: {BRANCHES.find(b => b.id === selected.destinationBranchId)?.name}
                </p>
                <p className="text-[11px] text-text-secondary">
                  Current Branch: {BRANCHES.find(b => b.id === selected.currentCustodyBranchId)?.code}
                </p>
              </div>
            </div>

            {/* Sender / Recipient & Cargo */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-xl border border-border-primary space-y-1">
                <p className="text-[10px] font-bold uppercase text-text-muted">Sender</p>
                <p className="font-bold text-text-primary">{selected.senderName}</p>
                <p className="font-mono text-text-secondary">{selected.senderPhone}</p>
              </div>
              <div className="p-4 rounded-xl border border-border-primary space-y-1">
                <p className="text-[10px] font-bold uppercase text-text-muted">Recipient</p>
                <p className="font-bold text-text-primary">{selected.recipientName}</p>
                <p className="font-mono text-text-secondary">{selected.recipientPhone}</p>
              </div>
            </div>

            <div className="p-4 rounded-xl border border-border-primary bg-bg-secondary/50 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <p className="text-[10px] font-bold uppercase text-text-muted">Contents & Rating</p>
                <p className="font-semibold text-text-primary">{selected.goodsDescription}</p>
                <p className="text-[11px] text-text-secondary font-mono">
                  Actual: {selected.dimensions.actualWeightKg} kg • Volumetric: {selected.dimensions.volumetricWeightKg} kg • Chargeable: {selected.dimensions.chargeableWeightKg} kg
                </p>
              </div>
              <div className="text-right">
                <p className="text-[10px] font-bold uppercase text-text-muted">Paid Total</p>
                <p className="text-base font-mono font-black text-success">ZMW {selected.pricing.totalPayableZmw.toFixed(2)}</p>
                <p className="text-[10px] text-text-muted font-mono">{selected.paymentReceiptNumber || selected.paymentMethod}</p>
              </div>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
};
