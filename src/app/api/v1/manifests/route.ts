import { canLoad } from '@/lib/journeys';
import { databaseRoute } from '@/lib/server/db';
import { NextRequest } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { authenticateRequest } from '@/lib/server/auth';
import { canAccessManifest, db, logAudit, nextManifestNumber } from '@/lib/server/db';
import { authFailureResponse, jsonError, jsonSuccess, parseJsonBody } from '@/lib/server/http';

// GET /api/v1/manifests — Branch-isolated manifest listing (DEC-004)
async function handleGET(req: NextRequest) {
  const authRes = await authenticateRequest(req);
  if (!authRes.ok) return authFailureResponse(authRes);

  const { auth, activeBranchId } = authRes;
  const statusFilter = req.nextUrl.searchParams.get('status')?.toUpperCase();

  let list = db.manifests.filter(m => canAccessManifest(m, activeBranchId, auth.role));
  const board = req.nextUrl.searchParams.get('board');
  if (board === 'dispatch' || board === 'receiving') {
    const manifests = list.filter(m => (board === 'dispatch' ? m.origin_branch_id : m.destination_branch_id) === activeBranchId && m.manifest_status !== 'CANCELLED');
    const parcels = new Map(db.parcels.map(p => [p.parcel_id, p]));
    const rows = manifests.flatMap(m => db.manifest_items.filter(i => i.manifest_id === m.manifest_id).flatMap(i => {
      const p = parcels.get(i.parcel_id);
      if (!p) return [];
      const state = board === 'receiving' ? i.verification_status :
        ['OPEN', 'SEALED'].includes(m.manifest_status) ? (i.loading_verified_by ? 'LOADING_VERIFIED' : 'ASSIGNED_TO_MANIFEST') : 'DISPATCHED';
      return [{ ref: p.tracking_reference, date: p.created_at.slice(0, 10), manifest: m.manifest_number,
        destination: m.destination_branch_id, state }];
    }));
    if (board === 'dispatch') {
      for (const p of db.parcels.filter(p => p.origin_branch_id === activeBranchId &&
        ['REGISTERED', 'READY_FOR_DISPATCH'].includes(p.current_parcel_status))) {
        rows.push({ ref: p.tracking_reference, date: p.created_at.slice(0, 10), manifest: '', destination: p.destination_branch_id, state: p.current_parcel_status === 'READY_FOR_DISPATCH' && p.payment_status === 'PAID' && p.current_custody_branch_id === activeBranchId ? 'READY_FOR_DISPATCH' : 'AWAITING_DISPATCH' });
      }
    }
    const tenantId = db.users.find(user => user.user_id === auth.userId)?.tenant_id;
    const drivers = board === 'dispatch' ? (db.drivers ?? []).filter(driver => driver.enabled &&
      driver.tenantId === tenantId && driver.branchId === activeBranchId).map(({ id, name, phone, vehicle }) => ({ id, name, phone, vehicle })) : [];
    const vehicles = board === 'dispatch' ? (db.fleet?.vehicles ?? []).filter(vehicle => vehicle.active).map(vehicle => vehicle.registration) : [];
    return jsonSuccess({ rows, drivers, vehicles, branches: db.branches.filter(b => b.is_active).map(b => ({ id: b.branch_id, name: b.branch_name })), issues: db.discrepancy_records.filter(issue => issue.discrepancy_status === 'OPEN_INVESTIGATION').flatMap(issue =>
      manifests.filter(m => m.manifest_id === issue.manifest_id || (board === 'dispatch' &&
        db.manifest_items.some(item => item.manifest_id === m.manifest_id && item.parcel_id === issue.parcel_id)))
        .map(m => ({ id: issue.discrepancy_id, manifestRef: m.manifest_number,
          ref: parcels.get(issue.parcel_id ?? '')?.tracking_reference ?? '', type: issue.discrepancy_type, notes: issue.narrative_notes }))),
      manifests: manifests.map(m => {
        const journey = db.fleet?.journeys.find(j => j.id === m.journey_id);
        const vehicle = db.fleet?.vehicles.find(v => v.id === journey?.vehicleId);
        const driver = db.users.find(u => u.user_id === journey?.driverId);
        return { ref: m.manifest_number, origin: m.origin_branch_id, destination: m.destination_branch_id, state: m.manifest_status,
          stopReady: !m.journey_id || !!journey && canLoad(journey, activeBranchId, m.destination_branch_id),
          journey: journey?.name, journeyId: m.journey_id, vehicle: m.vehicle_registration ?? vehicle?.registration,
          driver: m.driver_full_name ?? driver?.full_name, seal: m.tamper_seal_number };
      }) });
  }
  if (statusFilter) {
    list = list.filter(m => m.manifest_status === statusFilter);
  }

  return jsonSuccess(list.map(m => ({ ...m, parcel_ids: db.manifest_items.filter(item =>
    item.manifest_id === m.manifest_id).map(item => item.parcel_id) })), 200, { count: list.length, branch_id: activeBranchId });
}

// POST /api/v1/manifests — Create single-leg outbound manifest (DEC-001, WF-03)
async function handlePOST(req: NextRequest) {
  const authRes = await authenticateRequest(req, ['DISPATCH_CLERK', 'BRANCH_MGR', 'SYS_ADMIN']);
  if (!authRes.ok) return authFailureResponse(authRes);

  const { auth, activeBranchId } = authRes;
  const parsed = await parseJsonBody<{
    destination_branch_id?: string;
    manifest_type?: 'STANDARD' | 'RETURN' | 'TRANSSHIPMENT';
  }>(req);
  if (!parsed.ok) return parsed.response;

  const destBranchId = parsed.body.destination_branch_id?.trim();
  if (!destBranchId) {
    return jsonError(400, 'MISSING_DESTINATION_BRANCH', 'destination_branch_id is required.');
  }

  if (destBranchId === activeBranchId) {
    return jsonError(
      422,
      'SELF_ROUTING_PROHIBITED',
      'Origin branch and destination branch cannot be identical on a manifest (DEC-001).'
    );
  }

  const originBranch = db.branches.find(b => b.branch_id === activeBranchId);
  const destBranch = db.branches.find(b => b.branch_id === destBranchId && b.is_active);
  if (!originBranch || !destBranch) {
    return jsonError(404, 'BRANCH_NOT_FOUND', 'Origin or destination branch does not exist.');
  }

  const now = new Date().toISOString();
  const manifestId = uuidv4();
  const manifestNumber = nextManifestNumber(originBranch.branch_code, destBranch.branch_code);

  const newManifest = {
    manifest_id: manifestId,
    manifest_number: manifestNumber,
    origin_branch_id: activeBranchId,
    destination_branch_id: destBranchId,
    manifest_type: parsed.body.manifest_type || ('STANDARD' as const),
    manifest_status: 'OPEN' as const,
    created_by_user_id: auth.userId,
    total_parcels_count: 0,
    total_weight_kg: 0,
    created_at: now,
    updated_at: now
  };

  db.manifests.unshift(newManifest);

  logAudit({
    acting_user_id: auth.userId,
    acting_role: auth.role,
    branch_id: activeBranchId,
    event_name: 'EVENT_MANIFEST_CREATED',
    entity_type: 'MANIFEST',
    entity_id: manifestNumber,
    details_jsonb: { manifest_id: manifestId, destination_branch_id: destBranchId }
  });

  return jsonSuccess(newManifest, 201);
}

export const GET = databaseRoute(handleGET);

export const POST = databaseRoute(handlePOST, true);
