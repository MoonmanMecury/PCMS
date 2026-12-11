import { databaseRoute } from '@/lib/server/db';
import { NextRequest } from 'next/server';
import { authenticateRequest } from '@/lib/server/auth';
import { db, logAudit } from '@/lib/server/db';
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
  if (!parsed.ok) return parsed.response;
  const sealStatus = parsed.body.seal_status;
  if (!sealStatus || !['INTACT', 'BROKEN', 'MISSING'].includes(sealStatus)) return jsonError(422, 'INVALID_SEAL', 'Confirm the observed seal condition.');

  const manifest = db.manifests.find(
    m => m.manifest_id === lookup || m.manifest_number.toUpperCase() === lookup.toUpperCase()
  );
  if (!manifest) {
    return jsonError(404, 'MANIFEST_NOT_FOUND', `Manifest '${lookup}' not found.`);
  }

  if (manifest.destination_branch_id !== activeBranchId) {
    return jsonError(
      403,
      'BRANCH_ISOLATION_VIOLATION',
      'Only the destination branch can log arrival of this inbound manifest.'
    );
  }

  if (manifest.journey_id) {
    const journey = db.fleet?.journeys.find(j => j.id === manifest.journey_id);
    if (journey?.status !== 'AT_STOP' || journey.stops[journey.stopIndex] !== activeBranchId) {
      return jsonError(409, 'JOURNEY_STOP', 'Wait for the driver to confirm arrival at this branch.');
    }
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

  const items = db.manifest_items.filter(item => item.manifest_id === manifest.manifest_id);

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
