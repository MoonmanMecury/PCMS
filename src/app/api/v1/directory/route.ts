import { randomUUID } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { authenticateRequest, hashPassword } from '@/lib/server/auth';
import { databaseRoute, db, logAudit } from '@/lib/server/db';
import { authFailureResponse, jsonError, jsonSuccess, parseJsonBody } from '@/lib/server/http';
import { directoryRoles, type DirectoryRole } from '@/lib/directory';

async function access(req: NextRequest) {
  const result = await authenticateRequest(req, ['SYS_ADMIN', 'HO_ADMIN']);
  if (!result.ok) return authFailureResponse(result);
  const actor = db.users.find(user => user.user_id === result.auth.userId)!;
  const platform = actor.user_id === 'u-admin' && actor.assigned_role === 'SYS_ADMIN' && !actor.tenant_id;
  if (!platform && (!actor.tenant_id || actor.assigned_role !== 'HO_ADMIN')) {
    return jsonError(403, 'DIRECTORY_ACCESS', 'Directory administration requires an administrator.');
  }
  return { actor, platform, visible: (tenantId?: string) => platform || tenantId === actor.tenant_id };
}

async function readDirectory(req: NextRequest) {
  if (req.nextUrl.searchParams.get('view') === 'staff') {
    const result = await authenticateRequest(req, ['BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN']);
    if (!result.ok) return authFailureResponse(result);
    const actor = db.users.find(user => user.user_id === result.auth.userId)!;
    const platform = actor.user_id === 'u-admin' && actor.assigned_role === 'SYS_ADMIN' && !actor.tenant_id;
    const staff = db.users.filter(user => platform || (user.tenant_id === actor.tenant_id &&
      (actor.assigned_role === 'HO_ADMIN' || user.home_branch_id === result.activeBranchId)));
    const response = jsonSuccess(staff.map(user => ({
      id: user.user_id, fullName: user.full_name, username: user.username, employeeNumber: user.employee_number,
      role: user.assigned_role, homeBranchId: user.home_branch_id, mobilePhone: user.mobile_phone,
    })));
    response.headers.set('Cache-Control', 'no-store');
    return response;
  }

  if (req.nextUrl.searchParams.get('view') === 'dispatch') {
    const result = await authenticateRequest(req, ['DISPATCH_CLERK', 'BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN']);
    if (!result.ok) return authFailureResponse(result);
    const actor = db.users.find(user => user.user_id === result.auth.userId)!;
    const drivers = (db.drivers ?? []).filter(driver => driver.enabled &&
      driver.tenantId === actor.tenant_id && driver.branchId === result.activeBranchId);
    const response = jsonSuccess(drivers.map(({ id, name, phone, vehicle }) => ({ id, name, phone, vehicle })));
    response.headers.set('Cache-Control', 'no-store');
    return response;
  }
  const scope = await access(req);
  if (scope instanceof Response) return scope;
  const response = jsonSuccess({
    staff: db.users.filter(user => scope.visible(user.tenant_id) && directoryRoles.includes(user.assigned_role as DirectoryRole))
      .map(user => ({ id: user.user_id, name: user.full_name, username: user.username, phone: user.mobile_phone,
        branchId: user.home_branch_id, role: user.assigned_role, status: user.account_status, tenantId: user.tenant_id })),
    drivers: (db.drivers ?? []).filter(driver => scope.visible(driver.tenantId)),
    branches: db.branches.filter(branch => branch.is_active).map(branch => ({ id: branch.branch_id, name: branch.branch_name })),
    businesses: scope.platform ? db.billing?.tenants ?? [] : undefined,
  });
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const invalid = (message: string) => jsonError(422, 'DIRECTORY_INPUT', message);

async function writeDirectory(req: NextRequest) {
  const scope = await access(req);
  if (scope instanceof Response) return scope;
  const parsed = await parseJsonBody(req);
  if (!parsed.ok) return parsed.response;
  const { body } = parsed;
  const kind = body.kind;
  const id = text(body.id);
  const branchId = text(body.branchId);
  const name = text(body.name);
  const phone = text(body.phone);
  const enabled = body.enabled;
  const tenantId = scope.platform ? text(body.tenantId) || undefined : scope.actor.tenant_id;
  if ((kind !== 'staff' && kind !== 'driver') || !name || name.length > 100 || typeof enabled !== 'boolean' ||
    !db.branches.some(branch => branch.branch_id === branchId && branch.is_active) ||
    (phone && !/^\+?[\d ()-]{7,24}$/.test(phone)) || (kind === 'driver' && !phone)) {
    return invalid('Enter valid contact details, an active branch and account status.');
  }
  if (!id && tenantId && !db.billing?.tenants?.some(tenant => tenant.id === tenantId)) return invalid('Select an existing business.');
  const target = id || randomUUID();
  if (kind === 'staff') {
    const role = text(body.role) as DirectoryRole;
    const password = typeof body.password === 'string' ? body.password : '';
    const username = text(body.username).toLowerCase();
    if (!directoryRoles.includes(role)) return invalid('Select an operational staff role.');
    if ((!id || password) && (password.length < 12 || password.length > 128)) return invalid('Use a password of 12 to 128 characters.');
    if (id) {
      const user = db.users.find(item => item.user_id === id && scope.visible(item.tenant_id) &&
        directoryRoles.includes(item.assigned_role as DirectoryRole));
      if (!user) return jsonError(404, 'NOT_FOUND', 'Staff member unavailable.');
      const resetSession = user.assigned_role !== role || user.home_branch_id !== branchId ||
        (user.account_status === 'ACTIVE') !== enabled || !!password;
      Object.assign(user, { full_name: name, mobile_phone: phone, home_branch_id: branchId, assigned_role: role,
        account_status: enabled ? 'ACTIVE' : 'DEACTIVATED', failed_login_attempts: 0, locked_until: undefined });
      if (password) user.password_hash = hashPassword(password);
      if (resetSession) db.active_sessions.delete(user.user_id);
    } else {
      if (!/^[a-z0-9][a-z0-9_.-]{2,79}$/.test(username) || db.users.some(user => user.username.toLowerCase() === username)) {
        return invalid('Enter a unique username using letters, numbers, dots, dashes or underscores.');
      }
      db.users.push({ user_id: target, tenant_id: tenantId, username, full_name: name, mobile_phone: phone,
        home_branch_id: branchId, assigned_role: role, employee_number: 'STAFF-' + target.slice(0, 8),
        password_hash: hashPassword(password), account_status: enabled ? 'ACTIVE' : 'DEACTIVATED',
        failed_login_attempts: 0, created_at: new Date().toISOString() });
    }
  } else {
    const license = text(body.license);
    const vehicle = text(body.vehicle).toUpperCase();
    if (license.length > 60 || vehicle.length > 30) return invalid('Check the licence and vehicle registration lengths.');
    const details = { name, phone, branchId, license, vehicle, enabled };
    if (id) {
      const driver = db.drivers?.find(item => item.id === id && scope.visible(item.tenantId));
      if (!driver) return jsonError(404, 'NOT_FOUND', 'Driver unavailable.');
      Object.assign(driver, details);
    } else {
      (db.drivers ??= []).push({ id: target, tenantId, ...details });
    }
  }
  logAudit({ acting_user_id: scope.actor.user_id, acting_role: scope.actor.assigned_role, branch_id: branchId,
    event_name: id ? 'DIRECTORY_UPDATED' : 'DIRECTORY_CREATED', entity_type: kind.toUpperCase(), entity_id: target,
    details_jsonb: { enabled } });
  return jsonSuccess({ id: target }, id ? 200 : 201);
}

export const GET = databaseRoute(readDirectory);
export const POST = databaseRoute(writeDirectory, true);
