import { databaseRoute, recordCollectedParcelCharge } from '@/lib/server/db';
import { NextRequest } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { authenticateRequest, verifyOtpHash } from '@/lib/server/auth';
import {
  canAccessParcel,
  db,
  IdDocumentType,
  logAudit,
  logCustodyEvent,
  nextReleaseReceiptNumber,
  ProxyRelationship
} from '@/lib/server/db';
import { authFailureResponse, jsonError, jsonSuccess, parseJsonBody } from '@/lib/server/http';
import { queueNotification } from '@/lib/server/sms-gateway';

const MAX_OTP_ATTEMPTS = 5;

interface CollectPayload {
  otp_code?: string;
  collector_name?: string;
  collector_phone?: string;
  is_proxy_collection?: boolean;
  recipient_id_type?: IdDocumentType;
  recipient_id_number?: string;
  proxy_details?: {
    full_name?: string;
    phone?: string;
    id_type?: IdDocumentType;
    id_number?: string;
    relationship_to_recipient?: ProxyRelationship;
  };
}

// POST /api/v1/parcels/{ref}/collect — FR-COL-001/002, DEC-003, DEC-011, WF-08/09
async function handlePOST(
  req: NextRequest,
  context: { params: Promise<{ ref: string }> }
) {
  const authRes = await authenticateRequest(req, ['COLLECTION_CLERK', 'BRANCH_MGR', 'SYS_ADMIN']);
  if (!authRes.ok) return authFailureResponse(authRes);

  const { auth, activeBranchId } = authRes;
  const { ref } = await context.params;
  const lookup = decodeURIComponent(ref).trim();

  const parsed = await parseJsonBody<CollectPayload>(req);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;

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

  if (parcel.current_parcel_status !== 'AWAITING_COLLECTION') {
    return jsonError(
      409,
      'PARCEL_NOT_AWAITING_COLLECTION',
      `Parcel is in status '${parcel.current_parcel_status}' and cannot be collected.`
    );
  }

  const isProxy = Boolean(body.is_proxy_collection);
  if (!body.otp_code || !/^\d{6}$/.test(body.otp_code.trim())) {
    return jsonError(400, 'INVALID_OTP_FORMAT', 'A 6-digit numeric otp_code is required.');
  }

  // Collect basic contact details for business accounts before verifying the OTP.
  const business = Boolean(parcel.tenant_id);
  const collectorName = business && typeof body.collector_name === 'string' ? body.collector_name.trim().slice(0, 100) : isProxy ? body.proxy_details?.full_name?.trim() : parcel.recipient_name;
  const collectorPhone = business && typeof body.collector_phone === 'string' ? body.collector_phone.trim() : isProxy ? body.proxy_details?.phone?.trim() : parcel.recipient_phone;
  const collectorIdType = business ? undefined : isProxy ? body.proxy_details?.id_type : body.recipient_id_type || 'NRC';
  const collectorIdNumber = business ? undefined : isProxy
    ? body.proxy_details?.id_number?.trim()
    : body.recipient_id_number?.trim();

  if (business && (!collectorName || !collectorPhone || !/^\+?[\d ()-]{7,20}$/.test(collectorPhone))) {
    return jsonError(400, 'INVALID_COLLECTOR_CONTACT', 'Enter the collector name and phone number.');
  }

  if (isProxy && auth.role !== 'BRANCH_MGR' && auth.role !== 'SYS_ADMIN') {
    return jsonError(403, 'PROXY_AUTHORIZATION_REQUIRED', 'A branch manager must authorize proxy handover.');
  }
  if (business && !isProxy) {
    const normalizePhone = (value: string) => value.replace(/[^0-9]/g, '').replace(/^0/, '260');
    const normalizeName = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase();
    if (normalizeName(collectorName!) !== normalizeName(parcel.recipient_name) ||
      normalizePhone(collectorPhone!) !== normalizePhone(parcel.recipient_phone)) {
      return jsonError(422, 'RECIPIENT_MISMATCH', 'Confirm the registered recipient or request an authorized proxy handover.');
    }
  }

  if (!business && isProxy && (!collectorName || !collectorPhone || !collectorIdType || !collectorIdNumber)) {
    return jsonError(
      400,
      'MISSING_PROXY_DETAILS',
      'Proxy collection requires full_name, phone, id_type, and id_number in proxy_details (DEC-011).'
    );
  }

  if (!business && !isProxy && !collectorIdNumber) {
    return jsonError(400, 'MISSING_ID_NUMBER', 'recipient_id_number is required for collection.');
  }

  // Find active OTP record
  const otpRecord = [...db.otp_records]
    .reverse()
    .find(r => r.parcel_id === parcel.parcel_id && !r.is_used);

  if (!otpRecord) {
    return jsonError(409, 'NO_ACTIVE_OTP', 'No active OTP record exists for this parcel.');
  }

  if (otpRecord.is_locked || otpRecord.failed_attempts_count >= MAX_OTP_ATTEMPTS) {
    return jsonError(
      423,
      'COLLECTION_LOCKED_MAX_ATTEMPTS',
      'Maximum 5 failed OTP attempts exceeded. Branch Manager emergency override (OVR-001) required.',
      { failed_attempts: otpRecord.failed_attempts_count, remaining_attempts: 0 }
    );
  }

  if (new Date(otpRecord.expiration_timestamp).getTime() < Date.now()) {
    return jsonError(401, 'OTP_EXPIRED', 'Collection OTP has expired. Please regenerate a new OTP.');
  }

  const valid = verifyOtpHash(body.otp_code.trim(), otpRecord.salt, otpRecord.hashed_otp);
  if (!valid) {
    otpRecord.failed_attempts_count += 1;
    if (otpRecord.failed_attempts_count >= MAX_OTP_ATTEMPTS) {
      otpRecord.is_locked = true;
    }
    const remaining = Math.max(0, MAX_OTP_ATTEMPTS - otpRecord.failed_attempts_count);

    logAudit({
      acting_user_id: auth.userId,
      acting_role: auth.role,
      branch_id: activeBranchId,
      event_name: 'EVENT_OTP_VERIFICATION_FAILED',
      entity_type: 'PARCEL',
      entity_id: parcel.tracking_reference,
      details_jsonb: {
        failed_attempts: otpRecord.failed_attempts_count,
        locked: otpRecord.is_locked
      }
    });

    return jsonError(
      401,
      'INVALID_COLLECTION_OTP',
      remaining > 0
        ? `Invalid OTP code entered. ${remaining} attempts remaining before parcel is locked.`
        : 'Invalid OTP code entered. Maximum attempts reached; parcel is now locked for manager override.',
      {
        failed_attempts: otpRecord.failed_attempts_count,
        remaining_attempts: remaining
      }
    );
  }

  // OTP verified! Release parcel & invalidate OTP
  const now = new Date().toISOString();
  otpRecord.is_used = true;

  const branch = db.branches.find(b => b.branch_id === activeBranchId);
  const releaseReceiptNo = nextReleaseReceiptNumber(branch?.branch_code || 'BRN');
  const prevStatus = parcel.current_parcel_status;
  const prevHolder = parcel.current_custody_holder_id;
  const newHolderType = isProxy ? 'RELEASED_PROXY' : 'RELEASED_CUSTOMER';

  parcel.current_parcel_status = 'COLLECTED';
  recordCollectedParcelCharge(parcel, now);
  parcel.current_custody_holder_type = newHolderType;
  parcel.current_custody_holder_id = collectorName!;
  parcel.is_proxy_collection = isProxy;
  parcel.updated_at = now;

  db.collection_records.push({
    collection_id: uuidv4(),
    parcel_id: parcel.parcel_id,
    release_receipt_number: releaseReceiptNo,
    collection_timestamp: now,
    collection_clerk_user_id: auth.userId,
    branch_id: activeBranchId,
    is_proxy_collection: isProxy,
    is_manager_override: false,
    collector_full_name: collectorName!,
    collector_id_type: collectorIdType,
    collector_id_number: collectorIdNumber,
    collector_phone: collectorPhone!,
    relationship_to_recipient: isProxy
      ? body.proxy_details?.relationship_to_recipient || 'OTHER'
      : 'SELF',
    created_at: now
  });

  logCustodyEvent({
    parcel_id: parcel.parcel_id,
    previous_status: prevStatus,
    new_status: 'COLLECTED',
    transition_rule_id: 'TRN-009',
    previous_custody_holder: prevHolder,
    new_custody_holder: `${newHolderType}:${collectorName}`,
    branch_id: activeBranchId,
    acting_user_id: auth.userId,
    acting_role: auth.role,
    related_entity_id: releaseReceiptNo
  });

  logAudit({
    acting_user_id: auth.userId,
    acting_role: auth.role,
    branch_id: activeBranchId,
    event_name: isProxy ? 'EVENT_PROXY_COLLECTION_COMPLETED' : 'EVENT_PARCEL_COLLECTED',
    entity_type: 'PARCEL',
    entity_id: parcel.tracking_reference,
    details_jsonb: {
      release_receipt_number: releaseReceiptNo,
      collector_name: collectorName,
      collector_id_type: collectorIdType,
      is_proxy: isProxy
    }
  });

  queueNotification({
    parcel_id: parcel.parcel_id,
    event_type: 'COLLECTION_CONFIRMATION',
    recipient_phone: parcel.sender_phone,
    raw_message: `Platinum Courier: Your parcel ${parcel.tracking_reference} was collected at ${branch?.branch_name || 'branch'} on ${now}.`
  });

  if (isProxy) {
    queueNotification({
      parcel_id: parcel.parcel_id,
      event_type: 'COLLECTION_CONFIRMATION',
      recipient_phone: parcel.recipient_phone,
      raw_message: `Notice: Parcel ${parcel.tracking_reference} was collected on your behalf by proxy ${collectorName} at ${branch?.branch_name || 'branch'}.`
    });
  }

  return jsonSuccess({
    tracking_reference: parcel.tracking_reference,
    previous_status: prevStatus,
    new_status: 'COLLECTED',
    custody_holder: newHolderType,
    release_receipt_number: releaseReceiptNo,
    release_voucher_url: `/api/v1/documents/release/${releaseReceiptNo}.pdf`,
    timestamp: now
  });
}

export const POST = databaseRoute(handlePOST, true);
