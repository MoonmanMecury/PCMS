import { databaseRoute } from '@/lib/server/db';
import { NextRequest } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { authenticateRequest, verifyPassword } from '@/lib/server/auth';
import { db, logAudit } from '@/lib/server/db';
import { authFailureResponse, jsonError, jsonSuccess, parseJsonBody } from '@/lib/server/http';

interface ReconcilePayload {
  shift_id?: string;
  counted_cash_zmw?: number;
  counted_pos_zmw?: number;
  counted_momo_zmw?: number;
  manager_password_confirmation?: string;
  variance_justification?: string;
}

// POST /api/v1/finance/shifts/reconcile — WF-15, DEC-005, OVR-006
async function handlePOST(req: NextRequest) {
  const authRes = await authenticateRequest(req, ['COUNTER_CLERK', 'BRANCH_MGR', 'SYS_ADMIN']);
  if (!authRes.ok) return authFailureResponse(authRes);

  const { auth, activeBranchId } = authRes;
  const parsed = await parseJsonBody<ReconcilePayload>(req);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;

  const shift = body.shift_id
    ? db.cashier_shifts.find(s => s.shift_id === body.shift_id && s.branch_id === activeBranchId)
    : db.cashier_shifts.find(s => s.cashier_user_id === auth.userId && s.shift_status === 'OPEN');

  if (!shift) {
    return jsonError(404, 'SHIFT_NOT_FOUND', 'Open cashier shift not found for reconciliation.');
  }

  if (shift.shift_status !== 'OPEN') {
    return jsonError(409, 'SHIFT_ALREADY_CLOSED', `Shift is already in status '${shift.shift_status}'.`);
  }

  const countedCash = Number(body.counted_cash_zmw ?? 0);
  const countedPos = Number(body.counted_pos_zmw ?? 0);
  const countedMomo = Number(body.counted_momo_zmw ?? 0);

  if (!Number.isFinite(countedCash) || !Number.isFinite(countedPos) || !Number.isFinite(countedMomo)) {
    return jsonError(400, 'INVALID_COUNT_AMOUNTS', 'Counted totals must be valid numbers.');
  }

  // Compute expected totals from non-reversed payment transactions on this shift
  const shiftPayments = db.payment_transactions.filter(
    pt => pt.cashier_shift_id === shift.shift_id && pt.payment_status === 'PAID'
  );
  const expectedCash = Number(
    (
      shift.opening_float_zmw +
      shiftPayments
        .filter(p => p.payment_method === 'CASH')
        .reduce((sum, p) => sum + p.total_amount_zmw, 0)
    ).toFixed(2)
  );
  const expectedPos = Number(
    shiftPayments
      .filter(p => p.payment_method === 'POS_CARD')
      .reduce((sum, p) => sum + p.total_amount_zmw, 0)
      .toFixed(2)
  );
  const expectedMomo = Number(
    shiftPayments
      .filter(p => p.payment_method === 'MOBILE_MONEY')
      .reduce((sum, p) => sum + p.total_amount_zmw, 0)
      .toFixed(2)
  );

  const cashVariance = Number((countedCash - expectedCash).toFixed(2));
  const posVariance = Number((countedPos - expectedPos).toFixed(2));
  const momoVariance = Number((countedMomo - expectedMomo).toFixed(2));
  const netVariance = Number((cashVariance + posVariance + momoVariance).toFixed(2));

  // If variance != 0, require Branch Manager sign-off + justification (OVR-006)
  if (netVariance !== 0) {
    if (auth.role !== 'BRANCH_MGR' && auth.role !== 'SYS_ADMIN') {
      return jsonError(
        403,
        'VARIANCE_REQUIRES_MANAGER_APPROVAL',
        `Net variance of ZMW ${netVariance.toFixed(2)} detected. Branch Manager authorization is required (OVR-006).`,
        {
          expected: { cash: expectedCash, pos: expectedPos, momo: expectedMomo },
          counted: { cash: countedCash, pos: countedPos, momo: countedMomo },
          net_variance_zmw: netVariance
        }
      );
    }
    const mgrUser = db.users.find(u => u.user_id === auth.userId);
    if (!mgrUser || !body.manager_password_confirmation || !verifyPassword(body.manager_password_confirmation, mgrUser.password_hash)) {
      return jsonError(401, 'MANAGER_REAUTH_FAILED', 'Manager password confirmation required to approve variance (OVR-006).');
    }
    if (!body.variance_justification || body.variance_justification.trim().length < 10) {
      return jsonError(400, 'MISSING_VARIANCE_JUSTIFICATION', 'variance_justification (min 10 chars) is required when variance != 0.');
    }
  }

  const now = new Date().toISOString();
  shift.counted_cash_zmw = countedCash;
  shift.counted_pos_zmw = countedPos;
  shift.counted_momo_zmw = countedMomo;
  shift.expected_cash_zmw = expectedCash;
  shift.expected_pos_zmw = expectedPos;
  shift.expected_momo_zmw = expectedMomo;
  shift.cash_variance_zmw = netVariance;
  shift.closed_at = now;
  shift.shift_status = netVariance === 0 ? 'BALANCED' : 'VARIANCE_APPROVED';
  if (netVariance !== 0) {
    shift.variance_justification = body.variance_justification!.trim();
    shift.approved_by_manager_id = auth.userId;
  }

  const tradingDate = now.slice(0, 10);
  const existingDaily = db.daily_reconciliations.find(
    r => r.branch_id === activeBranchId && r.trading_date === tradingDate
  );

  const reconciliationId = existingDaily?.reconciliation_id || uuidv4();
  if (!existingDaily) {
    db.daily_reconciliations.push({
      reconciliation_id: reconciliationId,
      branch_id: activeBranchId,
      trading_date: tradingDate,
      authorizing_manager_id: auth.userId,
      total_revenue_zmw: Number((countedCash - shift.opening_float_zmw + countedPos + countedMomo).toFixed(2)),
      total_cash_zmw: countedCash,
      total_pos_zmw: countedPos,
      total_momo_zmw: countedMomo,
      net_variance_zmw: netVariance,
      variance_justification: shift.variance_justification,
      is_locked: true,
      sign_off_timestamp: now
    });
  }

  const audit = logAudit({
    acting_user_id: auth.userId,
    acting_role: auth.role,
    branch_id: activeBranchId,
    event_name: 'EVENT_DAILY_RECONCILIATION_CLOSED',
    entity_type: 'CASHIER_SHIFT',
    entity_id: shift.shift_id,
    override_type: netVariance !== 0 ? 'OVR-006' : undefined,
    justification_text: shift.variance_justification,
    details_jsonb: {
      expected_total: expectedCash + expectedPos + expectedMomo,
      counted_total: countedCash + countedPos + countedMomo,
      net_variance_zmw: netVariance
    }
  });

  return jsonSuccess({
    shift_id: shift.shift_id,
    reconciliation_id: reconciliationId,
    shift_status: shift.shift_status,
    expected: { cash_zmw: expectedCash, pos_zmw: expectedPos, momo_zmw: expectedMomo },
    counted: { cash_zmw: countedCash, pos_zmw: countedPos, momo_zmw: countedMomo },
    net_variance_zmw: netVariance,
    audit_event_id: audit.audit_id,
    closed_at: now
  });
}

export const POST = databaseRoute(handlePOST, true);
