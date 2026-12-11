import { NextRequest } from 'next/server';
import { authenticateRequest } from '@/lib/server/auth';
import { createBillingLedger } from '@/lib/server/billing-ledger';
import { databaseRoute, db } from '@/lib/server/db';
import { authFailureResponse, jsonError, jsonSuccess } from '@/lib/server/http';
import { triggerBillingAutomation, getBillingAutomationStatus } from '@/lib/server/billing-scheduler';

async function automationAccess(req: NextRequest) {
  const session = await authenticateRequest(req, ['SYS_ADMIN']);
  if (!session.ok) return authFailureResponse(session);
  const user = db.users.find(entry => entry.user_id === session.auth.userId)!;
  const platform = user.assigned_role === 'SYS_ADMIN' && user.user_id === 'u-admin' && !user.tenant_id;
  if (!platform) return jsonError(403, 'FORBIDDEN', 'Platform administrator required.');
  return { user, platform };
}

async function getAutomationStatus(req: NextRequest) {
  const access = await automationAccess(req);
  if (access instanceof Response) return access;
  
  const ledger = db.billing ?? createBillingLedger();
  const status = getBillingAutomationStatus(ledger);
  
  return jsonSuccess({ status });
}

async function triggerAutomation(req: NextRequest) {
  const access = await automationAccess(req);
  if (access instanceof Response) return access;
  
  const parsed = await req.json().catch(() => ({}));
  const type = parsed.type === 'monthly' ? 'monthly' : 'daily';
  
  const ledger = db.billing ??= createBillingLedger();
  const now = new Date().toISOString();
  const result = triggerBillingAutomation(ledger, now);
  (ledger.audit ??= []).push({ action: 'run_billing_cycle', actor: access.user.user_id, at: now, target: type });
  
  return jsonSuccess({ result, triggeredBy: access.user.user_id, type });
}

export const GET = databaseRoute(getAutomationStatus);
export const POST = databaseRoute(triggerAutomation, true);