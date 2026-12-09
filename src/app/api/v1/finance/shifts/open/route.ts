import { databaseRoute } from '@/lib/server/db';
import { NextRequest } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { authenticateRequest } from '@/lib/server/auth';
import { db, logAudit } from '@/lib/server/db';
import { authFailureResponse, jsonError, jsonSuccess, parseJsonBody } from '@/lib/server/http';

// GET /api/v1/finance/shifts/open — Fetch current user's open shift (if any)
async function handleGET(req: NextRequest) {
  const authRes = await authenticateRequest(req, ['COUNTER_CLERK', 'BRANCH_MGR', 'SYS_ADMIN']);
  if (!authRes.ok) return authFailureResponse(authRes);

  const { auth, activeBranchId } = authRes;
  const openShift = db.cashier_shifts.find(
    s => s.cashier_user_id === auth.userId && s.branch_id === activeBranchId && s.shift_status === 'OPEN'
  );

  return jsonSuccess({ open_shift: openShift || null });
}

// POST /api/v1/finance/shifts/open — Open a new cashier drawer shift
async function handlePOST(req: NextRequest) {
  const authRes = await authenticateRequest(req, ['COUNTER_CLERK', 'BRANCH_MGR', 'SYS_ADMIN']);
  if (!authRes.ok) return authFailureResponse(authRes);

  const { auth, activeBranchId } = authRes;
  const parsed = await parseJsonBody<{ opening_float_zmw?: number }>(req);
  const openingFloat = parsed.ok ? Math.max(0, Number(parsed.body.opening_float_zmw) || 0) : 0;

  const existingOpen = db.cashier_shifts.find(
    s => s.cashier_user_id === auth.userId && s.shift_status === 'OPEN'
  );
  if (existingOpen) {
    return jsonError(
      409,
      'SHIFT_ALREADY_OPEN',
      `Cashier already has an open shift (${existingOpen.shift_id}). Reconcile it before opening another.`
    );
  }

  const now = new Date().toISOString();
  const shiftId = uuidv4();
  const shift = {
    shift_id: shiftId,
    branch_id: activeBranchId,
    cashier_user_id: auth.userId,
    opened_at: now,
    opening_float_zmw: openingFloat,
    counted_cash_zmw: 0,
    counted_pos_zmw: 0,
    counted_momo_zmw: 0,
    expected_cash_zmw: openingFloat,
    expected_pos_zmw: 0,
    expected_momo_zmw: 0,
    cash_variance_zmw: 0,
    shift_status: 'OPEN' as const
  };

  db.cashier_shifts.push(shift);

  logAudit({
    acting_user_id: auth.userId,
    acting_role: auth.role,
    branch_id: activeBranchId,
    event_name: 'EVENT_CASHIER_SHIFT_OPENED',
    entity_type: 'CASHIER_SHIFT',
    entity_id: shiftId,
    details_jsonb: { opening_float_zmw: openingFloat }
  });

  return jsonSuccess(shift, 201);
}

export const GET = databaseRoute(handleGET);

export const POST = databaseRoute(handlePOST, true);
