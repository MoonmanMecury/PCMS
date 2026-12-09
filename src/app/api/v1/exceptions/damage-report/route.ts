import { databaseRoute } from '@/lib/server/db';
import { NextRequest } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { authenticateRequest } from '@/lib/server/auth';
import {
  canAccessParcel,
  DamageCategory,
  db,
  logAudit,
  logCustodyEvent
} from '@/lib/server/db';
import { authFailureResponse, jsonError, jsonSuccess, parseJsonBody } from '@/lib/server/http';

interface DamageReportPayload {
  parcel_id?: string;
  tracking_reference?: string;
  manifest_id?: string;
  damage_category?: DamageCategory;
  severity_level?: 'COSMETIC' | 'MODERATE' | 'TOTAL_LOSS';
  narrative_notes?: string;
  quarantine_bin_code?: string;
}

// POST /api/v1/exceptions/damage-report — WF-11A, TRN-010
async function handlePOST(req: NextRequest) {
  const authRes = await authenticateRequest(req, ['RECEIVING_CLERK', 'BRANCH_MGR', 'SYS_ADMIN']);
  if (!authRes.ok) return authFailureResponse(authRes);

  const { auth, activeBranchId } = authRes;
  const parsed = await parseJsonBody<DamageReportPayload>(req);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;

  const lookup = body.tracking_reference?.trim() || body.parcel_id?.trim();
  if (!lookup || !body.damage_category || !body.narrative_notes?.trim()) {
    return jsonError(
      400,
      'MISSING_DAMAGE_FIELDS',
      'tracking_reference (or parcel_id), damage_category, and narrative_notes are required.'
    );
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

  const now = new Date().toISOString();
  const quarantineBin = body.quarantine_bin_code?.trim().toUpperCase() || 'QUARANTINE-BAY-01';
  const prevStatus = parcel.current_parcel_status;
  const prevHolder = parcel.current_custody_holder_id;

  parcel.current_parcel_status = 'DAMAGED';
  parcel.current_custody_holder_type = 'BRANCH_QUARANTINE';
  parcel.current_custody_holder_id = quarantineBin;
  parcel.storage_location_code = quarantineBin;
  parcel.updated_at = now;

  // Mark manifest item damaged if associated
  if (body.manifest_id) {
    const mi = db.manifest_items.find(
      item => item.manifest_id === body.manifest_id && item.parcel_id === parcel.parcel_id
    );
    if (mi) {
      mi.verification_status = 'FLAGGED_DAMAGED';
      mi.receiving_scanned_at = now;
    }
  }

  const discrepancyId = uuidv4();
  db.discrepancy_records.push({
    discrepancy_id: discrepancyId,
    parcel_id: parcel.parcel_id,
    manifest_id: body.manifest_id,
    reporting_branch_id: activeBranchId,
    reporting_user_id: auth.userId,
    discrepancy_type: 'DAMAGED_CARGO',
    damage_category: body.damage_category,
    severity_level: body.severity_level || 'MODERATE',
    narrative_notes: body.narrative_notes.trim(),
    quarantine_bin_code: quarantineBin,
    discrepancy_status: 'OPEN_INVESTIGATION',
    created_at: now
  });

  logCustodyEvent({
    parcel_id: parcel.parcel_id,
    previous_status: prevStatus,
    new_status: 'DAMAGED',
    transition_rule_id: 'TRN-010',
    previous_custody_holder: prevHolder,
    new_custody_holder: quarantineBin,
    sub_location_code: quarantineBin,
    branch_id: activeBranchId,
    acting_user_id: auth.userId,
    acting_role: auth.role,
    related_entity_id: discrepancyId,
    justification_text: `${body.damage_category}: ${body.narrative_notes.trim()}`
  });

  logAudit({
    acting_user_id: auth.userId,
    acting_role: auth.role,
    branch_id: activeBranchId,
    event_name: 'EVENT_DISCREPANCY_LOGGED',
    entity_type: 'PARCEL',
    entity_id: parcel.tracking_reference,
    details_jsonb: {
      discrepancy_id: discrepancyId,
      discrepancy_type: 'DAMAGED_CARGO',
      damage_category: body.damage_category,
      quarantine_bin_code: quarantineBin
    }
  });

  return jsonSuccess(
    {
      discrepancy_id: discrepancyId,
      tracking_reference: parcel.tracking_reference,
      new_status: 'DAMAGED',
      quarantine_bin_code: quarantineBin,
      timestamp: now
    },
    201
  );
}

export const POST = databaseRoute(handlePOST, true);
