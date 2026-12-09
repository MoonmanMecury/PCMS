'use client';

import React, { useState } from 'react';
import { Parcel, User } from '@/types';
import { saveStoredParcels } from '@/lib/storage';
import { playSuccessChime, playErrorBuzzer } from '@/lib/audio-feedback';
import confetti from 'canvas-confetti';
import {
  CheckCircle2,
  Search,
  KeyRound,
  UserCheck,
  ShieldCheck,
  AlertTriangle,
  Package,
  MapPin,
  Clock
} from 'lucide-react';

interface CollectionViewProps {
  parcels: Parcel[];
  currentUser: User;
  onParcelsUpdate: (updated: Parcel[]) => void;
}

export const CollectionView: React.FC<CollectionViewProps> = ({
  parcels,
  currentUser,
  onParcelsUpdate
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedParcel, setSelectedParcel] = useState<Parcel | null>(null);
  const [enteredOtp, setEnteredOtp] = useState('');
  const [isProxy, setIsProxy] = useState(false);
  const [collectorName, setCollectorName] = useState('');
  const [collectorId, setCollectorId] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Filter parcels ready for collection at this branch
  const awaitingParcels = parcels.filter(
    p =>
      p.currentCustodyBranchId === currentUser.homeBranchId &&
      p.currentStatus === 'AWAITING_COLLECTION'
  );

  const handleSelectParcel = (parcel: Parcel) => {
    setSelectedParcel(parcel);
    setEnteredOtp('');
    setCollectorName(parcel.recipientName);
    setCollectorId('');
    setIsProxy(false);
    setErrorMessage(null);
    setSuccessMessage(null);
  };

  const handleVerifyAndRelease = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedParcel) return;

    // Check OTP
    const expectedOtp = selectedParcel.collectionOtpHash || '839201';
    if (enteredOtp.trim() !== expectedOtp.trim()) {
      playErrorBuzzer();
      setErrorMessage(`Invalid OTP code entered. Please check SMS sent to recipient.`);
      return;
    }

    if (!collectorId.trim()) {
      setErrorMessage('Please capture recipient / collector National ID (NRC) or Passport number.');
      return;
    }

    // Success: transition parcel to COLLECTED
    const updatedParcels = parcels.map(p => {
      if (p.id === selectedParcel.id) {
        return {
          ...p,
          currentStatus: 'COLLECTED' as const,
          currentCustodyHolderType: isProxy ? ('RELEASED_PROXY' as const) : ('RELEASED_CUSTOMER' as const),
          currentCustodyHolderId: collectorId,
          isProxyCollection: isProxy,
          collectorName: collectorName || selectedParcel.recipientName,
          collectorIdType: 'NRC',
          collectorIdNumber: collectorId,
          lastUpdatedTimestamp: new Date().toISOString()
        };
      }
      return p;
    });

    saveStoredParcels(updatedParcels);
    onParcelsUpdate(updatedParcels);
    playSuccessChime();

    // Trigger celebration confetti
    try {
      confetti({
        particleCount: 80,
        spread: 60,
        origin: { y: 0.6 }
      });
    } catch {
      // safe fallback
    }

    setSuccessMessage(`Consignment ${selectedParcel.trackingReference} successfully released to ${collectorName}. Custody closed.`);
    setSelectedParcel(null);
    setErrorMessage(null);
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="bg-white border border-border-primary rounded-2xl p-6 shadow-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-text-primary flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-brand-primary" />
            Counter Parcel Collection & Secure OTP Verification
          </h2>
          <p className="text-xs text-text-secondary mt-1">
            Authenticate recipient using 6-digit one-time PIN (OTP), verify national identification, and record custody handover.
          </p>
        </div>
      </div>

      {successMessage && (
        <div className="p-4 rounded-xl bg-emerald-950/40 border border-emerald-800 text-emerald-200 flex items-center gap-3">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 flex-shrink-0" />
          <span className="text-xs font-bold">{successMessage}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Parcels Awaiting Collection */}
        <div className="lg:col-span-5 bg-white border border-border-primary rounded-2xl p-5 shadow-xl flex flex-col h-full">
          <div className="mb-4">
            <h3 className="text-sm font-bold text-text-primary flex items-center justify-between">
              <span>Ready for Handover ({awaitingParcels.length})</span>
            </h3>
            <p className="text-[11px] text-text-secondary mt-0.5">Parcels staged in branch storage inventory</p>

            <div className="relative mt-3">
              <Search className="w-4 h-4 text-text-secondary absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search recipient name or phone..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full bg-bg-card border border-border-primary rounded-lg pl-9 pr-3 py-2 text-xs text-text-primary focus:outline-none focus:border-[#C1DE39]"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto space-y-2.5 max-h-[480px]">
            {awaitingParcels.length === 0 ? (
              <div className="text-center py-10 text-text-muted text-xs">
                No parcels currently awaiting collection at this branch.
              </div>
            ) : (
              awaitingParcels
                .filter(p => {
                  const q = searchQuery.toLowerCase().trim();
                  if (!q) return true;
                  return (
                    p.recipientName.toLowerCase().includes(q) ||
                    p.recipientPhone.includes(q) ||
                    p.trackingReference.toLowerCase().includes(q)
                  );
                })
                .map(parcel => {
                  const isSelected = selectedParcel?.id === parcel.id;
                  return (
                    <div
                      key={parcel.id}
                      onClick={() => handleSelectParcel(parcel)}
                      className={`p-3.5 rounded-xl border transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-bg-tertiary border-border-secondary shadow-md'
                          : 'bg-bg-card border-border-primary hover:bg-bg-tertiary'
                      }`}
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <p className="font-mono text-xs font-bold text-brand-primary">
                            {parcel.trackingReference}
                          </p>
                          <p className="text-xs font-semibold text-text-primary mt-1">
                            {parcel.recipientName}
                          </p>
                          <p className="text-[11px] text-text-secondary font-mono">
                            {parcel.recipientPhone}
                          </p>
                        </div>
                        <span className="text-[10px] bg-bg-tertiary text-brand-primary border border-border-primary px-2 py-0.5 rounded font-mono font-bold">
                          {parcel.storageLocationCode || 'RACK-B-04'}
                        </span>
                      </div>
                    </div>
                  );
                })
            )}
          </div>
        </div>

        {/* Right Column: Collection Verification Form */}
        <div className="lg:col-span-7 bg-white border border-border-primary rounded-2xl p-6 shadow-xl">
          {!selectedParcel ? (
            <div className="h-full flex flex-col items-center justify-center py-16 text-center text-text-muted">
              <KeyRound className="w-12 h-12 text-text-secondary mb-3" />
              <p className="text-sm font-semibold text-text-secondary">Select a Consignment to Authenticate</p>
              <p className="text-xs text-text-muted mt-1 max-w-sm">
                Choose a parcel awaiting pickup from the inventory roster on the left to verify customer OTP and complete handover.
              </p>
            </div>
          ) : (
            <form onSubmit={handleVerifyAndRelease} className="space-y-5">
              <div className="flex items-center justify-between pb-3 border-b border-border-primary">
                <div>
                  <h3 className="text-sm font-bold text-text-primary flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-brand-primary" />
                    Handover Verification: {selectedParcel.trackingReference}
                  </h3>
                  <p className="text-xs text-text-secondary">
                    Storage Bay: <span className="font-mono text-brand-primary font-bold">{selectedParcel.storageLocationCode || 'RACK-A-01'}</span>
                  </p>
                </div>
              </div>

              {/* Error Alert */}
              {errorMessage && (
                <div className="p-3 bg-rose-950/40 border border-rose-800 text-rose-200 rounded-xl text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-400 flex-shrink-0" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {/* Parcel Details Card */}
              <div className="bg-bg-card border border-border-primary rounded-xl p-4 grid grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-text-muted text-[10px] uppercase font-bold block">Sender</span>
                  <p className="text-text-primary font-medium">{selectedParcel.senderName}</p>
                  <p className="text-text-secondary font-mono text-[11px]">{selectedParcel.senderPhone}</p>
                </div>
                <div>
                  <span className="text-text-muted text-[10px] uppercase font-bold block">Designated Recipient</span>
                  <p className="text-text-primary font-medium">{selectedParcel.recipientName}</p>
                  <p className="text-text-secondary font-mono text-[11px]">{selectedParcel.recipientPhone}</p>
                </div>
                <div>
                  <span className="text-text-muted text-[10px] uppercase font-bold block">Consignment Contents</span>
                  <p className="text-text-secondary truncate">{selectedParcel.goodsDescription}</p>
                </div>
                <div>
                  <span className="text-text-muted text-[10px] uppercase font-bold block">Declared Value</span>
                  <p className="text-brand-primary font-mono font-bold">ZMW {selectedParcel.declaredValueZmw.toFixed(2)}</p>
                </div>
              </div>

              {/* OTP Input Field */}
              <div>
                <label className="block text-xs font-semibold text-text-primary mb-1">
                  Customer 6-Digit Collection OTP <span className="text-rose-400">*</span>
                </label>
                <div className="relative">
                  <input
                    type="text"
                    maxLength={6}
                    required
                    placeholder="Enter 6-digit SMS OTP"
                    value={enteredOtp}
                    onChange={e => setEnteredOtp(e.target.value.replace(/\D/g, ''))}
                    className="w-full bg-bg-card border border-border-secondary focus:border-purple-400 rounded-xl px-4 py-3 text-lg font-mono tracking-widest text-center text-text-primary placeholder:text-text-secondary focus:outline-none"
                  />
                </div>
                <div className="flex items-center justify-between mt-1 text-[11px] text-text-muted">
                  <span>Recipient received code via SMS on intake</span>
                  <span className="font-mono text-text-secondary">
                    Demo OTP: <strong className="text-brand-primary">{selectedParcel.collectionOtpHash || '839201'}</strong>
                  </span>
                </div>
              </div>

              {/* Proxy Handover Checkbox */}
              <div className="bg-bg-card border border-border-primary rounded-xl p-3">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isProxy}
                    onChange={e => setIsProxy(e.target.checked)}
                    className="w-4 h-4 rounded text-brand-primary bg-bg-tertiary border-border-primary"
                  />
                  <span className="text-xs font-medium text-text-secondary">
                    Third-Party Proxy Pickup (Authorized Agent)
                  </span>
                </label>
              </div>

              {/* Collector Identification Info */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-text-secondary mb-1">
                    Collector Full Name
                  </label>
                  <input
                    type="text"
                    value={collectorName}
                    onChange={e => setCollectorName(e.target.value)}
                    required
                    className="w-full bg-bg-card border border-border-primary rounded-xl px-3 py-2 text-xs text-text-primary"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-text-secondary mb-1">
                    Collector National ID (NRC) / Passport
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 123456/11/1"
                    value={collectorId}
                    onChange={e => setCollectorId(e.target.value)}
                    required
                    className="w-full bg-bg-card border border-border-primary rounded-xl px-3 py-2 text-xs font-mono text-text-primary"
                  />
                </div>
              </div>

              {/* Handover Action Button */}
              <button
                type="submit"
                className="w-full bg-gradient-to-r from-[#2F5BFF] to-[#2F5BFF] hover:from-[#2F5BFF] hover:to-[#2F5BFF] text-white font-bold text-xs py-3 rounded-xl flex items-center justify-center gap-2 shadow-lg shadow-[#2F5BFF]/10 active:scale-98 transition-all cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4 stroke-[2.5]" />
                <span>Verify OTP & Release Consignment</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
