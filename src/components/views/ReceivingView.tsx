'use client';

import React, { useState } from 'react';
import { Parcel, User } from '@/types';
import { BRANCHES } from '@/lib/constants';
import { saveStoredParcels } from '@/lib/storage';
import { playSuccessChime, playErrorBuzzer } from '@/lib/audio-feedback';
import {
  ArrowDownToLine,
  Search,
  CheckCircle2,
  AlertTriangle,
  QrCode,
  MapPin,
  Clock,
  ShieldCheck
} from 'lucide-react';

interface ReceivingViewProps {
  parcels: Parcel[];
  currentUser: User;
  onParcelsUpdate: (updated: Parcel[]) => void;
}

export const ReceivingView: React.FC<ReceivingViewProps> = ({
  parcels,
  currentUser,
  onParcelsUpdate
}) => {
  const [scanInput, setScanInput] = useState('');
  const [selectedShelf, setSelectedShelf] = useState('RACK-A-01');
  const [lastScannedResult, setLastScannedResult] = useState<{
    status: 'success' | 'error';
    message: string;
    parcel?: Parcel;
  } | null>(null);

  // Inbound parcels destined for this branch
  const inboundParcels = parcels.filter(
    p =>
      p.destinationBranchId === currentUser.homeBranchId &&
      (p.currentStatus === 'IN_TRANSIT' ||
        p.currentStatus === 'MANIFESTED' ||
        p.currentStatus === 'DISPATCHED' ||
        p.currentStatus === 'ARRIVED_AT_BRANCH')
  );

  const handleScanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const query = scanInput.trim().toUpperCase();
    if (!query) return;

    const found = parcels.find(
      p => p.trackingReference.toUpperCase() === query || p.id.toUpperCase() === query
    );

    if (!found) {
      playErrorBuzzer();
      setLastScannedResult({
        status: 'error',
        message: `Consignment reference "${query}" not found in system manifest registry.`
      });
      return;
    }

    if (found.destinationBranchId !== currentUser.homeBranchId) {
      playErrorBuzzer();
      const actualDest = BRANCHES.find(b => b.id === found.destinationBranchId);
      setLastScannedResult({
        status: 'error',
        message: `MISROUTED PARCEL! Destination is ${actualDest?.name} (${actualDest?.code}), not your branch.`
      });
      return;
    }

    // Success: update status to AWAITING_COLLECTION and assign shelf
    const updatedParcels = parcels.map(p => {
      if (p.id === found.id) {
        return {
          ...p,
          currentStatus: 'AWAITING_COLLECTION' as const,
          currentCustodyBranchId: currentUser.homeBranchId,
          currentCustodyHolderType: 'BRANCH_INVENTORY' as const,
          currentCustodyHolderId: selectedShelf,
          storageLocationCode: selectedShelf,
          collectionOtpHash: p.collectionOtpHash || String(Math.floor(100000 + Math.random() * 900000)),
          collectionOtpExpiry: new Date(Date.now() + 72 * 3600000).toISOString(),
          lastUpdatedTimestamp: new Date().toISOString()
        };
      }
      return p;
    });

    saveStoredParcels(updatedParcels);
    onParcelsUpdate(updatedParcels);
    playSuccessChime();

    setLastScannedResult({
      status: 'success',
      message: `Verified and staged into Inventory at ${selectedShelf}. Recipient OTP notification queued.`,
      parcel: found
    });

    setScanInput('');
  };

  const handleQuickVerify = (trackingRef: string) => {
    setScanInput(trackingRef);
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="bg-white border border-border-primary rounded-2xl p-6 shadow-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-text-primary flex items-center gap-2">
            <ArrowDownToLine className="w-5 h-5 text-blue-400" />
            Receiving & Inbound Piece-by-Piece Verification
          </h2>
          <p className="text-xs text-text-secondary mt-1">
            Scan arriving parcels offloaded from vehicles, inspect custody, and assign storage shelf/bin codes.
          </p>
        </div>
      </div>

      {/* Barcode Scanner Box */}
      <div className="bg-white border border-border-primary rounded-2xl p-6 shadow-xl space-y-4">
        <h3 className="text-sm font-bold text-text-primary flex items-center gap-2">
          <QrCode className="w-4 h-4 text-brand-primary" />
          <span>Barcode / Waybill Scanner Simulation</span>
        </h3>

        <form onSubmit={handleScanSubmit} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-text-secondary mb-1">
                Scan Waybill Barcode or Enter Tracking Number
              </label>
              <div className="relative">
                <input
                  type="text"
                  placeholder="e.g. PLT-20261122-00002"
                  value={scanInput}
                  onChange={e => setScanInput(e.target.value)}
                  className="w-full bg-bg-card border border-border-primary focus:border-[#C1DE39] rounded-xl px-4 py-3 text-sm font-mono text-text-primary uppercase placeholder:text-text-secondary focus:outline-none"
                />
                <button
                  type="submit"
                  className="absolute right-2 top-2 bottom-2 bg-[#D4F53C] hover:bg-[#D4F53C] text-[#0B0F14] font-bold text-xs px-4 rounded-lg flex items-center gap-1.5 cursor-pointer shadow"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Verify</span>
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-text-secondary mb-1">
                Assign Storage Shelf / Bin Code
              </label>
              <select
                value={selectedShelf}
                onChange={e => setSelectedShelf(e.target.value)}
                className="w-full bg-bg-card border border-border-primary rounded-xl px-3 py-3 text-xs font-mono text-text-primary focus:outline-none"
              >
                <option value="RACK-A-01">RACK-A-01 (General Freight)</option>
                <option value="RACK-A-02">RACK-A-02 (Documents / Envelopes)</option>
                <option value="RACK-B-01">RACK-B-01 (Fragile / Electronics)</option>
                <option value="RACK-B-02">RACK-B-02 (High Value Secure)</option>
                <option value="OVERFLOW-BAY">OVERFLOW-BAY (Oversized Cargo)</option>
              </select>
            </div>
          </div>
        </form>

        {/* Scan Result Feedback Banner */}
        {lastScannedResult && (
          <div
            className={`p-4 rounded-xl border flex items-start gap-3 transition-all ${
              lastScannedResult.status === 'success'
                ? 'bg-emerald-950/40 border-emerald-800 text-emerald-200'
                : 'bg-rose-950/40 border-rose-800 text-rose-200'
            }`}
          >
            {lastScannedResult.status === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-400 flex-shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-rose-400 flex-shrink-0 mt-0.5" />
            )}
            <div>
              <p className="text-xs font-bold">{lastScannedResult.message}</p>
              {lastScannedResult.parcel && (
                <p className="text-[11px] text-emerald-300/80 font-mono mt-1">
                  Tracking: {lastScannedResult.parcel.trackingReference} • Recipient: {lastScannedResult.parcel.recipientName} ({lastScannedResult.parcel.recipientPhone})
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Inbound Consignments Awaiting Receiving */}
      <div className="bg-white border border-border-primary rounded-2xl p-6 shadow-xl">
        <h3 className="text-sm font-bold text-text-primary mb-4 flex items-center justify-between">
          <span className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-text-secondary" />
            Inbound Consignments Destined for this Branch ({inboundParcels.length})
          </span>
          <span className="text-[10px] text-text-muted">Click parcel tracking number to populate scanner</span>
        </h3>

        {inboundParcels.length === 0 ? (
          <div className="text-center py-10 text-text-muted text-xs">
            No inbound consignments currently in transit to this branch.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-text-secondary">
              <thead className="bg-bg-card text-text-secondary uppercase text-[10px] font-bold border-b border-border-primary">
                <tr>
                  <th className="py-2.5 px-3">Tracking Reference</th>
                  <th className="py-2.5 px-3">Origin</th>
                  <th className="py-2.5 px-3">Recipient</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Carrier / Custody</th>
                  <th className="py-2.5 px-3 text-right">Quick Scan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6EBFB] font-mono">
                {inboundParcels.map(p => {
                  const orig = BRANCHES.find(b => b.id === p.originBranchId);
                  return (
                    <tr key={p.id} className="hover:bg-bg-tertiary">
                      <td className="py-3 px-3 font-bold text-brand-primary">
                        {p.trackingReference}
                      </td>
                      <td className="py-3 px-3 font-sans text-xs text-text-secondary">
                        {orig?.city} ({orig?.code})
                      </td>
                      <td className="py-3 px-3 font-sans text-xs text-text-primary">
                        {p.recipientName}
                      </td>
                      <td className="py-3 px-3">
                        <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/20 text-blue-400 border border-blue-500/30">
                          {p.currentStatus}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-xs text-text-secondary">
                        {p.currentCustodyHolderId || 'Fleet Vehicle'}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <button
                          onClick={() => handleQuickVerify(p.trackingReference)}
                          className="bg-bg-tertiary hover:bg-bg-tertiary text-brand-primary font-sans px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer"
                        >
                          Scan & Intake
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
