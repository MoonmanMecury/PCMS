'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { directoryRoles, type DriverRecord } from '@/lib/directory';
import { prepareAudioFeedback, playSuccessChime } from '@/lib/audio-feedback';

type Option = { id: string; name: string };
type Staff = Option & { username: string; phone: string; branchId: string; role: string; status: string; tenantId?: string };
type Directory = { staff: Staff[]; drivers: DriverRecord[]; branches: Option[]; businesses?: Option[] };
type Kind = 'staff' | 'driver';
const label = (role: string) => role === 'BRANCH_MGR' ? 'Branch manager' :
  role.charAt(0) + role.slice(1).toLowerCase().replaceAll('_', ' ');
const selectClass = 'mt-1 block w-full rounded-lg border border-border-primary bg-bg-input px-3 py-2 text-sm';

export function DirectorySettings({ token }: { token: string }) {
  const [data, setData] = useState<Directory>();
  const [kind, setKind] = useState<Kind>('staff');
  const [editId, setEditId] = useState<string>();
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/v1/directory', { headers: { Authorization: 'Bearer ' + token }, signal: controller.signal })
      .then(async response => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.message ?? 'Could not load directory.');
        setData(result.data);
      }).catch(cause => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load directory.');
      });
    return () => controller.abort();
  }, [token, revision]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    prepareAudioFeedback();
    const form = new FormData(event.currentTarget);
    const body = { ...Object.fromEntries(form), kind, id: editId || undefined, enabled: form.get('enabled') === 'true' };
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/v1/directory', {
        method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? 'Could not save directory entry.');
      playSuccessChime();
      setNotice(kind === 'staff' ? 'Staff account saved' : 'Driver record saved');
      setEditId(undefined);
      setRevision(value => value + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save directory entry.');
    } finally { setBusy(false); }
  }

  const list = (kind === 'staff' ? data?.staff : data?.drivers) ?? [];
  const record = list.find(entry => entry.id === editId);
  const staff = record && 'username' in record ? record : undefined;
  const driver = record && 'license' in record ? record : undefined;
  const branchName = (branchId: string) => data?.branches.find(branch => branch.id === branchId)?.name ?? branchId;
  if (!data) return <p role={error ? 'alert' : 'status'}>{error || 'Loading directory…'}</p>;

  return <div className="workspace-section-enter space-y-4">
    <Card>
      <CardHeader title="Staff and drivers" subtitle="Manage workspace access and the driver roster." />
      <div className="flex flex-wrap gap-2" aria-label="Directory type">
        {(['staff', 'driver'] as const).map(item => <Button key={item} type="button" size="sm"
          variant={kind === item ? 'primary' : 'secondary'} aria-pressed={kind === item} disabled={busy} onClick={() => {
            setKind(item); setEditId(undefined); setError(''); setNotice('');
          }}>{item === 'staff' ? 'Staff' : 'Drivers'}</Button>)}
      </div>
    </Card>
    {error && <p role="alert" className="text-sm text-error">{error}</p>}
    {notice && <p role="status" className="workspace-section-enter text-sm text-success">{notice}</p>}
    <div key={kind} className="workspace-section-enter grid items-start gap-4 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <Card>
        <CardHeader title={kind === 'staff' ? 'Staff accounts' : 'Driver roster'} />
        {list.length === 0 && <p className="text-sm text-text-secondary">No {kind === 'staff' ? 'staff accounts' : 'drivers'} yet.</p>}
        <ul className="divide-y divide-border-primary">{list.map(entry => (
          <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
            <div className="min-w-0">
              <p className="break-words font-semibold">{entry.name}</p>
              <p className="text-text-secondary">{branchName(entry.branchId)} / {'role' in entry ? label(entry.role) : entry.vehicle || 'No vehicle assigned'}</p>
              <p className="text-xs text-text-muted">{'status' in entry ? label(entry.status) : entry.enabled ? 'Active' : 'Inactive'}</p>
            </div>
            <Button type="button" variant="secondary" size="sm" disabled={busy} aria-label={'Edit ' + entry.name}
              onClick={() => { setEditId(entry.id); setError(''); setNotice(''); }}>Edit</Button>
          </li>
        ))}</ul>
      </Card>
      <Card>
        <CardHeader title={record ? 'Edit ' + record.name : kind === 'staff' ? 'Add staff account' : 'Add driver'} />
        <form key={kind + ':' + (editId ?? revision)} className="space-y-3" onSubmit={save}>
          <Input name="name" label="Full name" defaultValue={record?.name} maxLength={100} required />
          <Input name="phone" label="Phone number" type="tel" defaultValue={record?.phone} required={kind === 'driver'} maxLength={24} />
          <label className="block text-sm font-medium">Branch<select name="branchId" defaultValue={record?.branchId ?? ''} required className={selectClass}>
            <option value="" disabled>Select branch</option>
            {data.branches.map(branch => <option value={branch.id} key={branch.id}>{branch.name}</option>)}
          </select></label>
          {!record && !!data.businesses?.length && <label className="block text-sm font-medium">Business
            <select name="tenantId" className={selectClass}><option value="">Platinum workspace</option>
              {data.businesses.map(business => <option key={business.id} value={business.id}>{business.name}</option>)}
            </select></label>}
          {kind === 'staff' ? <>
            {!staff && <Input name="username" label="Username" autoComplete="off" required minLength={3} maxLength={80} />}
            <label className="block text-sm font-medium">Role<select name="role" defaultValue={staff?.role ?? ''} required className={selectClass}>
              <option value="" disabled>Select role</option>
              {directoryRoles.map(role => <option value={role} key={role}>{label(role)}</option>)}
            </select></label>
            <Input name="password" type="password" label={staff ? 'New password (optional)' : 'Initial password'}
              autoComplete="new-password" minLength={12} maxLength={128} required={!staff} />
          </> : <>
            <Input name="license" label="Licence number (optional)" defaultValue={driver?.license} maxLength={60} />
            <Input name="vehicle" label="Vehicle registration (optional)" defaultValue={driver?.vehicle} maxLength={30} />
          </>}
          <label className="block text-sm font-medium">Status<select name="enabled" className={selectClass}
            defaultValue={String(staff ? staff.status === 'ACTIVE' : driver?.enabled ?? true)}>
            <option value="true">Active</option><option value="false">Inactive</option>
          </select></label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={busy}>{record ? 'Save changes' : kind === 'staff' ? 'Create staff account' : 'Add driver'}</Button>
            {record && <Button type="button" variant="secondary" disabled={busy} onClick={() => setEditId(undefined)}>Cancel</Button>}
          </div>
        </form>
      </Card>
    </div>
  </div>;
}
