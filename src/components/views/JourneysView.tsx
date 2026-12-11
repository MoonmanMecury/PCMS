'use client';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { AnimatedNumber } from '@/components/ui/AnimatedNumber';
import { canLoad, type Fleet, type JourneyAction } from '@/lib/journeys';
import type { User } from '@/types';

type Option = { id: string; name: string };
type Data = Omit<Fleet, 'journeys'> & { branch: string; branches: Option[]; drivers: Option[]; eligible: {id:string;ref:string;destination:string}[]; journeys: (Fleet['journeys'][number] & {manifests:{id:string;ref:string;origin:string;destination:string;status:string;expected:number;loaded:number;verified:number;aboard:number;openIssues:number;kg:number}[]})[] };
type Pending = {id:string;action:JourneyAction;key:string;version:number;occurredAt:string;device:string};
const field = 'w-full rounded-lg border border-border-primary bg-bg-input p-2';
export function JourneysView({user,token,branch,signOut}: {user:User;token:string;branch?:string;signOut?:()=>void}) {
  const driver = user.role === 'DRIVER';
  const manage = ['SYS_ADMIN','HO_ADMIN','BRANCH_MGR'].includes(user.role);
  const storage = 'pcms-journey-pending:' + user.id;
  const [data,setData] = useState<Data>();
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  const [pending,setPending] = useState<Pending>();
  const headers = useCallback(() => ({Authorization:'Bearer '+token,'Content-Type':'application/json',...(branch && branch !== 'ALL' ? {'X-Branch-ID':branch} : {})}),[token,branch]);
  const request = useCallback(async (body?:object) => {
    const response = await fetch('/api/v1/journeys',{headers:headers(),cache:'no-store',...(body ? {method:'POST',body:JSON.stringify(body)} : {})});
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || 'Journey request failed.');
    return result.data;
  },[headers]);
  const load = useCallback(() => request().then(setData).catch(e => setMessage(e.message)),[request]);
  useEffect(() => { void load(); },[load]);
  useEffect(() => {
    if (!driver) return;
    try { const stored = localStorage.getItem(storage); if (stored) setPending(JSON.parse(stored)); } catch {}
  },[storage,driver]);
  const sync = useCallback(async (entry:Pending) => {
    setBusy(true);
    try {
      await request(entry);
      localStorage.removeItem(storage);
      setPending(undefined);
      setMessage('Confirmation synced.');
      await load();
    } catch (e) { setMessage((e as Error).message + ' Confirmation remains pending.'); }
    finally { setBusy(false); }
  },[request,storage,load]);
  useEffect(() => {
    const online = () => { if (pending) void sync(pending); };
    window.addEventListener('online',online);
    return () => window.removeEventListener('online',online);
  },[pending,sync]);
  async function save(e:FormEvent<HTMLFormElement>,action:string,transform:(v:FormData)=>object = Object.fromEntries) {
    e.preventDefault();
    setBusy(true);
    try { await request({action,...transform(new FormData(e.currentTarget))}); setMessage('Saved.'); await load(); }
    catch(e) { setMessage((e as Error).message); }
    finally {setBusy(false);}
  }
  const name = (id:string) => data?.branches.find(b=>b.id===id)?.name ?? id;
  const options = (items:Option[]) => items.map(o=><option key={o.id} value={o.id}>{o.name}</option>);
  return <div className={driver ? 'mx-auto max-w-lg space-y-4 p-4' : 'space-y-4'}>
    <header className="flex items-center justify-between gap-3"><h1 className="text-xl font-semibold">{driver?'Assigned journeys':'Routes and journeys'}</h1>{signOut && <Button variant="secondary" onClick={signOut}>Sign out</Button>}</header>
    {message && <p role="status">{message}</p>}
    {pending && <Card><p>Confirmation pending synchronisation</p><div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={()=>void sync(pending)}>Retry sync</Button><Button variant="secondary" disabled={busy} onClick={()=>{localStorage.removeItem(storage);setPending(undefined);void load();}}>Discard pending confirmation</Button></div></Card>}
    {!data && <p>Loading journeys…</p>}
    {manage && data && <div className="grid gap-3 lg:grid-cols-3">
      <Card><CardHeader title="Routes" /><form className="space-y-2" onSubmit={e=>void save(e,'route',v=>({...Object.fromEntries(v),stops:String(v.get('stops')).split(',').map(s=>s.trim()),active:v.get('active')==='on'}))}>
        <label>Existing route<select name="id" className={field}><option value="">New route</option>{options(data.routes)}</select></label>
        <label>Name<input name="name" required className={field}/></label>
        <label>Branch IDs in order, separated by commas<input name="stops" required className={field}/></label>
        <p className="text-xs">{data.branches.map(b=>b.name+' ('+b.id+')').join(', ')}</p>
        <label><input name="active" type="checkbox" defaultChecked/> Active</label><br/><Button disabled={busy}>Save route</Button>
      </form></Card>
      <Card><CardHeader title="Vehicles" /><form className="space-y-2" onSubmit={e=>void save(e,'vehicle',v=>({...Object.fromEntries(v),active:v.get('active')==='on'}))}>
        <label>Existing vehicle<select name="id" className={field}><option value="">New vehicle</option>{options(data.vehicles.map(v=>({id:v.id,name:v.registration})))}</select></label>
        <label>Registration<input name="registration" required className={field}/></label><label>Type<input name="type" required className={field}/></label>
        <label>Capacity in kg, if known<input name="capacityKg" type="number" min="0.01" step="any" className={field}/></label>
        <label><input name="active" type="checkbox" defaultChecked/> Active</label><br/><Button disabled={busy}>Save vehicle</Button>
      </form></Card>
      <Card><CardHeader title="Assign journey" /><form className="space-y-2" onSubmit={e=>void save(e,'schedule')}>
        <label>Route<select name="routeId" required className={field}>{options(data.routes.filter(r=>r.active).map(r=>({...r,name:r.name+' · '+r.stops.map(name).join(' → ')})))}</select></label>
        <label>Vehicle<select name="vehicleId" required className={field}>{options(data.vehicles.filter(v=>v.active && !data.journeys.some(j=>j.vehicleId===v.id&&j.status!=='COMPLETED')).map(v=>({id:v.id,name:v.registration})))}</select></label>
        <label>Driver<select name="driverId" required className={field}>{options(data.drivers.filter(d=>!data.journeys.some(j=>j.driverId===d.id&&j.status!=='COMPLETED')))}</select></label>
        <Button disabled={busy}>Create journey</Button>
      </form></Card>
    </div>}
    {data?.journeys.length===0 && <p>No journeys assigned.</p>}
    {data?.journeys.map(j=>{
      const next = j.stops[j.stopIndex+1];
      const action:JourneyAction = j.status==='IN_TRANSIT'?'arrive': next?'depart':'complete';
      const eligible = data.eligible.filter(p=>canLoad(j,data.branch,p.destination));
      return <Card key={j.id} className="space-y-3"><CardHeader title={j.name} subtitle={j.status.replaceAll('_',' ')}/>
        <p>{j.stops.map(name).join(' → ')}</p>
        <p>Current stop <strong>{name(j.stops[j.stopIndex])}</strong>{next && <> · Next stop <strong>{name(next)}</strong></>}</p>
        {driver && j.status!=='COMPLETED' && <Button className="min-h-14 w-full" disabled={busy || !!pending} onClick={()=>{
          try {
            const device = localStorage.getItem('pcms-driver-device') ?? crypto.randomUUID();
            localStorage.setItem('pcms-driver-device',device);
            const entry = {id:j.id,action,key:crypto.randomUUID(),version:j.events.length,occurredAt:new Date().toISOString(),device};
            localStorage.setItem(storage,JSON.stringify(entry));setPending(entry);
            if(navigator.onLine) void sync(entry); else setMessage('Confirmation saved on this device.');
          } catch {setMessage('Could not save confirmation on this device.');}
        }}>{action==='arrive'?'Confirm arrival':action==='depart'?'Confirm departure':'Complete journey'}</Button>}
        {!driver && <>
          <p><AnimatedNumber value={j.manifests.reduce((n,m)=>n+m.aboard,0)}/> aboard · <AnimatedNumber value={j.stopIndex}/> stops reached after origin · <AnimatedNumber value={j.stops.length-j.stopIndex-1}/> remaining</p>
          {j.manifests.map(m=><div key={m.id} className="rounded-lg border border-border-primary p-3"><strong>{m.ref}</strong> · {name(m.origin)} → {name(m.destination)} · {m.status.replaceAll('_',' ')}
            <p><AnimatedNumber value={m.expected}/> expected · <AnimatedNumber value={m.loaded}/> load scans · <AnimatedNumber value={m.verified}/> received · <AnimatedNumber value={m.openIssues}/> open exceptions</p>
            {m.status==='OPEN' && j.status==='AT_STOP' && data.branch===m.origin && (manage||user.role==='DISPATCH_CLERK') && <form onSubmit={e=>void save(e,'cancelDraft',()=>({id:j.id,manifestId:m.id}))}><Button variant="secondary" disabled={busy}>Cancel draft</Button></form>}
          </div>)}
          {eligible.length>0 && (manage||user.role==='DISPATCH_CLERK') && <form className="space-y-2" onSubmit={e=>void save(e,'drafts',v=>({id:j.id,parcelIds:v.getAll('parcelIds')}))}>
            <p><AnimatedNumber value={eligible.length}/> eligible parcels</p>
            {j.stops.slice(j.stopIndex+1).map(destination=>{const group=eligible.filter(p=>p.destination===destination);return group.length>0 && <details key={destination} open><summary>{name(destination)} · {group.length}</summary>{group.map(p=><label className="flex min-h-10 items-center gap-2" key={p.id}><input type="checkbox" name="parcelIds" value={p.id}/>{p.ref}</label>)}</details>;})}
            <Button disabled={busy}>Create destination manifests</Button>
          </form>}
        </>}
      </Card>;
    })}
  </div>;
}
