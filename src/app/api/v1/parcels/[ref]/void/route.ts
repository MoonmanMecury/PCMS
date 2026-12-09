import { databaseRoute } from '@/lib/server/db';
import { NextRequest } from 'next/server';
import { authenticateRequest, verifyPassword } from '@/lib/server/auth';
import { canAccessParcel, db, logAudit, logCustodyEvent } from '@/lib/server/db';
import { authFailureResponse, jsonError, jsonSuccess, parseJsonBody } from '@/lib/server/http';
import { queueNotification } from '@/lib/server/sms-gateway';

interface VoidPayload {
  manager_password_confirmation?: string;
  cancellation_reason?: 'CUSTOMER_WITHDRAWAL' | 'DATA_ENTRY_ERROR' | 'PROHIBITED_GOODS_DISCOVERED';
  justification_text?: string;
}

// POST /api/v1/parcels/{ref}/void — WF-14, OVR-003, TCR-010
async function handlePOST(
  req: NextRequest,
  context: { params: Promise<{ ref: string }> }
) {
  const authRes = await authenticateRequest(req, ['BRANCH_MGR', 'SYS_ADMIN', 'HO_ADMIN']);
  if (!authRes.ok) return authFailureResponse(authRes);

  const { auth, activeBranchId } = authRes;
  const { ref } = await context.params;
  const lookup = decodeURIComponent(ref).trim();

  const parsed = await parseJsonBody<VoidPayload>(req);
  if (!parsed.ok) return parsed.response;

  const { manager_password_confirmation, cancellation_reason, justification_text } = parsed.body;
  const managerUser = db.users.find(u => u.user_id === auth.userId);
  if (!managerUser || !manager_password_confirmation || !verifyPassword(manager_password_confirmation, managerUser.password_hash)) {
    return jsonError(401, 'MANAGER_REAUTH_FAILED', 'Manager password confirmation failed.');
  }

  if (!cancellation_reason || !justification_text || justification_text.trim().length < 10) {
    return jsonError(400, 'INVALID_VOID_REASON', 'Valid cancellation_reason and justification_text (min 10 chars) are required.');
  }

  const parcel = db.parcels.find(
    p => p.tracking_reference.toUpperCase() === lookup.toUpperCase() || p.parcel_id === lookup
  );
  if (!parcel) {
    return jsonError(404, 'PARCEL_NOT_FOUND', `Parcel '${lookup}' not found.`);
  }

  if (!canAccessParcel(parcel, activeBranchId, auth.role)) {
    return jsonError(403, 'BRANCH_ISOLATION_VIOLATION', 'Cannot void parcel belonging to another branch.');
  }

  // TCR-010: Strictly allowed only before manifesting
  if (parcel.current_parcel_status !== 'REGISTERED' && parcel.current_parcel_status !== 'READY_FOR_DISPATCH') {
    return jsonError(
      409,
      'VOID_NOT_PERMITTED_IN_STATE',
      `Parcel is in status '${parcel.current_parcel_status}'. Voiding is permanently prohibited once manifested or dispatched.`
    );
  }

  const prevStatus = parcel.current_parcel_status;
  const prevHolder = parcel.current_custody_holder_id;
  const now = new Date().toISOString();

  // Financial reversal if already paid
  let refundedAmountZmw = 0;
  if (parcel.payment_status === 'PAID') {
    parcel.payment_status = 'REVERSED_REFUND';
    const payment = db.payment_transactions.find(pt => pt.parcel_id === parcel.parcel_id && pt.payment_status === 'PAID');
    if (payment) {
      payment.payment_status = 'REVERSED_REFUND';
      refundedAmountZmw = payment.total_amount_zmw;
    } else {
      refundedAmountZmw = parcel.total_amount_zmw;
    }
  }

  parcel.current_parcel_status = 'VOID';
  parcel.current_custody_holder_type = 'DISPOSED_AUTHORITY';
  parcel.current_custody_holder_id = `VOIDED:${auth.employeeNumber}`;
  parcel.updated_at = now;

  logCustodyEvent({
    parcel_id: parcel.parcel_id,
    previous_status: prevStatus,
    new_status: 'VOID',
    transition_rule_id: prevStatus === 'READY_FOR_DISPATCH' ? 'TRN-021' : 'TRN-020',
    previous_custody_holder: prevHolder,
    new_custody_holder: parcel.current_custody_holder_id,
    branch_id: activeBranchId,
    acting_user_id: auth.userId,
    acting_role: auth.role,
    justification_text: `${cancellation_reason}: ${justification_text.trim()}`
  });

  const audit = logAudit({
    acting_user_id: auth.userId,
    acting_role: auth.role,
    branch_id: activeBranchId,
    event_name: 'EVENT_BOOKING_VOIDED',
    entity_type: 'PARCEL',
    entity_id: parcel.tracking_reference,
    override_type: 'OVR-003',
    justification_text: justification_text.trim(),
    details_jsonb: {
      cancellation_reason,
      refunded_amount_zmw: refundedAmountZmw
    }
  });

  queueNotification({
    parcel_id: parcel.parcel_id,
    event_type: 'RETURN_NOTICE',
    recipient_phone: parcel.sender_phone,
    raw_message: `Platinum Courier: Booking ${parcel.tracking_reference} has been cancelled (${cancellation_reason}). Refund processed: ZMW ${refundedAmountZmw.toFixed(2)}.`
  });

  return jsonSuccess({
    tracking_reference: parcel.tracking_reference,
    previous_status: prevStatus,
    new_status: 'VOID',
    payment_status: parcel.payment_status,
    refunded_amount_zmw: refundedAmountZmw,
    audit_event_id: audit.audit_id,
    timestamp: now
  });
}

export const POST = databaseRoute(handlePOST, true);
