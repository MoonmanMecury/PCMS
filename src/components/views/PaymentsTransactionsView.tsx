'use client';

import React, { useState, useMemo } from 'react';
import { Parcel, User } from '@/types';
import { Card, CardHeader } from '@/components/ui/Card';
import { DataTable, TableToolbar, Column } from '@/components/ui/DataTable';
import { StatusBadge } from '@/components/ui/Badge';
import { MetricCard, MetricCardGrid } from '@/components/ui/MetricCard';
import { Button } from '@/components/ui/Button';
import { CreditCard, Banknote, Smartphone, Printer } from 'lucide-react';

interface PaymentsTransactionsViewProps {
  parcels: Parcel[];
  currentUser: User;
  onSelectParcel: (parcel: Parcel) => void;
}

export const PaymentsTransactionsView: React.FC<PaymentsTransactionsViewProps> = ({
  parcels,
  currentUser,
  onSelectParcel,
}) => {
  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState('ALL');

  const isGlobal = currentUser.role === 'SYS_ADMIN' || currentUser.role === 'HO_ADMIN';
  const branchTxns = useMemo(
    () =>
      parcels.filter(p => {
        if (!isGlobal && p.originBranchId !== currentUser.homeBranchId) return false;
        if (methodFilter !== 'ALL' && p.paymentMethod !== methodFilter) return false;
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return (
          p.trackingReference.toLowerCase().includes(q) ||
          (p.paymentReceiptNumber || '').toLowerCase().includes(q) ||
          (p.paymentReference || '').toLowerCase().includes(q) ||
          p.senderName.toLowerCase().includes(q)
        );
      }),
    [parcels, isGlobal, currentUser.homeBranchId, methodFilter, search]
  );

  const cashTotal = branchTxns.filter(p => p.paymentMethod === 'CASH' && p.paymentStatus === 'PAID').reduce((s, p) => s + p.pricing.totalPayableZmw, 0);
  const momoTotal = branchTxns.filter(p => p.paymentMethod === 'MOBILE_MONEY' && p.paymentStatus === 'PAID').reduce((s, p) => s + p.pricing.totalPayableZmw, 0);
  const posTotal = branchTxns.filter(p => p.paymentMethod === 'POS_CARD' && p.paymentStatus === 'PAID').reduce((s, p) => s + p.pricing.totalPayableZmw, 0);

  const columns: Column<Parcel>[] = [
    {
      key: 'paymentReceiptNumber',
      header: 'Receipt #',
      sortable: true,
      render: row => <span className="font-mono font-bold text-brand-primary">{row.paymentReceiptNumber || 'PENDING'}</span>,
    },
    {
      key: 'trackingReference',
      header: 'Tracking Ref',
      sortable: true,
      render: row => <span className="font-mono text-text-primary">{row.trackingReference}</span>,
    },
    {
      key: 'senderName',
      header: 'Payer / Sender',
      sortable: true,
    },
    {
      key: 'paymentMethod',
      header: 'Method',
      render: row => (
        <div>
          <span className="font-mono text-xs font-semibold text-text-primary">{row.paymentMethod || '—'}</span>
          {row.paymentReference && (
            <span className="block text-[10px] font-mono text-text-muted">Ref: {row.paymentReference}</span>
          )}
        </div>
      ),
    },
    {
      key: 'paymentStatus',
      header: 'Status',
      render: row => <StatusBadge status={row.paymentStatus} size="sm" />,
    },
    {
      key: 'total',
      header: 'Amount (ZMW)',
      align: 'right',
      render: row => <span className="font-mono font-bold text-success">K{row.pricing.totalPayableZmw.toFixed(2)}</span>,
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: row => (
        <Button variant="ghost" size="icon" onClick={() => onSelectParcel(row)} aria-label="Print receipt">
          <Printer className="w-4 h-4 text-brand-primary" />
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <MetricCardGrid columns={3} gap={16}>
        <MetricCard label="Cash Settlements" value={`ZMW ${cashTotal.toFixed(2)}`} icon={<Banknote className="w-5 h-5" />} iconBg="success" />
        <MetricCard label="Mobile Money (MNO)" value={`ZMW ${momoTotal.toFixed(2)}`} icon={<Smartphone className="w-5 h-5" />} iconBg="brand" />
        <MetricCard label="POS Card Settlements" value={`ZMW ${posTotal.toFixed(2)}`} icon={<CreditCard className="w-5 h-5" />} iconBg="info" />
      </MetricCardGrid>

      <Card variant="default" padding="lg" className="space-y-4">
        <CardHeader
          title="Counter Payments & Receipt Ledger"
          subtitle="WF-02 Upfront counter settlements and external transaction references (BR-FIN-002)"
          icon={<CreditCard className="w-4 h-4" />}
        />
        <TableToolbar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search receipt #, tracking #, MNO ref..."
          selectedFilter={methodFilter}
          onFilterChange={setMethodFilter}
          filterOptions={[
            { key: 'ALL', label: 'All Payment Methods', value: 'ALL' },
            { key: 'CASH', label: 'Cash', value: 'CASH' },
            { key: 'MOBILE_MONEY', label: 'Mobile Money', value: 'MOBILE_MONEY' },
            { key: 'POS_CARD', label: 'POS Card', value: 'POS_CARD' },
          ]}
        />
        <DataTable
          columns={columns}
          data={branchTxns}
          keyExtractor={p => p.id}
          emptyMessage="No counter payment transactions match your filter."
        />
      </Card>
    </div>
  );
};
