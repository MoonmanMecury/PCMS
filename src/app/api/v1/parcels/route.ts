import { databaseRoute } from '@/lib/server/db';
import { NextRequest } from 'next/server';
import { authenticateRequest } from '@/lib/server/auth';
import { canAccessParcel, db } from '@/lib/server/db';
import { authFailureResponse, jsonSuccess } from '@/lib/server/http';

// GET /api/v1/parcels — Branch-isolated parcel listing (DEC-004)
async function handleGET(req: NextRequest) {
  const authRes = await authenticateRequest(req);
  if (!authRes.ok) return authFailureResponse(authRes);

  const { auth, activeBranchId } = authRes;
  const statusFilter = req.nextUrl.searchParams.get('status')?.toUpperCase();
  const q = req.nextUrl.searchParams.get('q')?.trim().toLowerCase();

  let list = db.parcels.filter(p => canAccessParcel(p, activeBranchId, auth.role));

  if (statusFilter) {
    list = list.filter(p => p.current_parcel_status === statusFilter);
  }

  if (q) {
    list = list.filter(
      p =>
        p.tracking_reference.toLowerCase().includes(q) ||
        p.sender_name.toLowerCase().includes(q) ||
        p.recipient_name.toLowerCase().includes(q) ||
        p.recipient_phone.toLowerCase().includes(q)
    );
  }

  return jsonSuccess(list, 200, {
    count: list.length,
    branch_id: activeBranchId
  });
}

export const GET = databaseRoute(handleGET);
