import { databaseRoute } from '@/lib/server/db';
import { NextRequest } from 'next/server';
import { authenticateRequest } from '@/lib/server/auth';
import { canAccessManifest, canAccessParcel, db } from '@/lib/server/db';
import { authFailureResponse, jsonSuccess } from '@/lib/server/http';

// GET /api/v1/reports/branch-dashboard
async function handleGET(req: NextRequest) {
  const authRes = await authenticateRequest(req);
  if (!authRes.ok) return authFailureResponse(authRes);

  const { auth, activeBranchId } = authRes;
  const isGlobal = auth.role === 'SYS_ADMIN' || auth.role === 'HO_ADMIN';

  const branchParcels = db.parcels.filter(p => canAccessParcel(p, activeBranchId, auth.role));
  const branchManifests = db.manifests.filter(m => canAccessManifest(m, activeBranchId, auth.role));
  const branchPayments = db.payment_transactions.filter(
    pt => (isGlobal || pt.branch_id === activeBranchId) && pt.payment_status === 'PAID'
  );
  const openDiscrepancies = db.discrepancy_records.filter(
    d => (isGlobal || d.reporting_branch_id === activeBranchId) && d.discrepancy_status === 'OPEN_INVESTIGATION'
  );

  const totalRevenueZmw = Number(
    branchPayments.reduce((sum, p) => sum + p.total_amount_zmw, 0).toFixed(2)
  );

  return jsonSuccess({
    branch_id: activeBranchId,
    scope: isGlobal ? 'GLOBAL_NETWORK' : 'BRANCH_ISOLATED',
    parcel_metrics: {
      total_visible: branchParcels.length,
      registered_unpaid: branchParcels.filter(p => p.current_parcel_status === 'REGISTERED').length,
      ready_for_dispatch: branchParcels.filter(p => p.current_parcel_status === 'READY_FOR_DISPATCH').length,
      in_transit: branchParcels.filter(p =>
        ['MANIFESTED', 'DISPATCHED', 'IN_TRANSIT', 'ARRIVED_AT_BRANCH'].includes(p.current_parcel_status)
      ).length,
      awaiting_collection: branchParcels.filter(p => p.current_parcel_status === 'AWAITING_COLLECTION').length,
      collected: branchParcels.filter(p => p.current_parcel_status === 'COLLECTED').length,
      exceptions_damaged_or_missing: branchParcels.filter(p =>
        ['DAMAGED', 'MISSING'].includes(p.current_parcel_status)
      ).length
    },
    manifest_metrics: {
      open: branchManifests.filter(m => m.manifest_status === 'OPEN').length,
      dispatched: branchManifests.filter(m => m.manifest_status === 'DISPATCHED').length,
      arrived_or_verifying: branchManifests.filter(m =>
        ['ARRIVED', 'VERIFYING'].includes(m.manifest_status)
      ).length,
      closed: branchManifests.filter(m =>
        ['CLOSED_VERIFIED', 'DISCREPANT'].includes(m.manifest_status)
      ).length
    },
    financial_metrics: {
      paid_transactions_count: branchPayments.length,
      total_revenue_zmw: totalRevenueZmw,
      open_shifts: db.cashier_shifts.filter(
        s => (isGlobal || s.branch_id === activeBranchId) && s.shift_status === 'OPEN'
      ).length
    },
    open_discrepancies_count: openDiscrepancies.length,
    generated_at: new Date().toISOString()
  });
}

export const GET = databaseRoute(handleGET);
