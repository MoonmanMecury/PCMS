import { canLoad } from '@/lib/journeys';
import type { NextRequest } from 'next/server';
import { authenticateRequest } from '@/lib/server/auth';
import { databaseRoute, db, logCustodyEvent } from '@/lib/server/db';
import { authFailureResponse, jsonError, jsonSuccess, parseJsonBody } from '@/lib/server/http';

async function verifyLoad(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const session = await authenticateRequest(req, ['DISPATCH_CLERK', 'BRANCH_MGR', 'SYS_ADMIN']);
  if (!session.ok) return authFailureResponse(session);
  const { id } = await context.params;
  const manifest = db.manifests.find(m => m.manifest_id === id || m.manifest_number === id);
  if (!manifest || manifest.origin_branch_id !== session.activeBranchId) return jsonError(404, 'NOT_FOUND', 'Manifest unavailable at this branch.');
  if (manifest.journey_id) {
    const journey = db.fleet?.journeys.find(j => j.id === manifest.journey_id);
    if (!journey || !canLoad(journey, session.activeBranchId, manifest.destination_branch_id)) {
      return jsonError(409, 'JOURNEY_STOP', 'The vehicle must be at the loading branch.');
    }
  }
  if (manifest.manifest_status !== 'OPEN' && manifest.manifest_status !== 'SEALED') return jsonError(409, 'CLOSED', 'Manifest already dispatched.');
  const parsed = await parseJsonBody(req);
  if (!parsed.ok) return parsed.response;
  const reference = String(parsed.body.tracking_reference ?? '').trim().toUpperCase();
  const parcel = db.parcels.find(p => p.tracking_reference === reference || p.parcel_id.toUpperCase() === reference.toUpperCase());
  const item = db.manifest_items.find(i => i.manifest_id === manifest.manifest_id && i.parcel_id === parcel?.parcel_id);
  if (!parcel || !item || parcel.current_parcel_status !== 'MANIFESTED') return jsonError(422, 'NOT_ASSIGNED', 'This parcel is not assigned to this manifest.');
  if (!item.loading_verified_by) {
    item.loading_verified_by = session.auth.userId;
    item.loading_scanned_at = new Date().toISOString();
    logCustodyEvent({ parcel_id: parcel.parcel_id, previous_status: 'MANIFESTED', new_status: 'MANIFESTED',
      transition_rule_id: 'LOAD_VERIFIED', previous_custody_holder: parcel.current_custody_holder_id,
      new_custody_holder: parcel.current_custody_holder_id, acting_role: session.auth.role, acting_user_id: session.auth.userId,
      branch_id: session.activeBranchId, related_entity_id: manifest.manifest_id });
  }
  return jsonSuccess({ manifest_number: manifest.manifest_number, tracking_reference: reference, verified_at: item.loading_scanned_at });
}

export const POST = databaseRoute(verifyLoad, true);
