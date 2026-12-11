import type { NextRequest } from 'next/server';
import { authenticateRequest } from '@/lib/server/auth';
import { databaseRoute, db, type DbNotificationRecord } from '@/lib/server/db';
import { authFailureResponse, jsonError, jsonSuccess, parseJsonBody } from '@/lib/server/http';

function visible(row: DbNotificationRecord, branch: string) {
  const parcel = db.parcels.find(p => p.parcel_id === row.parcel_id);
  return parcel && (parcel.origin_branch_id === branch || parcel.destination_branch_id === branch);
}

export const GET = databaseRoute(async (req: NextRequest) => {
  const session = await authenticateRequest(req, ['BRANCH_MGR', 'SYS_ADMIN']);
  if (!session.ok) return authFailureResponse(session);
  return jsonSuccess(db.notification_queue.filter(row => visible(row, session.activeBranchId))
    .map(row => ({ id: row.notification_id, parcelId: row.parcel_id, event: row.event_type, channel: row.channel ?? 'SMS',
      state: row.delivery_status, attempts: row.retry_attempts_count, lastAttempt: row.last_attempt_at, reason: row.error_code })));
});

export const POST = databaseRoute(async (req: NextRequest) => {
  const session = await authenticateRequest(req, ['BRANCH_MGR', 'SYS_ADMIN']);
  if (!session.ok) return authFailureResponse(session);
  const parsed = await parseJsonBody(req);
  if (!parsed.ok) return parsed.response;
  const row = db.notification_queue.find(item => item.notification_id === parsed.body.id && visible(item, session.activeBranchId));
  if (!row) return jsonError(404, 'NOT_FOUND', 'Notification unavailable.');
  if (!['FAILED_RETRYING', 'FAILED_TERMINAL'].includes(row.delivery_status)) return jsonError(409, 'NOT_FAILED', 'Only failed notifications can be requeued.');
  row.delivery_status = 'QUEUED';
  return jsonSuccess({ id: row.notification_id, state: row.delivery_status });
}, true);
