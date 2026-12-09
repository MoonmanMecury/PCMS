import { databaseRoute } from '@/lib/server/db';
import { NextRequest } from 'next/server';
import { authenticateRequest } from '@/lib/server/auth';
import { db, logAudit } from '@/lib/server/db';
import { authFailureResponse, jsonSuccess } from '@/lib/server/http';

// POST /api/v1/auth/logout
async function handlePOST(req: NextRequest) {
  const authRes = await authenticateRequest(req);
  if (!authRes.ok) return authFailureResponse(authRes);

  const { auth, activeBranchId } = authRes;
  db.revoked_jtis.add(auth.jti);
  if (db.active_sessions.get(auth.userId) === auth.jti) {
    db.active_sessions.delete(auth.userId);
  }

  logAudit({
    acting_user_id: auth.userId,
    acting_role: auth.role,
    branch_id: activeBranchId,
    event_name: 'EVENT_USER_LOGOUT',
    entity_type: 'USER',
    entity_id: auth.userId
  });

  return jsonSuccess({
    logged_out: true,
    timestamp: new Date().toISOString()
  });
}

export const POST = databaseRoute(handlePOST, true);
