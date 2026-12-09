import { databaseRoute } from '@/lib/server/db';
import { NextRequest } from 'next/server';
import { authenticateRequest } from '@/lib/server/auth';
import { canAccessParcel, db, logAudit, logCustodyEvent } from '@/lib/server/db';
import { authFailureResponse, jsonError, jsonSuccess, parseJsonBody } from '@/lib/server/http';

interface ReturnAuthorizePayload {
  tracking_reference?: string;
  parcel_id?: string;
  rts_reason?: 'UNCOLLECTED_OVERDUE' | 'RECIPIENT_REFUSED' | 'UNREACHABLE_RECIPIENT' | 'DAMAGED_UNDELIVERABLE';
  notes?: string;
}

// POST /api/v1/returns/authorize — WF-13, TRN-016
async function handlePOST(req: NextRequest) {
  const authRes = await authenticateRequest(req, ['BRANCH_MGR', 'SYS_ADMIN', 'HO_ADMIN']);
  if (!authRes.ok) return authFailureResponse(authRes);

  const { auth, activeBranchId } = authRes;
  const parsed = await parseJsonBody<ReturnAuthorizePayload>(req);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;

  const lookup = body.tracking_reference?.trim() || body.parcel_id?.trim();
  if (!lookup || !body.rts_reason) {
    return jsonError(400, 'MISSING_RTS_FIELDS', 'tracking_reference (or parcel_id) and rts_reason are required.');
  }

  const parcel = db.parcels.find(
    p => p.tracking_reference.toUpperCase() === lookup.toUpperCase() || p.parcel_id === lookup
  );
  if (!parcel) {
    return jsonError(404, 'PARCEL_NOT_FOUND', `Parcel '${lookup}' not found.`);
  }

  if (!canAccessParcel(parcel, activeBranchId, auth.role)) {
    return jsonError(403, 'BRANCH_ISOLATION_VIOLATION', 'Parcel belongs to another branch.');
  }

  const eligibleStates = ['AWAITING_COLLECTION', 'OVERDUE', 'DAMAGED'];
  if (!eligibleStates.includes(parcel.current_parcel_status)) {
    return jsonError(
      409,
      'RTS_NOT_ELIGIBLE',
      `Return-to-Sender can only be initiated from AWAITING_COLLECTION, OVERDUE, or DAMAGED (current: ${parcel.current_parcel_status}).`
    );
  }

  const now = new Date().toISOString();
  const prevStatus = parcel.current_parcel_status;
  const prevHolder = parcel.current_custody_holder_id;

  parcel.current_parcel_status = 'RETURN_INITIATED';
  parcel.current_custody_holder_type = 'BRANCH_STAGING';
  parcel.current_custody_holder_id = `RTS-STAGING:${auth.employeeNumber}`;
  parcel.updated_at = now;

  // Invalidate any pending recipient OTPs
  for (const rec of db.otp_records) {
    if (rec.parcel_id === parcel.parcel_id && !rec.is_used) {
      rec.is_used = true;
    }
  }

  logCustodyEvent({
    parcel_id: parcel.parcel_id,
    previous_status: prevStatus,
    new_status: 'RETURN_INITIATED',
    transition_rule_id: 'TRN-016',
    previous_custody_holder: prevHolder,
    new_custody_holder: parcel.current_custody_holder_id,
    branch_id: activeBranchId,
    acting_user_id: auth.userId,
    acting_role: auth.role,
    justification_text: `${body.rts_reason}${body.notes ? ': ' + body.notes.trim() : ''}`
  });

  logAudit({
    acting_user_id: auth.userId,
    acting_role: auth.role,
    branch_id: activeBranchId,
    event_name: 'EVENT_RTS_AUTHORISED',
    entity_type: 'PARCEL',
    entity_id: parcel.tracking_reference,
    details_jsonb: { rts_reason: body.rts_reason, return_to_branch_id: parcel.origin_branch_id }
  });

  return jsonSuccess({
    tracking_reference: parcel.tracking_reference,
    previous_status: prevStatus,
    new_status: 'RETURN_INITIATED',
    return_destination_branch_id: parcel.origin_branch_id,
    rts_reason: body.rts_reason,
    timestamp: now
  });
}

export const POST = databaseRoute(handlePOST, true);
