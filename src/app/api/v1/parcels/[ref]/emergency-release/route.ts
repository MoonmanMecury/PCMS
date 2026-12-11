import { databaseRoute, recordCollectedParcelCharge } from '@/lib/server/db';
import { NextRequest } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { authenticateRequest, verifyPassword } from '@/lib/server/auth';
import {
  canAccessParcel,
  db,
  IdDocumentType,
  logAudit,
  logCustodyEvent,
  nextReleaseReceiptNumber
} from '@/lib/server/db';
import { authFailureResponse, jsonError, jsonSuccess, parseJsonBody } from '@/lib/server/http';
import { queueNotification } from '@/lib/server/sms-gateway';

interface EmergencyReleasePayload {
  manager_password_confirmation?: string;
  recipient_id_type?: IdDocumentType;
  recipient_id_number?: string;
  collector_name?: string;
  collector_phone?: string;
  override_justification?: string;
}

// POST /api/v1/parcels/{ref}/emergency-release — FR-COL-003, OVR-001, DEC-010, WF-10
async function handlePOST(
  req: NextRequest,
  context: { params: Promise<{ ref: string }> }
) {
  // Strictly BRANCH_MGR (or SYS_ADMIN for global support)
  const authRes = await authenticateRequest(req, ['BRANCH_MGR', 'SYS_ADMIN']);
  if (!authRes.ok) return authFailureResponse(authRes);

  const { auth, activeBranchId } = authRes;
  const { ref } = await context.params;
  const lookup = decodeURIComponent(ref).trim();

  const parsed = await parseJsonBody<EmergencyReleasePayload>(req);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;

  const managerUser = db.users.find(u => u.user_id === auth.userId);
  if (
    !managerUser ||
    !body.manager_password_confirmation ||
    !verifyPassword(body.manager_password_confirmation, managerUser.password_hash)
  ) {
    return jsonError(401, 'MANAGER_REAUTH_FAILED', 'Manager password re-authentication failed.');
  }

  if (!body.override_justification || body.override_justification.trim().length < 20) {
    return jsonError(
      400,
      'INSUFFICIENT_JUSTIFICATION',
      'override_justification must be at least 20 characters explaining why OTP was bypassed.'
    );
  }

  const parcel = db.parcels.find(
    p => p.tracking_reference.toUpperCase() === lookup.toUpperCase() || p.parcel_id === lookup
  );
  if (!parcel) {
    return jsonError(404, 'PARCEL_NOT_FOUND', `Parcel '${lookup}' not found.`);
  }

  if (!canAccessParcel(parcel, activeBranchId, auth.role) ||
    (parcel.current_custody_branch_id !== activeBranchId || parcel.destination_branch_id !== activeBranchId)) {
    return jsonError(403, 'BRANCH_ISOLATION_VIOLATION', 'Parcel belongs to another branch.');
  }

  if (parcel.current_parcel_status !== 'AWAITING_COLLECTION' && parcel.current_parcel_status !== 'OVERDUE') {
    return jsonError(
      409,
      'INVALID_PARCEL_STATE',
      `Parcel is in status '${parcel.current_parcel_status}' and cannot undergo emergency collection release.`
    );
  }

  const business = Boolean(parcel.tenant_id);
  const collectorName = business && typeof body.collector_name === 'string' ? body.collector_name.trim().slice(0, 100) : parcel.recipient_name;
  const collectorPhone = business && typeof body.collector_phone === 'string' ? body.collector_phone.trim() : parcel.recipient_phone;
  if (business && (!collectorName || !/^\+?[\d ()-]{7,20}$/.test(collectorPhone))) {
    return jsonError(400, 'INVALID_COLLECTOR_CONTACT', 'Enter the collector name and phone number.');
  }
  const idNumber = !business && typeof body.recipient_id_number === 'string' ? body.recipient_id_number.trim() : undefined;
  if (!business && !idNumber) return jsonError(400, 'MISSING_ID_NUMBER', 'recipient_id_number is required.');

  const now = new Date().toISOString();
  const branch = db.branches.find(b => b.branch_id === activeBranchId);
  const releaseReceiptNo = nextReleaseReceiptNumber(branch?.branch_code || 'BRN');

  // Invalidate any pending OTP records
  for (const rec of db.otp_records) {
    if (rec.parcel_id === parcel.parcel_id && !rec.is_used) {
      rec.is_used = true;
    }
  }

  const prevStatus = parcel.current_parcel_status;
  const prevHolder = parcel.current_custody_holder_id;

  parcel.current_parcel_status = 'COLLECTED';
  recordCollectedParcelCharge(parcel, now);
  parcel.current_custody_holder_type = 'RELEASED_CUSTOMER';
  parcel.current_custody_holder_id = `${parcel.recipient_name} (OVR-001)`;
  parcel.is_manager_override_release = true;
  parcel.updated_at = now;

  db.collection_records.push({
    collection_id: uuidv4(),
    parcel_id: parcel.parcel_id,
    release_receipt_number: releaseReceiptNo,
    collection_timestamp: now,
    collection_clerk_user_id: auth.userId,
    branch_id: activeBranchId,
    is_proxy_collection: false,
    is_manager_override: true,
    collector_full_name: collectorName,
    collector_id_type: business ? undefined : body.recipient_id_type || 'NRC',
    collector_id_number: idNumber,
    collector_phone: collectorPhone,
    relationship_to_recipient: 'SELF',
    override_justification: body.override_justification.trim(),
    approved_by_manager_id: auth.userId,
    created_at: now
  });

  logCustodyEvent({
    parcel_id: parcel.parcel_id,
    previous_status: prevStatus,
    new_status: 'COLLECTED',
    transition_rule_id: 'TRN-009',
    previous_custody_holder: prevHolder,
    new_custody_holder: `RELEASED_CUSTOMER:${parcel.recipient_name}:OVR-001`,
    branch_id: activeBranchId,
    acting_user_id: auth.userId,
    acting_role: auth.role,
    related_entity_id: releaseReceiptNo,
    justification_text: body.override_justification.trim()
  });

  const audit = logAudit({
    acting_user_id: auth.userId,
    acting_role: auth.role,
    branch_id: activeBranchId,
    event_name: 'EVENT_MANAGER_OVERRIDE_COLLECTION',
    entity_type: 'PARCEL',
    entity_id: parcel.tracking_reference,
    override_type: 'OVR-001',
    justification_text: body.override_justification.trim(),
    details_jsonb: {
      release_receipt_number: releaseReceiptNo,
      recipient_id_type: body.recipient_id_type || 'NRC',
      recipient_id_number: idNumber
    }
  });

  queueNotification({
    parcel_id: parcel.parcel_id,
    event_type: 'COLLECTION_CONFIRMATION',
    recipient_phone: parcel.recipient_phone,
    raw_message: `Security Notice: Your parcel ${parcel.tracking_reference} was released via Branch Manager Override at ${branch?.branch_name || 'branch'}.`
  });

  return jsonSuccess({
    tracking_reference: parcel.tracking_reference,
    new_status: 'COLLECTED',
    release_method: 'MANAGER_OVERRIDE',
    authorized_by_manager: auth.fullName,
    release_receipt_number: releaseReceiptNo,
    audit_event_id: audit.audit_id,
    voucher_watermark: 'AUTHORISED_BY_MANAGER_OVERRIDE',
    timestamp: now
  });
}

export const POST = databaseRoute(handlePOST, true);
