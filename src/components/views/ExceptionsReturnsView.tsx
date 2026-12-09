'use client';

import React, { useMemo } from 'react';
import { Parcel, User } from '@/types';
import { BRANCHES } from '@/lib/constants';
import { saveStoredParcels } from '@/lib/storage';
import { useToast } from '@/components/ui/Toast';
import { Card, CardHeader } from '@/components/ui/Card';
import { DataTable, Column } from '@/components/ui/DataTable';
import { StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { AlertTriangle, RotateCcw, CheckCircle2 } from 'lucide-react';

interface ExceptionsReturnsViewProps {
  parcels: Parcel[];
  currentUser: User;
  onParcelsUpdate: (parcels: Parcel[]) => void;
}

export const ExceptionsReturnsView: React.FC<ExceptionsReturnsViewProps> = ({
  parcels,
  currentUser,
  onParcelsUpdate,
}) => {
  const { showSuccess, showWarning } = useToast();
  const isGlobal = currentUser.role === 'SYS_ADMIN' || currentUser.role === 'HO_ADMIN';
  const canAuthorizeRts = isGlobal || currentUser.role === 'BRANCH_MGR';

  const exceptionParcels = useMemo(
    () =>
      parcels.filter(p => {
        const matchesBranch =
          isGlobal ||
          p.originBranchId === currentUser.homeBranchId ||
          p.destinationBranchId === currentUser.homeBranchId ||
          p.currentCustodyBranchId === currentUser.homeBranchId;
        return (
          matchesBranch &&
          ['DAMAGED', 'MISSING', 'OVERDUE', 'RETURN_INITIATED', 'RETURN_DISPATCHED', 'RETURNED_TO_SENDER'].includes(
            p.currentStatus
          )
        );
      }),
    [parcels, isGlobal, currentUser.homeBranchId]
  );

  const handleAuthorizeReturn = (parcel: Parcel) => {
    if (!canAuthorizeRts) {
      showWarning('Authorization Required', 'Only Branch Managers or Head Office Admins can authorize Return-to-Sender.');
      return;
    }
    const updated = parcels.map(p =>
      p.id === parcel.id
        ? {
            ...p,
            currentStatus: 'RETURN_INITIATED' as const,
            currentCustodyHolderType: 'BRANCH_STAGING' as const,
            currentCustodyHolderId: `RTS-STAGING:${currentUser.employeeNumber}`,
            lastUpdatedTimestamp: new Date().toISOString(),
          }
        : p
    );
    onParcelsUpdate(updated);
    saveStoredParcels(updated);
    showSuccess('RTS Authorized', `${parcel.trackingReference} queued for return to origin branch.`);
  };

  const handleResolveDeliverable = (parcel: Parcel) => {
    if (!canAuthorizeRts) {
      showWarning('Authorization Required', 'Branch Manager approval required to release quarantined cargo.');
      return;
    }
    const updated = parcels.map(p =>
      p.id === parcel.id
        ? {
            ...p,
            currentStatus: 'AWAITING_COLLECTION' as const,
            currentCustodyHolderType: 'BRANCH_INVENTORY' as const,
            currentCustodyHolderId: p.storageLocationCode || 'RACK-INSPECT',
            lastUpdatedTimestamp: new Date().toISOString(),
          }
        : p
    );
    onParcelsUpdate(updated);
    saveStoredParcels(updated);
    showSuccess('Resolved Deliverable', `${parcel.trackingReference} moved to Awaiting Collection (inspect before handover).`);
  };

  const columns: Column<Parcel>[] = [
    {
      key: 'trackingReference',
      header: 'Tracking Ref',
      sortable: true,
      render: row => <span className="font-mono font-bold text-brand-primary">{row.trackingReference}</span>,
    },
    {
      key: 'currentStatus',
      header: 'Exception State',
      sortable: true,
      render: row => <StatusBadge status={row.currentStatus} size="sm" />,
    },
    {
      key: 'route',
      header: 'Route',
      render: row => {
        const orig = BRANCHES.find(b => b.id === row.originBranchId)?.code;
        const dest = BRANCHES.find(b => b.id === row.destinationBranchId)?.code;
        return <span className="font-mono text-xs">{orig} → {dest}</span>;
      },
    },
    {
      key: 'details',
      header: 'Notes / Category',
      render: row => (
        <div className="text-xs max-w-xs">
          <p className="font-medium text-text-primary truncate">{row.damageCategory || row.discrepancyType || 'Operational Review'}</p>
          <p className="text-[11px] text-text-muted truncate">{row.damageNotes || row.goodsDescription}</p>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Resolution',
      align: 'right',
      render: row => (
        <div className="flex items-center justify-end gap-1.5">
          {row.currentStatus === 'DAMAGED' && (
            <Button variant="secondary" size="sm" leftIcon={<CheckCircle2 className="w-3.5 h-3.5" />} onClick={() => handleResolveDeliverable(row)}>
              Mark Deliverable
            </Button>
          )}
          {(row.currentStatus === 'DAMAGED' || row.currentStatus === 'OVERDUE') && (
            <Button variant="danger" size="sm" leftIcon={<RotateCcw className="w-3.5 h-3.5" />} onClick={() => handleAuthorizeReturn(row)}>
              Authorize RTS
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <Card variant="default" padding="lg">
        <CardHeader
          title="Discrepancies, Quarantine & Return-to-Sender"
          subtitle="WF-11 Missing/Damaged Cargo Investigation & WF-13 Return-to-Sender Authorization"
          icon={<AlertTriangle className="w-4 h-4" />}
          iconColor="error"
        />
        <DataTable
          columns={columns}
          data={exceptionParcels}
          keyExtractor={p => p.id}
          emptyMessage="No missing, damaged, overdue, or return-to-sender parcels in this branch scope."
          emptyIcon={<CheckCircle2 className="w-10 h-10 text-success" />}
        />
      </Card>
    </div>
  );
};
