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

  if (manifest.destination_branch_id !== activeBranchId) {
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

  if (items.some(item => item.verification_status === 'PENDING')) {
    return jsonError(409, 'UNACCOUNTED_PARCELS', 'Scan each expected parcel or record its exception before closing receiving.');
  }
  const missingCount = items.filter(item => item.verification_status === 'FLAGGED_MISSING').length;
  const damagedCount = items.filter(item => item.verification_status === 'FLAGGED_DAMAGED').length;
  const verifiedCount = items.filter(item => item.verification_status === 'VERIFIED_PRESENT').length;
  const openExceptions = db.discrepancy_records.some(row => row.manifest_id === manifest.manifest_id && row.discrepancy_status === 'OPEN_INVESTIGATION');
  manifest.manifest_status = openExceptions || verifiedCount !== items.length ? 'DISCREPANT' : 'CLOSED_VERIFIED';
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
