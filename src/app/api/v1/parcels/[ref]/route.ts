import { databaseRoute } from '@/lib/server/db';
import { NextRequest } from 'next/server';
import { authenticateRequest } from '@/lib/server/auth';
import { canAccessParcel, db } from '@/lib/server/db';
import { authFailureResponse, jsonError, jsonSuccess } from '@/lib/server/http';

// GET /api/v1/parcels/{ref}
async function handleGET(
  req: NextRequest,
  context: { params: Promise<{ ref: string }> }
) {
  const authRes = await authenticateRequest(req);
  if (!authRes.ok) return authFailureResponse(authRes);

  const { auth, activeBranchId } = authRes;
  const { ref } = await context.params;
  const lookup = decodeURIComponent(ref).trim();

  const parcel = db.parcels.find(
    p => p.tracking_reference.toUpperCase() === lookup.toUpperCase() || p.parcel_id.toUpperCase() === lookup.toUpperCase()
  );

  if (!parcel) {
    return jsonError(404, 'PARCEL_NOT_FOUND', `Parcel '${lookup}' was not found.`);
  }

  if (!canAccessParcel(parcel, activeBranchId, auth.role)) {
    return jsonError(403, 'BRANCH_ISOLATION_VIOLATION', 'Parcel belongs to another branch.');
  }

  const custodyHistory = db.custody_events.filter(e => e.parcel_id === parcel.parcel_id);
  const collectionRecord = db.collection_records.find(c => c.parcel_id === parcel.parcel_id) || null;

  return jsonSuccess({
    parcel,
    custody_history: custodyHistory,
    collection_record: collectionRecord
  });
}

export const GET = databaseRoute(handleGET);
