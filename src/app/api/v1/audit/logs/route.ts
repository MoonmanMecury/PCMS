import { databaseRoute } from '@/lib/server/db';
import { NextRequest } from 'next/server';
import { authenticateRequest } from '@/lib/server/auth';
import { db } from '@/lib/server/db';
import { authFailureResponse, jsonSuccess } from '@/lib/server/http';

// GET /api/v1/audit/logs — Branch-isolated or HQ audit trail query (DEC-014)
async function handleGET(req: NextRequest) {
  const authRes = await authenticateRequest(req, ['BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN']);
  if (!authRes.ok) return authFailureResponse(authRes);

  const { auth, activeBranchId } = authRes;
  const isGlobal = auth.role === 'SYS_ADMIN' || auth.role === 'HO_ADMIN';
  const eventFilter = req.nextUrl.searchParams.get('event_name')?.trim().toUpperCase();
  const limit = Math.min(200, Math.max(1, Number(req.nextUrl.searchParams.get('limit') || 50)));

  let logs = isGlobal
    ? [...db.audit_logs]
    : db.audit_logs.filter(l => l.branch_id === activeBranchId);

  if (eventFilter) {
    logs = logs.filter(l => l.event_name.toUpperCase() === eventFilter);
  }

  logs.sort((a, b) => b.audit_id - a.audit_id);

  return jsonSuccess(logs.slice(0, limit), 200, {
    total_matching: logs.length,
    returned: Math.min(logs.length, limit)
  });
}

export const GET = databaseRoute(handleGET);
