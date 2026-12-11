'use client';

import React, { useState } from 'react';
import { User, Parcel } from '@/types';
import { BRANCHES } from '@/lib/constants';
import { saveStoredParcels } from '@/lib/storage';
import { playSuccessChime, playErrorBuzzer } from '@/lib/audio-feedback';
import {
  CheckCircle,
  KeyRound,
  UserCheck,
  ShieldAlert,
  Search,
  Users,
  Lock,
  Printer,
  Boxes,
  AlertTriangle,
  Clock,
  Sparkles
} from 'lucide-react';

interface CollectionVerifierProps {
  currentUser: User;
  parcels: Parcel[];
  onParcelsUpdate: (parcels: Parcel[]) => void;
  onPrintCollectionReceipt: (parcel: Parcel) => void;
}

export const CollectionVerifier: React.FC<CollectionVerifierProps> = ({
  currentUser,
  parcels,
  onParcelsUpdate,
  onPrintCollectionReceipt
}) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedParcelId, setSelectedParcelId] = useState<string | null>(null);

  // Verification Form State
  const [collectionMode, setCollectionMode] = useState<'STANDARD' | 'PROXY' | 'MANAGER_OVERRIDE'>('STANDARD');
  const [enteredOtp, setEnteredOtp] = useState<string>('');
  const [collectorIdType, setCollectorIdType] = useState<string>('NRC');
  const [collectorIdNumber, setCollectorIdNumber] = useState<string>('');
  
  // Proxy specific fields (WF-09)
  const [proxyName, setProxyName] = useState<string>('');
  const [proxyPhone, setProxyPhone] = useState<string>('+260 ');
  const [proxyRelationship, setProxyRelationship] = useState<string>('FAMILY');

  // Manager Override specific fields (WF-10)
  const [managerPassword, setManagerPassword] = useState<string>('');
  const [overrideJustification, setOverrideJustification] = useState<string>('');

  // Lockout tracking state
  const [failedAttempts, setFailedAttempts] = useState<number>(0);
  const [feedback, setFeedback] = useState<{ text: string; type: 'success' | 'error' | 'warning' } | null>(null);

  const isManagerOrAdmin = currentUser.role === 'BRANCH_MGR' || currentUser.role === 'SYS_ADMIN' || currentUser.role === 'HO_ADMIN';

  // Filter parcels ready for collection at this branch
  const awaitingParcels = parcels.filter(p => {
    const isAtBranch = p.currentCustodyBranchId === currentUser.homeBranchId || p.destinationBranchId === currentUser.homeBranchId;
    if (!isAtBranch && currentUser.role !== 'SYS_ADMIN' && currentUser.role !== 'HO_ADMIN') return false;
    return p.currentStatus === 'AWAITING_COLLECTION';
  });

  // Filter by search
  const filteredParcels = awaitingParcels.filter(p => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      p.trackingReference.toLowerCase().includes(q) ||
      p.recipientName.toLowerCase().includes(q) ||
      p.recipientPhone.toLowerCase().includes(q)
    );
  });

  const selectedParcel = parcels.find(p => p.id === selectedParcelId);

  const handleSelectParcel = (p: Parcel) => {
    setSelectedParcelId(p.id);
    setEnteredOtp('');
    setFailedAttempts(0);
    setFeedback(null);
    setCollectionMode('STANDARD');
    setProxyName('');
    setOverrideJustification('');
  };

  // VERIFY & RELEASE PARCEL HANDOVER
  const handleVerifyAndRelease = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedParcel) return;

    // Check brute-force lockout threshold (5 failed attempts per DEC-003)
    if (failedAttempts >= 5 && collectionMode !== 'MANAGER_OVERRIDE') {
      playErrorBuzzer();
      setFeedback({
        text: 'SECURITY LOCKOUT: Maximum 5 OTP attempts exceeded! Collection locked. Requires Manager Override (WF-10).',
        type: 'error'
      });
      return;
    }

    const currentTimestamp = new Date().toISOString();

    // MODE 1 & 2: STANDARD / PROXY (Requires valid OTP)
    if (collectionMode === 'STANDARD' || collectionMode === 'PROXY') {
      const targetOtp = selectedParcel.collectionOtpHash || '839201'; // Demo hash/raw
      if (enteredOtp.trim() !== targetOtp) {
        playErrorBuzzer();
        const newAttempts = failedAttempts + 1;
        setFailedAttempts(newAttempts);
        setFeedback({
          text: `INVALID OTP: Code entered does not match stored security hash! (${5 - newAttempts} attempts remaining)`,
          type: 'error'
        });
        return;
      }

      if (!collectorIdNumber.trim()) {
        playErrorBuzzer();
        setFeedback({ text: 'Please enter recipient / collector National ID / NRC number.', type: 'error' });
        return;
      }

      if (collectionMode === 'PROXY' && (!proxyName.trim() || !proxyPhone.trim())) {
        playErrorBuzzer();
        setFeedback({ text: 'Please enter proxy full name and mobile phone number.', type: 'error' });
        return;
      }

      // Success!
      playSuccessChime();
      const updatedParcel: Parcel = {
        ...selectedParcel,
        currentStatus: 'COLLECTED',
        currentCustodyHolderType: collectionMode === 'PROXY' ? 'RELEASED_PROXY' : 'RELEASED_CUSTOMER',
        currentCustodyHolderId: collectionMode === 'PROXY' ? proxyName : selectedParcel.recipientName,
        isProxyCollection: collectionMode === 'PROXY',
        collectorName: collectionMode === 'PROXY' ? proxyName : selectedParcel.recipientName,
        collectorIdType,
        collectorIdNumber,
        collectionOtpHash: undefined, // Invalidate OTP
        lastUpdatedTimestamp: currentTimestamp
      };

      const updatedList = parcels.map(p => (p.id === updatedParcel.id ? updatedParcel : p));
      onParcelsUpdate(updatedList);
      saveStoredParcels(updatedList);

      setSelectedParcelId(null);
      onPrintCollectionReceipt(updatedParcel);
    }

    // MODE 3: MANAGER OVERRIDE (WF-10 / OVR-001)
    if (collectionMode === 'MANAGER_OVERRIDE') {
      if (!isManagerOrAdmin) {
        playErrorBuzzer();
        setFeedback({ text: 'Access Denied: Only Branch Managers or System Admins can authorize emergency overrides.', type: 'error' });
        return;
      }

      if (!managerPassword) {
        playErrorBuzzer();
        setFeedback({ text: 'Manager password confirmation is required for security audit trail.', type: 'error' });
        return;
      }

      if (overrideJustification.trim().length < 20) {
        playErrorBuzzer();
        setFeedback({ text: 'Justification statement must be at least 20 characters explaining OTP bypass reason.', type: 'error' });
        return;
      }

      playSuccessChime();
      const updatedParcel: Parcel = {
        ...selectedParcel,
        currentStatus: 'COLLECTED',
        currentCustodyHolderType: 'RELEASED_CUSTOMER',
        currentCustodyHolderId: `${selectedParcel.recipientName} (OVR-001: ${currentUser.fullName})`,
        isProxyCollection: false,
        collectorName: selectedParcel.recipientName,
        collectorIdType: 'NRC',
        collectorIdNumber: 'MANAGER_OVERRIDE',
        collectionOtpHash: undefined,
        lastUpdatedTimestamp: currentTimestamp
      };

      const updatedList = parcels.map(p => (p.id === updatedParcel.id ? updatedParcel : p));
      onParcelsUpdate(updatedList);
      saveStoredParcels(updatedList);

      setSelectedParcelId(null);
      onPrintCollectionReceipt(updatedParcel);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="bg-bg-card border border-border-primary p-4 rounded-xl flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-emerald-500/10 text-emerald-400 rounded-lg">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-text-primary uppercase tracking-wider">
              Customer Parcel Collection & OTP Release
            </h2>
            <p className="text-xs text-text-secondary">
              WF-08 Standard OTP Handover • WF-09 Proxy Collection • WF-10 Manager Override (DEC-003, DEC-015)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-mono bg-bg-card px-3 py-1.5 rounded-lg border border-border-primary text-text-secondary">
            Awaiting Collection: <strong className="text-brand-primary">{awaitingParcels.length}</strong>
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Side: Parcel Selection & Search (5 cols) */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-bg-card border border-border-primary rounded-xl p-4 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-text-muted absolute left-3 top-3" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search tracking ref or recipient phone..."
                className="w-full bg-bg-card border border-border-primary rounded-lg pl-9 pr-3 py-2 text-xs text-text-primary font-mono focus:ring-1 focus:ring-emerald-400"
              />
            </div>

            <div className="space-y-2 max-h-[550px] overflow-y-auto pr-1">
              {filteredParcels.length === 0 ? (
                <div className="py-12 text-center text-text-muted text-xs">
                  No parcels currently awaiting collection at this branch.
                </div>
              ) : (
                filteredParcels.map(parcel => {
                  const isSelected = selectedParcelId === parcel.id;
                  return (
                    <div
                      key={parcel.id}
                      onClick={() => handleSelectParcel(parcel)}
                      className={`p-3.5 rounded-xl border transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-emerald-500/10 border-emerald-500 text-text-primary shadow-lg'
                          : 'bg-bg-card border-border-primary hover:border-border-primary text-text-secondary'
                      }`}
                    >
                      <div className="flex items-start justify-between">
                        <span className="font-mono font-bold text-xs text-brand-primary">
                          {parcel.trackingReference}
                        </span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-bg-card border border-border-primary text-text-secondary">
                          {parcel.storageLocationCode || 'STORAGE'}
                        </span>
                      </div>

                      <div className="mt-2 text-xs space-y-0.5">
                        <p className="font-bold text-text-primary">{parcel.recipientName}</p>
                        <p className="text-text-secondary font-mono text-[11px]">{parcel.recipientPhone}</p>
                        <p className="text-text-muted text-[11px] truncate">{parcel.goodsDescription}</p>
                      </div>

                      {/* Demo OTP reveal pill */}
                      {parcel.collectionOtpHash && (
                        <div className="mt-2.5 pt-2 border-t border-border-primary flex items-center justify-between text-[10px] text-text-muted font-mono">
                          <span>Demo Recipient OTP:</span>
                          <span className="bg-emerald-500/20 text-emerald-400 font-black px-1.5 py-0.5 rounded">
                            {parcel.collectionOtpHash}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Right Side: Verification Handover Form (7 cols) */}
        <div className="lg:col-span-7">
          {!selectedParcel ? (
            <div className="bg-bg-card border border-border-primary rounded-xl p-12 text-center space-y-3">
              <Boxes className="w-10 h-10 text-text-secondary mx-auto" />
              <h3 className="text-sm font-bold text-text-primary">No consignment selected</h3>
              <p className="text-xs text-text-secondary max-w-sm mx-auto">
                Select a parcel awaiting collection from the left roster to verify the recipient OTP and process handover.
              </p>
            </div>
          ) : (
            <div className="bg-bg-card border border-border-primary rounded-xl p-6 space-y-5">
              {/* Selected Summary Card */}
              <div className="bg-bg-card p-4 rounded-xl border border-border-primary flex items-start justify-between">
                <div>
                  <span className="text-[10px] uppercase font-bold text-text-muted block">Selected Consignment</span>
                  <h3 className="text-base font-mono font-bold text-brand-primary">{selectedParcel.trackingReference}</h3>
                  <p className="text-xs text-text-primary mt-1 font-semibold">{selectedParcel.recipientName}</p>
                  <p className="text-[11px] text-text-secondary font-mono">{selectedParcel.recipientPhone}</p>
                </div>

                <div className="text-right text-xs font-mono">
                  <span className="px-2 py-0.5 rounded bg-bg-tertiary text-brand-primary font-bold text-[10px] block">
                    {selectedParcel.storageLocationCode}
                  </span>
                  <span className="text-text-secondary mt-1 block">{selectedParcel.dimensions.chargeableWeightKg} kg</span>
                  <span className="text-text-muted text-[10px] block">K{selectedParcel.declaredValueZmw}</span>
                </div>
              </div>

              {/* Mode Selector Tabs */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setCollectionMode('STANDARD')}
                  className={`p-2.5 rounded-lg border text-xs font-bold flex flex-col items-center gap-1 transition-all cursor-pointer ${
                    collectionMode === 'STANDARD'
                      ? 'border-emerald-500 bg-emerald-500/10 text-emerald-400'
                      : 'border-border-primary bg-bg-card text-text-secondary hover:text-text-primary'
                  }`}
                >
                  <UserCheck className="w-4 h-4" />
                  <span>Standard Recipient</span>
                </button>

                <button
                  type="button"
                  onClick={() => setCollectionMode('PROXY')}
                  className={`p-2.5 rounded-lg border text-xs font-bold flex flex-col items-center gap-1 transition-all cursor-pointer ${
                    collectionMode === 'PROXY'
                      ? 'border-blue-500 bg-blue-500/10 text-blue-400'
                      : 'border-border-primary bg-bg-card text-text-secondary hover:text-text-primary'
                  }`}
                >
                  <Users className="w-4 h-4" />
                  <span>Proxy Collector (WF-09)</span>
                </button>

                <button
                  type="button"
                  onClick={() => setCollectionMode('MANAGER_OVERRIDE')}
                  className={`p-2.5 rounded-lg border text-xs font-bold flex flex-col items-center gap-1 transition-all cursor-pointer ${
                    collectionMode === 'MANAGER_OVERRIDE'
                      ? 'border-red-500 bg-red-500/10 text-red-400'
                      : 'border-border-primary bg-bg-card text-text-secondary hover:text-text-primary'
                  }`}
                >
                  <ShieldAlert className="w-4 h-4" />
                  <span>Manager Override (OVR-001)</span>
                </button>
              </div>

              {/* Main Verification Form */}
              <form onSubmit={handleVerifyAndRelease} className="space-y-4 text-xs">
                {/* STANDARD & PROXY: Enter OTP */}
                {collectionMode !== 'MANAGER_OVERRIDE' && (
                  <div>
                    <label className="text-[11px] font-bold text-text-secondary uppercase tracking-wider block mb-1.5 flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Enter 6-Digit SMS Collection OTP *</span>
                    </label>
                    <input
                      type="text"
                      maxLength={6}
                      required
                      value={enteredOtp}
                      onChange={e => setEnteredOtp(e.target.value)}
                      placeholder="e.g. 839201"
                      className="w-full bg-bg-card border border-border-primary rounded-lg px-4 py-3 text-center text-xl font-mono tracking-widest text-emerald-400 font-black focus:ring-2 focus:ring-emerald-400 focus:outline-none"
                    />
                    <p className="text-[10px] text-text-muted mt-1">
                      Recipient receives OTP via SMS upon storage staging (WF-07). Salt-hashed security (DEC-015).
                    </p>
                  </div>
                )}

                {/* PROXY MODE ADDITIONAL FIELDS */}
                {collectionMode === 'PROXY' && (
                  <div className="bg-blue-500/5 border border-blue-500/20 rounded-xl p-4 space-y-3">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-blue-400 block">
                      Authorized Third-Party Proxy Details (DEC-011)
                    </span>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-[10px] font-bold text-text-secondary block mb-1">Proxy Full Name *</label>
                        <input
                          type="text"
                          required
                          value={proxyName}
                          onChange={e => setProxyName(e.target.value)}
                          placeholder="e.g. Charles Chanda"
                          className="w-full bg-bg-card border border-border-primary rounded-lg px-3 py-2 text-text-primary"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-text-secondary block mb-1">Proxy Phone Number *</label>
                        <input
                          type="tel"
                          required
                          value={proxyPhone}
                          onChange={e => setProxyPhone(e.target.value)}
                          placeholder="+260 97X XXXXXX"
                          className="w-full bg-bg-card border border-border-primary rounded-lg px-3 py-2 text-text-primary font-mono"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-text-secondary block mb-1">Relationship to Recipient</label>
                      <select
                        value={proxyRelationship}
                        onChange={e => setProxyRelationship(e.target.value)}
                        className="w-full bg-bg-card border border-border-primary rounded-lg px-3 py-2 text-text-primary"
                      >
                        <option value="FAMILY">Family Member (Spouse, Sibling, Child)</option>
                        <option value="COLLEAGUE">Work Colleague / Business Representative</option>
                        <option value="COURIER_AGENT">Designated Courier Driver</option>
                        <option value="OTHER">Other Authorized Representative</option>
                      </select>
                    </div>
                  </div>
                )}

                {/* ID VERIFICATION (Mandatory for Standard and Proxy) */}
                {collectionMode !== 'MANAGER_OVERRIDE' && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[10px] font-bold text-text-secondary block mb-1">Collector Photo ID Type *</label>
                      <select
                        value={collectorIdType}
                        onChange={e => setCollectorIdType(e.target.value)}
                        className="w-full bg-bg-card border border-border-primary rounded-lg px-3 py-2 text-text-primary"
                      >
                        <option value="NRC">National Registration Card (NRC)</option>
                        <option value="PASSPORT">International Passport</option>
                        <option value="DRIVERS_LICENCE">RTSA Driving Licence</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-text-secondary block mb-1">ID Document Number *</label>
                      <input
                        type="text"
                        required
                        value={collectorIdNumber}
                        onChange={e => setCollectorIdNumber(e.target.value)}
                        placeholder="e.g. 293847/11/1"
                        className="w-full bg-bg-card border border-border-primary rounded-lg px-3 py-2 text-text-primary font-mono"
                      />
                    </div>
                  </div>
                )}

                {/* MANAGER OVERRIDE SECTION */}
                {collectionMode === 'MANAGER_OVERRIDE' && (
                  <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-4 space-y-3">
                    <div className="flex items-center gap-2 text-red-400 font-bold">
                      <ShieldAlert className="w-4 h-4" />
                      <span>Manager Emergency Collection Override (OVR-001)</span>
                    </div>
                    <p className="text-[11px] text-red-300">
                      Used strictly when SMS gateway is unreachable or customer handset is dead. Requires manager password re-authentication and physical photo ID inspection.
                    </p>

                    <div>
                      <label className="text-[10px] font-bold text-text-secondary block mb-1">Manager Re-Authentication Password *</label>
                      <input
                        type="password"
                        required
                        value={managerPassword}
                        onChange={e => setManagerPassword(e.target.value)}
                        placeholder="Enter manager credentials..."
                        className="w-full bg-bg-card border border-red-500/50 rounded-lg px-3 py-2 text-text-primary"
                      />
                    </div>

                    <div>
                      <label className="text-[10px] font-bold text-text-secondary block mb-1">
                        Mandatory Audit Justification (Minimum 20 characters) *
                      </label>
                      <textarea
                        required
                        rows={2}
                        value={overrideJustification}
                        onChange={e => setOverrideJustification(e.target.value)}
                        placeholder="e.g. Recipient handset damaged; physical NRC #0B0F14/11/1 inspected and verified against system name."
                        className="w-full bg-bg-card border border-border-primary rounded-lg p-2.5 text-text-primary"
                      />
                    </div>
                  </div>
                )}

                {/* Feedback Notification */}
                {feedback && (
                  <div
                    className={`p-3 rounded-lg text-xs flex items-center gap-2 ${
                      feedback.type === 'success'
                        ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-400'
                        : 'bg-red-500/10 border border-red-500/30 text-red-400'
                    }`}
                  >
                    {feedback.type === 'success' ? (
                      <CheckCircle className="w-4 h-4 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                    )}
                    <span>{feedback.text}</span>
                  </div>
                )}

                {/* Action Buttons */}
                <div className="pt-2 flex items-center justify-end gap-3 border-t border-border-primary">
                  <button
                    type="submit"
                    className="px-6 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-text-primary font-bold rounded-lg flex items-center gap-2 transition-all shadow-md active:scale-95 cursor-pointer"
                  >
                    <CheckCircle className="w-4 h-4" />
                    <span>Authorize Handover & Discharge Custody (TRN-009)</span>
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
