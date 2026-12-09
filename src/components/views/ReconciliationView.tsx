'use client';

import React, { useState } from 'react';
import { Parcel, User } from '@/types';
import { playSuccessChime } from '@/lib/audio-feedback';
import {
  ReceiptText,
  DollarSign,
  Smartphone,
  CreditCard,
  CheckCircle2,
  AlertCircle,
  FileCheck2,
  Lock,
  Calendar
} from 'lucide-react';

interface ReconciliationViewProps {
  parcels: Parcel[];
  currentUser: User;
}

export const ReconciliationView: React.FC<ReconciliationViewProps> = ({
  parcels,
  currentUser
}) => {
  const isGlobalAdmin = currentUser.role === 'SYS_ADMIN' || currentUser.role === 'HO_ADMIN';

  // Branch parcels booked at origin branch today
  const branchBookedParcels = parcels.filter(p => {
    if (isGlobalAdmin) return true;
    return p.originBranchId === currentUser.homeBranchId;
  });

  const cashParcels = branchBookedParcels.filter(p => p.paymentMethod === 'CASH');
  const mmParcels = branchBookedParcels.filter(p => p.paymentMethod === 'MOBILE_MONEY');
  const posParcels = branchBookedParcels.filter(p => p.paymentMethod === 'POS_CARD');

  const cashTotal = cashParcels.reduce((sum, p) => sum + (p.pricing?.totalPayableZmw || 0), 0);
  const mmTotal = mmParcels.reduce((sum, p) => sum + (p.pricing?.totalPayableZmw || 0), 0);
  const posTotal = posParcels.reduce((sum, p) => sum + (p.pricing?.totalPayableZmw || 0), 0);
  const grandTotal = cashTotal + mmTotal + posTotal;

  // Drawer count state
  const [countedCash, setCountedCash] = useState<string>(cashTotal > 0 ? cashTotal.toFixed(2) : '0.00');
  const [shiftNotes, setShiftNotes] = useState('');
  const [isSignedOff, setIsSignedOff] = useState(false);
  const [shiftDate] = useState(() => new Date().toLocaleDateString('en-GB'));

  const countedNum = parseFloat(countedCash) || 0;
  const variance = countedNum - cashTotal;

  const handleSignOff = (e: React.FormEvent) => {
    e.preventDefault();
    playSuccessChime();
    setIsSignedOff(true);
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="bg-white border border-border-primary rounded-2xl p-6 shadow-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-text-primary flex items-center gap-2">
            <ReceiptText className="w-5 h-5 text-brand-primary" />
            Cashier Shift Drawer Balancing & Financial Audit
          </h2>
          <p className="text-xs text-text-secondary mt-1">
            Reconcile physical cash drawer with system booking transactions (FR-REC-FIN-001 & BR-FIN-001).
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs bg-bg-tertiary border border-border-primary px-3 py-1.5 rounded-lg text-text-secondary">
          <Calendar className="w-3.5 h-3.5 text-brand-primary" />
          <span>Shift Date: {shiftDate}</span>
        </div>
      </div>

      {/* Payment Channels Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-border-primary rounded-2xl p-5 shadow-lg">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-text-secondary">Cash in Drawer</span>
            <div className="p-2 bg-emerald-500/10 text-emerald-400 rounded-lg">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-black text-text-primary font-mono">
            ZMW {cashTotal.toFixed(2)}
          </p>
          <p className="text-[11px] text-text-muted mt-1">
            {cashParcels.length} cash intake transactions
          </p>
        </div>

        <div className="bg-white border border-border-primary rounded-2xl p-5 shadow-lg">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-text-secondary">Mobile Money (Airtel / MTN)</span>
            <div className="p-2 bg-blue-500/10 text-blue-400 rounded-lg">
              <Smartphone className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-black text-text-primary font-mono">
            ZMW {mmTotal.toFixed(2)}
          </p>
          <p className="text-[11px] text-text-muted mt-1">
            {mmParcels.length} direct mobile money payments
          </p>
        </div>

        <div className="bg-white border border-border-primary rounded-2xl p-5 shadow-lg">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold text-text-secondary">Card POS Machine</span>
            <div className="p-2 bg-bg-tertiary text-brand-primary rounded-lg">
              <CreditCard className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-black text-text-primary font-mono">
            ZMW {posTotal.toFixed(2)}
          </p>
          <p className="text-[11px] text-text-muted mt-1">
            {posParcels.length} card machine swipes
          </p>
        </div>
      </div>

      {/* Drawer Reconciliation Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-border-primary rounded-2xl p-6 shadow-xl space-y-4">
          <h3 className="text-sm font-bold text-text-primary flex items-center gap-2">
            <FileCheck2 className="w-4 h-4 text-brand-primary" />
            Physical Cash Verification
          </h3>

          <form onSubmit={handleSignOff} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-text-secondary mb-1">
                Counted Physical Cash in Till (ZMW)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={countedCash}
                disabled={isSignedOff}
                onChange={e => setCountedCash(e.target.value)}
                className="w-full bg-bg-card border border-border-primary focus:border-[#C1DE39] rounded-xl px-4 py-3 text-lg font-mono font-bold text-brand-primary focus:outline-none"
              />
            </div>

            {/* Variance Display */}
            <div className="bg-bg-card border border-border-primary rounded-xl p-4 flex items-center justify-between text-xs">
              <div>
                <span className="text-text-secondary block font-medium">Reconciliation Variance</span>
                <span className="text-[11px] text-text-muted">System Cash vs Counted Cash</span>
              </div>
              <div className="text-right">
                <span
                  className={`font-mono text-base font-bold ${
                    Math.abs(variance) < 0.01
                      ? 'text-emerald-400'
                      : variance > 0
                      ? 'text-blue-400'
                      : 'text-rose-400'
                  }`}
                >
                  {Math.abs(variance) < 0.01
                    ? 'ZMW 0.00 (Balanced)'
                    : variance > 0
                    ? `+ ZMW ${variance.toFixed(2)} (Surplus)`
                    : `- ZMW ${Math.abs(variance).toFixed(2)} (Deficit)`}
                </span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-text-secondary mb-1">
                Shift Supervisor Audit Notes
              </label>
              <textarea
                rows={3}
                disabled={isSignedOff}
                placeholder="Enter shift observations or discrepancy explanations..."
                value={shiftNotes}
                onChange={e => setShiftNotes(e.target.value)}
                className="w-full bg-bg-card border border-border-primary rounded-xl p-3 text-xs text-text-primary focus:outline-none"
              />
            </div>

            {!isSignedOff ? (
              <button
                type="submit"
                className="w-full bg-[#D4F53C] hover:bg-[#D4F53C] text-[#0B0F14] font-bold text-xs py-3 rounded-xl flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20 active:scale-98 transition-all cursor-pointer"
              >
                <Lock className="w-4 h-4 stroke-[2.5]" />
                <span>Sign-Off & Close Shift Drawer</span>
              </button>
            ) : (
              <div className="p-3 bg-emerald-950/40 border border-emerald-800 text-emerald-300 rounded-xl text-xs font-semibold flex items-center gap-2 justify-center">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span>Shift Drawer Locked & Signed Off by {currentUser.fullName}</span>
              </div>
            )}
          </form>
        </div>

        {/* Right Column: Shift Summary */}
        <div className="lg:col-span-5 bg-white border border-border-primary rounded-2xl p-6 shadow-xl space-y-4">
          <h3 className="text-sm font-bold text-text-primary">Total Shift Revenue</h3>
          <div className="bg-bg-card border border-border-primary rounded-xl p-4 space-y-3 font-mono text-xs">
            <div className="flex justify-between text-text-secondary">
              <span>Cash Total</span>
              <span className="text-text-primary">ZMW {cashTotal.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-text-secondary">
              <span>Mobile Money Total</span>
              <span className="text-text-primary">ZMW {mmTotal.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-text-secondary">
              <span>POS Card Total</span>
              <span className="text-text-primary">ZMW {posTotal.toFixed(2)}</span>
            </div>
            <div className="pt-2 border-t border-border-primary flex justify-between font-bold text-sm text-brand-primary">
              <span>Grand Total Recorded</span>
              <span>ZMW {grandTotal.toFixed(2)}</span>
            </div>
          </div>

          <div className="bg-bg-card border border-border-primary rounded-xl p-4 text-[11px] text-text-secondary space-y-1">
            <p className="font-semibold text-text-secondary">Policy BR-FIN-001 Compliance</p>
            <p>
              All physical cash counted must match the till drawer balance prior to handover to secure branch vault or cash-in-transit courier.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
