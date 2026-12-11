import { databaseRoute } from '@/lib/server/db';
import { NextRequest } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { authenticateRequest } from '@/lib/server/auth';
import { db, DbParcel, logAudit, logCustodyEvent, nextTrackingRef } from '@/lib/server/db';
import { calculateDimensions, calculatePricing } from '@/lib/tariff-calculator';
import {
  authFailureResponse,
  checkIdempotency,
  isValidZambianPhone,
  jsonError,
  jsonSuccess,
  parseJsonBody,
  storeIdempotencyResult
} from '@/lib/server/http';
import { queueNotification } from '@/lib/server/sms-gateway';

interface RegisterParcelPayload {
  destination_branch_id?: string;
  sender?: {
    full_name?: string;
    phone?: string;
    national_id?: string;
  };
  recipient?: {
    full_name?: string;
    phone?: string;
    physical_address?: string;
  };
  dimensions?: {
    actual_weight_kg?: number;
    length_cm?: number;
    width_cm?: number;
    height_cm?: number;
  };
  goods_description?: string;
  declared_value_zmw?: number;
  is_fragile?: boolean;
  is_perishable?: boolean;
  special_handling_notes?: string;
}

// POST /api/v1/parcels/register — FR-BOK-001..004, WF-01
async function handlePOST(req: NextRequest) {
  const authRes = await authenticateRequest(req, ['COUNTER_CLERK', 'BRANCH_MGR', 'SYS_ADMIN']);
  if (!authRes.ok) return authFailureResponse(authRes);

  const { auth, activeBranchId } = authRes;
  const idemScope = `POST:/api/v1/parcels/register:${auth.userId}`;
  const cached = checkIdempotency(req, idemScope);
  if (cached) return cached;

  const parsed = await parseJsonBody<RegisterParcelPayload>(req);
  if (!parsed.ok) return parsed.response;
  const concurrentReplay = checkIdempotency(req, idemScope);
  if (concurrentReplay) return concurrentReplay;

  const body = parsed.body;
  const destBranchId = body.destination_branch_id?.trim();

  if (!destBranchId) {
    return jsonError(400, 'MISSING_DESTINATION_BRANCH', 'destination_branch_id is required.');
  }

  const destBranch = db.branches.find(b => b.branch_id === destBranchId && b.is_active);
  if (!destBranch) {
    return jsonError(404, 'DESTINATION_BRANCH_NOT_FOUND', 'Target destination branch does not exist or is inactive.');
  }

  // BR-BOK-006: Self-routing prohibition
  if (destBranchId === activeBranchId) {
    return jsonError(
      422,
      'SELF_ROUTING_PROHIBITED',
      'Origin branch and destination branch cannot be identical (BR-BOK-006).'
    );
  }

  if (!body.sender?.full_name?.trim() || !isValidZambianPhone(body.sender?.phone)) {
    return jsonError(400, 'INVALID_SENDER', 'Sender full_name and valid Zambian mobile phone (+260/0...) are required.');
  }

  if (!body.recipient?.full_name?.trim() || !isValidZambianPhone(body.recipient?.phone)) {
    return jsonError(400, 'INVALID_RECIPIENT', 'Recipient full_name and valid Zambian mobile phone (+260/0...) are required for OTP.');
  }

  if (!body.goods_description?.trim()) {
    return jsonError(400, 'MISSING_DESCRIPTION', 'goods_description is mandatory.');
  }

  const dimsInput = body.dimensions;
  if (
    !dimsInput ||
    !(Number(dimsInput.actual_weight_kg) > 0) ||
    !(Number(dimsInput.length_cm) > 0) ||
    !(Number(dimsInput.width_cm) > 0) ||
    !(Number(dimsInput.height_cm) > 0)
  ) {
    return jsonError(400, 'INVALID_DIMENSIONS', 'Positive actual_weight_kg, length_cm, width_cm, and height_cm are required.');
  }

  const declaredValue = Math.max(0, Number(body.declared_value_zmw) || 0);
  const dims = calculateDimensions(
    Number(dimsInput.actual_weight_kg),
    Number(dimsInput.length_cm),
    Number(dimsInput.width_cm),
    Number(dimsInput.height_cm)
  );
  const pricing = calculatePricing(dims.chargeableWeightKg, declaredValue);

  const now = new Date().toISOString();
  const parcelId = uuidv4();
  const trackingReference = nextTrackingRef();

  const newParcel: DbParcel = {
    parcel_id: parcelId,
    tenant_id: db.users.find(user => user.user_id === auth.userId)?.tenant_id,
    tracking_reference: trackingReference,
    origin_branch_id: activeBranchId,
    destination_branch_id: destBranchId,
    current_custody_branch_id: activeBranchId,
    current_parcel_status: 'REGISTERED',
    current_custody_holder_type: 'BRANCH_INTAKE',
    current_custody_holder_id: auth.userId,
    sender_name: body.sender.full_name.trim(),
    sender_phone: body.sender.phone!.trim(),
    sender_national_id: body.sender.national_id?.trim(),
    recipient_name: body.recipient.full_name.trim(),
    recipient_phone: body.recipient.phone!.trim(),
    recipient_physical_address: body.recipient.physical_address?.trim(),
    description_of_goods: body.goods_description.trim(),
    declared_value_zmw: declaredValue,
    is_fragile: Boolean(body.is_fragile),
    is_perishable: Boolean(body.is_perishable),
    special_handling_notes: body.special_handling_notes?.trim(),
    is_proxy_collection: false,
    is_manager_override_release: false,
    booking_timestamp: now,
    created_at: now,
    updated_at: now,
    actual_weight_kg: dims.actualWeightKg,
    length_cm: dims.lengthCm,
    width_cm: dims.widthCm,
    height_cm: dims.heightCm,
    volumetric_weight_kg: dims.volumetricWeightKg,
    chargeable_weight_kg: dims.chargeableWeightKg,
    base_freight_zmw: pricing.baseFreightZmw,
    insurance_fee_zmw: pricing.insuranceFeeZmw,
    vat_tax_zmw: pricing.vatTaxZmw,
    total_amount_zmw: pricing.totalPayableZmw,
    payment_status: 'PENDING'
  };

  db.parcels.unshift(newParcel);

  logCustodyEvent({
    parcel_id: parcelId,
    new_status: 'REGISTERED',
    transition_rule_id: 'TRN-001',
    new_custody_holder: `BRANCH_INTAKE:${auth.employeeNumber}`,
    branch_id: activeBranchId,
    acting_user_id: auth.userId,
    acting_role: auth.role
  });

  logAudit({
    acting_user_id: auth.userId,
    acting_role: auth.role,
    branch_id: activeBranchId,
    event_name: 'EVENT_PARCEL_BOOKED',
    entity_type: 'PARCEL',
    entity_id: trackingReference,
    details_jsonb: {
      parcel_id: parcelId,
      chargeable_weight_kg: dims.chargeableWeightKg,
      total_amount_zmw: pricing.totalPayableZmw
    }
  });

  // Async SMS notification (never blocks booking transaction commit per NFR-REL-001)
  queueNotification({
    parcel_id: parcelId,
    event_type: 'BOOKING_CONFIRMATION',
    recipient_phone: newParcel.sender_phone,
    raw_message: `Platinum Courier: Parcel ${trackingReference} registered to ${destBranch.branch_name}. Total payable: ZMW ${pricing.totalPayableZmw.toFixed(2)}.`
  });

  const responsePayload = {
    parcel_id: parcelId,
    tracking_reference: trackingReference,
    current_status: newParcel.current_parcel_status,
    custody_holder: newParcel.current_custody_holder_type,
    calculations: {
      actual_weight_kg: dims.actualWeightKg,
      volumetric_weight_kg: dims.volumetricWeightKg,
      chargeable_weight_kg: dims.chargeableWeightKg,
      base_freight_zmw: pricing.baseFreightZmw,
      insurance_fee_zmw: pricing.insuranceFeeZmw,
      vat_tax_zmw: pricing.vatTaxZmw,
      total_payable_zmw: pricing.totalPayableZmw
    },
    waybill_label_url: `/api/v1/documents/waybill/${trackingReference}.pdf`,
    booking_timestamp: now
  };

  storeIdempotencyResult(req, idemScope, 201, responsePayload);
  return jsonSuccess(responsePayload, 201);
}

export const POST = databaseRoute(handlePOST, true);
