// PCMS Backend — Authentication, JWT & RBAC Guard
// Implements DEC-004 (RBAC & Branch Isolation) and NFR-SES-002 (Single active session)

import { SignJWT, decodeJwt, jwtVerify } from 'jose';
import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { db, DbUser, UserRole } from './db';
import { billingSuspended } from './billing-ledger';

export { hashPassword, verifyPassword, generateNumericOtp, generateSalt, hashOtp, verifyOtpHash } from './crypto';

const JWT_EXPIRY = process.env.JWT_EXPIRATION || '15m';

function getSigningKey() {
  const secret = process.env.JWT_SECRET;
  if (process.env.NODE_ENV === 'production' && (!secret || Buffer.byteLength(secret) < 32)) {
    return null;
  }
  return new TextEncoder().encode(secret || 'pcms-dev-secret-key-minimum-32-characters-long!');
}

export function isAuthConfigured(): boolean {
  const pepper = process.env.OTP_PEPPER;
  return getSigningKey() !== null &&
    (process.env.NODE_ENV !== 'production' || (!!pepper && Buffer.byteLength(pepper) >= 32));
}

export interface AuthContext {
  userId: string;
  username: string;
  employeeNumber: string;
  fullName: string;
  role: UserRole;
  homeBranchId: string;
  jti: string;
}

export async function signAccessToken(user: DbUser): Promise<{ token: string; jti: string; expiresInSeconds: number }> {
  const key = getSigningKey();
  if (!key) throw new Error('JWT signing is not configured.');
  const jti = crypto.randomUUID();
  const token = await new SignJWT({
    username: user.username,
    employee_number: user.employee_number,
    full_name: user.full_name,
    role: user.assigned_role,
    home_branch_id: user.home_branch_id,
    jti
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.user_id)
    .setIssuedAt()
    .setExpirationTime(JWT_EXPIRY)
    .sign(key);

  const { exp, iat } = decodeJwt(token);
  return { token, jti, expiresInSeconds: Number(exp) - Number(iat) };
}

export async function verifyAccessToken(token: string): Promise<AuthContext | null> {
  const key = getSigningKey();
  if (!key || !isAuthConfigured()) return null;
  try {
    const { payload } = await jwtVerify(token, key, { algorithms: ['HS256'] });
    if (!payload.sub || !payload.role || !payload.home_branch_id || !payload.jti) {
      return null;
    }

    const userId = String(payload.sub);
    const jti = String(payload.jti);

    // Enforce single active session & logout revocation (NFR-SES-002)
    const activeJti = db.active_sessions.get(userId);
    if (activeJti !== jti) {
      return null;
    }
    if (db.revoked_jtis.has(jti)) {
      return null;
    }

    return {
      userId,
      username: String(payload.username || ''),
      employeeNumber: String(payload.employee_number || ''),
      fullName: String(payload.full_name || ''),
      role: payload.role as UserRole,
      homeBranchId: String(payload.home_branch_id),
      jti
    };
  } catch {
    return null;
  }
}

export type AuthResult =
  | { ok: true; auth: AuthContext; activeBranchId: string }
  | { ok: false; status: number; errorCode: string; message: string };

export async function authenticateRequest(
  req: NextRequest,
  allowedRoles?: UserRole[]
): Promise<AuthResult> {
  const header = req.headers.get('authorization');
  if (!header || !header.startsWith('Bearer ')) {
    return {
      ok: false,
      status: 401,
      errorCode: 'UNAUTHORIZED',
      message: 'Missing or malformed Authorization Bearer token.'
    };
  }

  const token = header.slice(7).trim();
  const auth = await verifyAccessToken(token);
  if (!auth) {
    return {
      ok: false,
      status: 401,
      errorCode: 'INVALID_OR_EXPIRED_TOKEN',
      message: 'Session token is invalid, expired, or has been revoked.'
    };
  }

  const user = db.users.find(u => u.user_id === auth.userId);
  if (!user || user.account_status !== 'ACTIVE') {
    return {
      ok: false,
      status: 403,
      errorCode: 'ACCOUNT_INACTIVE',
      message: 'User account is suspended, locked, or deactivated.'
    };
  }

  // Validate X-Branch-ID header against JWT branch claim (DEC-004)
  const requestedBranch = req.headers.get('x-branch-id');
  const isGlobal = auth.role === 'SYS_ADMIN' || auth.role === 'HO_ADMIN';
  if (requestedBranch && !isGlobal && requestedBranch !== auth.homeBranchId) {
    return {
      ok: false,
      status: 403,
      errorCode: 'BRANCH_ISOLATION_VIOLATION',
      message: 'X-Branch-ID does not match your authenticated home branch.'
    };
  }

  if (auth.role === 'DRIVER' && !['/api/v1/journeys', '/api/v1/auth/me', '/api/v1/auth/logout'].includes(req.nextUrl.pathname)) {
    return { ok: false, status: 403, errorCode: 'DRIVER_ACCESS', message: 'Driver access is limited to assigned journeys.' };
  }
  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(auth.role)) {
    return {
      ok: false,
      status: 403,
      errorCode: 'FORBIDDEN_ROLE',
      message: `Role '${auth.role}' is not authorized to perform this operation.`
    };
  }

  const activeBranchId =
    isGlobal && requestedBranch ? requestedBranch : auth.homeBranchId;

  const billing = db.billing;
  if (billing && user.tenant_id && req.method === 'POST' &&
    /^\/api\/v1\/(parcels|journeys|manifests|finance|returns|exceptions)(\/|$)/.test(req.nextUrl.pathname) &&
    billingSuspended(billing, user.tenant_id, new Date().toISOString())) {
    return { ok: false, status: 423, errorCode: 'BILLING_SUSPENDED',
      message: 'An overdue Platinum invoice is blocking operational changes. Open Settings → Billing to submit payment.' };
  }
  return { ok: true, auth, activeBranchId };
}

export function isGlobalRole(role: UserRole): boolean {
  return role === 'SYS_ADMIN' || role === 'HO_ADMIN';
}
