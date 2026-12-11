'use client';

import React, { useEffect, useState } from 'react';
import type { DbAuditLog } from '@/lib/server/db';
import { Manifest, User } from '@/types';
import { BRANCHES } from '@/lib/constants';
import { Card, CardHeader } from '@/components/ui/Card';
import { DataTable, Column } from '@/components/ui/DataTable';
import { Badge, StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Users, CarFront, ShieldCheck, UserCircle,  } from 'lucide-react';

type StaffMember = Omit<User, 'tenantId'>;

export const EmployeesView: React.FC<{ token: string }> = ({ token }) => {
  const [staff, setStaff] = useState<StaffMember[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/v1/directory?view=staff', { headers: { Authorization: 'Bearer ' + token }, signal: controller.signal })
      .then(async response => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.message ?? 'Could not load staff directory.');
        setStaff(result.data);
      })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load staff directory.'); });
    return () => controller.abort();
  }, [token]);

  const columns: Column<User>[] = [
    { key: 'employeeNumber', header: 'Emp #', sortable: true, render: u => <span className="font-mono font-bold text-brand-primary">{u.employeeNumber}</span> },
    { key: 'fullName', header: 'Full Name', sortable: true },
    { key: 'username', header: 'Username', render: u => <span className="font-mono text-text-secondary">{u.username}</span> },
    { key: 'role', header: 'Assigned Role', render: u => <Badge variant="brand">{u.role}</Badge> },
    {
      key: 'homeBranchId',
      header: 'Home Branch',
      render: u => BRANCHES.find(b => b.id === u.homeBranchId)?.name || u.homeBranchId,
    },
    { key: 'mobilePhone', header: 'Mobile', render: u => <span className="font-mono">{u.mobilePhone}</span> },
  ];

  return (
    <Card variant="default" padding="lg" className="space-y-4">
      <CardHeader
        title="Staff directory"
        subtitle="Staff accounts and branch assignments"
        icon={<Users className="w-4 h-4" />}
      />
      {error && <p role="alert" className="text-sm text-error">{error}</p>}
      <DataTable columns={columns} data={staff ?? []} keyExtractor={u => u.id} loading={!staff && !error} />
    </Card>
  );
};

export const VehiclesDriversView: React.FC<{ manifests: Manifest[]; currentUser: User }> = ({
  manifests,
  currentUser,
}) => {
  const isGlobal = currentUser.role === 'SYS_ADMIN' || currentUser.role === 'HO_ADMIN';
  const scopedManifests = manifests.filter(
    m =>
      isGlobal ||
      m.originBranchId === currentUser.homeBranchId ||
      m.destinationBranchId === currentUser.homeBranchId
  );

  const columns: Column<Manifest>[] = [
    { key: 'manifestNumber', header: 'Manifest #', sortable: true, render: m => <span className="font-mono font-bold text-brand-primary">{m.manifestNumber}</span> },
    { key: 'vehicleRegistration', header: 'Vehicle Reg', render: m => <span className="font-mono font-bold">{m.vehicleRegistration || 'UNASSIGNED'}</span> },
    { key: 'driverFullName', header: 'Driver', render: m => m.driverFullName || '—' },
    { key: 'driverPhone', header: 'Driver Phone', render: m => <span className="font-mono text-text-secondary">{m.driverPhone || '—'}</span> },
    { key: 'tamperSealNumber', header: 'Tamper Seal', render: m => <span className="font-mono text-error-light">{m.tamperSealNumber || '—'}</span> },
    { key: 'status', header: 'Transit State', render: m => <StatusBadge status={m.status} size="sm" /> },
  ];

  return (
    <Card variant="default" padding="lg" className="space-y-4">
      <CardHeader
        title="Vehicles, Carriers & Driver Assignments"
        subtitle="Active and historical driver/vehicle custody records extracted from dispatch manifests"
        icon={<CarFront className="w-4 h-4" />}
      />
      <DataTable
        columns={columns}
        data={scopedManifests}
        keyExtractor={m => m.id}
        emptyMessage="No vehicle or driver manifest assignments logged yet."
      />
    </Card>
  );
};

interface AuditEntry {
  id: string;
  timestamp: string;
  event: string;
  entity: string;
  actor: string;
  branch: string;
}

export const AuditLogsView: React.FC<{ token: string }> = ({ token }) => {
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch('/api/v1/audit/logs', {
          headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', signal: controller.signal,
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.message || 'Unable to load audit events.');
        const records: DbAuditLog[] = body.data;
        if (!controller.signal.aborted) setRows(records.map(entry => ({
          id: String(entry.audit_id), timestamp: entry.timestamp_utc, event: entry.event_name,
          entity: entry.entity_id, actor: entry.acting_user_id, branch: entry.branch_id,
        })));
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Audit service unavailable.');
      }
    }
    void load();
    return () => controller.abort();
  }, [token]);

  const columns: Column<AuditEntry>[] = [
    { key: 'timestamp', header: 'UTC Timestamp', render: r => <span className="font-mono text-[11px]">{new Date(r.timestamp).toLocaleString()}</span> },
    { key: 'event', header: 'Event Name', render: r => <span className="font-mono font-bold text-brand-primary">{r.event}</span> },
    { key: 'entity', header: 'Entity', render: r => <span className="font-mono">{r.entity}</span> },
    { key: 'actor', header: 'Acting Staff' },
    { key: 'branch', header: 'Branch', render: r => <Badge variant="neutral">{r.branch}</Badge> },
  ];

  return (
    <Card variant="default" padding="lg" className="space-y-4">
      <CardHeader
        title="Immutable Audit Trail (DEC-014)"
        subtitle="Append-only security, override, and custody audit ledger"
        icon={<ShieldCheck className="w-4 h-4" />}
      />
      {error ? <p role="alert">{error}</p> : rows === null ? <p role="status">Loading audit events…</p>
        : <DataTable columns={columns} data={rows} keyExtractor={r => r.id} />}
    </Card>
  );
};

export const ProfileView: React.FC<{ currentUser: User }> = ({
  currentUser,
}) => {
  const branch = BRANCHES.find(b => b.id === currentUser.homeBranchId);
  return (
    <div className="max-w-2xl space-y-6">
      <Card variant="default" padding="lg" className="space-y-4">
        <CardHeader
          title="Authenticated Staff Profile"
          subtitle="Active session identity and assigned branch context (DEC-004)"
          icon={<UserCircle className="w-4 h-4" />}
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="p-3.5 rounded-xl bg-bg-tertiary/40 border border-border-primary">
            <span className="text-xs text-text-muted block">Full Name</span>
            <span className="font-bold text-sm text-text-primary">{currentUser.fullName}</span>
          </div>
          <div className="p-3.5 rounded-xl bg-bg-tertiary/40 border border-border-primary">
            <span className="text-xs text-text-muted block">Employee Number</span>
            <span className="font-mono font-bold text-sm text-brand-primary">{currentUser.employeeNumber}</span>
          </div>
          <div className="p-3.5 rounded-xl bg-bg-tertiary/40 border border-border-primary">
            <span className="text-xs text-text-muted block">Assigned Role</span>
            <span className="font-mono font-bold text-text-primary">{currentUser.role}</span>
          </div>
          <div className="p-3.5 rounded-xl bg-bg-tertiary/40 border border-border-primary">
            <span className="text-xs text-text-muted block">Home Branch</span>
            <span className="font-semibold text-text-primary">{branch?.name} ({branch?.code})</span>
          </div>
        </div>
      </Card>

    </div>
  );
};
