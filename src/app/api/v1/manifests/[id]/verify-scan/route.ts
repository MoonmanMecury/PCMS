import { queueNotification } from '@/lib/server/sms-gateway';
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

  const parsed = await parseJsonBody<{ barcode_scanned?: string; exception?: string; notes?: string; correction?: string }>(req);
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

  if (manifest.destination_branch_id !== activeBranchId) {
    return jsonError(403, 'BRANCH_ISOLATION_VIOLATION', 'Cannot verify manifest belonging to another branch.');
  }

  if (parsed.body.correction) {
    if (auth.role !== 'BRANCH_MGR' && auth.role !== 'SYS_ADMIN') return jsonError(403, 'FORBIDDEN', 'Manager required.');
    const notes = typeof parsed.body.notes === 'string' ? parsed.body.notes.trim() : '';
    if (!notes || notes.length > 1000) return jsonError(422, 'REASON_REQUIRED', 'Enter a correction reason.');
    const parcel = db.parcels.find(p => p.tracking_reference === barcode || p.parcel_id.toUpperCase() === barcode.toUpperCase());
    const issue = db.discrepancy_records.find(row => row.manifest_id === manifest.manifest_id &&
      row.discrepancy_id === parsed.body.correction && row.discrepancy_status === 'OPEN_INVESTIGATION' &&
      (parcel ? row.parcel_id === parcel.parcel_id : !row.parcel_id));
    if (!issue) return jsonError(404, 'NOT_FOUND', 'Open exception unavailable.');
    issue.discrepancy_status = 'RESOLVED_DELIVERABLE';
    issue.resolved_by_manager_id = auth.userId;
    issue.resolved_at = new Date().toISOString();
    issue.resolution_notes = notes;
    const item = db.manifest_items.find(i => i.manifest_id === manifest.manifest_id && i.parcel_id === parcel?.parcel_id);
    if (item && item.verification_status !== 'VERIFIED_PRESENT') item.verification_status = 'PENDING';
    manifest.manifest_status = 'VERIFYING';
    logAudit({ acting_user_id: auth.userId, acting_role: auth.role, branch_id: activeBranchId, event_name: 'RECEIVING_CORRECTION',
      entity_type: 'DISCREPANCY', entity_id: issue.discrepancy_id, justification_text: notes });
    return jsonSuccess({ manifest_number: manifest.manifest_number, resolution: notes });
  }
  if (manifest.manifest_status !== 'ARRIVED' && manifest.manifest_status !== 'VERIFYING') {
    return jsonError(
      409,
      'MANIFEST_NOT_IN_RECEIVING',
      `Manifest must be ARRIVED or VERIFYING (current: ${manifest.manifest_status}).`
    );
  }

  const parcel = db.parcels.find(p => p.tracking_reference.toUpperCase() === barcode || p.parcel_id.toUpperCase() === barcode.toUpperCase());
  const items = db.manifest_items.filter(mi => mi.manifest_id === manifest.manifest_id);
  const manifestItem = parcel
    ? items.find(mi => mi.parcel_id === parcel.parcel_id)
    : undefined;

  if (manifest.origin_branch_id === activeBranchId ||
      (parcel && manifestItem && (parcel.origin_branch_id === activeBranchId || parcel.destination_branch_id !== activeBranchId))) {
    return jsonError(422, 'INVALID_RECEIVING_BRANCH', 'Receive this parcel at its destination branch, which must differ from its origin.');
  }

  const exception = parsed.body.exception;
  if (exception) {
    const types = ['MISSING_FROM_MANIFEST', 'DAMAGED_CARGO', 'MISROUTED', 'WRONG_BRANCH', 'SURPLUS_UNMANIFESTED', 'OTHER'] as const;
    const type = types.find(value => value === exception);
    const notes = typeof parsed.body.notes === 'string' ? parsed.body.notes.trim() : '';
    if (!type || !notes || notes.length > 1000) return jsonError(422, 'INVALID_EXCEPTION', 'Select an exception and describe what happened.');
    if (manifestItem && manifestItem.verification_status !== 'PENDING') return jsonError(409, 'ALREADY_ACCOUNTED', 'Parcel already accounted for.');
    db.discrepancy_records.push({ discrepancy_id: uuidv4(), manifest_id: manifest.manifest_id, parcel_id: parcel?.parcel_id,
      reporting_branch_id: activeBranchId, reporting_user_id: auth.userId, discrepancy_type: type,
      narrative_notes: barcode + ': ' + notes, discrepancy_status: 'OPEN_INVESTIGATION', created_at: new Date().toISOString() });
    if (manifestItem) manifestItem.verification_status = type === 'MISSING_FROM_MANIFEST' ? 'FLAGGED_MISSING' :
      type === 'DAMAGED_CARGO' ? 'FLAGGED_DAMAGED' : 'UNDER_INVESTIGATION';
    if (parcel) logCustodyEvent({ parcel_id: parcel.parcel_id, previous_status: parcel.current_parcel_status,
      new_status: parcel.current_parcel_status, transition_rule_id: 'RECEIVING_EXCEPTION', previous_custody_holder: parcel.current_custody_holder_id,
      new_custody_holder: parcel.current_custody_holder_id, acting_user_id: auth.userId, acting_role: auth.role,
      branch_id: activeBranchId, related_entity_id: manifest.manifest_id });
    logAudit({ acting_user_id: auth.userId, acting_role: auth.role, branch_id: activeBranchId, event_name: 'RECEIVING_EXCEPTION',
      entity_type: 'MANIFEST', entity_id: manifest.manifest_id, details_jsonb: { barcode, type, notes } });
    return jsonSuccess({ manifest_number: manifest.manifest_number, exception: type });
  }
  if (manifestItem && manifestItem.verification_status !== 'PENDING' && manifestItem.verification_status !== 'VERIFIED_PRESENT') {
    return jsonError(409, 'OPEN_EXCEPTION', 'Resolve the receiving exception before recording receipt.');
  }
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
  manifest.manifest_status = 'VERIFYING';
  manifestItem.verification_status = 'VERIFIED_PRESENT';
  manifestItem.receiving_scanned_at = now;

  const prevStatus = parcel.current_parcel_status;
  const prevHolder = parcel.current_custody_holder_id;
  parcel.current_parcel_status = 'RECEIVED';
  parcel.current_custody_branch_id = manifest.destination_branch_id;
  queueNotification({ parcel_id: parcel.parcel_id, event_type: 'DESTINATION_RECEIVED', recipient_phone: parcel.sender_phone,
    raw_message: 'Platinum Courier: Parcel ' + parcel.tracking_reference + ' has been received at ' +
      (db.branches.find(branch => branch.branch_id === manifest.destination_branch_id)?.branch_name ?? 'the destination branch') + '.' });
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
