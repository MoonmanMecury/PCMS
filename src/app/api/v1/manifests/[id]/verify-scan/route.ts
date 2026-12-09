import { databaseRoute } from '@/lib/server/db';
import { NextRequest } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { authenticateRequest } from '@/lib/server/auth';
import { db, logAudit, logCustodyEvent } from '@/lib/server/db';
import { authFailureResponse, jsonError, jsonSuccess, parseJsonBody } from '@/lib/server/http';

// POST /api/v1/manifests/{id}/verify-scan — FR-REC-002, DEC-002, WF-06
async function handlePOST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await authenticateRequest(req, ['RECEIVING_CLERK', 'BRANCH_MGR', 'SYS_ADMIN']);
  if (!authRes.ok) return authFailureResponse(authRes);

  const { auth, activeBranchId } = authRes;
  const { id } = await context.params;
  const lookup = decodeURIComponent(id).trim();

  const parsed = await parseJsonBody<{ barcode_scanned?: string }>(req);
  if (!parsed.ok) return parsed.response;

  const barcode = parsed.body.barcode_scanned?.trim().toUpperCase();
  if (!barcode) {
    return jsonError(400, 'MISSING_BARCODE', 'barcode_scanned is required.');
  }

  const manifest = db.manifests.find(
    m => m.manifest_id === lookup || m.manifest_number.toUpperCase() === lookup.toUpperCase()
  );
  if (!manifest) {
    return jsonError(404, 'MANIFEST_NOT_FOUND', `Manifest '${lookup}' not found.`);
  }

  if (manifest.destination_branch_id !== activeBranchId && auth.role !== 'SYS_ADMIN') {
    return jsonError(403, 'BRANCH_ISOLATION_VIOLATION', 'Cannot verify manifest belonging to another branch.');
  }

  if (manifest.manifest_status !== 'ARRIVED' && manifest.manifest_status !== 'VERIFYING') {
    return jsonError(
      409,
      'MANIFEST_NOT_IN_RECEIVING',
      `Manifest must be ARRIVED or VERIFYING (current: ${manifest.manifest_status}).`
    );
  }

  manifest.manifest_status = 'VERIFYING';

  const parcel = db.parcels.find(p => p.tracking_reference.toUpperCase() === barcode);
  const items = db.manifest_items.filter(mi => mi.manifest_id === manifest.manifest_id);
  const manifestItem = parcel
    ? items.find(mi => mi.parcel_id === parcel.parcel_id)
    : undefined;

  // WF-11C: Surplus / unmanifested parcel
  if (!parcel || !manifestItem) {
    db.discrepancy_records.push({
      discrepancy_id: uuidv4(),
      parcel_id: parcel?.parcel_id,
      manifest_id: manifest.manifest_id,
      reporting_branch_id: activeBranchId,
      reporting_user_id: auth.userId,
      discrepancy_type: 'SURPLUS_UNMANIFESTED',
      narrative_notes: `Surplus barcode ${barcode} scanned during receiving of ${manifest.manifest_number}.`,
      discrepancy_status: 'OPEN_INVESTIGATION',
      created_at: new Date().toISOString()
    });

    return jsonError(
      422,
      'SURPLUS_PARCEL_NOT_ON_MANIFEST',
      'Scanned barcode does not belong to this inbound manifest.',
      { audio_feedback: 'ERROR_BUZZER_250HZ' }
    );
  }

  if (manifestItem.verification_status === 'VERIFIED_PRESENT') {
    return jsonError(409, 'PARCEL_ALREADY_VERIFIED', 'Parcel was already scanned as verified.', {
      audio_feedback: 'ERROR_BUZZER_250HZ'
    });
  }

  const now = new Date().toISOString();
  manifestItem.verification_status = 'VERIFIED_PRESENT';
  manifestItem.receiving_scanned_at = now;

  const prevStatus = parcel.current_parcel_status;
  const prevHolder = parcel.current_custody_holder_id;
  parcel.current_parcel_status = 'RECEIVED';
  parcel.current_custody_holder_type = 'BRANCH_RECEIVING';
  parcel.current_custody_holder_id = auth.userId;
  parcel.updated_at = now;
  manifest.updated_at = now;

  logCustodyEvent({
    parcel_id: parcel.parcel_id,
    previous_status: prevStatus,
    new_status: 'RECEIVED',
    transition_rule_id: 'TRN-006',
    previous_custody_holder: prevHolder,
    new_custody_holder: `BRANCH_RECEIVING:${auth.employeeNumber}`,
    branch_id: activeBranchId,
    acting_user_id: auth.userId,
    acting_role: auth.role,
    related_entity_id: manifest.manifest_id
  });

  logAudit({
    acting_user_id: auth.userId,
    acting_role: auth.role,
    branch_id: activeBranchId,
    event_name: 'EVENT_PARCEL_VERIFIED_RECEIVED',
    entity_type: 'MANIFEST',
    entity_id: manifest.manifest_number,
    details_jsonb: { tracking_reference: parcel.tracking_reference }
  });

  const verifiedCount = items.filter(mi => mi.verification_status === 'VERIFIED_PRESENT').length;
  const remainingUnverified = items.length - verifiedCount;

  return jsonSuccess({
    parcel_tracking_ref: parcel.tracking_reference,
    previous_status: prevStatus,
    new_status: 'RECEIVED',
    custody_holder: 'BRANCH_RECEIVING',
    manifest_summary: {
      total_manifested: items.length,
      verified_count: verifiedCount,
      remaining_unverified: remainingUnverified
    },
    audio_feedback: 'CONFIRM_CHIME_1000HZ'
  });
}

export const POST = databaseRoute(handlePOST, true);
