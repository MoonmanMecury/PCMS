import { databaseRoute } from '@/lib/server/db';
import { NextRequest } from 'next/server';
import { authenticateRequest } from '@/lib/server/auth';
import { db, logAudit, logCustodyEvent } from '@/lib/server/db';
import { authFailureResponse, jsonError, jsonSuccess, parseJsonBody } from '@/lib/server/http';

// POST /api/v1/manifests/{id}/arrival — WF-06, DEC-002 (Arrival does NOT auto-receive parcels)
async function handlePOST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await authenticateRequest(req, ['RECEIVING_CLERK', 'BRANCH_MGR', 'SYS_ADMIN']);
  if (!authRes.ok) return authFailureResponse(authRes);

  const { auth, activeBranchId } = authRes;
  const { id } = await context.params;
  const lookup = decodeURIComponent(id).trim();

  const parsed = await parseJsonBody<{ seal_status?: 'INTACT' | 'BROKEN' | 'MISSING' }>(req);
  const sealStatus = parsed.ok ? parsed.body.seal_status || 'INTACT' : 'INTACT';

  const manifest = db.manifests.find(
    m => m.manifest_id === lookup || m.manifest_number.toUpperCase() === lookup.toUpperCase()
  );
  if (!manifest) {
    return jsonError(404, 'MANIFEST_NOT_FOUND', `Manifest '${lookup}' not found.`);
  }

  if (manifest.destination_branch_id !== activeBranchId && auth.role !== 'SYS_ADMIN') {
    return jsonError(
      403,
      'BRANCH_ISOLATION_VIOLATION',
      'Only the destination branch can log arrival of this inbound manifest.'
    );
  }

  if (manifest.manifest_status !== 'DISPATCHED') {
    return jsonError(
      409,
      'INVALID_MANIFEST_STATE',
      `Manifest must be DISPATCHED before logging arrival (current: ${manifest.manifest_status}).`
    );
  }

  const now = new Date().toISOString();
  manifest.manifest_status = 'ARRIVED';
  manifest.seal_status = sealStatus;
  manifest.arrived_at = now;
  manifest.updated_at = now;

  // DEC-002: Transition parcels ONLY to ARRIVED_AT_BRANCH (never RECEIVED)
  const items = db.manifest_items.filter(mi => mi.manifest_id === manifest.manifest_id);
  for (const item of items) {
    const parcel = db.parcels.find(p => p.parcel_id === item.parcel_id);
    if (parcel) {
      const prevHolder = parcel.current_custody_holder_id;
      parcel.current_parcel_status = 'ARRIVED_AT_BRANCH';
      parcel.current_custody_branch_id = manifest.destination_branch_id;
      parcel.current_custody_holder_type = 'BRANCH_RECEIVING';
      parcel.current_custody_holder_id = `RECEIVING_DOCK:${auth.employeeNumber}`;
      parcel.updated_at = now;

      logCustodyEvent({
        parcel_id: parcel.parcel_id,
        previous_status: 'DISPATCHED',
        new_status: 'ARRIVED_AT_BRANCH',
        transition_rule_id: 'TRN-005',
        previous_custody_holder: prevHolder,
        new_custody_holder: parcel.current_custody_holder_id,
        branch_id: activeBranchId,
        acting_user_id: auth.userId,
        acting_role: auth.role,
        related_entity_id: manifest.manifest_id
      });
    }
  }

  logAudit({
    acting_user_id: auth.userId,
    acting_role: auth.role,
    branch_id: activeBranchId,
    event_name: 'EVENT_MANIFEST_ARRIVED',
    entity_type: 'MANIFEST',
    entity_id: manifest.manifest_number,
    details_jsonb: { seal_status: sealStatus, items_awaiting_scan: items.length }
  });

  return jsonSuccess({
    manifest_id: manifest.manifest_id,
    manifest_number: manifest.manifest_number,
    manifest_status: manifest.manifest_status,
    seal_status: sealStatus,
    parcels_awaiting_verification: items.length,
    arrived_at: now
  });
}

export const POST = databaseRoute(handlePOST, true);
