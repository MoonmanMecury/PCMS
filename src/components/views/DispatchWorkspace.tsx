'use client';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { AnimatedNumber } from '@/components/ui/AnimatedNumber';
import { DispatchCamera } from './DispatchCamera';

type Manifest = { ref: string; origin: string; destination: string; state: string; stopReady: boolean; journeyId?: string; journey?: string; vehicle?: string; driver?: string; seal?: string };
type Board = {
  manifests: Manifest[];
  rows: { ref: string; manifest: string; destination: string; state: string }[];
  issues: { id: string; manifestRef: string; ref: string; type: string; notes: string }[];
  branches: { id: string; name: string }[];
  drivers: { id: string; name: string; phone: string; vehicle: string }[];
  vehicles: string[];
};
const select = 'block w-full rounded-lg border border-border-primary bg-bg-input p-2.5 text-sm';

export function DispatchWorkspace({ token, branchId, onPrint, onChange }: {
  token: string; branchId: string; onPrint: (ref: string) => void; onChange: () => void;
}) {
  const [board, setBoard] = useState<Board>();
  const [selected, setSelected] = useState('');
  const [search, setSearch] = useState('');
  const [mode, setMode] = useState<'items' | 'verify-load'>('items');
  const [camera, setCamera] = useState(false);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  const recent = useRef(new Set<string>());
  const api = useCallback(async (path: string, body?: object, signal?: AbortSignal) => {
    const response = await fetch('/api/v1/manifests' + path, {
      signal, cache: 'no-store', headers: { Authorization: 'Bearer ' + token, 'X-Branch-ID': branchId, 'Content-Type': 'application/json' },
      ...(body && { method: 'POST', body: JSON.stringify(body) }),
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.message || 'Manifest request failed.');
    return result.data;
  }, [token, branchId]);
  const refresh = useCallback(async (signal?: AbortSignal) => {
    const next = await api('?board=dispatch', undefined, signal) as Board;
    setBoard(next);
    setSelected(ref => next.manifests.some(m => m.ref === ref) ? ref :
      next.manifests.find(m => ['OPEN', 'SEALED'].includes(m.state))?.ref ?? '');
  }, [api]);
  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal).catch(error => {
      if (!controller.signal.aborted) setFeedback({ text: error.message, error: true });
    });
    return () => controller.abort();
  }, [refresh]);

  const name = (id: string) => board?.branches.find(b => b.id === id)?.name ?? id;
  const manifest = board?.manifests.find(m => m.ref === selected);
  const assigned = board?.rows.filter(p => p.manifest === selected) ?? [];
  const verified = assigned.filter(p => ['LOADING_VERIFIED','DISPATCHED'].includes(p.state)).length;
  const issues = board?.issues.filter(i => i.manifestRef === selected) ?? [];
  const editable = !!manifest && ['OPEN', 'SEALED'].includes(manifest.state) && manifest.stopReady;
  const canScan = editable && (mode === 'verify-load' ? assigned.length > 0 : manifest?.state === 'OPEN');
  const canDispatch = editable && assigned.length > 0 && verified === assigned.length && !issues.length;
  const eligible = board?.rows.filter(p => !p.manifest && p.destination === manifest?.destination && p.state === 'READY_FOR_DISPATCH') ?? [];

  async function commit(path: string, payload: object, after: (result: { manifest_number?: string }) => void, message: string) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      after(await api(path, payload));
      setFeedback({ text: message });
      onChange();
      try { await refresh(); }
      catch { setFeedback({ text: message + ' The board could not refresh. Use Refresh to reload it.', error: true }); }
    } catch (error) { setFeedback({ text: (error as Error).message, error: true }); }
    finally { pending.current = false; setBusy(false); }
  }
  function choose(ref: string) {
    setCamera(false);
    setReview(false);
    setMode('items');
    setSelected(ref);
    setFeedback(undefined);
  }
  function submitScan(code: string, operation = mode) {
    const ref = code.trim();
    if (!manifest || !editable || !ref || pending.current || (operation === 'items' && manifest.state !== 'OPEN')) return;
    const key = selected + ':' + operation + ':' + ref.toUpperCase();
    if (recent.current.has(key)) return;
    void commit('/' + encodeURIComponent(selected) + '/' + operation, { tracking_reference: ref }, () => {
      recent.current.add(key);
      if (input.current) input.current.value = '';
    }, operation === 'items' ? 'Parcel added to manifest.' : 'Physical loading verified.').then(() => input.current?.focus());
  }
  function dispatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!manifest || !board || !canDispatch) return;
    const values = new FormData(event.currentTarget);
    const driver = board.drivers.find(d => d.id === values.get('driver'));
    if (!manifest.journeyId && !driver) return;
    void commit('/' + encodeURIComponent(selected) + '/dispatch', {
      vehicle_registration: values.get('vehicle'), driver_roster_id: driver?.id,
      tamper_seal_number: values.get('seal'),
    }, () => { setCamera(false); setReview(false); }, 'Manifest dispatched.');
  }
  return <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(15rem,1fr)_minmax(0,2fr)]">
    <Card className="min-w-0 space-y-3 self-start">
      <CardHeader title="Manifests" action={<Button variant="secondary" size="sm" disabled={busy} onClick={() => void refresh().catch(e => setFeedback({ text:e.message,error:true }))}>Refresh</Button>} />
      {board ? <>
        <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
          event.preventDefault();
          const destination = new FormData(event.currentTarget).get('destination');
          void commit('', { destination_branch_id: destination }, result => { if (result.manifest_number) choose(result.manifest_number); }, 'Manifest created.');
        }}>
          <label className="min-w-0 flex-1 text-sm">Destination<select name="destination" className={select} required defaultValue="">
            <option value="" disabled>Select branch</option>
            {board.branches.filter(b => b.id !== branchId).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select></label>
          <Button type="submit" disabled={busy}>Create manifest</Button>
        </form>
        <Input label="Find a manifest" value={search} onChange={e => setSearch(e.target.value)} placeholder="Destination or reference" />
        <div className="max-h-52 space-y-1 overflow-y-auto lg:max-h-[60vh]">
          {[...board.manifests].filter(m => (m.ref + ' ' + name(m.destination)).toLowerCase().includes(search.toLowerCase()))
            .sort((a,b) => Number(['OPEN','SEALED'].includes(b.state)) - Number(['OPEN','SEALED'].includes(a.state)))
            .map(m => {
              const items = board.rows.filter(p => p.manifest === m.ref);
              const loaded = items.filter(p => ['LOADING_VERIFIED','DISPATCHED'].includes(p.state)).length;
              const issueCount = board.issues.filter(i => i.manifestRef === m.ref).length;
              return <button type="button" aria-pressed={selected === m.ref} disabled={busy}
                className="block w-full rounded-lg border border-border-primary p-2.5 text-left aria-pressed:bg-brand-primary-light" key={m.ref} onClick={() => choose(m.ref)}>
                <strong className="block text-sm">{name(m.destination)}</strong>
                <span className="break-all text-xs">{m.ref} · {m.state.replaceAll('_',' ')}</span>
                <span className="block text-xs">{loaded}/{items.length} verified{issueCount ? ' · ' + issueCount + ' open issues' : ''}</span>
              </button>;
            })}
          {!board.manifests.length && <p className="text-sm">Create a manifest to start loading.</p>}
        </div>
      </> : <p className="text-sm">{feedback?.error ? 'Could not load manifests.' : 'Loading manifests…'}</p>}
    </Card>
    <Card className="min-w-0 space-y-4 self-start">
      <div role={feedback?.error ? 'alert' : 'status'} className={feedback?.error ? 'text-sm text-error' : 'text-sm text-success'}>{feedback?.text}</div>
      {!manifest ? <p className="text-sm text-text-secondary">Select a manifest to view its parcels.</p> : <>
        <CardHeader title={manifest.ref} subtitle={name(manifest.origin) + ' → ' + name(manifest.destination)}
          action={<Button type="button" variant="secondary" size="sm" onClick={() => onPrint(manifest.ref)}>Print</Button>} />
        <p className="text-sm">{manifest.state.replaceAll('_',' ')}{manifest.journey && ' · ' + manifest.journey}</p>
        <p className="font-semibold"><AnimatedNumber value={verified} /> / <AnimatedNumber value={assigned.length} /> verified</p>
        <progress className="w-full accent-brand-primary" aria-label="Loading progress" max={Math.max(assigned.length,1)} value={verified} />
        {issues.length > 0 && <section className="rounded-lg border border-error p-3 text-sm">
          <strong>Open discrepancies block dispatch</strong>
          <ul>{issues.map(issue => <li key={issue.id}>{issue.ref || 'Manifest'} · {issue.type.replaceAll('_',' ')} · {issue.notes}</li>)}</ul>
          <p>Ask a branch manager to review the discrepancy in Exceptions before dispatching.</p>
        </section>}
        {!manifest.stopReady && <p className="text-sm">Wait for the assigned vehicle to reach this branch.</p>}
        {editable && !review && <section className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button variant={mode === 'items' ? 'primary' : 'secondary'} disabled={busy || manifest.state !== 'OPEN'} onClick={() => setMode('items')}>Add parcels</Button>
            <Button variant={mode === 'verify-load' ? 'primary' : 'secondary'} disabled={busy || !assigned.length} onClick={() => setMode('verify-load')}>Verify loading</Button>
          </div>
          {canScan && <>
            <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); submitScan(input.current?.value ?? ''); }}>
              <div className="min-w-0 flex-1"><Input ref={input} label="Parcel ID or tracking reference" required /></div>
              <Button type="submit" disabled={busy}>{mode === 'items' ? 'Add parcel' : 'Verify parcel'}</Button>
            </form>
            {camera ? <DispatchCamera scan={submitScan} close={() => setCamera(false)} /> :
              <Button variant="secondary" onClick={() => setCamera(true)}>Open Camera Scanner</Button>}
          </>}
          {mode === 'items' && manifest.state === 'OPEN' && <details open>
            <summary className="cursor-pointer text-sm font-semibold">Eligible parcels ({eligible.length})</summary>
            {!eligible.length && <p className="py-2 text-sm">No unassigned, paid parcels are ready for this destination.</p>}
            <ul className="max-h-56 divide-y divide-border-primary overflow-auto">{eligible.map(p => <li key={p.ref} className="flex items-center justify-between gap-2 py-2 text-sm">
              <span className="break-all">{p.ref}</span><Button size="sm" variant="secondary" disabled={busy} onClick={() => submitScan(p.ref,'items')}>Add</Button>
            </li>)}</ul>
          </details>}
          <Button disabled={!canDispatch || busy} onClick={() => { setCamera(false); setReview(true); }}>Review and dispatch</Button>
        </section>}
        {review && <form aria-label="Dispatch review" className="space-y-3" onSubmit={dispatch}>
          {manifest.journeyId ? <p>{manifest.vehicle || 'Vehicle unavailable'} · {manifest.driver || 'Driver unavailable'}</p> : <>
            <label className="block text-sm">Vehicle<select name="vehicle" required className={select} defaultValue="">
              <option value="" disabled>Select vehicle</option>
              {[...new Set([...board!.vehicles, ...board!.drivers.map(d => d.vehicle).filter(Boolean)])].map(v => <option key={v}>{v}</option>)}
            </select></label>
            <label className="block text-sm">Driver<select name="driver" required className={select} defaultValue="">
              <option value="" disabled>Select driver</option>
              {board!.drivers.map(d => <option value={d.id} key={d.id}>{d.name}</option>)}
            </select></label>
            {(!board!.drivers.length || !board!.vehicles.length && !board!.drivers.some(d => d.vehicle)) && <p className="text-sm">Add a vehicle and an enabled branch driver in the management sections.</p>}
          </>}
          <Input name="seal" label="Tamper seal number" required />
          <div className="flex flex-wrap gap-2"><Button type="submit" disabled={!canDispatch || busy}>Confirm dispatch</Button>
            <Button type="button" variant="secondary" onClick={() => setReview(false)}>Back to loading</Button></div>
        </form>}
        <section><h3 className="text-sm font-semibold">Manifest parcels</h3>
          {!assigned.length && <p className="text-sm">No parcels assigned.</p>}
          <ul className="max-h-64 divide-y divide-border-primary overflow-auto">{assigned.map(p => <li key={p.ref} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
            <span className="break-all">{p.ref}</span><span>{p.state === 'LOADING_VERIFIED' ? 'Load verified' : p.state === 'DISPATCHED' ? 'Dispatched' : 'Awaiting scan'}</span>
          </li>)}</ul>
        </section>
      </>}
    </Card>
  </div>;
}
