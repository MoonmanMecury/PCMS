'use client';

import React, { useState } from 'react';
import { User, Parcel, Manifest } from '@/types';
import { BRANCHES } from '@/lib/constants';
import { generateNextManifestNumber, saveStoredManifests, saveStoredParcels } from '@/lib/storage';
import { playSuccessChime, playErrorBuzzer } from '@/lib/audio-feedback';
import {
  Truck,
  Plus,
  ScanLine,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ShieldCheck,
  Printer,
  Boxes,
  FileSpreadsheet,
  X,
  Lock,
  Search
} from 'lucide-react';

interface ManifestManagerProps {
  currentUser: User;
  parcels: Parcel[];
  manifests: Manifest[];
  onParcelsUpdate: (parcels: Parcel[]) => void;
  onManifestsUpdate: (manifests: Manifest[]) => void;
  onPrintManifest: (manifest: Manifest) => void;
}

export const ManifestManager: React.FC<ManifestManagerProps> = ({
  currentUser,
  parcels,
  manifests,
  onParcelsUpdate,
  onManifestsUpdate,
  onPrintManifest
}) => {
  // Current active view: 'list' | 'create' | 'dispatch_modal'
  const [viewMode, setViewMode] = useState<'list' | 'create'>('list');
  const [selectedDestinationBranchId, setSelectedDestinationBranchId] = useState<string>('');
  const [activeDraftManifest, setActiveDraftManifest] = useState<Manifest | null>(null);
  const [scannedTrackingInput, setScannedTrackingInput] = useState<string>('');
  const [feedbackMessage, setFeedbackMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  // Dispatch Handover Modal state (WF-04)
  const [dispatchModalManifest, setDispatchModalManifest] = useState<Manifest | null>(null);
  const [vehicleReg, setVehicleReg] = useState<string>('BAE 4821 ZM');
  const [carrierType, setCarrierType] = useState<'INTERNAL_FLEET' | 'THIRD_PARTY_CARRIER'>('INTERNAL_FLEET');
  const [driverName, setDriverName] = useState<string>('Mabvuto Tembo');
  const [driverPhone, setDriverPhone] = useState<string>('+260 977 445566');
  const [driverLicense, setDriverLicense] = useState<string>('DL-849201');
  const [tamperSealNumber, setTamperSealNumber] = useState('');
  const [manifestFilter, setManifestFilter] = useState<'ALL' | 'OPEN' | 'DISPATCHED' | 'ARRIVED'>('ALL');

  const originBranch = BRANCHES.find(b => b.id === currentUser.homeBranchId) || BRANCHES[0];
  const destinationBranches = BRANCHES.filter(b => b.id !== currentUser.homeBranchId);

  // Filter parcels ready for dispatch from this origin
  const eligibleParcels = parcels.filter(
    p => p.originBranchId === currentUser.homeBranchId && p.currentStatus === 'READY_FOR_DISPATCH'
  );

  // Parcels that match the active draft manifest destination
  const routeMatchedEligibleParcels = eligibleParcels.filter(
    p => p.destinationBranchId === (activeDraftManifest ? activeDraftManifest.destinationBranchId : selectedDestinationBranchId)
  );

  // Handlers
  const handleStartNewManifest = () => {
    if (!selectedDestinationBranchId) return;
    const destBranch = BRANCHES.find(b => b.id === selectedDestinationBranchId);
    if (!destBranch) return;

    const manifestNumber = generateNextManifestNumber(originBranch.code, destBranch.code);
    const newManifest: Manifest = {
      id: 'm-' + Date.now(),
      manifestNumber,
      originBranchId: originBranch.id,
      destinationBranchId: destBranch.id,
      status: 'OPEN',
      parcelIds: [],
      createdAt: new Date().toISOString()
    };

    setActiveDraftManifest(newManifest);
    setViewMode('create');
    setFeedbackMessage(null);
  };

  const handleScanOrAddParcel = (trackingNumber: string) => {
    if (!activeDraftManifest) return;

    const trimmed = trackingNumber.trim().toUpperCase();
    if (!trimmed) return;

    // Find parcel
    const parcel = parcels.find(p => p.trackingReference.toUpperCase() === trimmed);

    if (!parcel) {
      playErrorBuzzer();
      setFeedbackMessage({ text: `Parcel ${trimmed} not found in system.`, type: 'error' });
      return;
    }

    if (parcel.originBranchId !== activeDraftManifest.originBranchId) {
      playErrorBuzzer();
      setFeedbackMessage({ text: `Parcel belongs to another origin (${parcel.originBranchId}).`, type: 'error' });
      return;
    }

    if (parcel.destinationBranchId !== activeDraftManifest.destinationBranchId) {
      playErrorBuzzer();
      const parcelDest = BRANCHES.find(b => b.id === parcel.destinationBranchId)?.name;
      setFeedbackMessage({
        text: `DEC-001 Violation: Parcel destination (${parcelDest}) does not match manifest route!`,
        type: 'error'
      });
      return;
    }

    if (parcel.currentStatus !== 'READY_FOR_DISPATCH') {
      playErrorBuzzer();
      setFeedbackMessage({
        text: `Parcel is in status '${parcel.currentStatus}', must be 'READY_FOR_DISPATCH'.`,
        type: 'error'
      });
      return;
    }

    if (activeDraftManifest.parcelIds.includes(parcel.id)) {
      playErrorBuzzer();
      setFeedbackMessage({ text: `Parcel ${trimmed} is already on this manifest.`, type: 'error' });
      return;
    }

    // Add to manifest
    playSuccessChime();
    const updatedParcelIds = [...activeDraftManifest.parcelIds, parcel.id];
    const updatedDraft: Manifest = {
      ...activeDraftManifest,
      parcelIds: updatedParcelIds
    };
    setActiveDraftManifest(updatedDraft);

    // Update parcel status to MANIFESTED (TRN-003)
    const updatedParcels = parcels.map(p =>
      p.id === parcel.id
        ? {
            ...p,
            currentStatus: 'MANIFESTED' as const,
            currentCustodyHolderType: 'BRANCH_STAGING' as const,
            lastUpdatedTimestamp: new Date().toISOString()
          }
        : p
    );
    onParcelsUpdate(updatedParcels);
    saveStoredParcels(updatedParcels);

    setScannedTrackingInput('');
    setFeedbackMessage({ text: `Added ${parcel.trackingReference} (${parcel.goodsDescription})`, type: 'success' });
  };

  const handleAddAllEligible = () => {
    if (!activeDraftManifest) return;
    if (routeMatchedEligibleParcels.length === 0) return;

    playSuccessChime();
    const addedIds = routeMatchedEligibleParcels.map(p => p.id);
    const updatedParcelIds = Array.from(new Set([...activeDraftManifest.parcelIds, ...addedIds]));

    const updatedDraft: Manifest = {
      ...activeDraftManifest,
      parcelIds: updatedParcelIds
    };
    setActiveDraftManifest(updatedDraft);

    const updatedParcels = parcels.map(p =>
      addedIds.includes(p.id)
        ? {
            ...p,
            currentStatus: 'MANIFESTED' as const,
            currentCustodyHolderType: 'BRANCH_STAGING' as const,
            lastUpdatedTimestamp: new Date().toISOString()
          }
        : p
    );
    onParcelsUpdate(updatedParcels);
    saveStoredParcels(updatedParcels);

    setFeedbackMessage({
      text: `Added all ${addedIds.length} eligible parcels to manifest.`,
      type: 'success'
    });
  };

  const handleRemoveParcelFromDraft = (parcelId: string) => {
    if (!activeDraftManifest) return;

    const updatedParcelIds = activeDraftManifest.parcelIds.filter(id => id !== parcelId);
    setActiveDraftManifest({
      ...activeDraftManifest,
      parcelIds: updatedParcelIds
    });

    // Revert status to READY_FOR_DISPATCH
    const updatedParcels = parcels.map(p =>
      p.id === parcelId
        ? {
            ...p,
            currentStatus: 'READY_FOR_DISPATCH' as const,
            lastUpdatedTimestamp: new Date().toISOString()
          }
        : p
    );
    onParcelsUpdate(updatedParcels);
    saveStoredParcels(updatedParcels);
  };

  const handleSaveDraftManifest = () => {
    if (!activeDraftManifest) return;
    const existingIdx = manifests.findIndex(m => m.id === activeDraftManifest.id);
    let updatedManifests: Manifest[];

    if (existingIdx >= 0) {
      updatedManifests = manifests.map((m, idx) => (idx === existingIdx ? activeDraftManifest : m));
    } else {
      updatedManifests = [activeDraftManifest, ...manifests];
    }

    onManifestsUpdate(updatedManifests);
    saveStoredManifests(updatedManifests);
    setViewMode('list');
    setActiveDraftManifest(null);
  };

  // Open the dispatch handover dialog (WF-04)
  const handleOpenDispatchModal = (manifest: Manifest) => {
    setDispatchModalManifest(manifest);
    setTamperSealNumber('SEAL-' + Math.floor(10000 + Math.random() * 90000));
  };

  // Complete atomic sealing and dispatch handover (WF-04 / TRN-004)
  const handleConfirmDispatch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!dispatchModalManifest) return;

    if (!vehicleReg || !driverName || !driverPhone || !tamperSealNumber) {
      playErrorBuzzer();
      alert('Please fill in all mandatory vehicle, driver, and security seal credentials.');
      return;
    }

    playSuccessChime();

    const dispatchedAtTime = new Date().toISOString();
    const updatedManifest: Manifest = {
      ...dispatchModalManifest,
      status: 'DISPATCHED',
      vehicleRegistration: vehicleReg.toUpperCase(),
      carrierType,
      driverFullName: driverName,
      driverPhone,
      driverLicenseNumber: driverLicense,
      tamperSealNumber: tamperSealNumber.toUpperCase(),
      dispatchedAt: dispatchedAtTime
    };

    // Update manifest list
    const updatedManifests = manifests.map(m => (m.id === updatedManifest.id ? updatedManifest : m));
    // If it was the active draft, add or replace
    if (!manifests.some(m => m.id === updatedManifest.id)) {
      updatedManifests.unshift(updatedManifest);
    }
    onManifestsUpdate(updatedManifests);
    saveStoredManifests(updatedManifests);

    // Atomic update of all associated parcels: MANIFESTED -> DISPATCHED (TRN-004)
    const updatedParcels = parcels.map(p => {
      if (dispatchModalManifest.parcelIds.includes(p.id)) {
        return {
          ...p,
          currentStatus: 'DISPATCHED' as const,
          currentCustodyHolderType: 'IN_TRANSIT_CARRIER' as const,
          currentCustodyHolderId: `${driverName} (${vehicleReg.toUpperCase()})`,
          lastUpdatedTimestamp: dispatchedAtTime
        };
      }
      return p;
    });
    onParcelsUpdate(updatedParcels);
    saveStoredParcels(updatedParcels);

    setDispatchModalManifest(null);
    if (activeDraftManifest?.id === dispatchModalManifest.id) {
      setActiveDraftManifest(null);
      setViewMode('list');
    }

    // Automatically prompt print preview
    onPrintManifest(updatedManifest);
  };

  // Manifest parcels calculation
  const draftParcels = parcels.filter(p => activeDraftManifest?.parcelIds.includes(p.id));
  const draftWeight = draftParcels.reduce((sum, p) => sum + p.dimensions.chargeableWeightKg, 0);
  const draftValue = draftParcels.reduce((sum, p) => sum + p.declaredValueZmw, 0);

  // Filtered manifests for list view
  const filteredManifests = manifests.filter(m => {
    const isRelated = m.originBranchId === currentUser.homeBranchId || m.destinationBranchId === currentUser.homeBranchId;
    if (!isRelated && currentUser.role !== 'SYS_ADMIN' && currentUser.role !== 'HO_ADMIN') return false;
    if (manifestFilter === 'ALL') return true;
    return m.status === manifestFilter;
  });

  return (
    <div className="space-y-6">
      {/* View Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-bg-card border border-border-primary p-4 rounded-xl">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-blue-500/10 text-blue-400 rounded-lg">
            <Truck className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-text-primary uppercase tracking-wider">
              Manifest Consolidation & Trunk Dispatch
            </h2>
            <p className="text-xs text-text-secondary">
              WF-03 Manifest Creation • WF-04 Vehicle Handover & Seal Verification (DEC-001)
            </p>
          </div>
        </div>

        {viewMode === 'list' ? (
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
            <select
              value={selectedDestinationBranchId}
              aria-label="Destination route"
              onChange={e => setSelectedDestinationBranchId(e.target.value)}
              className="w-full min-w-0 sm:w-auto bg-bg-card border border-border-primary text-text-primary text-xs rounded-lg px-3 py-2 focus:ring-1 focus:ring-[#C1DE39]"
            >
              <option value="">Select Destination Route...</option>
              {destinationBranches.map(b => (
                <option key={b.id} value={b.id}>
                  Route to: {b.name} ({b.code})
                </option>
              ))}
            </select>
            <button
              onClick={handleStartNewManifest}
              disabled={!selectedDestinationBranchId}
              className="px-3.5 py-2 bg-[#D4F53C] hover:bg-[#D4F53C] disabled:opacity-50 text-[#0B0F14] text-xs font-bold rounded-lg flex items-center gap-1.5 transition-all shadow-md active:scale-95 cursor-pointer disabled:cursor-not-allowed"
            >
              <Plus className="w-4 h-4" />
              <span>Create Manifest</span>
            </button>
          </div>
        ) : (
          <button
            onClick={() => {
              setViewMode('list');
              setActiveDraftManifest(null);
            }}
            className="px-3 py-1.5 bg-bg-tertiary hover:bg-bg-tertiary text-text-secondary text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
            <span>Cancel & Back to Manifest List</span>
          </button>
        )}
      </div>

      {/* CREATE / EDIT MANIFEST VIEW */}
      {viewMode === 'create' && activeDraftManifest && (
        <div className="space-y-6">
          {/* Manifest Header Details Card */}
          <div className="bg-bg-card border border-border-primary rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border-primary">
              <div>
                <span className="text-[10px] font-bold text-[#2449C9] uppercase tracking-widest bg-[#D4F53C]/10 px-2 py-0.5 rounded">
                  Active Manifest Draft
                </span>
                <h3 className="text-lg font-mono font-bold text-text-primary mt-1">
                  {activeDraftManifest.manifestNumber}
                </h3>
              </div>

              <div className="flex items-center gap-4 text-xs font-mono">
                <div className="bg-bg-card px-3 py-1.5 rounded-lg border border-border-primary">
                  <span className="text-text-muted text-[10px] block uppercase">Parcels</span>
                  <span className="font-bold text-brand-primary text-sm">{activeDraftManifest.parcelIds.length}</span>
                </div>
                <div className="bg-bg-card px-3 py-1.5 rounded-lg border border-border-primary">
                  <span className="text-text-muted text-[10px] block uppercase">Chargeable Wt</span>
                  <span className="font-bold text-text-primary text-sm">{draftWeight.toFixed(1)} kg</span>
                </div>
                <div className="bg-bg-card px-3 py-1.5 rounded-lg border border-border-primary">
                  <span className="text-text-muted text-[10px] block uppercase">Declared Cargo</span>
                  <span className="font-bold text-text-primary text-sm">K{draftValue.toLocaleString()}</span>
                </div>
              </div>
            </div>

            {/* Route Confirmation Banner */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-bg-card p-3.5 rounded-lg border border-border-primary text-xs">
              <div className="flex items-center gap-3">
                <span className="font-semibold text-emerald-400 font-mono">{originBranch.name} ({originBranch.code})</span>
                <ArrowRight className="w-4 h-4 text-text-muted" />
                <span className="font-semibold text-blue-400 font-mono">
                  {BRANCHES.find(b => b.id === activeDraftManifest.destinationBranchId)?.name} (
                  {BRANCHES.find(b => b.id === activeDraftManifest.destinationBranchId)?.code})
                </span>
              </div>
              <span className="text-[11px] text-text-secondary font-mono">
                Single-Leg Trunk Route Enforced (DEC-001)
              </span>
            </div>

            {/* Barcode Scanner Input */}
            <div className="pt-2">
              <label className="text-xs font-bold text-text-secondary uppercase tracking-wider flex items-center gap-1.5 mb-2">
                <ScanLine className="w-4 h-4 text-brand-primary" />
                <span>Barcode Scanner Input / Enter Tracking Number</span>
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={scannedTrackingInput}
                  onChange={e => setScannedTrackingInput(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleScanOrAddParcel(scannedTrackingInput);
                    }
                  }}
                  placeholder="Scan barcode or enter PLT-YYYYMMDD-NNNNN and press Enter..."
                  className="flex-1 bg-bg-card border border-border-primary rounded-lg px-4 py-2.5 text-xs text-text-primary font-mono focus:ring-2 focus:ring-[#C1DE39] focus:outline-none"
                />
                <button
                  onClick={() => handleScanOrAddParcel(scannedTrackingInput)}
                  className="px-4 py-2 bg-[#D4F53C] hover:bg-[#D4F53C] text-[#0B0F14] text-xs font-bold rounded-lg transition-colors cursor-pointer"
                >
                  Add Parcel
                </button>
                {routeMatchedEligibleParcels.length > 0 && (
                  <button
                    onClick={handleAddAllEligible}
                    className="px-4 py-2 bg-bg-tertiary hover:bg-bg-tertiary text-text-primary text-xs font-bold rounded-lg transition-colors cursor-pointer border border-border-primary"
                  >
                    Add All Eligible ({routeMatchedEligibleParcels.length})
                  </button>
                )}
              </div>

              {/* Feedback Alert */}
              {feedbackMessage && (
                <div
                  className={`mt-2.5 p-2.5 rounded-lg text-xs flex items-center gap-2 ${
                    feedbackMessage.type === 'success'
                      ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-400'
                      : 'bg-red-500/10 border border-red-500/30 text-red-400'
                  }`}
                >
                  {feedbackMessage.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{feedbackMessage.text}</span>
                </div>
              )}
            </div>
          </div>

          {/* Staged Parcels on Draft Manifest */}
          <div className="bg-bg-card border border-border-primary rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-text-primary uppercase tracking-wider flex items-center gap-2">
                <Boxes className="w-4 h-4 text-brand-primary" />
                <span>Parcels Staged on this Manifest ({activeDraftManifest.parcelIds.length})</span>
              </h4>
            </div>

            {draftParcels.length === 0 ? (
              <div className="py-12 border border-dashed border-border-primary rounded-xl text-center space-y-2">
                <ScanLine className="w-8 h-8 text-text-secondary mx-auto" />
                <p className="text-xs text-text-secondary">No parcels scanned yet.</p>
                <p className="text-[11px] text-text-muted">
                  Scan parcel barcodes or click from the ready staging queue below.
                </p>
              </div>
            ) : (
              <div className="border border-border-primary rounded-lg overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-bg-card text-text-secondary uppercase font-semibold text-[10px] border-b border-border-primary">
                    <tr>
                      <th className="py-2.5 px-3">#</th>
                      <th className="py-2.5 px-3">Tracking Reference</th>
                      <th className="py-2.5 px-3">Sender</th>
                      <th className="py-2.5 px-3">Recipient</th>
                      <th className="py-2.5 px-3">Description</th>
                      <th className="py-2.5 px-3 text-right">Chg Wt</th>
                      <th className="py-2.5 px-3 text-right">Declared Value</th>
                      <th className="py-2.5 px-3 text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6EBFB] font-mono text-[11px]">
                    {draftParcels.map((p, idx) => (
                      <tr key={p.id} className="hover:bg-bg-tertiary">
                        <td className="py-2.5 px-3 text-text-muted">{idx + 1}</td>
                        <td className="py-2.5 px-3 font-bold text-brand-primary">{p.trackingReference}</td>
                        <td className="py-2.5 px-3 font-sans text-text-secondary">{p.senderName}</td>
                        <td className="py-2.5 px-3 font-sans text-text-secondary">{p.recipientName}</td>
                        <td className="py-2.5 px-3 font-sans text-text-secondary max-w-[160px] truncate">{p.goodsDescription}</td>
                        <td className="py-2.5 px-3 text-right text-text-primary">{p.dimensions.chargeableWeightKg} kg</td>
                        <td className="py-2.5 px-3 text-right text-text-secondary">K{p.declaredValueZmw}</td>
                        <td className="py-2.5 px-3 text-center">
                          <button
                            onClick={() => handleRemoveParcelFromDraft(p.id)}
                            className="text-red-400 hover:text-red-300 hover:bg-red-500/10 px-2 py-1 rounded transition-colors text-[10px] uppercase font-bold cursor-pointer"
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Bottom Action Buttons */}
            <div className="pt-4 flex items-center justify-between border-t border-border-primary">
              <button
                onClick={handleSaveDraftManifest}
                className="px-4 py-2 bg-bg-tertiary hover:bg-bg-tertiary text-text-secondary text-xs font-semibold rounded-lg transition-colors cursor-pointer"
              >
                Save as Open Draft
              </button>

              <button
                onClick={() => handleOpenDispatchModal(activeDraftManifest)}
                disabled={activeDraftManifest.parcelIds.length === 0}
                className="px-5 py-2.5 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-text-primary text-xs font-bold rounded-lg flex items-center gap-2 transition-all shadow-md active:scale-95 cursor-pointer disabled:cursor-not-allowed"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>Proceed to Vehicle Loading & Seal (WF-04)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MANIFEST LIST VIEW */}
      {viewMode === 'list' && (
        <div className="space-y-4">
          {/* Filter Pills */}
          <div className="flex items-center justify-between">
            <div className="flex flex-wrap gap-2">
              {(['ALL', 'OPEN', 'DISPATCHED', 'ARRIVED'] as const).map(tab => (
                <button
                  key={tab}
                  onClick={() => setManifestFilter(tab)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    manifestFilter === tab
                      ? 'bg-[#D4F53C] text-[#0B0F14] shadow'
                      : 'bg-bg-card text-text-secondary hover:text-text-primary border border-border-primary'
                  }`}
                >
                  {tab} MANIFESTS
                </button>
              ))}
            </div>

            <span className="text-xs text-text-secondary font-mono">
              Showing {filteredManifests.length} manifests
            </span>
          </div>

          {filteredManifests.length === 0 ? (
            <div className="bg-bg-card border border-border-primary rounded-xl p-12 text-center space-y-3">
              <FileSpreadsheet className="w-10 h-10 text-text-secondary mx-auto" />
              <h3 className="text-sm font-bold text-text-primary">No manifests found</h3>
              <p className="text-xs text-text-secondary max-w-sm mx-auto">
                Create a new manifest above by selecting a destination route to consolidate parcels ready for dispatch.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredManifests.map(manifest => {
                const origin = BRANCHES.find(b => b.id === manifest.originBranchId);
                const dest = BRANCHES.find(b => b.id === manifest.destinationBranchId);
                const manifestParcels = parcels.filter(p => manifest.parcelIds.includes(p.id));
                const totalWeight = manifestParcels.reduce((sum, p) => sum + p.dimensions.chargeableWeightKg, 0);

                return (
                  <div
                    key={manifest.id}
                    className="bg-bg-card border border-border-primary rounded-xl p-5 space-y-4 hover:border-border-primary transition-colors"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase font-mono ${
                            manifest.status === 'DISPATCHED'
                              ? 'bg-blue-500/10 text-blue-400 border border-blue-500/30'
                              : manifest.status === 'ARRIVED'
                              ? 'bg-bg-tertiary text-brand-primary border border-border-primary'
                              : manifest.status === 'OPEN'
                              ? 'bg-[#D4F53C]/10 text-[#2449C9] border border-[#DFE6FF]'
                              : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                          }`}
                        >
                          {manifest.status}
                        </span>
                        <h4 className="break-all font-mono font-bold text-sm text-text-primary mt-1.5">
                          {manifest.manifestNumber}
                        </h4>
                      </div>

                      <div className="text-right">
                        <span className="text-text-secondary text-[10px] block font-mono">
                          {new Date(manifest.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                    </div>

                    {/* Route */}
                    <div className="bg-bg-card p-2.5 rounded-lg border border-border-primary flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-text-secondary font-mono">{origin?.code}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-text-muted" />
                      <span className="font-semibold text-brand-primary font-mono">{dest?.code}</span>
                      <span className="text-text-muted text-[11px] font-sans">({dest?.city})</span>
                    </div>

                    {/* Meta stats */}
                    <div className="grid grid-cols-3 gap-2 text-center text-xs bg-bg-card p-2.5 rounded-lg border border-border-primary">
                      <div>
                        <span className="text-[10px] text-text-muted block uppercase">Parcels</span>
                        <span className="font-mono font-bold text-text-primary">{manifest.parcelIds.length}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-text-muted block uppercase">Total Wt</span>
                        <span className="font-mono font-bold text-text-primary">{totalWeight.toFixed(1)} kg</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-text-muted block uppercase">Seal #</span>
                        <span className="font-mono font-bold text-brand-primary truncate block">
                          {manifest.tamperSealNumber || '—'}
                        </span>
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center justify-between pt-2 border-t border-border-primary">
                      <button
                        onClick={() => onPrintManifest(manifest)}
                        className="text-xs font-semibold text-text-secondary hover:text-brand-primary flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>View / Print Sheet</span>
                      </button>

                      {manifest.status === 'OPEN' && (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            onClick={() => {
                              setActiveDraftManifest(manifest);
                              setViewMode('create');
                            }}
                            className="px-2.5 py-1 text-xs bg-bg-tertiary hover:bg-bg-tertiary text-text-primary rounded font-semibold transition-colors cursor-pointer"
                          >
                            Edit Draft
                          </button>
                          <button
                            onClick={() => handleOpenDispatchModal(manifest)}
                            className="px-2.5 py-1 text-xs bg-emerald-500 hover:bg-emerald-400 text-text-primary rounded font-bold transition-colors cursor-pointer"
                          >
                            Dispatch
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* DISPATCH HANDOVER MODAL (WF-04) */}
      {dispatchModalManifest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-bg-card backdrop-blur-sm">
          <div className="bg-bg-card border border-border-primary rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-border-primary flex flex-wrap items-center justify-between gap-3 bg-bg-card">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-5 h-5 text-emerald-400" />
                <h3 className="text-sm font-bold text-text-primary uppercase tracking-wider">
                  Vehicle Loading & Dispatch Handover (WF-04)
                </h3>
              </div>
              <button
                onClick={() => setDispatchModalManifest(null)}
                className="text-text-secondary hover:text-text-primary transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmDispatch} className="p-6 space-y-4 text-xs">
              <div className="bg-[#D4F53C]/10 border border-[#DFE6FF] p-3 rounded-lg text-[#2449C9] text-[11px] space-y-1">
                <p className="font-bold flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" />
                  <span>Atomic Custody Transfer Protocol (TRN-004)</span>
                </p>
                <p>
                  Confirming this form transitions all {dispatchModalManifest.parcelIds.length} manifested parcels to
                  DISPATCHED and assigns official custody to the transit driver.
                </p>
              </div>

              {/* Carrier Selection */}
              <div>
                <label className="text-[11px] font-bold text-text-secondary uppercase tracking-wider block mb-1">
                  Fleet / Carrier Type
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCarrierType('INTERNAL_FLEET')}
                    className={`p-2.5 rounded-lg border font-bold text-center cursor-pointer transition-all ${
                      carrierType === 'INTERNAL_FLEET'
                        ? 'border-[#C1DE39] bg-[#D4F53C]/10 text-[#2449C9]'
                        : 'border-border-primary bg-bg-card text-text-secondary'
                    }`}
                  >
                    Platinum Internal Fleet
                  </button>
                  <button
                    type="button"
                    onClick={() => setCarrierType('THIRD_PARTY_CARRIER')}
                    className={`p-2.5 rounded-lg border font-bold text-center cursor-pointer transition-all ${
                      carrierType === 'THIRD_PARTY_CARRIER'
                        ? 'border-[#C1DE39] bg-[#D4F53C]/10 text-[#2449C9]'
                        : 'border-border-primary bg-bg-card text-text-secondary'
                    }`}
                  >
                    3rd-Party Carrier
                  </button>
                </div>
              </div>

              {/* Vehicle Registration */}
              <div>
                <label className="text-[11px] font-bold text-text-secondary uppercase tracking-wider block mb-1">
                  Vehicle Registration Number (RTSA Plate)
                </label>
                <input
                  type="text"
                  required
                  value={vehicleReg}
                  onChange={e => setVehicleReg(e.target.value)}
                  placeholder="e.g. BAE 4821 ZM"
                  className="w-full bg-bg-card border border-border-primary rounded-lg px-3 py-2 text-text-primary font-mono uppercase focus:ring-1 focus:ring-[#C1DE39]"
                />
              </div>

              {/* Driver Credentials */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-text-secondary uppercase tracking-wider block mb-1">
                    Driver Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={driverName}
                    onChange={e => setDriverName(e.target.value)}
                    placeholder="e.g. Mabvuto Tembo"
                    className="w-full bg-bg-card border border-border-primary rounded-lg px-3 py-2 text-text-primary focus:ring-1 focus:ring-[#C1DE39]"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-text-secondary uppercase tracking-wider block mb-1">
                    Driver Phone (+260...)
                  </label>
                  <input
                    type="tel"
                    required
                    value={driverPhone}
                    onChange={e => setDriverPhone(e.target.value)}
                    placeholder="+260 977 000000"
                    className="w-full bg-bg-card border border-border-primary rounded-lg px-3 py-2 text-text-primary font-mono focus:ring-1 focus:ring-[#C1DE39]"
                  />
                </div>
              </div>

              {/* Driver License & Tamper Seal */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-text-secondary uppercase tracking-wider block mb-1">
                    Driver Licence / NRC #
                  </label>
                  <input
                    type="text"
                    required
                    value={driverLicense}
                    onChange={e => setDriverLicense(e.target.value)}
                    placeholder="DL-849201"
                    className="w-full bg-bg-card border border-border-primary rounded-lg px-3 py-2 text-text-primary font-mono uppercase focus:ring-1 focus:ring-[#C1DE39]"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-text-secondary uppercase tracking-wider block mb-1 text-red-400 flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Tamper-Evident Seal #</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={tamperSealNumber}
                    onChange={e => setTamperSealNumber(e.target.value)}
                    placeholder="SEAL-XXXXX"
                    className="w-full bg-bg-card border border-red-500/50 rounded-lg px-3 py-2 text-red-400 font-mono uppercase focus:ring-1 focus:ring-red-400"
                  />
                </div>
              </div>

              {/* Modal Buttons */}
              <div className="pt-4 flex items-center justify-end gap-2 border-t border-border-primary">
                <button
                  type="button"
                  onClick={() => setDispatchModalManifest(null)}
                  className="px-4 py-2 bg-bg-tertiary hover:bg-bg-tertiary text-text-secondary rounded-lg font-semibold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-500 hover:bg-emerald-400 text-text-primary font-bold rounded-lg flex items-center gap-1.5 transition-all shadow-md active:scale-95 cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>Seal & Dispatch Cargo</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
