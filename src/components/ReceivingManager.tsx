'use client';

import React, { useState } from 'react';
import { User, Parcel, Manifest } from '@/types';
import { BRANCHES } from '@/lib/constants';
import { saveStoredManifests, saveStoredParcels } from '@/lib/storage';
import { playSuccessChime, playErrorBuzzer } from '@/lib/audio-feedback';
import {
  Inbox,
  Truck,
  ScanLine,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ShieldCheck,
  PackageCheck,
  Building2,
  Lock,
  Boxes,
  FileCheck2,
  Send,
  Eye,
  X,
  FileText
} from 'lucide-react';

interface ReceivingManagerProps {
  currentUser: User;
  parcels: Parcel[];
  manifests: Manifest[];
  onParcelsUpdate: (parcels: Parcel[]) => void;
  onManifestsUpdate: (manifests: Manifest[]) => void;
}

export const ReceivingManager: React.FC<ReceivingManagerProps> = ({
  currentUser,
  parcels,
  manifests,
  onParcelsUpdate,
  onManifestsUpdate
}) => {
  // Active verification session
  const [activeVerifyingManifestId, setActiveVerifyingManifestId] = useState<string | null>(null);
  const [scannedBarcode, setScannedBarcode] = useState<string>('');
  const [storageBinInput, setStorageBinInput] = useState<string>('RACK-B-01');
  const [feedback, setFeedback] = useState<{ text: string; type: 'success' | 'error' | 'warning' } | null>(null);

  // Arrival Modal State (Log Vehicle Arrival)
  const [arrivingManifest, setArrivingManifest] = useState<Manifest | null>(null);
  const [sealStatus, setSealStatus] = useState<'INTACT' | 'BROKEN' | 'MISSING'>('INTACT');
  const [sealVerificationNotes, setSealVerificationNotes] = useState<string>('');

  // Discrepancy Modal State (Flag Damaged Parcel - WF-11)
  const [damagingParcel, setDamagingParcel] = useState<Parcel | null>(null);
  const [damageCategory, setDamageCategory] = useState<'CRUSHED' | 'TORN' | 'WET_LIQUID_LEAK' | 'BROKEN_CONTENTS' | 'TAMPERED_OPEN'>('CRUSHED');
  const [damageNotes, setDamageNotes] = useState<string>('');

  // Driver Clearance Certificate Modal
  const [clearanceManifest, setClearanceManifest] = useState<Manifest | null>(null);

  // SMS Notification toast
  const [lastSmsNotification, setLastSmsNotification] = useState<{
    phone: string;
    recipientName: string;
    trackingRef: string;
    otp: string;
  } | null>(null);

  const currentBranch = BRANCHES.find(b => b.id === currentUser.homeBranchId) || BRANCHES[0];
  const isGlobalAdmin = currentUser.role === 'SYS_ADMIN' || currentUser.role === 'HO_ADMIN';

  // Inbound manifests destined for this branch
  const inboundManifests = manifests.filter(m => {
    if (isGlobalAdmin) return true;
    return m.destinationBranchId === currentUser.homeBranchId;
  });

  const enRouteManifests = inboundManifests.filter(m => m.status === 'DISPATCHED');
  const arrivedManifests = inboundManifests.filter(
    m => m.status === 'ARRIVED' || m.status === 'VERIFYING' || m.status === 'CLOSED_VERIFIED' || m.status === 'DISCREPANT'
  );

  const activeManifest = manifests.find(m => m.id === activeVerifyingManifestId);
  const activeManifestParcels = parcels.filter(p => activeManifest?.parcelIds.includes(p.id));

  // LOG VEHICLE ARRIVAL (WF-06 / TRN-005)
  const handleConfirmArrival = (e: React.FormEvent) => {
    e.preventDefault();
    if (!arrivingManifest) return;

    playSuccessChime();
    const arrivedTimestamp = new Date().toISOString();

    const updatedManifest: Manifest = {
      ...arrivingManifest,
      status: 'ARRIVED',
      sealStatus,
      arrivedAt: arrivedTimestamp
    };

    // Note: DEC-002: Manifest arrival does NOT auto-receive parcels!
    // Parcels transition from DISPATCHED to ARRIVED_AT_BRANCH
    const updatedParcels = parcels.map(p => {
      if (arrivingManifest.parcelIds.includes(p.id)) {
        return {
          ...p,
          currentStatus: 'ARRIVED_AT_BRANCH' as const,
          currentCustodyHolderType: 'BRANCH_RECEIVING' as const,
          currentCustodyBranchId: currentUser.homeBranchId,
          lastUpdatedTimestamp: arrivedTimestamp
        };
      }
      return p;
    });

    const updatedManifests = manifests.map(m => (m.id === updatedManifest.id ? updatedManifest : m));
    onManifestsUpdate(updatedManifests);
    saveStoredManifests(updatedManifests);
    onParcelsUpdate(updatedParcels);
    saveStoredParcels(updatedParcels);

    setArrivingManifest(null);
    setFeedback({
      text: `Vehicle arrived! Manifest ${updatedManifest.manifestNumber} status set to ARRIVED. Ready for piece-by-piece scan verification.`,
      type: 'success'
    });
  };

  // START VERIFICATION SESSION
  const handleStartVerifying = (manifest: Manifest) => {
    const updatedManifest: Manifest = {
      ...manifest,
      status: 'VERIFYING',
      verifiedParcelIds: manifest.verifiedParcelIds || []
    };
    const updatedManifests = manifests.map(m => (m.id === updatedManifest.id ? updatedManifest : m));
    onManifestsUpdate(updatedManifests);
    saveStoredManifests(updatedManifests);
    setActiveVerifyingManifestId(manifest.id);
    setFeedback(null);
  };

  // PIECE-BY-PIECE SCAN VERIFY PARCEL (WF-06 / WF-07)
  const handleScanInboundParcel = (barcodeInput: string) => {
    if (!activeManifest) return;
    const trimmed = barcodeInput.trim().toUpperCase();
    if (!trimmed) return;

    // Check if parcel exists
    const parcel = parcels.find(p => p.trackingReference.toUpperCase() === trimmed);

    if (!parcel) {
      playErrorBuzzer();
      setFeedback({
        text: `SURPLUS / UNMANIFESTED: Tracking number ${trimmed} does not exist in PCMS database!`,
        type: 'error'
      });
      return;
    }

    // Check if on this manifest
    if (!activeManifest.parcelIds.includes(parcel.id)) {
      playErrorBuzzer();
      setFeedback({
        text: `SURPLUS PARCEL (WF-11C): Parcel ${trimmed} is NOT on manifest ${activeManifest.manifestNumber}! Flagged as surplus.`,
        type: 'warning'
      });
      return;
    }

    const verifiedIds = activeManifest.verifiedParcelIds || [];
    if (verifiedIds.includes(parcel.id)) {
      playErrorBuzzer();
      setFeedback({
        text: `Parcel ${trimmed} has already been verified for this receiving session.`,
        type: 'warning'
      });
      return;
    }

    // Success verification: Transition to RECEIVED -> AWAITING_COLLECTION (WF-07)
    playSuccessChime();
    const updatedVerified = [...verifiedIds, parcel.id];

    // Generate 6-digit OTP (DEC-003 / WF-07)
    const rawOtp = (100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000)).toString();
    const otpExpiryTime = new Date(new Date().getTime() + 72 * 3600000).toISOString(); // 72-hour validity
    const binCode = storageBinInput.trim().toUpperCase() || 'RACK-B-01';

    // Update parcel status to AWAITING_COLLECTION (TRN-008)
    const updatedParcels = parcels.map(p => {
      if (p.id === parcel.id) {
        return {
          ...p,
          currentStatus: 'AWAITING_COLLECTION' as const,
          currentCustodyHolderType: 'BRANCH_INVENTORY' as const,
          currentCustodyHolderId: binCode,
          storageLocationCode: binCode,
          collectionOtpHash: rawOtp, // Demo display
          collectionOtpExpiry: otpExpiryTime,
          receivedAt: new Date().toISOString(),
          lastUpdatedTimestamp: new Date().toISOString()
        };
      }
      return p;
    });

    const updatedManifest: Manifest = {
      ...activeManifest,
      verifiedParcelIds: updatedVerified
    };

    const updatedManifests = manifests.map(m => (m.id === updatedManifest.id ? updatedManifest : m));
    onManifestsUpdate(updatedManifests);
    saveStoredManifests(updatedManifests);
    onParcelsUpdate(updatedParcels);
    saveStoredParcels(updatedParcels);

    setScannedBarcode('');
    setFeedback({
      text: `VERIFIED & STORED: ${parcel.trackingReference} placed in ${binCode}. Recipient OTP generated.`,
      type: 'success'
    });

    // Simulated SMS notification payload
    setLastSmsNotification({
      phone: parcel.recipientPhone,
      recipientName: parcel.recipientName,
      trackingRef: parcel.trackingReference,
      otp: rawOtp
    });

    // Increment storage bin
    const binNum = parseInt(binCode.split('-')[2] || '1', 10) + 1;
    setStorageBinInput(`RACK-B-${String(binNum).padStart(2, '0')}`);
  };

  // FLAG DAMAGED PARCEL (WF-11A)
  const handleConfirmDamage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!damagingParcel || !activeManifest) return;

    playErrorBuzzer();
    const damagedIds = activeManifest.damagedParcelIds || [];
    const verifiedIds = activeManifest.verifiedParcelIds || [];

    const updatedManifest: Manifest = {
      ...activeManifest,
      damagedParcelIds: Array.from(new Set([...damagedIds, damagingParcel.id])),
      verifiedParcelIds: Array.from(new Set([...verifiedIds, damagingParcel.id]))
    };

    const updatedParcels = parcels.map(p => {
      if (p.id === damagingParcel.id) {
        return {
          ...p,
          currentStatus: 'DAMAGED' as const,
          currentCustodyHolderType: 'BRANCH_QUARANTINE' as const,
          currentCustodyHolderId: 'QUARANTINE-BAY-01',
          storageLocationCode: 'QUARANTINE-BAY-01',
          damageCategory,
          damageNotes,
          discrepancyType: 'DAMAGED' as const,
          lastUpdatedTimestamp: new Date().toISOString()
        };
      }
      return p;
    });

    const updatedManifests = manifests.map(m => (m.id === updatedManifest.id ? updatedManifest : m));
    onManifestsUpdate(updatedManifests);
    saveStoredManifests(updatedManifests);
    onParcelsUpdate(updatedParcels);
    saveStoredParcels(updatedParcels);

    setDamagingParcel(null);
    setDamageNotes('');
    setFeedback({
      text: `PARCEL QUARANTINED: ${damagingParcel.trackingReference} flagged as DAMAGED (${damageCategory}) in QUARANTINE-BAY-01.`,
      type: 'warning'
    });
  };

  // COMPLETE RECEIVING & ISSUE DRIVER CLEARANCE
  const handleCompleteReceivingSession = () => {
    if (!activeManifest) return;

    const verifiedIds = activeManifest.verifiedParcelIds || [];
    const unverifiedIds = activeManifest.parcelIds.filter(id => !verifiedIds.includes(id));
    const hasDiscrepancy = unverifiedIds.length > 0 || (activeManifest.damagedParcelIds && activeManifest.damagedParcelIds.length > 0);

    // Update missing parcels
    const updatedParcels = parcels.map(p => {
      if (unverifiedIds.includes(p.id)) {
        return {
          ...p,
          currentStatus: 'MISSING' as const,
          discrepancyType: 'MISSING' as const,
          lastUpdatedTimestamp: new Date().toISOString()
        };
      }
      return p;
    });

    const finalStatus = hasDiscrepancy ? 'DISCREPANT' : 'CLOSED_VERIFIED';
    const updatedManifest: Manifest = {
      ...activeManifest,
      status: finalStatus,
      missingParcelIds: unverifiedIds,
      closedAt: new Date().toISOString()
    };

    const updatedManifests = manifests.map(m => (m.id === updatedManifest.id ? updatedManifest : m));
    onManifestsUpdate(updatedManifests);
    saveStoredManifests(updatedManifests);
    onParcelsUpdate(updatedParcels);
    saveStoredParcels(updatedParcels);

    setActiveVerifyingManifestId(null);
    setClearanceManifest(updatedManifest);
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="bg-bg-card border border-border-primary p-4 rounded-xl flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-bg-tertiary text-brand-primary rounded-lg">
            <Inbox className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-text-primary uppercase tracking-wider">
              Inbound Receiving & Barcode Verification
            </h2>
            <p className="text-xs text-text-secondary">
              WF-06 Piece-by-Piece Inbound Scan • WF-07 Storage & OTP Dispatch • WF-11 Discrepancy Protocol (DEC-002)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] font-mono bg-bg-card px-3 py-1.5 rounded-lg border border-border-primary text-text-secondary">
            Receiving Bay: <strong className="text-brand-primary">{currentBranch.code}</strong>
          </span>
        </div>
      </div>

      {/* Real-time SMS Notification Toast Simulation */}
      {lastSmsNotification && (
        <div className="bg-emerald-950/70 border border-emerald-500/40 rounded-xl p-4 flex items-start justify-between shadow-xl animate-fade-in">
          <div className="flex items-start gap-3">
            <div className="p-2 bg-emerald-500/20 text-emerald-400 rounded-lg">
              <Send className="w-4 h-4" />
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400">
                  Transactional SMS Triggered (NTF-002)
                </span>
                <span className="text-xs font-mono text-text-secondary">To: {lastSmsNotification.phone}</span>
              </div>
              <p className="text-xs text-text-primary font-mono">
                &quot;Platinum Courier: Your parcel <span className="text-brand-primary font-bold">{lastSmsNotification.trackingRef}</span> has arrived at {currentBranch.name}. Collection OTP: <span className="text-emerald-400 font-black">{lastSmsNotification.otp}</span>. Valid for 72 hrs. Bring National ID.&quot;
              </p>
            </div>
          </div>
          <button
            onClick={() => setLastSmsNotification(null)}
            className="text-text-secondary hover:text-text-primary transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ACTIVE VERIFICATION SESSION VIEW */}
      {activeManifest && (
        <div className="space-y-5">
          <div className="bg-bg-card border border-border-primary rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border-primary">
              <div>
                <span className="text-[10px] font-bold text-brand-primary uppercase tracking-widest bg-bg-tertiary px-2 py-0.5 rounded">
                  Live Verification Session (WF-06)
                </span>
                <h3 className="text-lg font-mono font-bold text-text-primary mt-1">
                  {activeManifest.manifestNumber}
                </h3>
                <p className="text-xs text-text-secondary">
                  Carrier: {activeManifest.driverFullName} ({activeManifest.vehicleRegistration}) • Seal: #{activeManifest.tamperSealNumber}
                </p>
              </div>

              <div className="flex items-center gap-3 text-xs font-mono">
                <div className="bg-bg-card px-3 py-1.5 rounded-lg border border-border-primary">
                  <span className="text-text-muted text-[10px] block uppercase">Scanned</span>
                  <span className="font-bold text-emerald-400 text-sm">
                    {activeManifest.verifiedParcelIds?.length || 0} / {activeManifest.parcelIds.length}
                  </span>
                </div>
                <div className="bg-bg-card px-3 py-1.5 rounded-lg border border-border-primary">
                  <span className="text-text-muted text-[10px] block uppercase">Damaged</span>
                  <span className="font-bold text-red-400 text-sm">
                    {activeManifest.damagedParcelIds?.length || 0}
                  </span>
                </div>
              </div>
            </div>

            {/* Verification Inputs Bar */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
              <div className="md:col-span-2">
                <label className="text-[11px] font-bold text-text-secondary uppercase tracking-wider block mb-1.5 flex items-center gap-1.5">
                  <ScanLine className="w-3.5 h-3.5 text-brand-primary" />
                  <span>Scan Physical Parcel Barcode</span>
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={scannedBarcode}
                    onChange={e => setScannedBarcode(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleScanInboundParcel(scannedBarcode);
                      }
                    }}
                    placeholder="Scan barcode or enter PLT-YYYYMMDD-NNNNN..."
                    className="flex-1 bg-bg-card border border-border-primary rounded-lg px-4 py-2.5 text-xs text-text-primary font-mono focus:ring-2 focus:ring-[#C1DE39] focus:outline-none"
                  />
                  <button
                    onClick={() => handleScanInboundParcel(scannedBarcode)}
                    className="px-4 py-2 bg-[#2F5BFF] hover:bg-[#2F5BFF] text-[#0B0F14] text-xs font-bold rounded-lg transition-colors cursor-pointer"
                  >
                    Verify Scan
                  </button>
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold text-text-secondary uppercase tracking-wider block mb-1.5 flex items-center gap-1.5">
                  <Boxes className="w-3.5 h-3.5 text-brand-primary" />
                  <span>Assign Storage Bin / Rack</span>
                </label>
                <input
                  type="text"
                  value={storageBinInput}
                  onChange={e => setStorageBinInput(e.target.value)}
                  placeholder="e.g. RACK-B-01"
                  className="w-full bg-bg-card border border-border-primary rounded-lg px-3 py-2.5 text-xs text-text-primary font-mono uppercase focus:ring-2 focus:ring-[#C1DE39] focus:outline-none"
                />
              </div>
            </div>

            {/* Feedback Alert */}
            {feedback && (
              <div
                className={`p-3 rounded-lg text-xs flex items-center gap-2 ${
                  feedback.type === 'success'
                    ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-400'
                    : feedback.type === 'warning'
                    ? 'bg-[#D4F53C]/10 border border-[#DFE6FF] text-[#2449C9]'
                    : 'bg-red-500/10 border border-red-500/30 text-red-400'
                }`}
              >
                {feedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                <span>{feedback.text}</span>
              </div>
            )}
          </div>

          {/* Manifest Line Items Checklist Table */}
          <div className="bg-bg-card border border-border-primary rounded-xl p-5 space-y-4">
            <h4 className="text-xs font-bold text-text-primary uppercase tracking-wider flex items-center gap-2">
              <PackageCheck className="w-4 h-4 text-brand-primary" />
              <span>Manifest Line Items Checklist ({activeManifestParcels.length} Items)</span>
            </h4>

            <div className="border border-border-primary rounded-lg overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-bg-card text-text-secondary uppercase font-semibold text-[10px] border-b border-border-primary">
                  <tr>
                    <th className="py-2.5 px-3">Verification</th>
                    <th className="py-2.5 px-3">Tracking Reference</th>
                    <th className="py-2.5 px-3">Recipient</th>
                    <th className="py-2.5 px-3">Description</th>
                    <th className="py-2.5 px-3 text-right">Chg Wt</th>
                    <th className="py-2.5 px-3">Current Status</th>
                    <th className="py-2.5 px-3">Storage Bin</th>
                    <th className="py-2.5 px-3 text-center">Exception</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6EBFB] font-mono text-[11px]">
                  {activeManifestParcels.map(parcel => {
                    const isVerified = activeManifest.verifiedParcelIds?.includes(parcel.id);
                    const isDamaged = parcel.currentStatus === 'DAMAGED';

                    return (
                      <tr key={parcel.id} className="hover:bg-bg-tertiary">
                        <td className="py-2.5 px-3">
                          {isVerified ? (
                            <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400 font-bold bg-emerald-500/10 px-2 py-0.5 rounded">
                              <CheckCircle2 className="w-3 h-3" /> VERIFIED
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] text-[#2449C9] font-bold bg-[#D4F53C]/10 px-2 py-0.5 rounded">
                              PENDING SCAN
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-bold text-text-primary">{parcel.trackingReference}</td>
                        <td className="py-2.5 px-3 font-sans text-text-secondary">{parcel.recipientName}</td>
                        <td className="py-2.5 px-3 font-sans text-text-secondary max-w-[150px] truncate">{parcel.goodsDescription}</td>
                        <td className="py-2.5 px-3 text-right text-text-secondary">{parcel.dimensions.chargeableWeightKg} kg</td>
                        <td className="py-2.5 px-3 font-sans">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              isDamaged
                                ? 'bg-red-500/10 text-red-400 border border-red-500/30'
                                : parcel.currentStatus === 'AWAITING_COLLECTION'
                                ? 'bg-bg-tertiary text-brand-primary border border-border-primary'
                                : 'bg-bg-tertiary text-text-secondary'
                            }`}
                          >
                            {parcel.currentStatus}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-brand-primary font-bold">
                          {parcel.storageLocationCode || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          {!isDamaged && (
                            <button
                              onClick={() => setDamagingParcel(parcel)}
                              className="text-red-400 hover:text-red-300 hover:bg-red-500/10 px-2 py-1 rounded text-[10px] uppercase font-bold cursor-pointer"
                            >
                              Flag Damaged
                            </button>
                          )}
                          {isDamaged && (
                            <span className="text-[10px] text-red-400 font-bold uppercase">
                              QUARANTINED
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Bottom Actions */}
            <div className="pt-4 flex items-center justify-between border-t border-border-primary">
              <button
                onClick={() => setActiveVerifyingManifestId(null)}
                className="px-4 py-2 bg-bg-tertiary hover:bg-bg-tertiary text-text-secondary text-xs font-semibold rounded-lg transition-colors cursor-pointer"
              >
                Pause Verification Session
              </button>

              <button
                onClick={handleCompleteReceivingSession}
                className="px-5 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-text-primary text-xs font-bold rounded-lg flex items-center gap-2 transition-all shadow-md active:scale-95 cursor-pointer"
              >
                <FileCheck2 className="w-4 h-4" />
                <span>Complete Inbound Receiving & Issue Driver Clearance</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* OVERVIEW LIST OF INBOUND SHIPMENTS */}
      {!activeManifest && (
        <div className="space-y-6">
          {/* Section 1: En Route to this Branch */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold text-text-secondary uppercase tracking-wider flex items-center gap-2">
              <Truck className="w-4 h-4 text-blue-400" />
              <span>In-Transit Shipments En Route to {currentBranch.name} ({enRouteManifests.length})</span>
            </h3>

            {enRouteManifests.length === 0 ? (
              <div className="bg-bg-card border border-border-primary rounded-xl p-8 text-center text-text-muted text-xs">
                No trunk vehicles currently en route to this destination branch.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {enRouteManifests.map(manifest => {
                  const origin = BRANCHES.find(b => b.id === manifest.originBranchId);
                  return (
                    <div
                      key={manifest.id}
                      className="bg-bg-card border border-border-primary rounded-xl p-5 space-y-4 hover:border-border-primary transition-colors"
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase font-mono bg-blue-500/10 text-blue-400 border border-blue-500/30">
                            IN TRANSIT
                          </span>
                          <h4 className="font-mono font-bold text-sm text-text-primary mt-1.5">
                            {manifest.manifestNumber}
                          </h4>
                        </div>
                        <span className="text-text-secondary text-[10px] font-mono">
                          Dispatched: {manifest.dispatchedAt ? new Date(manifest.dispatchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                        </span>
                      </div>

                      <div className="bg-bg-card p-3 rounded-lg border border-border-primary text-xs space-y-1.5">
                        <div className="flex items-center justify-between text-text-secondary">
                          <span className="font-semibold text-emerald-400">{origin?.name}</span>
                          <ArrowRight className="w-3.5 h-3.5 text-text-muted" />
                          <span className="font-semibold text-blue-400">{currentBranch.name}</span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-border-primary text-[11px] text-text-secondary font-mono">
                          <div>
                            <span className="block text-[9px] uppercase text-text-muted">Vehicle</span>
                            <span className="font-bold text-text-primary">{manifest.vehicleRegistration}</span>
                          </div>
                          <div>
                            <span className="block text-[9px] uppercase text-text-muted">Driver</span>
                            <span className="font-bold text-text-primary truncate block">{manifest.driverFullName}</span>
                          </div>
                          <div>
                            <span className="block text-[9px] uppercase text-text-muted">Parcels</span>
                            <span className="font-bold text-brand-primary">{manifest.parcelIds.length} pieces</span>
                          </div>
                        </div>
                      </div>

                      <div className="pt-2 flex items-center justify-end">
                        <button
                          onClick={() => setArrivingManifest(manifest)}
                          className="px-4 py-2 bg-[#2F5BFF] hover:bg-[#2F5BFF] text-[#0B0F14] text-xs font-bold rounded-lg flex items-center gap-1.5 transition-all shadow-md active:scale-95 cursor-pointer"
                        >
                          <Inbox className="w-4 h-4" />
                          <span>Log Vehicle Arrival (WF-06)</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Section 2: Arrived at Receiving Bay (Awaiting / In Verification) */}
          <div className="space-y-3 pt-4">
            <h3 className="text-xs font-bold text-text-secondary uppercase tracking-wider flex items-center gap-2">
              <PackageCheck className="w-4 h-4 text-emerald-400" />
              <span>Manifests at Receiving Bay ({arrivedManifests.length})</span>
            </h3>

            {arrivedManifests.length === 0 ? (
              <div className="bg-bg-card border border-border-primary rounded-xl p-8 text-center text-text-muted text-xs">
                No manifests currently docked at receiving bay.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {arrivedManifests.map(manifest => {
                  const origin = BRANCHES.find(b => b.id === manifest.originBranchId);
                  const isClosed = manifest.status === 'CLOSED_VERIFIED' || manifest.status === 'DISCREPANT';

                  return (
                    <div
                      key={manifest.id}
                      className="bg-bg-card border border-border-primary rounded-xl p-5 space-y-4 hover:border-border-primary transition-colors"
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase font-mono ${
                              manifest.status === 'CLOSED_VERIFIED'
                                ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                                : manifest.status === 'DISCREPANT'
                                ? 'bg-red-500/10 text-red-400 border border-red-500/30'
                                : manifest.status === 'VERIFYING'
                                ? 'bg-[#D4F53C]/10 text-[#2449C9] border border-[#DFE6FF]'
                                : 'bg-bg-tertiary text-brand-primary border border-border-primary'
                            }`}
                          >
                            {manifest.status}
                          </span>
                          <h4 className="font-mono font-bold text-sm text-text-primary mt-1.5">
                            {manifest.manifestNumber}
                          </h4>
                        </div>
                        <span className="text-text-secondary text-[10px] font-mono">
                          Seal: {manifest.tamperSealNumber}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2 bg-bg-card p-2.5 rounded-lg border border-border-primary text-center text-xs">
                        <div>
                          <span className="text-[10px] text-text-muted block uppercase">Total Items</span>
                          <span className="font-mono font-bold text-text-primary">{manifest.parcelIds.length}</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-text-muted block uppercase">Verified</span>
                          <span className="font-mono font-bold text-emerald-400">
                            {manifest.verifiedParcelIds?.length || 0}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-text-muted block uppercase">Discrepancy</span>
                          <span className="font-mono font-bold text-red-400">
                            {(manifest.damagedParcelIds?.length || 0) + (manifest.missingParcelIds?.length || 0)}
                          </span>
                        </div>
                      </div>

                      <div className="pt-2 flex items-center justify-between border-t border-border-primary">
                        {isClosed ? (
                          <button
                            onClick={() => setClearanceManifest(manifest)}
                            className="text-xs font-semibold text-emerald-400 hover:text-emerald-300 flex items-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>View Driver Clearance Certificate</span>
                          </button>
                        ) : (
                          <button
                            onClick={() => handleStartVerifying(manifest)}
                            className="px-4 py-2 bg-[#2F5BFF] hover:bg-[#2F5BFF] text-[#0B0F14] text-xs font-bold rounded-lg flex items-center gap-1.5 transition-all shadow-md active:scale-95 cursor-pointer ml-auto"
                          >
                            <ScanLine className="w-4 h-4" />
                            <span>Open Piece-by-Piece Verification Scan</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL 1: LOG VEHICLE ARRIVAL (WF-06) */}
      {arrivingManifest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-bg-card backdrop-blur-sm">
          <div className="bg-bg-card border border-border-primary rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-border-primary flex items-center justify-between bg-bg-card">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-5 h-5 text-brand-primary" />
                <h3 className="text-sm font-bold text-text-primary uppercase tracking-wider">
                  Log Manifest Vehicle Arrival (WF-06)
                </h3>
              </div>
              <button
                onClick={() => setArrivingManifest(null)}
                className="text-text-secondary hover:text-text-primary transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmArrival} className="p-6 space-y-4 text-xs">
              <div className="bg-bg-card p-3.5 rounded-lg border border-border-primary space-y-2">
                <div className="flex justify-between">
                  <span className="text-text-secondary">Manifest Number:</span>
                  <span className="font-mono font-bold text-brand-primary">{arrivingManifest.manifestNumber}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-text-secondary">Driver / Vehicle:</span>
                  <span className="text-text-primary font-semibold">
                    {arrivingManifest.driverFullName} ({arrivingManifest.vehicleRegistration})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-text-secondary">Expected Tamper Seal #:</span>
                  <span className="font-mono font-bold text-red-400">
                    {arrivingManifest.tamperSealNumber}
                  </span>
                </div>
              </div>

              {/* Physical Seal Inspection */}
              <div>
                <label className="text-[11px] font-bold text-text-secondary uppercase tracking-wider block mb-2">
                  Physical Security Seal Inspection
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['INTACT', 'BROKEN', 'MISSING'] as const).map(status => (
                    <button
                      key={status}
                      type="button"
                      onClick={() => setSealStatus(status)}
                      className={`p-2.5 rounded-lg border font-bold text-center cursor-pointer transition-all ${
                        sealStatus === status
                          ? status === 'INTACT'
                            ? 'border-emerald-500 bg-emerald-500/10 text-emerald-400'
                            : 'border-red-500 bg-red-500/10 text-red-400'
                          : 'border-border-primary bg-bg-card text-text-secondary'
                      }`}
                    >
                      {status}
                    </button>
                  ))}
                </div>
              </div>

              {/* DEC-002 Strategic Notice */}
              <div className="bg-[#D4F53C]/10 border border-[#DFE6FF] p-3 rounded-lg text-[#2449C9] text-[11px] space-y-1">
                <p className="font-bold flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" />
                  <span>DEC-002 Compliance Guard</span>
                </p>
                <p>
                  Logging arrival does <strong>NOT</strong> mark parcels received. Each parcel must be verified individually by barcode scan before driver clearance.
                </p>
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-border-primary">
                <button
                  type="button"
                  onClick={() => setArrivingManifest(null)}
                  className="px-4 py-2 bg-bg-tertiary hover:bg-bg-tertiary text-text-secondary rounded-lg font-semibold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[#2F5BFF] hover:bg-[#2F5BFF] text-[#0B0F14] font-bold rounded-lg flex items-center gap-1.5 transition-all shadow-md active:scale-95 cursor-pointer"
                >
                  <Inbox className="w-4 h-4" />
                  <span>Confirm Vehicle Arrival</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: FLAG DAMAGED PARCEL (WF-11A) */}
      {damagingParcel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-bg-card backdrop-blur-sm">
          <div className="bg-bg-card border border-border-primary rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-border-primary flex items-center justify-between bg-bg-card">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-5 h-5 text-red-400" />
                <h3 className="text-sm font-bold text-text-primary uppercase tracking-wider">
                  Quarantine Damaged Goods (WF-11A)
                </h3>
              </div>
              <button
                onClick={() => setDamagingParcel(null)}
                className="text-text-secondary hover:text-text-primary transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmDamage} className="p-6 space-y-4 text-xs">
              <div className="bg-bg-card p-3 rounded-lg border border-border-primary space-y-1">
                <span className="text-text-muted text-[10px] uppercase font-bold block">Parcel Tracking Reference</span>
                <span className="font-mono font-bold text-text-primary text-sm">{damagingParcel.trackingReference}</span>
                <p className="text-text-secondary text-[11px]">{damagingParcel.goodsDescription}</p>
              </div>

              <div>
                <label className="text-[11px] font-bold text-text-secondary uppercase tracking-wider block mb-1">
                  Damage Category
                </label>
                <select
                  value={damageCategory}
                  onChange={e => setDamageCategory(e.target.value as typeof damageCategory)}
                  className="w-full bg-bg-card border border-border-primary rounded-lg px-3 py-2 text-text-primary focus:ring-1 focus:ring-red-400"
                >
                  <option value="CRUSHED">CRUSHED — External box compressed or deformed</option>
                  <option value="TORN">TORN — Outer packaging punctured or ripped</option>
                  <option value="WET_LIQUID_LEAK">WET_LIQUID_LEAK — Liquid ingress or chemical leak</option>
                  <option value="BROKEN_CONTENTS">BROKEN_CONTENTS — Audible glass/fragile damage inside</option>
                  <option value="TAMPERED_OPEN">TAMPERED_OPEN — Seal tape breached or package opened</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-bold text-text-secondary uppercase tracking-wider block mb-1">
                  Damage Narrative / Visual Inspection Notes *
                </label>
                <textarea
                  required
                  rows={3}
                  value={damageNotes}
                  onChange={e => setDamageNotes(e.target.value)}
                  placeholder="Describe severity of physical damage, affected contents, and photographs taken..."
                  className="w-full bg-bg-card border border-border-primary rounded-lg p-3 text-text-primary focus:ring-1 focus:ring-red-400"
                />
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-border-primary">
                <button
                  type="button"
                  onClick={() => setDamagingParcel(null)}
                  className="px-4 py-2 bg-bg-tertiary hover:bg-bg-tertiary text-text-secondary rounded-lg font-semibold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-red-600 hover:bg-red-500 text-white font-bold rounded-lg flex items-center gap-1.5 transition-all shadow-md active:scale-95 cursor-pointer"
                >
                  <AlertTriangle className="w-4 h-4" />
                  <span>Isolate to Quarantine Bay</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: DRIVER CLEARANCE CERTIFICATE */}
      {clearanceManifest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-bg-card backdrop-blur-sm">
          <div className="bg-bg-card border border-border-primary rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-border-primary flex items-center justify-between bg-bg-card">
              <div className="flex items-center gap-2.5">
                <FileCheck2 className="w-5 h-5 text-emerald-400" />
                <h3 className="text-sm font-bold text-text-primary uppercase tracking-wider">
                  Electronic Driver Clearance Certificate (WF-06)
                </h3>
              </div>
              <button
                onClick={() => setClearanceManifest(null)}
                className="text-text-secondary hover:text-text-primary transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5 text-xs">
              <div className="bg-bg-card p-4 rounded-xl border border-border-primary space-y-3 font-mono">
                <div className="flex justify-between border-b border-border-primary pb-2">
                  <span className="text-text-secondary">Certificate Reference:</span>
                  <span className="text-brand-primary font-bold">CLR-{clearanceManifest.manifestNumber.replace('MAN-', '')}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-text-secondary">Driver Name / Vehicle:</span>
                  <span className="text-text-primary font-bold">
                    {clearanceManifest.driverFullName} ({clearanceManifest.vehicleRegistration})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-text-secondary">Manifest Outcome:</span>
                  <span
                    className={`font-black uppercase px-2 py-0.5 rounded text-[11px] ${
                      clearanceManifest.status === 'CLOSED_VERIFIED'
                        ? 'bg-emerald-500/20 text-emerald-400'
                        : 'bg-red-500/20 text-red-400'
                    }`}
                  >
                    {clearanceManifest.status === 'CLOSED_VERIFIED' ? 'CLEAN DISCHARGE' : 'DISCREPANCY FLAGGED'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-border-primary text-center">
                  <div>
                    <span className="text-[10px] text-text-muted block">Manifested</span>
                    <span className="text-sm font-bold text-text-primary">{clearanceManifest.parcelIds.length}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-text-muted block">Received Intact</span>
                    <span className="text-sm font-bold text-emerald-400">
                      {(clearanceManifest.verifiedParcelIds?.length || 0) - (clearanceManifest.damagedParcelIds?.length || 0)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-text-muted block">Discrepancy</span>
                    <span className="text-sm font-bold text-red-400">
                      {(clearanceManifest.damagedParcelIds?.length || 0) + (clearanceManifest.missingParcelIds?.length || 0)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="bg-emerald-500/10 border border-emerald-500/30 p-3 rounded-lg text-emerald-300 text-[11px] space-y-1">
                <p className="font-bold flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Transit Custody Terminated</span>
                </p>
                <p>
                  The transit driver has formally handed over all verified consignments. Liability for intact cargo is transferred to {currentBranch.name}.
                </p>
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-border-primary">
                <button
                  onClick={() => setClearanceManifest(null)}
                  className="px-5 py-2 bg-bg-tertiary hover:bg-bg-tertiary text-text-primary font-bold rounded-lg transition-colors cursor-pointer"
                >
                  Close Clearance Certificate
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
