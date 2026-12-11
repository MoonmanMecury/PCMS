'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { prepareAudioFeedback, playSuccessChime, playErrorBuzzer } from '@/lib/audio-feedback';
import type { DriverRecord } from '@/lib/directory';
import { BRANCHES } from '@/lib/constants';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';

type Stage = 'manifests' | 'receiving' | 'collection';
interface Action {
  label: string;
  path: (values: Record<string, string>) => string;
  fields: [string, string, string?][];
  defaults?: Record<string, string>;
}

const segment = encodeURIComponent;
const manifestRef: Action['fields'][number] = ['manifest', 'Manifest number'];
const parcelRef: Action['fields'][number] = ['parcel', 'Parcel tracking reference'];
const collectorFields: Action['fields'] = [['collector_name', 'Collector name'], ['collector_phone', 'Collector phone', 'tel']];
const manifestAction = (name: string, operation: string, fields: Action['fields'] = [], defaults?: Action['defaults']): Action => ({
  label: name, path: values => 'manifests/' + segment(values.manifest) + '/' + operation,
  fields: [manifestRef, ...fields], defaults,
});
const actions: Record<Stage, Action[]> = {
  manifests: [
    { label: 'Create manifest', path: () => 'manifests', fields: [['destination_branch_id','Destination branch','branch']] },
    manifestAction('Add parcel', 'items', [['tracking_reference', 'Parcel tracking reference']]),
    manifestAction('Verify physical load', 'verify-load', [['tracking_reference', 'Scan loaded parcel reference']]),
    manifestAction('Dispatch manifest', 'dispatch', [
      ['vehicle_registration', 'Vehicle registration'], ['driver_full_name', 'Driver name'],
      ['driver_phone', 'Driver phone', 'tel'], ['tamper_seal_number', 'Tamper seal'],
    ]),
  ],
  receiving: [
    manifestAction('Record arrival', 'arrival', [['seal_status', 'Seal condition', 'seal']]),
    manifestAction('Verify parcel', 'verify-scan', [['barcode_scanned', 'Parcel tracking reference']]),
    { label: 'Assign storage', fields: [parcelRef, ['storage_location_code', 'Storage bin']],
      path: values => 'parcels/' + segment(values.parcel) + '/storage-allocate' },
    manifestAction('Finalize receiving', 'finalize'),
    manifestAction('Resolve exception', 'verify-scan', [['barcode_scanned', 'Parcel reference'], ['correction', 'Exception reference'], ['notes', 'Correction reason']]),
    manifestAction('Record exception', 'verify-scan', [['barcode_scanned', 'Parcel reference'], ['exception', 'Exception', 'exception'], ['notes', 'What happened?']]),
  ],
  collection: [
    { label: 'Verify and release', fields: [parcelRef, ['otp_code', 'Recipient OTP'], ...collectorFields],
      path: values => 'parcels/' + segment(values.parcel) + '/collect' },
    { label: 'Authorize proxy handover', fields: [parcelRef, ['otp_code', 'Recipient OTP'], ...collectorFields, ['relationship', 'Relationship to recipient', 'relationship']],
      path: values => 'parcels/' + segment(values.parcel) + '/collect' },
    { label: 'Emergency release', fields: [parcelRef, ['manager_password_confirmation', 'Manager password', 'password'],
      ...collectorFields, ['override_justification', 'Override justification']],
      path: values => 'parcels/' + segment(values.parcel) + '/emergency-release' },
  ],
};

export function TenantOperations({ stage, token, branchId, manager, legacyIdentity, onPrintManifest, onPrintReceipt, onComplete }: {
  stage: Stage; token: string; branchId: string; manager: boolean; legacyIdentity?: boolean;
  onPrintManifest: (reference: string) => void; onPrintReceipt: (reference: string) => void;
  onComplete: (operation: string, reference: string) => void;
}) {
  const operations = stage === 'collection' && !manager ? actions.collection.slice(0, 1) : actions[stage].filter(action => manager || action.label !== 'Resolve exception');
  const [index, setIndex] = useState(0);
  const [reference, setReference] = useState('');
  const [selectedParcel, setSelectedParcel] = useState('');
  const [collectedRef, setCollectedRef] = useState('');
  const [status, setStatus] = useState<{ text: string; error: boolean }>();
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [filter, setFilter] = useState('');
  const [historyRef, setHistoryRef] = useState('');
  const [history, setHistory] = useState<{ event_id: number; previous_status?: string; new_status: string; transition_rule_id: string; acting_user_id: string; timestamp_utc: string; branch_id: string }[]>([]);
  const [historyMessage, setHistoryMessage] = useState('');
  useEffect(() => {
    if (!historyRef) return;
    const controller = new AbortController();
    setHistory([]);
    setHistoryMessage('Loading history…');
    fetch('/api/v1/parcels/' + encodeURIComponent(historyRef), { headers: { Authorization: 'Bearer ' + token, 'X-Branch-ID': branchId }, signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Could not load parcel history.');
        const result = await response.json();
        if (!controller.signal.aborted) { setHistory(result.data.custody_history); setHistoryMessage(''); }
      }).catch(error => { if (!controller.signal.aborted) setHistoryMessage(error.message); });
    return () => controller.abort();
  }, [historyRef, token, branchId, refresh]);
  const [date, setDate] = useState('');
  const [boardError, setBoardError] = useState('');
  type Row = { ref: string; date: string; manifest: string; destination: string; state: string };
  type Journey = { ref: string; origin: string; destination: string; state: string };
  const [board, setBoard] = useState<{ rows: Row[]; manifests: Journey[]; issues: { id: string; ref: string; type: string; notes: string }[] }>();
  const branchName = (id: string) => BRANCHES.find(branch => branch.id === id)?.name ?? id;
  useEffect(() => {
    if (stage === 'collection') return;
    const controller = new AbortController();
    setBoard(undefined);
    setBoardError('');
    fetch('/api/v1/manifests?board=' + (stage === 'manifests' ? 'dispatch' : 'receiving'), {
      headers: { Authorization: 'Bearer ' + token, 'X-Branch-ID': branchId }, signal: controller.signal,
    }).then(async response => {
      if (!response.ok) throw new Error('Could not load manifest inventory.');
      const json = await response.json();
      if (!controller.signal.aborted) setBoard(json.data);
    }).catch(error => { if (!controller.signal.aborted) setBoardError(error.message); });
    return () => controller.abort();
  }, [stage, token, branchId, refresh]);
  const action = operations[index] ?? operations[0];
  const dispatch = action.label === 'Dispatch manifest';
  const [roster, setRoster] = useState<Pick<DriverRecord, 'id' | 'name' | 'phone' | 'vehicle'>[]>([]);
  const [driverId, setDriverId] = useState('');
  const driver = roster.find(entry => entry.id === driverId);
  const driverFields: Record<string, string | undefined> = {
    driver_full_name: driver?.name, driver_phone: driver?.phone, vehicle_registration: driver?.vehicle,
  };
  useEffect(() => {
    if (!dispatch) return;
    const controller = new AbortController();
    fetch('/api/v1/directory?view=dispatch', { headers: { Authorization: 'Bearer ' + token }, signal: controller.signal })
      .then(async response => { if (response.ok) { const result = await response.json(); setRoster(result.data); } })
      .catch(() => {});
    return () => controller.abort();
  }, [dispatch, token]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if ((['Dispatch manifest', 'Record exception', 'Resolve exception', 'Finalize receiving'].includes(action.label) || stage === 'collection') && !window.confirm('Confirm ' + action.label.toLowerCase() + '?')) return;
    prepareAudioFeedback();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form)) as Record<string, string>;
    setBusy(true);
    setStatus(undefined);
    try {
      const { parcel, manifest, ...body } = values;
      const response = await fetch('/api/v1/' + action.path(values), {
        method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', 'X-Branch-ID': branchId },
        body: JSON.stringify({ ...action.defaults, ...body, ...(action.label === 'Authorize proxy handover' ? {
          is_proxy_collection: true, proxy_details: { full_name: body.collector_name, phone: body.collector_phone,
            id_type: body.recipient_id_number ? 'NRC' : undefined, id_number: body.recipient_id_number, relationship_to_recipient: body.relationship }
        } : {}) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'Could not complete this step.');
      const ref = String(result.data?.manifest_number ?? result.data?.tracking_reference ?? manifest ?? parcel ?? '');
      const manifestRef = result.data?.manifest_number ?? manifest;
      if (manifestRef) setReference(String(manifestRef));
      if (stage === 'collection' || ['Dispatch manifest', 'Verify parcel', 'Finalize receiving'].includes(action.label)) playSuccessChime();
      setStatus({ text: action.label + ' completed' + (ref ? ' · ' + ref : ''), error: false });
      if (stage === 'collection') setCollectedRef(ref);
      onComplete(action.label, ref);
      setSelectedParcel('');
      setRefresh(value => value + 1);
      form.reset();
      setDriverId('');
      if (['Verify parcel', 'Verify physical load', 'Assign storage'].includes(action.label)) {
        const field = action.label === 'Assign storage' ? 'input[name="parcel"]' : 'input[name="barcode_scanned"], input[name="tracking_reference"]';
        requestAnimationFrame(() => document.querySelector<HTMLInputElement>(field)?.focus({ preventScroll: true }));
      } else if (stage !== 'collection' && action.label !== 'Finalize receiving' && index < operations.length - 1) {
        setIndex(index + 1);
      }
    } catch (error) {
      playErrorBuzzer();
      setStatus({ text: error instanceof Error ? error.message : 'Unable to complete this step.', error: true });
    } finally { setBusy(false); }
  }

  return <Card className="space-y-4">
    <CardHeader title={stage === 'manifests' ? 'Dispatch a manifest' : stage === 'receiving' ? 'Receive a manifest' : 'Release a parcel'} />
    {stage !== 'collection' && <section className="space-y-3" aria-label="Manifest inventory">
      {boardError && <p role="alert">{boardError} <button onClick={() => setRefresh(value => value + 1)}>Retry</button></p>}
      {!board && !boardError && <p role="status">Loading inventory…</p>}
      {board && <>
        <div className="grid gap-2 sm:grid-cols-2">
          <Input label="Filter by destination, manifest, parcel or status" value={filter} onChange={e => setFilter(e.target.value)} />
          <Input label="Registration date" type="date" value={date} onChange={e => setDate(e.target.value)} />
        </div>
        <ul className="space-y-2">{board.manifests.map(m => {
          const items = board.rows.filter(item => item.manifest === m.ref);
          const received = items.filter(item => item.state === 'VERIFIED_PRESENT').length;
          const pending = items.filter(item => item.state === 'PENDING').length;
          return <li key={m.ref} className="text-sm"><strong>{m.ref}</strong> · {branchName(m.origin)} → {branchName(m.destination)} · {m.state}
            <button type="button" className="ml-2 text-brand-primary underline" onClick={() => onPrintManifest(m.ref)}>Print manifest</button><p>{items.length} expected {stage === 'receiving' && (' / ' + received + ' received / ' + pending + ' outstanding / ' + (items.length - received - pending) + ' exceptions')}</p></li>;
        })}</ul>
        <ul className="max-h-72 divide-y divide-border-primary overflow-auto">{board.rows.filter(row =>
          (!date || row.date === date) && [branchName(row.destination), row.ref, row.manifest, row.state.replaceAll('_',' ')].join(' ').toLowerCase().includes(filter.toLowerCase())
        ).sort((a,b) => a.destination.localeCompare(b.destination)).map(row => <li key={row.manifest + row.ref} className="py-2 text-sm">
          <button type="button" className="font-semibold text-brand-primary underline" onClick={() => setHistoryRef(row.ref)}>{row.ref}</button> · {branchName(row.destination)} · {row.state.replaceAll('_',' ').toLowerCase()} · {row.manifest || 'Unassigned'}
          {((stage === 'manifests' && ['AWAITING_DISPATCH','ASSIGNED_TO_MANIFEST'].includes(row.state)) ||
            (stage === 'receiving' && row.state === 'PENDING')) && <Button type="button" variant="secondary" size="sm"
              onClick={() => {
                setReference(row.manifest);
                setSelectedParcel(row.ref);
                setIndex(operations.findIndex(op => op.label === (stage === 'receiving' ? 'Verify parcel' :
                  row.manifest ? 'Verify physical load' : 'Add parcel')));
              }}>{stage === 'receiving' ? 'Select for receiving' : row.manifest ? 'Select for loading' : 'Select for assignment'}</Button>}
        </li>)}</ul>
        {historyRef && <section className="rounded-xl border border-border-primary p-3">
          <h3 className="font-semibold">Movement history · {historyRef}</h3>
          <p role="status">{historyMessage}</p>
          <ol className="text-sm">{history.map(event => <li key={event.event_id} className="border-b border-border-primary py-2">
            {event.timestamp_utc} · {event.previous_status ?? 'Accepted'} → {event.new_status} · {event.transition_rule_id}
            <p>{branchName(event.branch_id)} · {event.acting_user_id}</p>
          </li>)}</ol>
          <button type="button" onClick={() => setHistoryRef('')}>Close history</button>
        </section>}
        {board.issues.map(issue => <p key={issue.id} className="break-words text-sm text-warning">{issue.ref} · {issue.type} · {issue.notes} · {issue.id}</p>)}
        {!board.rows.length && <p className="text-sm text-text-secondary">No parcels in this inventory.</p>}
      </>}
    </section>}
    <div className="flex flex-wrap gap-2" aria-label="Operational steps">
      {operations.map((item, step) => <Button key={item.label} type="button" variant={index === step ? 'primary' : 'secondary'}
        size="sm" aria-pressed={index === step} disabled={busy} onClick={() => { setIndex(step); setStatus(undefined); }}>{item.label}</Button>)}
    </div>
    {collectedRef && <Button variant="secondary" type="button" onClick={() => onPrintReceipt(collectedRef)}>Print collection receipt</Button>}
    {status && <p role={status.error ? 'alert' : 'status'} className={status.error ? 'text-error' : 'text-success'}>{status.text}</p>}
    <form key={action.label + ':' + selectedParcel} onSubmit={submit} className="workspace-section-enter space-y-3">
      {legacyIdentity && stage === 'collection' && <Input name="recipient_id_number" label="Recipient identity document number" required />}
      {dispatch && roster.length > 0 && <label className="block text-sm font-medium">Driver roster
        <select className="block w-full rounded-lg border border-border-primary bg-bg-input p-2" value={driverId}
          onChange={event => setDriverId(event.target.value)}>
          <option value="">Enter driver manually</option>
          {roster.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select>
      </label>}
      {action.fields.map(([name, caption, type]) => type === 'branch' || type === 'seal' || type === 'exception' || type === 'relationship'
        ? <label key={name} className="block text-sm">{caption}
          <select name={name} required className="block w-full rounded-lg border border-border-primary bg-bg-input p-2">
            {type === 'branch' ? BRANCHES.filter(b => b.id !== branchId).map(b => <option key={b.id} value={b.id}>{b.name}</option>)
              : type === 'relationship' ? ['FAMILY','COLLEAGUE','COURIER_AGENT','OTHER'].map(value => <option key={value}>{value}</option>)
              : type === 'exception' ? ['MISSING_FROM_MANIFEST', 'DAMAGED_CARGO', 'MISROUTED', 'WRONG_BRANCH', 'SURPLUS_UNMANIFESTED', 'OTHER'].map(value => <option key={value} value={value}>{value.toLowerCase().replaceAll('_', ' ')}</option>)
              : <><option value="INTACT">Intact</option><option value="BROKEN">Broken</option><option value="MISSING">Missing</option></>}
          </select>
        </label> : <Input key={name in driverFields ? name + driverId : name} name={name} label={caption} type={type ?? 'text'} required
          autoComplete={type === 'password' ? 'current-password' : undefined}
          defaultValue={name === 'manifest' ? reference : ['barcode_scanned', 'tracking_reference'].includes(name) ? selectedParcel : driverFields[name]} />)}
      <Button type="submit" loading={busy}>{action.label}</Button>
    </form>
  </Card>;
}
