'use client';

import React, { useMemo } from 'react';
import { Parcel, Manifest, User } from '@/types';
import { BRANCHES } from '@/lib/constants';
import { Card, CardHeader } from '@/components/ui/Card';
import { MetricCard, MetricCardGrid } from '@/components/ui/MetricCard';
import { DataTable, Column } from '@/components/ui/DataTable';
import { Button } from '@/components/ui/Button';
import { BarChart3, Download, Printer, ReceiptText, Truck, CheckCircle2, AlertTriangle } from 'lucide-react';

interface ReportsViewProps {
  parcels: Parcel[];
  manifests: Manifest[];
  currentUser: User;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  parcels,
  manifests,
  currentUser,
}) => {
  const isGlobal = currentUser.role === 'SYS_ADMIN' || currentUser.role === 'HO_ADMIN';
  const scopedParcels = useMemo(
    () =>
      isGlobal
        ? parcels
        : parcels.filter(
            p =>
              p.originBranchId === currentUser.homeBranchId ||
              p.destinationBranchId === currentUser.homeBranchId ||
              p.currentCustodyBranchId === currentUser.homeBranchId
          ),
    [parcels, isGlobal, currentUser.homeBranchId]
  );

  const totalRevenue = scopedParcels.filter(p => p.paymentStatus === 'PAID').reduce((s, p) => s + p.pricing.totalPayableZmw, 0);
  const totalVat = scopedParcels.filter(p => p.paymentStatus === 'PAID').reduce((s, p) => s + p.pricing.vatTaxZmw, 0);
  const collectedCount = scopedParcels.filter(p => p.currentStatus === 'COLLECTED').length;
  const exceptionCount = scopedParcels.filter(p => ['DAMAGED', 'MISSING', 'OVERDUE'].includes(p.currentStatus)).length;

  const branchSummary = useMemo(
    () =>
      BRANCHES.map(b => {
        const orig = scopedParcels.filter(p => p.originBranchId === b.id);
        const dest = scopedParcels.filter(p => p.destinationBranchId === b.id);
        const rev = orig.filter(p => p.paymentStatus === 'PAID').reduce((s, p) => s + p.pricing.totalPayableZmw, 0);
        return {
          id: b.id,
          code: b.code,
          name: b.name,
          outbound: orig.length,
          inbound: dest.length,
          manifestsOut: manifests.filter(m => m.originBranchId === b.id).length,
          revenueZmw: rev,
        };
      }),
    [scopedParcels, manifests]
  );

  const handleExportCsv = () => {
    const headers = ['TrackingRef', 'Origin', 'Destination', 'Status', 'ChargeableKg', 'PaymentMethod', 'TotalZMW', 'BookedAt'];
    const rows = scopedParcels.map(p => [
      p.trackingReference,
      BRANCHES.find(b => b.id === p.originBranchId)?.code || p.originBranchId,
      BRANCHES.find(b => b.id === p.destinationBranchId)?.code || p.destinationBranchId,
      p.currentStatus,
      p.dimensions.chargeableWeightKg,
      p.paymentMethod || '',
      p.pricing.totalPayableZmw.toFixed(2),
      p.bookingTimestamp,
    ]);
    const csv = [headers.join(','), ...rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pcms-operational-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const columns: Column<typeof branchSummary[number]>[] = [
    { key: 'code', header: 'Branch Code', sortable: true, render: r => <span className="font-mono font-bold text-brand-primary">{r.code}</span> },
    { key: 'name', header: 'Terminal Name', sortable: true },
    { key: 'outbound', header: 'Outbound Parcels', align: 'right', sortable: true },
    { key: 'inbound', header: 'Inbound Parcels', align: 'right', sortable: true },
    { key: 'manifestsOut', header: 'Manifests', align: 'right', sortable: true },
    { key: 'revenueZmw', header: 'Paid Revenue (ZMW)', align: 'right', sortable: true, render: r => <span className="font-mono font-bold text-success">K{r.revenueZmw.toFixed(2)}</span> },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-text-primary flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-brand-primary" /> Operational &amp; Financial Reports
          </h2>
          <p className="text-xs text-text-secondary">
            {isGlobal ? 'Head Office consolidated network reporting' : 'Branch operational & revenue summary'}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" leftIcon={<Printer className="w-3.5 h-3.5" />} onClick={() => window.print()}>
            Print Summary
          </Button>
          <Button variant="primary" size="sm" leftIcon={<Download className="w-3.5 h-3.5" />} onClick={handleExportCsv}>
            Export CSV
          </Button>
        </div>
      </div>

      <MetricCardGrid columns={4} gap={16}>
        <MetricCard label="Gross Revenue" value={`K${totalRevenue.toFixed(2)}`} icon={<ReceiptText className="w-5 h-5" />} iconBg="success" />
        <MetricCard label="Statutory VAT (16%)" value={`K${totalVat.toFixed(2)}`} icon={<Truck className="w-5 h-5" />} iconBg="info" />
        <MetricCard label="Delivered / Collected" value={collectedCount} icon={<CheckCircle2 className="w-5 h-5" />} iconBg="brand" />
        <MetricCard label="Open Exceptions" value={exceptionCount} icon={<AlertTriangle className="w-5 h-5" />} iconBg="error" />
      </MetricCardGrid>

      <Card variant="default" padding="lg">
        <CardHeader
          title="Branch Activity Breakdown"
          subtitle="Parcel throughput and revenue totals per terminal"
        />
        <DataTable columns={columns} data={branchSummary} keyExtractor={r => r.id} />
      </Card>
    </div>
  );
};
