import { canLoad } from '@/lib/journeys';
import { databaseRoute } from '@/lib/server/db';
import { NextRequest } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { authenticateRequest } from '@/lib/server/auth';
import { db, logAudit, logCustodyEvent } from '@/lib/server/db';
import { authFailureResponse, jsonError, jsonSuccess, parseJsonBody } from '@/lib/server/http';

// POST /api/v1/manifests/{id}/items — Scan parcel onto OPEN manifest (DEC-001, WF-03, TRN-003)
async function handlePOST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await authenticateRequest(req, ['DISPATCH_CLERK', 'BRANCH_MGR', 'SYS_ADMIN']);
  if (!authRes.ok) return authFailureResponse(authRes);

  const { auth, activeBranchId } = authRes;
  const { id } = await context.params;
  const lookup = decodeURIComponent(id).trim();

  const parsed = await parseJsonBody<{ tracking_reference?: string; parcel_id?: string }>(req);
  if (!parsed.ok) return parsed.response;

  const ref = parsed.body.tracking_reference?.trim() || parsed.body.parcel_id?.trim();
  if (!ref) {
    return jsonError(400, 'MISSING_TRACKING_REFERENCE', 'tracking_reference or parcel_id is required.');
  }

  const manifest = db.manifests.find(
    m => m.manifest_id === lookup || m.manifest_number.toUpperCase() === lookup.toUpperCase()
  );
  if (!manifest) {
    return jsonError(404, 'MANIFEST_NOT_FOUND', `Manifest '${lookup}' not found.`);
  }

  if (manifest.origin_branch_id !== activeBranchId) {
    return jsonError(403, 'BRANCH_ISOLATION_VIOLATION', 'Cannot load items onto another branch manifest.');
  }

  if (manifest.journey_id) {
    const journey = db.fleet?.journeys.find(j => j.id === manifest.journey_id);
    if (!journey || !canLoad(journey, activeBranchId, manifest.destination_branch_id)) {
      return jsonError(409, 'JOURNEY_STOP', 'The vehicle must be at the loading branch.');
    }
  }
  if (manifest.manifest_status !== 'OPEN') {
    return jsonError(
      409,
      'MANIFEST_LOCKED',
      `Manifest is '${manifest.manifest_status}' and cannot be modified.`
    );
  }

  const parcel = db.parcels.find(
    p => p.tracking_reference.toUpperCase() === ref.toUpperCase() || p.parcel_id.toUpperCase() === ref.toUpperCase()
  );
  if (!parcel) {
    return jsonError(404, 'PARCEL_NOT_FOUND', `Parcel '${ref}' not found.`, {
      audio_feedback: 'ERROR_BUZZER_250HZ'
    });
  }

  if (parcel.origin_branch_id !== manifest.origin_branch_id || parcel.current_custody_branch_id !== activeBranchId) {
    return jsonError(422, 'ORIGIN_BRANCH_MISMATCH', 'Parcel origin does not match manifest origin.', {
      audio_feedback: 'ERROR_BUZZER_250HZ'
    });
  }

  if (parcel.origin_branch_id === parcel.destination_branch_id) {
    return jsonError(422, 'SELF_ROUTING_PROHIBITED', 'Parcel origin and destination must differ.');
  }

  // DEC-001: Single-leg destination match enforced
  if (parcel.destination_branch_id !== manifest.destination_branch_id) {
    return jsonError(
      422,
      'ROUTE_DESTINATION_MISMATCH',
      'DEC-001 Violation: Parcel destination branch does not match this manifest leg.',
      { audio_feedback: 'ERROR_BUZZER_250HZ' }
    );
  }

  if (parcel.payment_status !== 'PAID') {
    return jsonError(422, 'PARCEL_NOT_PAID', 'Unpaid parcels cannot be manifested.', {
      audio_feedback: 'ERROR_BUZZER_250HZ'
    });
  }

  if (parcel.current_parcel_status !== 'READY_FOR_DISPATCH') {
    return jsonError(
      409,
      'PARCEL_NOT_READY_FOR_DISPATCH',
      `Parcel must be READY_FOR_DISPATCH (current: ${parcel.current_parcel_status}).`,
      { audio_feedback: 'ERROR_BUZZER_250HZ' }
    );
  }

  const alreadyAdded = db.manifest_items.some(
    mi => mi.manifest_id === manifest.manifest_id && mi.parcel_id === parcel.parcel_id
  );
  if (alreadyAdded) {
    return jsonError(409, 'PARCEL_ALREADY_MANIFESTED', 'Parcel is already on this manifest.', {
      audio_feedback: 'ERROR_BUZZER_250HZ'
    });
  }

  const now = new Date().toISOString();
  const item = {
    manifest_item_id: uuidv4(),
    manifest_id: manifest.manifest_id,
    parcel_id: parcel.parcel_id,
    verification_status: 'PENDING' as const
  };
  db.manifest_items.push(item);

  const prevHolder = parcel.current_custody_holder_id;
  parcel.current_parcel_status = 'MANIFESTED';
  parcel.current_custody_holder_type = 'BRANCH_STAGING';
  parcel.current_custody_holder_id = manifest.manifest_number;
  parcel.updated_at = now;

  manifest.total_parcels_count += 1;
  manifest.total_weight_kg = Number((manifest.total_weight_kg + parcel.chargeable_weight_kg).toFixed(2));
  manifest.updated_at = now;

  logCustodyEvent({
    parcel_id: parcel.parcel_id,
    previous_status: 'READY_FOR_DISPATCH',
    new_status: 'MANIFESTED',
    transition_rule_id: 'TRN-003',
    previous_custody_holder: prevHolder,
    new_custody_holder: manifest.manifest_number,
    branch_id: activeBranchId,
    acting_user_id: auth.userId,
    acting_role: auth.role,
    related_entity_id: manifest.manifest_id
  });

  logAudit({
    acting_user_id: auth.userId,
    acting_role: auth.role,
    branch_id: activeBranchId,
    event_name: 'EVENT_PARCEL_MANIFESTED',
    entity_type: 'MANIFEST',
    entity_id: manifest.manifest_number,
    details_jsonb: { tracking_reference: parcel.tracking_reference }
  });

  return jsonSuccess({
    manifest_number: manifest.manifest_number,
    parcel_tracking_ref: parcel.tracking_reference,
    new_status: 'MANIFESTED',
    total_parcels_count: manifest.total_parcels_count,
    total_weight_kg: manifest.total_weight_kg,
    audio_feedback: 'CONFIRM_CHIME_1000HZ'
  });
}

export const POST = databaseRoute(handlePOST, true);
