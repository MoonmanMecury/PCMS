'use client';

import React, { useMemo, useState } from 'react';
import { Parcel, Manifest, User, NavView } from '@/types';
import { BRANCHES } from '@/lib/constants';
import { MetricCard, MetricCardGrid } from '@/components/ui/MetricCard';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { DataTable, Column } from '@/components/ui/DataTable';
import { ActivityFeed, ActivityItem } from '@/components/ui/ActivityFeed';
import {
  Boxes,
  Truck,
  Clock,
  CheckCircle,
  PackagePlus,
  Search,
  ReceiptText,
  Scale,
  AlertTriangle,
  Building2,
  ShieldCheck,
  Printer,
  ArrowRight,
  ArrowDownToLine
} from 'lucide-react';

interface DashboardViewProps {
  parcels: Parcel[];
  manifests: Manifest[];
  currentUser: User;
  activeBranchId: string;
  onNavigate: (view: NavView) => void;
  onSelectParcel: (parcel: Parcel) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  parcels,
  manifests,
  currentUser,
  activeBranchId,
  onNavigate,
  onSelectParcel,
}) => {
  const [todayString] = useState(() => new Date().toLocaleDateString('en-GB', {
    weekday: 'long',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }));

  const isHeadOffice = currentUser.role === 'SYS_ADMIN' || currentUser.role === 'HO_ADMIN';
  const isBranchMgr = currentUser.role === 'BRANCH_MGR';

  const scopedParcels = useMemo(() => {
    if (isHeadOffice && activeBranchId === 'ALL') return parcels;
    const branchId = isHeadOffice ? activeBranchId : currentUser.homeBranchId;
    return parcels.filter(
      p =>
        p.originBranchId === branchId ||
        p.destinationBranchId === branchId ||
        p.currentCustodyBranchId === branchId
    );
  }, [parcels, isHeadOffice, activeBranchId, currentUser.homeBranchId]);

  const effectiveBranchId = isHeadOffice && activeBranchId !== 'ALL' ? activeBranchId : currentUser.homeBranchId;
  const activeBranch = BRANCHES.find(b => b.id === effectiveBranchId);

  const readyCount = scopedParcels.filter(p => p.currentStatus === 'READY_FOR_DISPATCH').length;
  const inTransitCount = scopedParcels.filter(p =>
    ['MANIFESTED', 'DISPATCHED', 'IN_TRANSIT', 'ARRIVED_AT_BRANCH'].includes(p.currentStatus)
  ).length;
  const awaitingCount = scopedParcels.filter(p => p.currentStatus === 'AWAITING_COLLECTION').length;
  const collectedCount = scopedParcels.filter(p => p.currentStatus === 'COLLECTED').length;
  const discrepancyCount = scopedParcels.filter(p =>
    ['DAMAGED', 'MISSING', 'OVERDUE'].includes(p.currentStatus)
  ).length;

  const incomingCount = scopedParcels.filter(
    p => p.destinationBranchId === effectiveBranchId && ['DISPATCHED', 'IN_TRANSIT', 'ARRIVED_AT_BRANCH'].includes(p.currentStatus)
  ).length;
  const outgoingCount = scopedParcels.filter(
    p => p.originBranchId === effectiveBranchId && ['READY_FOR_DISPATCH', 'MANIFESTED'].includes(p.currentStatus)
  ).length;
  const pendingReceivingManifests = manifests.filter(
    m =>
      (isHeadOffice && activeBranchId === 'ALL' ? true : m.destinationBranchId === effectiveBranchId) &&
      (m.status === 'DISPATCHED' || m.status === 'ARRIVED' || m.status === 'VERIFYING')
  ).length;

  const totalRevenue = scopedParcels
    .filter(p => p.paymentStatus === 'PAID')
    .reduce((sum, p) => sum + (p.pricing?.totalPayableZmw || 0), 0);
  const totalWeight = scopedParcels.reduce((sum, p) => sum + (p.dimensions?.chargeableWeightKg || 0), 0);

  const recentParcels = useMemo(
    () =>
      [...scopedParcels]
        .sort((a, b) => new Date(b.bookingTimestamp).getTime() - new Date(a.bookingTimestamp).getTime())
        .slice(0, 6),
    [scopedParcels]
  );

  // Derive real operational feed from local state
  const liveActivities: ActivityItem[] = useMemo(() => {
    const items: ActivityItem[] = [];
    for (const p of recentParcels.slice(0, 5)) {
      items.push({
        id: `act-p-${p.id}`,
        user: { name: p.senderName, initials: p.senderName.slice(0, 2).toUpperCase(), role: 'Consignment' },
        action: `Status ${p.currentStatus.replace(/_/g, ' ').toLowerCase()}`,
        target: p.trackingReference,
        timestamp: p.lastUpdatedTimestamp || p.bookingTimestamp,
        icon: Boxes,
        iconBg: p.currentStatus === 'COLLECTED' ? 'success' : p.currentStatus === 'DAMAGED' || p.currentStatus === 'MISSING' ? 'error' : 'brand',
        link: { label: 'Print Waybill', onClick: () => onSelectParcel(p) },
      });
    }
    for (const m of manifests.slice(0, 3)) {
      items.push({
        id: `act-m-${m.id}`,
        user: { name: m.driverFullName || 'Dispatch Team', initials: 'MN', role: 'Manifest' },
        action: `Manifest ${m.status.toLowerCase()}`,
        target: m.manifestNumber,
        timestamp: m.dispatchedAt || m.createdAt,
        icon: Truck,
        iconBg: 'info',
        link: { label: 'Open Manifests', onClick: () => onNavigate('manifests') },
      });
    }
    return items.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }, [recentParcels, manifests, onNavigate, onSelectParcel]);

  const parcelColumns: Column<Parcel>[] = [
    {
      key: 'trackingReference',
      header: 'Tracking Ref',
      sortable: true,
      render: row => <span className="font-mono font-bold text-brand-primary">{row.trackingReference}</span>,
    },
    {
      key: 'route',
      header: 'Route',
      render: row => {
        const orig = BRANCHES.find(b => b.id === row.originBranchId);
        const dest = BRANCHES.find(b => b.id === row.destinationBranchId);
        return (
          <span className="text-xs">
            <span className="text-text-secondary">{orig?.city || row.originBranchId}</span>
            <span className="text-brand-primary mx-1">→</span>
            <span className="text-text-primary font-medium">{dest?.city || row.destinationBranchId}</span>
          </span>
        );
      },
    },
    {
      key: 'recipientName',
      header: 'Recipient',
      sortable: true,
      render: row => (
        <div>
          <p className="font-medium text-text-primary">{row.recipientName}</p>
          <p className="text-[10px] text-text-muted font-mono">{row.recipientPhone}</p>
        </div>
      ),
    },
    {
      key: 'currentStatus',
      header: 'Status',
      sortable: true,
      render: row => <StatusBadge status={row.currentStatus} size="sm" />,
    },
    {
      key: 'charge',
      header: 'Total (ZMW)',
      align: 'right',
      render: row => <span className="font-mono font-bold">K{row.pricing.totalPayableZmw.toFixed(2)}</span>,
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: row => (
        <Button
          variant="ghost"
          size="icon"
          onClick={e => {
            e.stopPropagation();
            onSelectParcel(row);
          }}
          aria-label={`Print waybill for ${row.trackingReference}`}
        >
          <Printer className="w-4 h-4 text-brand-primary" />
        </Button>
      ),
    },
  ];

  // Branch performance rows for Head Office Dashboard
  const branchPerformanceRows = useMemo(
    () =>
      BRANCHES.map(b => {
        const originated = parcels.filter(p => p.originBranchId === b.id);
        const custody = parcels.filter(p => p.currentCustodyBranchId === b.id);
        const rev = originated.filter(p => p.paymentStatus === 'PAID').reduce((s, p) => s + p.pricing.totalPayableZmw, 0);
        const disc = custody.filter(p => ['DAMAGED', 'MISSING', 'OVERDUE'].includes(p.currentStatus)).length;
        return {
          id: b.id,
          code: b.code,
          name: b.name,
          city: b.city,
          outboundCount: originated.length,
          inCustody: custody.length,
          discrepancies: disc,
          revenueZmw: rev,
        };
      }),
    [parcels]
  );

  return (
    <div className="space-y-6">
      {/* Role-Specific Operations Banner */}
      <div className="dashboard-hero bg-gradient-to-r from-bg-card via-bg-card to-brand-primary/10 border border-border-primary rounded-2xl p-6 shadow-md">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div>
            <div className="dashboard-context flex flex-wrap items-center gap-2 mb-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-brand-primary bg-brand-primary/10 border border-brand-primary/25 px-2 py-0.5 rounded-md">
                {isHeadOffice
                  ? 'Head Office Network Command'
                  : isBranchMgr
                  ? 'Branch Manager Console'
                  : 'Branch Counter & Operations'}
              </span>
              <span className="text-xs text-text-muted">• {todayString}</span>
              <span className="text-[11px] font-mono text-text-secondary bg-bg-tertiary px-2 py-0.5 rounded">
                {isHeadOffice && activeBranchId === 'ALL' ? 'ALL BRANCHES' : activeBranch?.name}
              </span>
            </div>
            <h1 className="text-2xl font-black text-text-primary">
              Welcome back, {currentUser.fullName}
            </h1>
            <p className="hidden sm:block text-xs text-text-secondary mt-1 max-w-2xl">
              {isHeadOffice
                ? 'Monitoring nationwide branch parcel volumes, active trunk transit, financial revenue, and operational exceptions.'
                : isBranchMgr
                ? `Supervising ${activeBranch?.name}: inbound receiving verification, customer collections, shift reconciliation, and discrepancy resolution.`
                : `Active shift at ${activeBranch?.name}: prioritize parcel intake, tracking lookups, manifest loading, and OTP handovers.`}
            </p>
          </div>

          <div className="dashboard-actions flex flex-wrap gap-2">
            {(isHeadOffice || isBranchMgr || currentUser.role === 'COUNTER_CLERK') && (
              <Button variant="primary" leftIcon={<PackagePlus className="w-4 h-4" />} onClick={() => onNavigate('booking')}>
                Register Parcel
              </Button>
            )}
            <Button variant="secondary" leftIcon={<Search className="w-4 h-4" />} onClick={() => onNavigate('tracking')}>
              Track Parcel
            </Button>
          </div>
        </div>
      </div>

      {/* Role-Aware Primary KPI Grid */}
      {isHeadOffice ? (
        <MetricCardGrid columns={4} gap={16}>
          <MetricCard label="Total Registered" value={scopedParcels.length} icon={<Boxes className="w-5 h-5" />} iconBg="brand" clickable onClick={() => onNavigate('roster')} />
          <MetricCard label="In Transit" value={inTransitCount} icon={<Truck className="w-5 h-5" />} iconBg="info" clickable onClick={() => onNavigate('manifests')} />
          <MetricCard label="Awaiting Collection" value={awaitingCount} icon={<Clock className="w-5 h-5" />} iconBg="collection" clickable onClick={() => onNavigate('collection')} />
          <MetricCard label="Open Discrepancies" value={discrepancyCount} icon={<AlertTriangle className="w-5 h-5" />} iconBg="error" clickable onClick={() => onNavigate('exceptions')} />
        </MetricCardGrid>
      ) : isBranchMgr ? (
        <MetricCardGrid columns={4} gap={16}>
          <MetricCard label="Incoming / Outgoing" value={`${incomingCount} / ${outgoingCount}`} icon={<Truck className="w-5 h-5" />} iconBg="info" clickable onClick={() => onNavigate('manifests')} />
          <MetricCard label="Pending Receiving" value={pendingReceivingManifests} icon={<ArrowDownToLine className="w-5 h-5" />} iconBg="brand" clickable onClick={() => onNavigate('receiving')} />
          <MetricCard label="Outstanding Pickups" value={awaitingCount} icon={<Clock className="w-5 h-5" />} iconBg="collection" clickable onClick={() => onNavigate('collection')} />
          <MetricCard label="Discrepancies" value={discrepancyCount} icon={<AlertTriangle className="w-5 h-5" />} iconBg="error" clickable onClick={() => onNavigate('exceptions')} />
        </MetricCardGrid>
      ) : (
        <MetricCardGrid columns={4} gap={16}>
          <MetricCard label="Ready for Dispatch" value={readyCount} icon={<Boxes className="w-5 h-5" />} iconBg="brand" clickable onClick={() => onNavigate('manifests')} />
          <MetricCard label="Pending Receiving" value={pendingReceivingManifests} icon={<ArrowDownToLine className="w-5 h-5" />} iconBg="info" clickable onClick={() => onNavigate('receiving')} />
          <MetricCard label="Awaiting Collection" value={awaitingCount} icon={<Clock className="w-5 h-5" />} iconBg="collection" clickable onClick={() => onNavigate('collection')} />
          <MetricCard label="Collected" value={collectedCount} icon={<CheckCircle className="w-5 h-5" />} iconBg="success" clickable onClick={() => onNavigate('roster')} />
        </MetricCardGrid>
      )}

      {/* Financial & Volume Summary Cards */}
      <MetricCardGrid columns={2} gap={16}>
        <MetricCard
          label={isHeadOffice ? 'Network Paid Freight Revenue' : 'Branch Revenue Recorded'}
          value={`ZMW ${totalRevenue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
          icon={<ReceiptText className="w-5 h-5" />}
          iconBg="success"
          clickable
          onClick={() => onNavigate(isHeadOffice ? 'reports' : 'reconciliation')}
        />
        <MetricCard
          label="Chargeable Freight Volume"
          value={`${totalWeight.toFixed(1)} kg`}
          icon={<Scale className="w-5 h-5" />}
          iconBg="brand"
          clickable
          onClick={() => onNavigate('tariffs')}
        />
      </MetricCardGrid>

      {/* Role-Prioritized Daily Task Shortcuts */}
      <div>
        <h2 className="text-xs font-bold uppercase tracking-wider text-text-muted mb-3">
          {isHeadOffice ? 'Supervisor Shortcuts' : 'Daily Operational Tasks'}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <TaskActionTile
            icon={<PackagePlus className="w-5 h-5 text-brand-primary" />}
            title="Register a Parcel"
            subtitle="Capture dimensions, tariff & print waybill"
            onClick={() => onNavigate('booking')}
          />
          <TaskActionTile
            icon={<Truck className="w-5 h-5 text-info" />}
            title="Dispatch Manifest"
            subtitle="Consolidate route leg & assign driver seal"
            onClick={() => onNavigate('manifests')}
          />
          <TaskActionTile
            icon={<ArrowDownToLine className="w-5 h-5 text-collection" />}
            title="Inbound Receiving"
            subtitle="Piece-by-piece barcode verification (DEC-002)"
            onClick={() => onNavigate('receiving')}
          />
          <TaskActionTile
            icon={<ShieldCheck className="w-5 h-5 text-success" />}
            title="Process Collection"
            subtitle="Validate 6-digit OTP & photo ID handover"
            onClick={() => onNavigate('collection')}
          />
        </div>
      </div>

      {/* Head Office Branch Performance Matrix */}
      {isHeadOffice && (
        <Card variant="default" padding="lg">
          <CardHeader
            title="Branch Performance & Custody Overview"
            subtitle="Live operational volumes, revenue, and discrepancy counts across Platinum hubs"
            icon={<Building2 className="w-4 h-4" />}
            action={
              <Button variant="ghost" size="sm" onClick={() => onNavigate('branches')} rightIcon={<ArrowRight className="w-3.5 h-3.5" />}>
                Branch Directory
              </Button>
            }
          />
          <DataTable
            keyExtractor={r => r.id}
            data={branchPerformanceRows}
            compact
            columns={[
              { key: 'code', header: 'Code', sortable: true, render: r => <span className="font-mono font-bold text-brand-primary">{r.code}</span> },
              { key: 'name', header: 'Branch', sortable: true },
              { key: 'outboundCount', header: 'Originated', align: 'right', sortable: true },
              { key: 'inCustody', header: 'In Custody', align: 'right', sortable: true },
              {
                key: 'discrepancies',
                header: 'Exceptions',
                align: 'right',
                render: r => (
                  <span className={r.discrepancies > 0 ? 'font-bold text-error' : 'text-text-muted'}>
                    {r.discrepancies}
                  </span>
                ),
              },
              {
                key: 'revenueZmw',
                header: 'Revenue (ZMW)',
                align: 'right',
                sortable: true,
                render: r => <span className="font-mono font-bold text-success">K{r.revenueZmw.toFixed(2)}</span>,
              },
            ]}
          />
        </Card>
      )}

      {/* Recent Consignments + Live Activity Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <Card variant="default" padding="lg">
            <CardHeader
              title="Recent Consignments"
              subtitle="Latest parcels within your active branch scope"
              action={
                <Button variant="ghost" size="sm" onClick={() => onNavigate('roster')} rightIcon={<ArrowRight className="w-3.5 h-3.5" />}>
                  View All ({scopedParcels.length})
                </Button>
              }
            />
            <DataTable
              columns={parcelColumns}
              data={recentParcels}
              keyExtractor={p => p.id}
              onRowClick={onSelectParcel}
              emptyMessage="No consignments recorded in this branch scope yet."
              emptyIcon={<Boxes className="w-10 h-10" />}
              compact
            />
          </Card>
        </div>

        <div>
          <ActivityFeed
            items={liveActivities}
            title="Operational Activity"
            subtitle="Live events from branch consignments & manifests"
            maxItems={6}
            showMore={
              isHeadOffice || isBranchMgr
                ? { label: 'Audit Logs', onClick: () => onNavigate('audit') }
                : undefined
            }
          />
        </div>
      </div>
    </div>
  );
};

function TaskActionTile({
  icon,
  title,
  subtitle,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  onClick: () => void;
}) {
  return (
    <Card variant="interactive" padding="md" onClick={onClick} className="flex items-start gap-3">
      <div className="p-2.5 rounded-xl bg-bg-tertiary border border-border-primary flex-shrink-0">{icon}</div>
      <div className="min-w-0">
        <h3 className="text-sm font-bold text-text-primary truncate">{title}</h3>
        <p className="text-[11px] text-text-secondary mt-0.5">{subtitle}</p>
      </div>
    </Card>
  );
}
