import { databaseRoute } from '@/lib/server/db';
import { NextRequest } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { authenticateRequest } from '@/lib/server/auth';
import {
  canAccessParcel,
  db,
  logAudit,
  logCustodyEvent,
  nextReceiptNumber,
  PaymentMethod
} from '@/lib/server/db';
import {
  authFailureResponse,
  checkIdempotency,
  jsonError,
  jsonSuccess,
  parseJsonBody,
  storeIdempotencyResult
} from '@/lib/server/http';
import { queueNotification } from '@/lib/server/sms-gateway';

interface PaymentPayload {
  parcel_id?: string;
  shift_id?: string;
  payment_method?: PaymentMethod;
  amount_tendered_zmw?: number;
  external_transaction_reference?: string;
}

// POST /api/v1/finance/payments — FR-FIN-001/002, BR-FIN-001/002, WF-02
async function handlePOST(req: NextRequest) {
  const authRes = await authenticateRequest(req, ['COUNTER_CLERK', 'BRANCH_MGR', 'SYS_ADMIN']);
  if (!authRes.ok) return authFailureResponse(authRes);

  const { auth, activeBranchId } = authRes;
  const idemScope = `POST:/api/v1/finance/payments:${auth.userId}`;
  const cached = checkIdempotency(req, idemScope);
  if (cached) return cached;

  const parsed = await parseJsonBody<PaymentPayload>(req);
  if (!parsed.ok) return parsed.response;
  const concurrentReplay = checkIdempotency(req, idemScope);
  if (concurrentReplay) return concurrentReplay;
  const body = parsed.body;
  if (!['CASH','MOBILE_MONEY','POS_CARD'].includes(body.payment_method || '')) {
    return jsonError(400, 'INVALID_PAYMENT_METHOD', 'Choose a supported payment method.');
  }

  if (!body.parcel_id || !body.payment_method) {
    return jsonError(400, 'MISSING_PAYMENT_FIELDS', 'parcel_id and payment_method are required.');
  }

  const parcel = db.parcels.find(
    p => p.parcel_id === body.parcel_id || p.tracking_reference === body.parcel_id
  );
  if (!parcel) {
    return jsonError(404, 'PARCEL_NOT_FOUND', 'Parcel not found.');
  }

  if (!canAccessParcel(parcel, activeBranchId, auth.role)) {
    return jsonError(403, 'BRANCH_ISOLATION_VIOLATION', 'Cannot record payment for another branch parcel.');
  }

  if (parcel.payment_status === 'PAID') {
    return jsonError(409, 'PARCEL_ALREADY_PAID', 'Parcel payment has already been settled.');
  }

  if (parcel.current_parcel_status !== 'REGISTERED') {
    return jsonError(
      409,
      'INVALID_PARCEL_STATE',
      `Payment can only be recorded for REGISTERED parcels (current: ${parcel.current_parcel_status}).`
    );
  }

  // Locate or require open cashier shift
  const shift = db.cashier_shifts.find(s =>
    s.branch_id === activeBranchId &&
    s.cashier_user_id === auth.userId &&
    s.shift_status === 'OPEN' &&
    (!body.shift_id || s.shift_id === body.shift_id)
  );

  if (!shift) {
    return jsonError(
      409,
      'NO_OPEN_CASHIER_SHIFT',
      'An OPEN cashier shift is required before collecting counter payments. Open a shift via POST /api/v1/finance/shifts/open.'
    );
  }

  const tendered = Number(body.amount_tendered_zmw);
  if (!Number.isFinite(tendered) || tendered < parcel.total_amount_zmw) {
    return jsonError(
      422,
      'INSUFFICIENT_TENDERED_AMOUNT',
      `Amount tendered (ZMW ${tendered || 0}) is less than payable total (ZMW ${parcel.total_amount_zmw.toFixed(2)}).`
    );
  }

  // BR-FIN-002: Enforce external transaction reference for MoMo / POS and 60-day uniqueness
  const extRef = body.external_transaction_reference?.trim();
  if (body.payment_method === 'MOBILE_MONEY' || body.payment_method === 'POS_CARD') {
    if (!extRef) {
      return jsonError(
        400,
        'MISSING_EXTERNAL_REFERENCE',
        `external_transaction_reference is mandatory for ${body.payment_method} payments.`
      );
    }
    const cutoff = Date.now() - 60 * 24 * 3600 * 1000;
    const duplicate = db.payment_transactions.find(
      pt =>
        pt.payment_status === 'PAID' &&
        pt.external_reference?.toUpperCase() === extRef.toUpperCase() &&
        new Date(pt.payment_timestamp).getTime() >= cutoff
    );
    if (duplicate) {
      return jsonError(
        409,
        'DUPLICATE_EXTERNAL_REFERENCE',
        `External transaction reference '${extRef}' was already used on receipt ${duplicate.receipt_number} within the past 60 days (BR-FIN-002).`
      );
    }
  }

  const now = new Date().toISOString();
  const branch = db.branches.find(b => b.branch_id === activeBranchId);
  const receiptNumber = nextReceiptNumber(branch?.branch_code || 'BRN');
  const paymentId = uuidv4();
  const changeGiven = Number((tendered - parcel.total_amount_zmw).toFixed(2));

  const receiptKey = uuidv4();
  db.payment_transactions.push({
    receipt_key: receiptKey,
    payment_id: paymentId,
    receipt_number: receiptNumber,
    parcel_id: parcel.parcel_id,
    cashier_shift_id: shift.shift_id,
    cashier_user_id: auth.userId,
    branch_id: activeBranchId,
    payment_method: body.payment_method,
    base_freight_zmw: parcel.base_freight_zmw,
    insurance_fee_zmw: parcel.insurance_fee_zmw,
    vat_tax_zmw: parcel.vat_tax_zmw,
    total_amount_zmw: parcel.total_amount_zmw,
    amount_tendered_zmw: tendered,
    change_given_zmw: changeGiven,
    external_reference: extRef,
    payment_status: 'PAID',
    payment_timestamp: now
  });

  if (body.payment_method === 'CASH') {
    shift.expected_cash_zmw = Number((shift.expected_cash_zmw + parcel.total_amount_zmw).toFixed(2));
  } else if (body.payment_method === 'POS_CARD') {
    shift.expected_pos_zmw = Number((shift.expected_pos_zmw + parcel.total_amount_zmw).toFixed(2));
  } else {
    shift.expected_momo_zmw = Number((shift.expected_momo_zmw + parcel.total_amount_zmw).toFixed(2));
  }

  parcel.payment_status = 'PAID';
  parcel.payment_method = body.payment_method;
  parcel.payment_reference = extRef;
  parcel.receipt_number = receiptNumber;
  parcel.current_parcel_status = 'READY_FOR_DISPATCH';
  parcel.current_custody_holder_type = 'BRANCH_STAGING';
  parcel.current_custody_holder_id = 'OUTBOUND-STAGING-BAY';
  parcel.updated_at = now;

  logCustodyEvent({
    parcel_id: parcel.parcel_id,
    previous_status: 'REGISTERED',
    new_status: 'READY_FOR_DISPATCH',
    transition_rule_id: 'TRN-002',
    previous_custody_holder: auth.userId,
    new_custody_holder: 'OUTBOUND-STAGING-BAY',
    branch_id: activeBranchId,
    acting_user_id: auth.userId,
    acting_role: auth.role,
    related_entity_id: receiptNumber
  });

  logAudit({
    acting_user_id: auth.userId,
    acting_role: auth.role,
    branch_id: activeBranchId,
    event_name: 'EVENT_PAYMENT_RECORDED',
    entity_type: 'PAYMENT',
    entity_id: receiptNumber,
    details_jsonb: {
      payment_id: paymentId,
      tracking_reference: parcel.tracking_reference,
      amount_zmw: parcel.total_amount_zmw,
      method: body.payment_method,
      external_reference: extRef
    }
  });

  queueNotification({
    parcel_id: parcel.parcel_id,
    event_type: 'PAYMENT_CONFIRMATION',
    recipient_phone: parcel.sender_phone,
    raw_message: `Platinum Courier: Payment received for ${parcel.tracking_reference} (Receipt ${receiptNumber}, ZMW ${parcel.total_amount_zmw.toFixed(2)}). Parcel staged for dispatch.`
  });

  const payload = {
    payment_id: paymentId,
    receipt_number: receiptNumber,
    parcel_tracking_ref: parcel.tracking_reference,
    parcel_status: parcel.current_parcel_status,
    payment_status: parcel.payment_status,
    change_given_zmw: changeGiven,
    receipt_key: receiptKey,
    receipt_pdf_url: `/api/v1/receipts/${receiptKey}/pdf`,
    timestamp: now
  };

  storeIdempotencyResult(req, idemScope, 200, payload);
  return jsonSuccess(payload, 200);
}

export const POST = databaseRoute(handlePOST, true);
