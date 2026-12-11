'use client';

import React, { useState, useMemo } from 'react';
import { Parcel, User } from '@/types';
import { BRANCHES } from '@/lib/constants';
import { Card } from '@/components/ui/Card';
import { DataTable, TableToolbar, Pagination, Column } from '@/components/ui/DataTable';
import { StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Printer, Clock, Boxes, LayoutGrid, List, Plus } from 'lucide-react';

interface ParcelRosterProps {
  parcels: Parcel[];
  currentUser: User;
  onSelectParcel: (parcel: Parcel) => void;
  onPrintReceipt?: (reference: string) => void;
  onRegister?: () => void;
}

export const ParcelRoster: React.FC<ParcelRosterProps> = ({
  parcels,
  currentUser,
  onSelectParcel,
  onRegister,
  onPrintReceipt,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [layout, setLayout] = useState<'auto' | 'cards' | 'table'>('auto');
  const [sort, setSort] = useState('latest');

  const isGlobalAdmin = currentUser.role === 'SYS_ADMIN' || currentUser.role === 'HO_ADMIN';
  const branchIsolatedParcels = useMemo(
    () =>
      parcels.filter(p => {
        if (isGlobalAdmin) return true;
        return (
          p.originBranchId === currentUser.homeBranchId ||
          p.destinationBranchId === currentUser.homeBranchId ||
          p.currentCustodyBranchId === currentUser.homeBranchId
        );
      }),
    [parcels, isGlobalAdmin, currentUser.homeBranchId]
  );

  const filteredParcels = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return branchIsolatedParcels.filter(p => {
      if (statusFilter !== 'ALL' && p.currentStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        p.id.toLowerCase().includes(q) ||
        p.senderPhone.toLowerCase().includes(q) ||
        p.trackingReference.toLowerCase().includes(q) ||
        p.senderName.toLowerCase().includes(q) ||
        p.recipientName.toLowerCase().includes(q) ||
        p.recipientPhone.toLowerCase().includes(q)
      );
    }).sort((a, b) => sort === 'tracking'
      ? a.trackingReference.localeCompare(b.trackingReference)
      : b.bookingTimestamp.localeCompare(a.bookingTimestamp));
  }, [branchIsolatedParcels, searchQuery, statusFilter, sort]);

  const totalPages = Math.max(1, Math.ceil(filteredParcels.length / pageSize));
  const paginated = useMemo(
    () => filteredParcels.slice((page - 1) * pageSize, page * pageSize),
    [filteredParcels, page, pageSize]
  );

  const columns: Column<Parcel>[] = [
    {
      key: 'trackingReference',
      header: 'Tracking Reference',
      sortable: true,
      render: parcel => (
        <div>
          <span className="font-mono font-bold text-brand-primary block">{parcel.trackingReference}</span>
          <span className="text-[10px] text-text-muted flex items-center gap-1 mt-0.5">
            <Clock className="w-3 h-3" />
            {new Date(parcel.bookingTimestamp).toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
          </span>
        </div>
      ),
    },
    {
      key: 'route',
      header: 'Route (Origin → Dest)',
      render: parcel => {
        const origin = BRANCHES.find(b => b.id === parcel.originBranchId);
        const dest = BRANCHES.find(b => b.id === parcel.destinationBranchId);
        return (
          <div className="flex items-center gap-1 font-mono text-[11px]">
            <span className="text-text-secondary">{origin?.code || 'ORIG'}</span>
            <span className="text-text-muted">→</span>
            <span className="text-brand-primary font-bold">{dest?.code || 'DEST'}</span>
          </div>
        );
      },
    },
    {
      key: 'recipientName',
      header: 'Recipient',
      sortable: true,
      render: parcel => (
        <div>
          <p className="font-medium text-text-primary">{parcel.recipientName}</p>
          <p className="text-[10px] text-text-muted font-mono">{parcel.recipientPhone}</p>
        </div>
      ),
    },
    {
      key: 'weight',
      header: 'Weight',
      render: parcel => (
        <div className="font-mono">
          <span className="text-text-primary font-semibold">{parcel.dimensions.chargeableWeightKg} kg</span>
          <span className="text-[10px] text-text-muted block">({parcel.dimensions.actualWeightKg} kg act)</span>
        </div>
      ),
    },
    {
      key: 'currentStatus',
      header: 'Status',
      sortable: true,
      render: parcel => <StatusBadge status={parcel.currentStatus} size="sm" />,
    },
    {
      key: 'totalPaid',
      header: 'Total Paid',
      align: 'right',
      render: parcel => (
        <div className="font-mono">
          <span className="font-bold text-text-primary">K{parcel.pricing.totalPayableZmw.toFixed(2)}</span>
          <span className="text-[10px] text-text-muted block">{parcel.paymentMethod || parcel.paymentStatus}</span>
        </div>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      align: 'right',
      render: parcel => (
        <div className="flex justify-end gap-2">
        <Button
          variant="secondary"
          size="sm"
          leftIcon={<Printer className="w-3.5 h-3.5 text-brand-primary" />}
          onClick={e => {
            e.stopPropagation();
            onSelectParcel(parcel);
          }}
        >
          Waybill
        </Button>
        {onPrintReceipt && parcel.currentStatus === 'COLLECTED' && (
          <Button variant="secondary" size="sm" onClick={event => {
            event.stopPropagation();
            onPrintReceipt(parcel.trackingReference);
          }}>Collection receipt</Button>
        )}
        </div>
      ),
    },
  ];

  return (
    <Card variant="default" padding="md" className="space-y-4">

      <TableToolbar
        className="inventory-toolbar"
        actions={<>
          <select aria-label="Sort parcels" className="rounded-lg border border-border-primary bg-bg-input px-2 py-2 text-xs"
            value={sort} onChange={e => { setSort(e.target.value); setPage(1); }}>
            <option value="latest">Newest first</option><option value="tracking">Tracking reference</option>
          </select>
          <div role="group" aria-label="Inventory layout" className="inventory-layout flex rounded-lg border border-border-primary bg-bg-input" data-layout={layout}>
            <Button variant="ghost" size="icon" aria-label="Card view" aria-pressed={layout === 'auto' ? undefined : layout === 'cards'} onClick={() => setLayout('cards')}><LayoutGrid size={16} /></Button>
            <Button variant="ghost" size="icon" aria-label="Table view" aria-pressed={layout === 'auto' ? undefined : layout === 'table'} onClick={() => setLayout('table')}><List size={16} /></Button>
          </div>
          {onRegister && <Button type="button" size="sm" leftIcon={<Plus size={15} />} onClick={onRegister}>Register parcel</Button>}
        </>}
        searchValue={searchQuery}
        onSearchChange={val => {
          setSearchQuery(val);
          setPage(1);
        }}
        searchPlaceholder="Scan a label or search by parcel ID, reference, name or phone"
        selectedFilter={statusFilter}
        onFilterChange={val => {
          setStatusFilter(val);
          setPage(1);
        }}
        filterOptions={[
          { key: 'ALL', label: 'All Statuses', value: 'ALL' },
          { key: 'READY_FOR_DISPATCH', label: 'Ready for Dispatch', value: 'READY_FOR_DISPATCH' },
          { key: 'MANIFESTED', label: 'Manifested', value: 'MANIFESTED' },
          { key: 'DISPATCHED', label: 'Dispatched', value: 'DISPATCHED' },
          { key: 'ARRIVED_AT_BRANCH', label: 'Arrived at Branch', value: 'ARRIVED_AT_BRANCH' },
          { key: 'AWAITING_COLLECTION', label: 'Awaiting Collection', value: 'AWAITING_COLLECTION' },
          { key: 'COLLECTED', label: 'Collected', value: 'COLLECTED' },
          { key: 'DAMAGED', label: 'Damaged', value: 'DAMAGED' },
        ]}
      />

      <div className={layout === 'cards' ? 'hidden' : layout === 'auto' ? 'hidden md:block' : ''}>
      <DataTable
        columns={columns}
        data={paginated}
        keyExtractor={p => p.id}
        onRowClick={onSelectParcel}
        emptyMessage="No consignments found for this branch or search query."
        emptyIcon={<Boxes className="w-10 h-10" />}
      />
      </div>
      <div className={layout === 'table' ? 'hidden' : layout === 'auto' ? 'grid gap-3 md:hidden' : 'grid gap-3 md:grid-cols-2 xl:grid-cols-3'}>
        {paginated.length === 0 && <p className="rounded-lg border border-border-primary p-4 text-sm">No matching parcels.</p>}
        {paginated.map(parcel => <article key={parcel.id} className="min-w-0 space-y-3 rounded-xl border border-border-primary bg-bg-secondary p-4">
          <h3 className="break-words font-mono text-sm font-semibold text-brand-primary">{parcel.trackingReference}</h3>
          <p className="text-sm">{BRANCHES.find(b => b.id === parcel.originBranchId)?.city ?? parcel.originBranchId} → {BRANCHES.find(b => b.id === parcel.destinationBranchId)?.city ?? parcel.destinationBranchId}</p>
          <p className="break-words text-sm text-text-secondary">{parcel.recipientName} · {parcel.recipientPhone}</p>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-primary pt-3">
            <StatusBadge status={parcel.currentStatus} size="sm" />
            <Button variant="secondary" size="sm" onClick={() => onSelectParcel(parcel)}>Waybill</Button>
            {onPrintReceipt && parcel.currentStatus === 'COLLECTED' && (
              <Button variant="secondary" size="sm" onClick={() => onPrintReceipt(parcel.trackingReference)}>Collection receipt</Button>
            )}
          </div>
        </article>)}
      </div>

      <Pagination
        currentPage={page}
        totalPages={totalPages}
        totalItems={filteredParcels.length}
        itemsPerPage={pageSize}
        onPageChange={setPage}
        onItemsPerPageChange={s => {
          setPageSize(s);
          setPage(1);
        }}
      />
    </Card>
  );
};
