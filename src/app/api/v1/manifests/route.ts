import { databaseRoute } from '@/lib/server/db';
import { NextRequest } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { authenticateRequest } from '@/lib/server/auth';
import { canAccessManifest, db, logAudit, nextManifestNumber } from '@/lib/server/db';
import { authFailureResponse, jsonError, jsonSuccess, parseJsonBody } from '@/lib/server/http';

// GET /api/v1/manifests — Branch-isolated manifest listing (DEC-004)
async function handleGET(req: NextRequest) {
  const authRes = await authenticateRequest(req);
  if (!authRes.ok) return authFailureResponse(authRes);

  const { auth, activeBranchId } = authRes;
  const statusFilter = req.nextUrl.searchParams.get('status')?.toUpperCase();

  let list = db.manifests.filter(m => canAccessManifest(m, activeBranchId, auth.role));
  if (statusFilter) {
    list = list.filter(m => m.manifest_status === statusFilter);
  }

  return jsonSuccess(list, 200, { count: list.length, branch_id: activeBranchId });
}

// POST /api/v1/manifests — Create single-leg outbound manifest (DEC-001, WF-03)
async function handlePOST(req: NextRequest) {
  const authRes = await authenticateRequest(req, ['DISPATCH_CLERK', 'BRANCH_MGR', 'SYS_ADMIN']);
  if (!authRes.ok) return authFailureResponse(authRes);

  const { auth, activeBranchId } = authRes;
  const parsed = await parseJsonBody<{
    destination_branch_id?: string;
    manifest_type?: 'STANDARD' | 'RETURN' | 'TRANSSHIPMENT';
  }>(req);
  if (!parsed.ok) return parsed.response;

  const destBranchId = parsed.body.destination_branch_id?.trim();
  if (!destBranchId) {
    return jsonError(400, 'MISSING_DESTINATION_BRANCH', 'destination_branch_id is required.');
  }

  if (destBranchId === activeBranchId) {
    return jsonError(
      422,
      'SELF_ROUTING_PROHIBITED',
      'Origin branch and destination branch cannot be identical on a manifest (DEC-001).'
    );
  }

  const originBranch = db.branches.find(b => b.branch_id === activeBranchId);
  const destBranch = db.branches.find(b => b.branch_id === destBranchId && b.is_active);
  if (!originBranch || !destBranch) {
    return jsonError(404, 'BRANCH_NOT_FOUND', 'Origin or destination branch does not exist.');
  }

  const now = new Date().toISOString();
  const manifestId = uuidv4();
  const manifestNumber = nextManifestNumber(originBranch.branch_code, destBranch.branch_code);

  const newManifest = {
    manifest_id: manifestId,
    manifest_number: manifestNumber,
    origin_branch_id: activeBranchId,
    destination_branch_id: destBranchId,
    manifest_type: parsed.body.manifest_type || ('STANDARD' as const),
    manifest_status: 'OPEN' as const,
    created_by_user_id: auth.userId,
    total_parcels_count: 0,
    total_weight_kg: 0,
    created_at: now,
    updated_at: now
  };

  db.manifests.unshift(newManifest);

  logAudit({
    acting_user_id: auth.userId,
    acting_role: auth.role,
    branch_id: activeBranchId,
    event_name: 'EVENT_MANIFEST_CREATED',
    entity_type: 'MANIFEST',
    entity_id: manifestNumber,
    details_jsonb: { manifest_id: manifestId, destination_branch_id: destBranchId }
  });

  return jsonSuccess(newManifest, 201);
}

export const GET = databaseRoute(handleGET);

export const POST = databaseRoute(handlePOST, true);
