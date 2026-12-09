'use client';

import React, { useState } from 'react';
import { User, Parcel } from '@/types';
import { BRANCHES } from '@/lib/constants';
import { playSuccessChime, playErrorBuzzer } from '@/lib/audio-feedback';
import {
  Banknote,
  Coins,
  CreditCard,
  Smartphone,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Printer,
  FileCheck2,
  Lock,
  Calculator,
  X,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { Card, CardHeader, CardContent, CardFooter } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';

interface CashierReconciliationProps {
  currentUser: User;
  parcels: Parcel[];
}

const DENOMINATIONS_CONFIG = [
  { label: 'K100 Notes', key: 'k100', multiplier: 100, icon: Banknote },
  { label: 'K50 Notes', key: 'k50', multiplier: 50, icon: Banknote },
  { label: 'K20 Notes', key: 'k20', multiplier: 20, icon: Banknote },
  { label: 'K10 Notes', key: 'k10', multiplier: 10, icon: Banknote },
  { label: 'K5 Notes', key: 'k5', multiplier: 5, icon: Coins },
  { label: 'K2 Notes', key: 'k2', multiplier: 2, icon: Coins },
  { label: 'Coins (ZMW)', key: 'coins', multiplier: 1, icon: Coins }
] as const;

const CollapsibleSection: React.FC<{
  title: string;
  icon: React.ReactNode;
  isOpen: boolean;
  onToggle: () => void;
  children: React.ReactNode;
  badge?: React.ReactNode;
}> = ({ title, icon, isOpen, onToggle, children, badge }) => (
  <Card variant="default" className="overflow-hidden">
    <div
      className="flex items-center justify-between p-4 cursor-pointer hover:bg-bg-card-hover transition-colors"
      onClick={onToggle}
    >
      <div className="flex items-center gap-3">
        <div className="p-2 bg-brand-primary/10 text-brand-primary rounded-lg">
          {icon}
        </div>
        <div>
          <h3 className="text-sm font-semibold text-text-primary flex items-center gap-2">
            {title}
            {badge}
          </h3>
          <p className="text-xs text-text-muted">
            {isOpen ? 'Click to collapse' : 'Click to expand'}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        {isOpen ? <ChevronUp className="w-5 h-5 text-text-muted" /> : <ChevronDown className="w-5 h-5 text-text-muted" />}
      </div>
    </div>
    {isOpen && (
      <CardContent className="pb-4">{children}</CardContent>
    )}
  </Card>
);

export const CashierReconciliation: React.FC<CashierReconciliationProps> = ({
  currentUser,
  parcels
}) => {
  // Zambian Kwacha Denominations State
  const [denominations, setDenominations] = useState<{ [key: string]: number }>({
    k100: 0,
    k50: 0,
    k20: 0,
    k10: 0,
    k5: 0,
    k2: 0,
    coins: 0
  });

  // External Terminal Settlement Slips
  const [posSlipTotal, setPosSlipTotal] = useState<number>(0);
  const [momoReportTotal, setMomoReportTotal] = useState<number>(0);

  // Shift & Sign-off state
  const [isShiftClosed, setIsShiftClosed] = useState<boolean>(false);
  const [managerSignoffPassword, setManagerSignoffPassword] = useState<string>('');
  const [managerVarianceReason, setManagerVarianceReason] = useState<string>('');
  const [showPrintModal, setShowPrintModal] = useState<boolean>(false);
  const [reportDate] = useState(() => new Date().toLocaleDateString());

  // Collapsible sections
  const [isSystemLedgerOpen, setIsSystemLedgerOpen] = useState(true);
  const [isCashCountOpen, setIsCashCountOpen] = useState(true);
  const [isElectronicOpen, setIsElectronicOpen] = useState(true);

  const currentBranch = BRANCHES.find(b => b.id === currentUser.homeBranchId) || BRANCHES[0];
  const isManager = currentUser.role === 'BRANCH_MGR' || currentUser.role === 'SYS_ADMIN' || currentUser.role === 'HO_ADMIN';

  // Calculate System Expected Totals from booked parcels at this branch today
  const branchBookings = parcels.filter(
    p => p.originBranchId === currentUser.homeBranchId && p.paymentStatus === 'PAID'
  );

  const systemCashTotal = branchBookings
    .filter(p => p.paymentMethod === 'CASH')
    .reduce((sum, p) => sum + p.pricing.totalPayableZmw, 0);

  const systemMomoTotal = branchBookings
    .filter(p => p.paymentMethod === 'MOBILE_MONEY')
    .reduce((sum, p) => sum + p.pricing.totalPayableZmw, 0);

  const systemPosTotal = branchBookings
    .filter(p => p.paymentMethod === 'POS_CARD')
    .reduce((sum, p) => sum + p.pricing.totalPayableZmw, 0);

  const systemGrandTotal = systemCashTotal + systemMomoTotal + systemPosTotal;

  // Calculate Counted Cash
  const physicalCashCounted =
    (denominations.k100 || 0) * 100 +
    (denominations.k50 || 0) * 50 +
    (denominations.k20 || 0) * 20 +
    (denominations.k10 || 0) * 10 +
    (denominations.k5 || 0) * 5 +
    (denominations.k2 || 0) * 2 +
    (denominations.coins || 0);

  const countedGrandTotal = physicalCashCounted + Number(momoReportTotal || 0) + Number(posSlipTotal || 0);

  // Variances
  const cashVariance = physicalCashCounted - systemCashTotal;
  const momoVariance = Number(momoReportTotal || 0) - systemMomoTotal;
  const posVariance = Number(posSlipTotal || 0) - systemPosTotal;
  const totalVariance = countedGrandTotal - systemGrandTotal;

  const handleDenomChange = (key: string, value: string) => {
    const parsed = parseInt(value, 10);
    setDenominations(prev => ({
      ...prev,
      [key]: isNaN(parsed) ? 0 : Math.max(0, parsed)
    }));
  };

  const handleQuickFillCount = () => {
    // Helper to auto-fill exact cash notes for demo convenience
    let remainder = systemCashTotal;
    const k100 = Math.floor(remainder / 100);
    remainder %= 100;
    const k50 = Math.floor(remainder / 50);
    remainder %= 50;
    const k20 = Math.floor(remainder / 20);
    remainder %= 20;
    const k10 = Math.floor(remainder / 10);
    remainder %= 10;
    const k5 = Math.floor(remainder / 5);
    remainder %= 5;
    const k2 = Math.floor(remainder / 2);
    const coins = remainder % 2;

    setDenominations({ k100, k50, k20, k10, k5, k2, coins });
    setMomoReportTotal(systemMomoTotal);
    setPosSlipTotal(systemPosTotal);
    playSuccessChime();
  };

  const handleLockShiftSession = (e: React.FormEvent) => {
    e.preventDefault();

    if (totalVariance !== 0) {
      if (!managerSignoffPassword) {
        playErrorBuzzer();
        alert('Variance detected! Manager approval password is required per OVR-006.');
        return;
      }
      if (!managerVarianceReason.trim()) {
        playErrorBuzzer();
        alert('Please enter a mandatory justification statement for the financial variance.');
        return;
      }
    }

    playSuccessChime();
    setIsShiftClosed(true);
    setShowPrintModal(true);
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <Card variant="elevated" padding="md" className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-brand-primary/10 text-brand-primary rounded-lg">
            <Calculator className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-text-primary uppercase tracking-wider">
              Cashier Shift Balancing &amp; Financial Reconciliation
            </h2>
            <p className="text-xs text-text-muted">
              WF-15 End-of-Day Cash Count • Bank POS/MoMo Settlement Matching • Manager Sign-Off (DEC-005, OVR-006)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleQuickFillCount}
            leftIcon={<CheckCircle2 className="w-4 h-4" />}
          >
            Auto-Fill Exact Shift Balance
          </Button>
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: System Expected Ledger (4 cols) */}
        <div className="lg:col-span-4 space-y-4">
          <CollapsibleSection
            title={`System Expected Ledger (${branchBookings.length} Bookings)`}
            icon={<Lock className="w-4 h-4" />}
            isOpen={isSystemLedgerOpen}
            onToggle={() => setIsSystemLedgerOpen(!isSystemLedgerOpen)}
            badge={<Badge variant="brand" size="sm">{branchBookings.length}</Badge>}
          >
            <div className="space-y-2.5 text-xs font-mono">
              <div className="bg-bg-input p-3 rounded-lg border border-border-primary flex justify-between items-center">
                <span className="text-text-secondary font-sans flex items-center gap-2">
                  <Banknote className="w-4 h-4 text-success" /> Cash Takings:
                </span>
                <span className="font-bold text-text-primary text-sm">ZMW {systemCashTotal.toFixed(2)}</span>
              </div>

              <div className="bg-bg-input p-3 rounded-lg border border-border-primary flex justify-between items-center">
                <span className="text-text-secondary font-sans flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-warning" /> Mobile Money (MNO):
                </span>
                <span className="font-bold text-text-primary text-sm">ZMW {systemMomoTotal.toFixed(2)}</span>
              </div>

              <div className="bg-bg-input p-3 rounded-lg border border-border-primary flex justify-between items-center">
                <span className="text-text-secondary font-sans flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-info" /> POS Card Merchant:
                </span>
                <span className="font-bold text-text-primary text-sm">ZMW {systemPosTotal.toFixed(2)}</span>
              </div>

              <div className="bg-brand-primary/10 border border-brand-primary/30 p-3.5 rounded-lg flex justify-between items-center pt-3">
                <span className="font-sans font-black text-brand-primary uppercase text-xs">
                  Expected Shift Total:
                </span>
                <span className="font-black text-brand-primary text-base">ZMW {systemGrandTotal.toFixed(2)}</span>
              </div>
            </div>

            <div className="p-3 bg-bg-input/80 rounded-lg border border-border-primary text-[11px] text-text-muted space-y-1">
              <p className="font-bold text-text-secondary">Financial Audit Policy (DEC-005):</p>
              <p>Physical drawer cash must equal system recorded bookings. All variances require manager justification prior to daily period lock.</p>
            </div>
          </CollapsibleSection>
        </div>

        {/* Right Column: Physical Drawer & Batch Slip Count (8 cols) */}
        <div className="lg:col-span-8 space-y-4">
          <form onSubmit={handleLockShiftSession} className="space-y-4">
            {/* Cash Denominations Grid */}
            <CollapsibleSection
              title="Physical Cash Denomination Count (Bank of Zambia Notes)"
              icon={<Coins className="w-4 h-4 text-success" />}
              isOpen={isCashCountOpen}
              onToggle={() => setIsCashCountOpen(!isCashCountOpen)}
            >
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
                {DENOMINATIONS_CONFIG.map(item => (
                  <Card key={item.key} variant="filled" padding="sm" className="space-y-1">
                    <span className="text-[10px] uppercase font-bold text-text-muted block font-sans">
                      {item.label}
                    </span>
                    <Input
                      type="number"
                      min={0}
                      value={denominations[item.key] || ''}
                      onChange={e => handleDenomChange(item.key, e.target.value)}
                      placeholder="0"
                      className="text-sm py-1.5"
                      inputMode="numeric"
                    />
                    <span className="text-[10px] text-text-muted block text-right">
                      = K{((denominations[item.key] || 0) * item.multiplier).toFixed(2)}
                    </span>
                  </Card>
                ))}

                <Card variant="default" className="bg-success-bg/20 border border-success-border">
                  <CardContent className="p-3 flex flex-col justify-center">
                    <span className="text-[10px] uppercase font-bold text-success font-sans">Total Physical Cash</span>
                    <span className="text-base font-black text-success font-mono mt-1">
                      K{physicalCashCounted.toFixed(2)}
                    </span>
                  </CardContent>
                </Card>
              </div>
            </CollapsibleSection>

            {/* Electronic Settlement Batch Slips */}
            <CollapsibleSection
              title="External Terminal Settlement Batch Slips"
              icon={<CreditCard className="w-4 h-4 text-info" />}
              isOpen={isElectronicOpen}
              onToggle={() => setIsElectronicOpen(!isElectronicOpen)}
            >
              <div className="grid grid-cols-2 gap-4">
                <Card variant="filled" padding="md" className="space-y-1.5">
                  <label className="text-[11px] font-bold text-text-secondary block font-sans flex items-center gap-1.5">
                    <Smartphone className="w-3.5 h-3.5 text-warning" />
                    <span>Mobile Money (MNO Portal Total)</span>
                  </label>
                  <Input
                    type="number"
                    step="0.01"
                    min={0}
                    value={momoReportTotal || ''}
                    onChange={e => setMomoReportTotal(parseFloat(e.target.value) || 0)}
                    placeholder="0.00"
                    className="font-mono font-bold py-2"
                    inputMode="decimal"
                  />
                  <div className="flex justify-between text-[10px] text-text-muted font-mono pt-1">
                    <span>Expected: K{systemMomoTotal.toFixed(2)}</span>
                    <span className={momoVariance === 0 ? 'text-success' : 'text-error'}>
                      Diff: {momoVariance >= 0 ? '+' : ''}{momoVariance.toFixed(2)}
                    </span>
                  </div>
                </Card>

                <Card variant="filled" padding="md" className="space-y-1.5">
                  <label className="text-[11px] font-bold text-text-secondary block font-sans flex items-center gap-1.5">
                    <CreditCard className="w-3.5 h-3.5 text-info" />
                    <span>Bank POS Terminal Batch Settlement Slip</span>
                  </label>
                  <Input
                    type="number"
                    step="0.01"
                    min={0}
                    value={posSlipTotal || ''}
                    onChange={e => setPosSlipTotal(parseFloat(e.target.value) || 0)}
                    placeholder="0.00"
                    className="font-mono font-bold py-2"
                    inputMode="decimal"
                  />
                  <div className="flex justify-between text-[10px] text-text-muted font-mono pt-1">
                    <span>Expected: K{systemPosTotal.toFixed(2)}</span>
                    <span className={posVariance === 0 ? 'text-success' : 'text-error'}>
                      Diff: {posVariance >= 0 ? '+' : ''}{posVariance.toFixed(2)}
                    </span>
                  </div>
                </Card>
              </div>
            </CollapsibleSection>

            {/* Reconciliation Comparison Summary Bar */}
            <Card
              variant={totalVariance === 0 ? 'default' : 'default'}
              className={`p-4 border flex items-center justify-between font-mono ${
                totalVariance === 0
                  ? 'bg-success-bg/20 border-success-border text-success'
                  : 'bg-error-bg/20 border-error-border text-error'
              }`}
            >
              <div className="flex items-center gap-3">
                {totalVariance === 0 ? (
                  <CheckCircle2 className="w-6 h-6 text-success" />
                ) : (
                  <AlertTriangle className="w-6 h-6 text-error" />
                )}
                <div>
                  <span className="text-[10px] uppercase font-bold tracking-wider block font-sans">
                    {totalVariance === 0 ? 'Drawer Status: PERFECTLY BALANCED' : 'Drawer Status: RECONCILIATION VARIANCE'}
                  </span>
                  <p className="text-sm font-bold font-mono">
                    Counted: K{countedGrandTotal.toFixed(2)} | Expected: K{systemGrandTotal.toFixed(2)}
                  </p>
                </div>
              </div>

              <div className="text-right">
                <span className="text-[10px] uppercase font-bold tracking-wider block font-sans">Variance (Δ)</span>
                <span className="text-lg font-black font-mono">
                  {totalVariance >= 0 ? '+' : ''}K{totalVariance.toFixed(2)}
                </span>
              </div>
            </Card>

            {/* Manager Sign-Off Section if Variance detected (OVR-006) */}
            {totalVariance !== 0 && (
              <Card variant="default" className="bg-error-bg/10 border-error-border/30 p-4 space-y-3">
                <div className="flex items-center gap-2 text-error font-bold">
                  <ShieldCheck className="w-4 h-4" />
                  <span>Manager Financial Override &amp; Variance Justification (OVR-006)</span>
                </div>
                <p className="text-[11px] text-error-light">
                  Because a net variance of K{totalVariance.toFixed(2)} exists, this daily shift reconciliation cannot be locked without Branch Manager authorization and reason code.
                </p>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] font-bold text-text-muted block mb-1">Manager Sign-Off Password *</label>
                    <Input
                      type="password"
                      required
                      value={managerSignoffPassword}
                      onChange={e => setManagerSignoffPassword(e.target.value)}
                      placeholder="Manager password..."
                      className="bg-bg-input border-error-border/50"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-text-muted block mb-1">Reason / Investigation Note *</label>
                    <Input
                      type="text"
                      required
                      value={managerVarianceReason}
                      onChange={e => setManagerVarianceReason(e.target.value)}
                      placeholder="e.g. Discrepancy logged for teller drawer shortage."
                      className="bg-bg-input border-error-border/50"
                    />
                  </div>
                </div>
              </Card>
            )}

            {/* Submit Lock Shift Button */}
            <CardFooter className="pt-3 border-t border-border-primary">
              <div className="flex items-center justify-between w-full flex-col sm:flex-row gap-4">
                <span className="text-text-muted text-[11px] font-mono">
                  Cashier Session: {currentUser.fullName} ({currentUser.employeeNumber})
                </span>

                <Button
                  type="submit"
                  size="lg"
                  className="w-full sm:w-auto"
                  leftIcon={<FileCheck2 className="w-4 h-4" />}
                >
                  Sign Off &amp; Lock Shift Session (WF-15)
                </Button>
              </div>
            </CardFooter>
          </form>
        </div>
      </div>

      {/* PRINTABLE DAILY RECONCILIATION MODAL */}
      {showPrintModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-surface-950/80 backdrop-blur-sm">
          <div className="bg-bg-card border border-border-primary rounded-2xl w-full max-w-xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-border-primary flex items-center justify-between bg-bg-tertiary/60 no-print">
              <div className="flex items-center gap-2">
                <FileCheck2 className="w-5 h-5 text-success" />
                <h3 className="text-sm font-bold text-text-primary uppercase tracking-wider">
                  Official Branch Daily Reconciliation Report
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => window.print()}
                  leftIcon={<Printer className="w-3.5 h-3.5" />}
                >
                  Print Report
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setShowPrintModal(false)}
                  aria-label="Close print modal"
                >
                  <X className="w-5 h-5" />
                </Button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 bg-bg-primary printable-document">
              <div className="max-w-lg mx-auto bg-surface-0 text-surface-900 p-6 rounded-xl shadow-lg border border-surface-200 text-xs font-sans space-y-4">
                <div className="border-b-2 border-surface-900 pb-3 text-center">
                  <h1 className="text-lg font-black uppercase text-surface-950">PLATINUM COURIER</h1>
                  <p className="text-[10px] uppercase font-bold tracking-widest text-surface-600">
                    Branch Daily Cashier Shift Balancing Certificate (WF-15)
                  </p>
                  <p className="text-[9px] text-surface-500 mt-0.5">
                    Branch: {currentBranch.name} ({currentBranch.code}) • Date: {reportDate || 'Today'}
                  </p>
                </div>

                <Card variant="filled" padding="md" className="space-y-2 text-[10px] font-mono">
                  <div className="flex justify-between">
                    <span className="text-surface-600 font-sans">Cash Counted:</span>
                    <span className="font-bold text-surface-900">ZMW {physicalCashCounted.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-surface-600 font-sans">Mobile Money Batch:</span>
                    <span className="font-bold text-surface-900">ZMW {Number(momoReportTotal || 0).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-surface-600 font-sans">POS Card Batch:</span>
                    <span className="font-bold text-surface-900">ZMW {Number(posSlipTotal || 0).toFixed(2)}</span>
                  </div>
                  <div className="border-t border-surface-300 pt-1.5 flex justify-between font-bold text-xs">
                    <span className="font-sans uppercase">Total Shift Settled:</span>
                    <span className="text-success">ZMW {countedGrandTotal.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-surface-500 text-[9px]">
                    <span className="font-sans">Expected Ledger Total:</span>
                    <span>ZMW {systemGrandTotal.toFixed(2)} (Variance: {totalVariance >= 0 ? '+' : ''}K{totalVariance.toFixed(2)})</span>
                  </div>
                </Card>

                <div className="grid grid-cols-2 gap-4 pt-4 border-t border-surface-300 text-[10px]">
                  <div>
                    <span className="text-[9px] text-surface-400 block mb-4">Cashier Sign-Off:</span>
                    <div className="border-b border-dashed border-surface-400"></div>
                    <span className="text-[9px] text-surface-600 block mt-1">{currentUser.fullName} ({currentUser.employeeNumber})</span>
                  </div>
                  <div>
                    <span className="text-[9px] text-surface-400 block mb-4">Branch Manager Sign-Off:</span>
                    <div className="border-b border-dashed border-surface-400"></div>
                    <span className="text-[9px] text-surface-600 block mt-1">Joseph Banda (EMP-0004)</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};