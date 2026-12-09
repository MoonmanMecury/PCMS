import { databaseRoute } from '@/lib/server/db';
import { NextRequest } from 'next/server';
import { authenticateRequest } from '@/lib/server/auth';
import { db } from '@/lib/server/db';
import { authFailureResponse, jsonSuccess } from '@/lib/server/http';

// GET /api/v1/auth/me
async function handleGET(req: NextRequest) {
  const authRes = await authenticateRequest(req);
  if (!authRes.ok) return authFailureResponse(authRes);

  const { auth, activeBranchId } = authRes;
  const branch = db.branches.find(b => b.branch_id === activeBranchId);

  return jsonSuccess({
    user_id: auth.userId,
    username: auth.username,
    employee_number: auth.employeeNumber,
    full_name: auth.fullName,
    role: auth.role,
    home_branch_id: auth.homeBranchId,
    active_branch_id: activeBranchId,
    active_branch_code: branch?.branch_code,
    active_branch_name: branch?.branch_name
  });
}

export const GET = databaseRoute(handleGET);
