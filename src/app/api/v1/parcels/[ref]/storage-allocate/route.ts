import { databaseRoute } from '@/lib/server/db';
import { NextRequest } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { authenticateRequest, generateNumericOtp, generateSalt, hashOtp } from '@/lib/server/auth';
import { canAccessParcel, db, logAudit, logCustodyEvent } from '@/lib/server/db';
import { authFailureResponse, jsonError, jsonSuccess, parseJsonBody } from '@/lib/server/http';
import { queueNotification } from '@/lib/server/sms-gateway';

// POST /api/v1/parcels/{ref}/storage-allocate — WF-07, TRN-007/008, DEC-015
async function handlePOST(
  req: NextRequest,
  context: { params: Promise<{ ref: string }> }
) {
  const authRes = await authenticateRequest(req, ['RECEIVING_CLERK', 'BRANCH_MGR', 'SYS_ADMIN']);
  if (!authRes.ok) return authFailureResponse(authRes);

  const { auth, activeBranchId } = authRes;
  const { ref } = await context.params;
  const lookup = decodeURIComponent(ref).trim();

  const parsed = await parseJsonBody<{ storage_location_code?: string }>(req);
  if (!parsed.ok) return parsed.response;

  const binCode = parsed.body.storage_location_code?.trim().toUpperCase();
  if (!binCode) {
    return jsonError(400, 'MISSING_STORAGE_BIN', 'storage_location_code (e.g. RACK-B-04) is required.');
  }

  const parcel = db.parcels.find(
    p => p.tracking_reference.toUpperCase() === lookup.toUpperCase() || p.parcel_id === lookup
  );
  if (!parcel) {
    return jsonError(404, 'PARCEL_NOT_FOUND', `Parcel '${lookup}' not found.`);
  }

  if (!canAccessParcel(parcel, activeBranchId, auth.role) ||
    (parcel.current_custody_branch_id !== activeBranchId || parcel.destination_branch_id !== activeBranchId)) {
    return jsonError(403, 'BRANCH_ISOLATION_VIOLATION', 'Parcel does not belong to your branch.');
  }

  if (parcel.current_parcel_status !== 'RECEIVED' && parcel.current_parcel_status !== 'IN_STORAGE') {
    return jsonError(
      409,
      'INVALID_PARCEL_STATE',
      `Parcel must be in RECEIVED or IN_STORAGE state to allocate storage & generate OTP (current: ${parcel.current_parcel_status}).`
    );
  }

  const prevStatus = parcel.current_parcel_status;
  const prevHolder = parcel.current_custody_holder_id;
  const now = new Date();
  const configuredHours = Number(process.env.PCMS_COLLECTION_OTP_HOURS ?? 72);
  const hours = Number.isInteger(configuredHours) && configuredHours >= 1 && configuredHours <= 168 ? configuredHours : 72;
  const expiry = new Date(now.getTime() + hours * 3600 * 1000).toISOString();

  // Invalidate any prior active OTP records for this parcel
  for (const rec of db.otp_records) {
    if (rec.parcel_id === parcel.parcel_id && !rec.is_used) {
      rec.is_used = true;
    }
  }

  // Generate CSPRNG 6-digit OTP and immediately salt-hash (DEC-015: never store plaintext OTP)
  const rawOtp = generateNumericOtp();
  const salt = generateSalt();
  const hashedOtp = hashOtp(rawOtp, salt);

  const otpRecordId = uuidv4();
  db.otp_records.push({
    otp_id: otpRecordId,
    parcel_id: parcel.parcel_id,
    hashed_otp: hashedOtp,
    salt,
    expiration_timestamp: expiry,
    failed_attempts_count: 0,
    is_locked: false,
    is_used: false,
    regeneration_count: 0,
    dispatched_to_phone: parcel.recipient_phone,
    created_at: now.toISOString()
  });

  parcel.storage_location_code = binCode;
  parcel.current_parcel_status = 'AWAITING_COLLECTION';
  parcel.current_custody_holder_type = 'BRANCH_INVENTORY';
  parcel.current_custody_holder_id = binCode;
  parcel.updated_at = now.toISOString();

  logCustodyEvent({
    parcel_id: parcel.parcel_id,
    previous_status: prevStatus,
    new_status: 'AWAITING_COLLECTION',
    transition_rule_id: 'TRN-008',
    previous_custody_holder: prevHolder,
    new_custody_holder: binCode,
    sub_location_code: binCode,
    branch_id: activeBranchId,
    acting_user_id: auth.userId,
    acting_role: auth.role
  });

  // Never log plaintext OTP in audit logs
  logAudit({
    acting_user_id: auth.userId,
    acting_role: auth.role,
    branch_id: activeBranchId,
    event_name: 'EVENT_OTP_GENERATED',
    entity_type: 'PARCEL',
    entity_id: parcel.tracking_reference,
    details_jsonb: {
      otp_id: otpRecordId,
      bin_code: binCode,
      expires_at: expiry
    }
  });

  const destBranch = db.branches.find(b => b.branch_id === parcel.destination_branch_id);
  const notification = queueNotification({
    parcel_id: parcel.parcel_id,
    event_type: 'ARRIVAL_OTP',
    recipient_phone: parcel.recipient_phone,
    raw_message: `Platinum Courier: Your parcel ${parcel.tracking_reference} from ${parcel.sender_name} is ready for collection at ${destBranch?.branch_name || 'branch'}. Collection OTP: ${rawOtp}. Valid for ${hours} hours. Present the code to collection staff.`,
    otp_to_redact: rawOtp
  });

  return jsonSuccess({
    tracking_reference: parcel.tracking_reference,
    previous_status: prevStatus,
    new_status: parcel.current_parcel_status,
    storage_location_code: binCode,
    otp_id: otpRecordId,
    otp_expires_at: expiry,
    notification_id: notification.notification_id,
    notification_status: notification.delivery_status
  });
}

export const POST = databaseRoute(handlePOST, true);
