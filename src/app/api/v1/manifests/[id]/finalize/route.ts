import { databaseRoute } from '@/lib/server/db';
import { NextRequest } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { authenticateRequest } from '@/lib/server/auth';
import { db, logAudit, logCustodyEvent } from '@/lib/server/db';
import { authFailureResponse, jsonError, jsonSuccess } from '@/lib/server/http';

// POST /api/v1/manifests/{id}/finalize — WF-06 & WF-11B finalize receiving & flag missing parcels
async function handlePOST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await authenticateRequest(req, ['RECEIVING_CLERK', 'BRANCH_MGR', 'SYS_ADMIN']);
  if (!authRes.ok) return authFailureResponse(authRes);

  const { auth, activeBranchId } = authRes;
  const { id } = await context.params;
  const lookup = decodeURIComponent(id).trim();

  const manifest = db.manifests.find(
    m => m.manifest_id === lookup || m.manifest_number.toUpperCase() === lookup.toUpperCase()
  );
  if (!manifest) {
    return jsonError(404, 'MANIFEST_NOT_FOUND', `Manifest '${lookup}' not found.`);
  }

  if (manifest.destination_branch_id !== activeBranchId && auth.role !== 'SYS_ADMIN') {
    return jsonError(403, 'BRANCH_ISOLATION_VIOLATION', 'Cannot finalize manifest belonging to another branch.');
  }

  if (manifest.manifest_status !== 'ARRIVED' && manifest.manifest_status !== 'VERIFYING') {
    return jsonError(
      409,
      'INVALID_MANIFEST_STATE',
      `Manifest cannot be finalized from status '${manifest.manifest_status}'.`
    );
  }

  const now = new Date().toISOString();
  const items = db.manifest_items.filter(mi => mi.manifest_id === manifest.manifest_id);

  let missingCount = 0;
  let damagedCount = 0;
  let verifiedCount = 0;

  for (const item of items) {
    if (item.verification_status === 'PENDING') {
      item.verification_status = 'FLAGGED_MISSING';
      missingCount += 1;

      const parcel = db.parcels.find(p => p.parcel_id === item.parcel_id);
      if (parcel) {
        const prevStatus = parcel.current_parcel_status;
        const prevHolder = parcel.current_custody_holder_id;
        parcel.current_parcel_status = 'MISSING';
        parcel.current_custody_holder_type = 'IN_TRANSIT_INVESTIGATION';
        parcel.current_custody_holder_id = `MISSING_ON_${manifest.manifest_number}`;
        parcel.updated_at = now;

        db.discrepancy_records.push({
          discrepancy_id: uuidv4(),
          parcel_id: parcel.parcel_id,
          manifest_id: manifest.manifest_id,
          reporting_branch_id: activeBranchId,
          reporting_user_id: auth.userId,
          discrepancy_type: 'MISSING_FROM_MANIFEST',
          narrative_notes: `Parcel ${parcel.tracking_reference} was manifested on ${manifest.manifest_number} but was not scanned during inbound verification.`,
          discrepancy_status: 'OPEN_INVESTIGATION',
          created_at: now
        });

        logCustodyEvent({
          parcel_id: parcel.parcel_id,
          previous_status: prevStatus,
          new_status: 'MISSING',
          transition_rule_id: 'TRN-011',
          previous_custody_holder: prevHolder,
          new_custody_holder: parcel.current_custody_holder_id,
          branch_id: activeBranchId,
          acting_user_id: auth.userId,
          acting_role: auth.role,
          related_entity_id: manifest.manifest_id
        });
      }
    } else if (item.verification_status === 'FLAGGED_DAMAGED') {
      damagedCount += 1;
    } else {
      verifiedCount += 1;
    }
  }

  manifest.manifest_status = missingCount > 0 || damagedCount > 0 ? 'DISCREPANT' : 'CLOSED_VERIFIED';
  manifest.closed_at = now;
  manifest.updated_at = now;

  logAudit({
    acting_user_id: auth.userId,
    acting_role: auth.role,
    branch_id: activeBranchId,
    event_name: 'EVENT_MANIFEST_FINALIZED',
    entity_type: 'MANIFEST',
    entity_id: manifest.manifest_number,
    details_jsonb: {
      final_status: manifest.manifest_status,
      verified_count: verifiedCount,
      missing_count: missingCount,
      damaged_count: damagedCount
    }
  });

  return jsonSuccess({
    manifest_id: manifest.manifest_id,
    manifest_number: manifest.manifest_number,
    final_status: manifest.manifest_status,
    driver_clearance_certificate: `CLR-${manifest.manifest_number.replace('MAN-', '')}`,
    summary: {
      total_manifested: items.length,
      verified_present: verifiedCount,
      flagged_missing: missingCount,
      flagged_damaged: damagedCount
    },
    closed_at: now
  });
}

export const POST = databaseRoute(handlePOST, true);
