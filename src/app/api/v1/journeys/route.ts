import { NextRequest } from 'next/server';
import { authenticateRequest } from '@/lib/server/auth';
import { db, databaseRoute, nextManifestNumber, logAudit, logCustodyEvent } from '@/lib/server/db';
import { jsonError, jsonSuccess, authFailureResponse, parseJsonBody } from '@/lib/server/http';
import { canLoad, confirmJourney, emptyFleet, type Journey } from '@/lib/journeys';

const roles = ['DRIVER', 'SYS_ADMIN', 'HO_ADMIN', 'BRANCH_MGR', 'DISPATCH_CLERK', 'RECEIVING_CLERK'] as const;
const conflict = (message: string) => jsonError(409, 'JOURNEY_CONFLICT', message);
const clean = (v: unknown) => typeof v === 'string' ? v.trim().slice(0, 120) : '';
const manager = (r: string) => ['SYS_ADMIN','HO_ADMIN','BRANCH_MGR'].includes(r);
function cargo(j: Journey) {
  const manifests = db.manifests.filter(m => m.journey_id === j.id && m.manifest_status !== 'CANCELLED');
  return manifests.map(m => {
    const items = db.manifest_items.filter(i => i.manifest_id === m.manifest_id);
    const verified = items.filter(i => i.verification_status === 'VERIFIED_PRESENT').length;
    const aboard = m.dispatched_at ? items.filter(i => i.verification_status !== 'VERIFIED_PRESENT') : [];
    return { id: m.manifest_id, ref: m.manifest_number, origin: m.origin_branch_id, destination: m.destination_branch_id,
      status: m.manifest_status, expected: items.length, loaded: items.filter(i => i.loading_verified_by).length,
      verified, aboard: aboard.length, kg: aboard.reduce((n,i) => n + (db.parcels.find(p => p.parcel_id === i.parcel_id)?.actual_weight_kg ?? 0), 0),
      openIssues: db.discrepancy_records.filter(d => d.manifest_id === m.manifest_id && d.discrepancy_status === 'OPEN_INVESTIGATION').length };
  });
}
async function read(req: NextRequest) {
  const a = await authenticateRequest(req, [...roles]);
  if (!a.ok) return authFailureResponse(a);
  const f = db.fleet ?? emptyFleet();
  const driver = a.auth.role === 'DRIVER';
  const tenant = db.users.find(u => u.user_id === a.auth.userId)?.tenant_id;
  const trips = f.journeys.filter(j => driver ? j.driverId === a.auth.userId : manager(a.auth.role) || j.stops.includes(a.activeBranchId));
  return jsonSuccess({ branch: a.activeBranchId, branches: db.branches.filter(b => b.is_active).map(b => ({ id:b.branch_id, name:b.branch_name })),
    routes: driver ? [] : f.routes, vehicles: driver ? [] : f.vehicles,
    drivers: manager(a.auth.role) ? db.users.filter(u => u.tenant_id === tenant && u.assigned_role === 'DRIVER' && u.account_status === 'ACTIVE').map(u => ({ id:u.user_id,name:u.full_name })) : [],
    journeys: trips.map(j => ({...j, manifests: driver ? [] : cargo(j)})),
    eligible: driver ? [] : db.parcels.filter(p => p.current_custody_branch_id === a.activeBranchId && p.current_parcel_status === 'READY_FOR_DISPATCH' && p.payment_status === 'PAID')
      .map(p => ({id:p.parcel_id, ref:p.tracking_reference, destination:p.destination_branch_id})) });
}
async function write(req: NextRequest) {
  const a = await authenticateRequest(req,[...roles]);
  if (!a.ok) return authFailureResponse(a);
  const parsed = await parseJsonBody(req);
  if (!parsed.ok) return parsed.response;
  const b = parsed.body, branch = a.activeBranchId, actor = a.auth.userId, role = a.auth.role;
  const f = db.fleet ??= emptyFleet();
  const now = new Date().toISOString(), id = clean(b.id), action = clean(b.action);
  const audit = (target: string, extra: Record<string,unknown> = {}) => logAudit({acting_user_id:actor,acting_role:role,branch_id:branch,event_name:'JOURNEY_'+action.toUpperCase(),entity_type:'JOURNEY',entity_id:target,details_jsonb:extra});
  const denied = () => jsonError(403,'FORBIDDEN','Insufficient journey permissions.');
  if (['route','vehicle','schedule'].includes(action)) {
    if (!manager(role)) return denied();
    if (action === 'route') {
      const stops = b.stops;
      if (!clean(b.name) || !Array.isArray(stops) || stops.length < 2 || new Set(stops).size !== stops.length || stops.some(s => !db.branches.some(v => v.is_active && v.branch_id === s))) return conflict('Choose two or more different active branches in travel order.');
      const existing = f.routes.find(r => r.id === id);
      if (id && !existing) return conflict('Route unavailable.');
      const route = { id: existing?.id ?? crypto.randomUUID(), name:clean(b.name), stops: stops as string[], active:b.active !== false };
      if (existing) Object.assign(existing,route); else f.routes.push(route);
      audit(route.id, route); return jsonSuccess({id:route.id});
    }
    if (action === 'vehicle') {
      const registration = clean(b.registration).toUpperCase(), type = clean(b.type);
      const kg = b.capacityKg == null || b.capacityKg === '' ? undefined : Number(b.capacityKg);
      if (!registration || !type || (kg !== undefined && (!Number.isFinite(kg) || kg <= 0)) || f.vehicles.some(v => v.registration === registration && v.id !== id)) return conflict('Enter a unique registration, type and valid optional capacity.');
      const existing = f.vehicles.find(v => v.id === id);
      if (id && (!existing || f.journeys.some(j => j.vehicleId === id && j.status !== 'COMPLETED'))) return conflict('Vehicle unavailable for editing.');
      const vehicle = { id: existing?.id ?? crypto.randomUUID(),registration,type,capacityKg:kg,active:b.active !== false };
      if (existing) Object.assign(existing,vehicle); else f.vehicles.push(vehicle);
      audit(vehicle.id, vehicle); return jsonSuccess({id:vehicle.id});
    }
    const route = f.routes.find(r => r.id === b.routeId && r.active);
    const vehicle = f.vehicles.find(v => v.id === b.vehicleId && v.active);
    const tenant = db.users.find(u => u.user_id === actor)?.tenant_id;
    const driver = db.users.find(u => u.user_id === b.driverId && u.assigned_role === 'DRIVER' && u.tenant_id === tenant && u.account_status === 'ACTIVE');
    if (!route || !vehicle || !driver || (role === 'BRANCH_MGR' && route.stops[0] !== branch) || f.journeys.some(j => j.status !== 'COMPLETED' && (j.vehicleId === vehicle.id || j.driverId === driver.user_id))) return conflict('Select an available vehicle, driver and active route from your branch.');
    const j: Journey = {id:crypto.randomUUID(),name:route.name,routeId:route.id,stops:[...route.stops],vehicleId:vehicle.id,driverId:driver.user_id,stopIndex:0,status:'AT_STOP',events:[]};
    f.journeys.push(j); audit(j.id); return jsonSuccess({id:j.id});
  }
  const j = f.journeys.find(j => j.id === id);
  if (!j || (role === 'DRIVER' && j.driverId !== actor)) return jsonError(404,'NOT_FOUND','Journey unavailable.');
  const stop = j.stops[j.stopIndex], loads = cargo(j);
  if (action === 'depart' || action === 'arrive' || action === 'complete') {
    if (role !== 'DRIVER') return denied();
    const key = clean(b.key), occurredAt = clean(b.occurredAt), version = b.version;
    if (!key || !Number.isInteger(version) || !Number.isFinite(Date.parse(occurredAt))) return conflict('Invalid confirmation.');
    const blocked = loads.some(m => (m.origin === stop && ['OPEN','SEALED'].includes(m.status)) ||
      ((action === 'complete' || m.destination === stop) && (m.aboard > 0 || m.openIssues > 0 || m.status !== 'CLOSED_VERIFIED')));
    try {
      const applied = confirmJourney(j,{key,action,version:Number(version),occurredAt,device:clean(b.device),syncedAt:now,actor},blocked);
      if (applied) audit(j.id,{stop:j.stops[j.stopIndex],key,occurredAt});
      return jsonSuccess({id:j.id});
    } catch (e) { return conflict((e as Error).message); }
  }
  if (!(manager(role) || role === 'DISPATCH_CLERK') || j.status !== 'AT_STOP' || branch !== stop) return denied();
  if (action === 'cancelDraft') {
    const m = db.manifests.find(m => m.journey_id === id && m.manifest_id === b.manifestId && m.origin_branch_id === branch && m.manifest_status === 'OPEN');
    if (!m) return conflict('Only an open local draft can be cancelled.');
    for (const i of db.manifest_items.filter(i => i.manifest_id === m.manifest_id)) {
      const p = db.parcels.find(p => p.parcel_id === i.parcel_id)!;
      logCustodyEvent({parcel_id:p.parcel_id,previous_status:'MANIFESTED',new_status:'READY_FOR_DISPATCH',transition_rule_id:'DRAFT_CANCELLED', previous_custody_holder:p.current_custody_holder_id,new_custody_holder:branch,branch_id:branch,acting_user_id:actor,acting_role:role,related_entity_id:m.manifest_id});
      Object.assign(p,{current_parcel_status:'READY_FOR_DISPATCH',current_custody_holder_id:branch,updated_at:now});
    }
    m.manifest_status='CANCELLED'; m.updated_at=now; audit(id,{manifest:m.manifest_number}); return jsonSuccess({id});
  }
  if (action !== 'drafts' || !Array.isArray(b.parcelIds) || !b.parcelIds.length || new Set(b.parcelIds).size !== b.parcelIds.length) return conflict('Select individual parcels.');
  const parcels = b.parcelIds.map(pid => db.parcels.find(p => p.parcel_id === pid));
  if (!parcels.every(p => p && canLoad(j,branch,p.destination_branch_id) && p.current_custody_branch_id === branch && p.current_parcel_status === 'READY_FOR_DISPATCH' && p.payment_status === 'PAID')) return conflict('Parcel already reserved or ineligible for this route.');
  const groups = Map.groupBy(parcels.filter(p => !!p), p => p.destination_branch_id);
  for (const [destination,items] of groups) {
    const origin = db.branches.find(b => b.branch_id === branch)!, dest = db.branches.find(b => b.branch_id === destination)!;
    const manifestId = crypto.randomUUID(), ref = nextManifestNumber(origin.branch_code,dest.branch_code);
    db.manifests.unshift({manifest_id:manifestId,manifest_number:ref,journey_id:id,origin_branch_id:branch,destination_branch_id:destination,manifest_type:'STANDARD',manifest_status:'OPEN',created_by_user_id:actor,total_parcels_count:items.length,total_weight_kg:items.reduce((s,p)=>s+p.chargeable_weight_kg,0),created_at:now,updated_at:now});
    for (const p of items) {
      db.manifest_items.push({manifest_item_id:crypto.randomUUID(),manifest_id:manifestId,parcel_id:p.parcel_id,verification_status:'PENDING'});
      logCustodyEvent({parcel_id:p.parcel_id,previous_status:'READY_FOR_DISPATCH',new_status:'MANIFESTED',transition_rule_id:'TRN-003',previous_custody_holder:p.current_custody_holder_id,new_custody_holder:ref,branch_id:branch,acting_user_id:actor,acting_role:role,related_entity_id:manifestId});
      Object.assign(p,{current_parcel_status:'MANIFESTED',current_custody_holder_type:'BRANCH_STAGING',current_custody_holder_id:ref,updated_at:now});
    }
    audit(id,{manifest:ref,destination,count:items.length});
  }
  return jsonSuccess({id});
}
export const GET = databaseRoute(read);
export const POST = databaseRoute(write,true);
