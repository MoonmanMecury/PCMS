import { databaseRoute } from '@/lib/server/db';
import { NextRequest } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { authenticateRequest, generateNumericOtp, generateSalt, hashOtp } from '@/lib/server/auth';
import { canAccessParcel, db, logAudit } from '@/lib/server/db';
import { authFailureResponse, jsonError, jsonSuccess } from '@/lib/server/http';
import { queueNotification } from '@/lib/server/sms-gateway';

const MAX_REGENERATIONS = 3;

// POST /api/v1/parcels/{ref}/otp/regenerate — WF-08
async function handlePOST(
  req: NextRequest,
  context: { params: Promise<{ ref: string }> }
) {
  const authRes = await authenticateRequest(req, ['COLLECTION_CLERK', 'BRANCH_MGR', 'SYS_ADMIN']);
  if (!authRes.ok) return authFailureResponse(authRes);

  const { auth, activeBranchId } = authRes;
  const { ref } = await context.params;
  const lookup = decodeURIComponent(ref).trim();

  const parcel = db.parcels.find(
    p => p.tracking_reference.toUpperCase() === lookup.toUpperCase() || p.parcel_id === lookup
  );
  if (!parcel) {
    return jsonError(404, 'PARCEL_NOT_FOUND', `Parcel '${lookup}' not found.`);
  }

  if (!canAccessParcel(parcel, activeBranchId, auth.role)) {
    return jsonError(403, 'BRANCH_ISOLATION_VIOLATION', 'Parcel belongs to another branch.');
  }

  if (parcel.current_parcel_status !== 'AWAITING_COLLECTION') {
    return jsonError(
      409,
      'INVALID_PARCEL_STATE',
      `OTP regeneration requires AWAITING_COLLECTION state (current: ${parcel.current_parcel_status}).`
    );
  }

  const latestOtp = [...db.otp_records]
    .reverse()
    .find(r => r.parcel_id === parcel.parcel_id);

  if (latestOtp?.is_locked) {
    return jsonError(
      423,
      'OTP_LOCKED_REQUIRES_OVERRIDE',
      'Parcel OTP is locked due to 5 failed attempts. Branch Manager emergency override (OVR-001) is required.'
    );
  }

  const nextRegenCount = (latestOtp?.regeneration_count || 0) + 1;
  if (nextRegenCount > MAX_REGENERATIONS) {
    return jsonError(
      429,
      'MAX_OTP_REGENERATIONS_EXCEEDED',
      'Maximum 3 OTP regenerations exceeded. Escalate to Branch Manager override (OVR-001).'
    );
  }

  if (latestOtp && !latestOtp.is_used) {
    latestOtp.is_used = true;
  }

  const rawOtp = generateNumericOtp();
  const salt = generateSalt();
  const hashedOtp = hashOtp(rawOtp, salt);
  const now = new Date();
  const configuredHours = Number(process.env.PCMS_COLLECTION_OTP_HOURS ?? 72);
  const hours = Number.isInteger(configuredHours) && configuredHours >= 1 && configuredHours <= 168 ? configuredHours : 72;
  const expiry = new Date(now.getTime() + hours * 3600 * 1000).toISOString();
  const newOtpId = uuidv4();

  db.otp_records.push({
    otp_id: newOtpId,
    parcel_id: parcel.parcel_id,
    hashed_otp: hashedOtp,
    salt,
    expiration_timestamp: expiry,
    failed_attempts_count: 0,
    is_locked: false,
    is_used: false,
    regeneration_count: nextRegenCount,
    dispatched_to_phone: parcel.recipient_phone,
    created_at: now.toISOString()
  });

  logAudit({
    acting_user_id: auth.userId,
    acting_role: auth.role,
    branch_id: activeBranchId,
    event_name: 'EVENT_OTP_REGENERATED',
    entity_type: 'PARCEL',
    entity_id: parcel.tracking_reference,
    details_jsonb: { otp_id: newOtpId, regeneration_count: nextRegenCount }
  });

  const branch = db.branches.find(b => b.branch_id === activeBranchId);
  const ntf = queueNotification({
    parcel_id: parcel.parcel_id,
    event_type: 'ARRIVAL_OTP',
    recipient_phone: parcel.recipient_phone,
    raw_message: `Platinum Courier: Fresh Collection OTP for ${parcel.tracking_reference} at ${branch?.branch_name || 'branch'}: ${rawOtp}. Valid for ${hours} hours.`,
    otp_to_redact: rawOtp
  });

  return jsonSuccess({
    tracking_reference: parcel.tracking_reference,
    otp_id: newOtpId,
    regeneration_count: nextRegenCount,
    remaining_regenerations: MAX_REGENERATIONS - nextRegenCount,
    otp_expires_at: expiry,
    notification_id: ntf.notification_id
  });
}

export const POST = databaseRoute(handlePOST, true);
