import { databaseRoute } from '@/lib/server/db';
import { NextRequest } from 'next/server';
import { authenticateRequest } from '@/lib/server/auth';
import { db, logAudit, logCustodyEvent } from '@/lib/server/db';
import { authFailureResponse, jsonError, jsonSuccess, parseJsonBody } from '@/lib/server/http';

interface DispatchPayload {
  vehicle_registration?: string;
  carrier_type?: 'INTERNAL_FLEET' | 'THIRD_PARTY_CARRIER';
  driver_full_name?: string;
  driver_phone?: string;
  driver_id_number?: string;
  tamper_seal_number?: string;
}

// POST /api/v1/manifests/{id}/dispatch — WF-04, TRN-004 atomic dispatch sealing
async function handlePOST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await authenticateRequest(req, ['DISPATCH_CLERK', 'BRANCH_MGR', 'SYS_ADMIN']);
  if (!authRes.ok) return authFailureResponse(authRes);

  const { auth, activeBranchId } = authRes;
  const { id } = await context.params;
  const lookup = decodeURIComponent(id).trim();

  const parsed = await parseJsonBody<DispatchPayload>(req);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;

  if (
    !body.vehicle_registration?.trim() ||
    !body.driver_full_name?.trim() ||
    !body.driver_phone?.trim() ||
    !body.tamper_seal_number?.trim()
  ) {
    return jsonError(
      400,
      'MISSING_DISPATCH_CREDENTIALS',
      'vehicle_registration, driver_full_name, driver_phone, and tamper_seal_number are mandatory.'
    );
  }

  const manifest = db.manifests.find(
    m => m.manifest_id === lookup || m.manifest_number.toUpperCase() === lookup.toUpperCase()
  );
  if (!manifest) {
    return jsonError(404, 'MANIFEST_NOT_FOUND', `Manifest '${lookup}' not found.`);
  }

  if (manifest.origin_branch_id !== activeBranchId && auth.role !== 'SYS_ADMIN') {
    return jsonError(403, 'BRANCH_ISOLATION_VIOLATION', 'Cannot dispatch manifest from another branch.');
  }

  if (manifest.manifest_status !== 'OPEN' && manifest.manifest_status !== 'SEALED') {
    return jsonError(409, 'INVALID_MANIFEST_STATE', `Manifest is already '${manifest.manifest_status}'.`);
  }

  const items = db.manifest_items.filter(mi => mi.manifest_id === manifest.manifest_id);
  if (items.length === 0) {
    return jsonError(422, 'EMPTY_MANIFEST', 'Cannot seal and dispatch a manifest with zero parcels.');
  }

  const now = new Date().toISOString();
  const vehicleReg = body.vehicle_registration.trim().toUpperCase();
  const sealNo = body.tamper_seal_number.trim().toUpperCase();
  const driverName = body.driver_full_name.trim();

  manifest.manifest_status = 'DISPATCHED';
  manifest.vehicle_registration = vehicleReg;
  manifest.carrier_type = body.carrier_type || 'INTERNAL_FLEET';
  manifest.driver_full_name = driverName;
  manifest.driver_phone = body.driver_phone.trim();
  manifest.driver_id_number = body.driver_id_number?.trim();
  manifest.tamper_seal_number = sealNo;
  manifest.dispatched_at = now;
  manifest.updated_at = now;

  // Atomic transition of all manifested parcels (TCR-005 / TRN-004)
  for (const item of items) {
    const parcel = db.parcels.find(p => p.parcel_id === item.parcel_id);
    if (parcel) {
      const prevHolder = parcel.current_custody_holder_id;
      parcel.current_parcel_status = 'DISPATCHED';
      parcel.current_custody_holder_type = 'IN_TRANSIT_CARRIER';
      parcel.current_custody_holder_id = `${driverName} (${vehicleReg})`;
      parcel.updated_at = now;

      logCustodyEvent({
        parcel_id: parcel.parcel_id,
        previous_status: 'MANIFESTED',
        new_status: 'DISPATCHED',
        transition_rule_id: 'TRN-004',
        previous_custody_holder: prevHolder,
        new_custody_holder: parcel.current_custody_holder_id,
        branch_id: activeBranchId,
        acting_user_id: auth.userId,
        acting_role: auth.role,
        related_entity_id: manifest.manifest_id
      });
    }
  }

  logAudit({
    acting_user_id: auth.userId,
    acting_role: auth.role,
    branch_id: activeBranchId,
    event_name: 'EVENT_MANIFEST_DISPATCHED',
    entity_type: 'MANIFEST',
    entity_id: manifest.manifest_number,
    details_jsonb: {
      vehicle_registration: vehicleReg,
      driver_full_name: driverName,
      tamper_seal_number: sealNo,
      parcel_count: items.length
    }
  });

  return jsonSuccess({
    manifest_id: manifest.manifest_id,
    manifest_number: manifest.manifest_number,
    manifest_status: manifest.manifest_status,
    dispatched_parcels_count: items.length,
    tamper_seal_number: sealNo,
    dispatched_at: now
  });
}

export const POST = databaseRoute(handlePOST, true);
