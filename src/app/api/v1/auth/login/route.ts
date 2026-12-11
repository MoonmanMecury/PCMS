import { databaseRoute } from '@/lib/server/db';
import { NextRequest } from 'next/server';
import { db, logAudit } from '@/lib/server/db';
import { isAuthConfigured, signAccessToken, verifyPassword } from '@/lib/server/auth';
import { jsonError, jsonSuccess, parseJsonBody } from '@/lib/server/http';

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;

// POST /api/v1/auth/login
async function handlePOST(req: NextRequest) {
  if (!isAuthConfigured()) {
    const settingStatus = (key: string) => {
      const value = process.env[key];
      return !value ? 'missing' : Buffer.byteLength(value) < 32 ? 'too short' : 'configured';
    };
    console.error('PCMS authentication configuration', {
      JWT_SECRET: settingStatus('JWT_SECRET'),
      OTP_PEPPER: settingStatus('OTP_PEPPER'),
    });
    return jsonError(503, 'AUTH_UNAVAILABLE', 'Authentication is unavailable.');
  }
  const parsed = await parseJsonBody<{ username?: string; password?: string }>(req);
  if (!parsed.ok) return parsed.response;

  const username = typeof parsed.body.username === 'string' ? parsed.body.username.trim().toLowerCase() : '';
  const password = parsed.body.password;

  if (!username || typeof password !== 'string' || !password) {
    return jsonError(400, 'MISSING_CREDENTIALS', 'Both username and password are required.');
  }

  const user = db.users.find(u => u.username.toLowerCase() === username);
  if (!user) {
    return jsonError(401, 'INVALID_CREDENTIALS', 'Invalid username or password.');
  }

  // Check account lockout (NFR-SEC-003)
  if (user.account_status === 'LOCKED') {
    if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
      return jsonError(
        423,
        'ACCOUNT_LOCKED',
        `Account temporarily locked due to repeated failed login attempts. Try again after ${user.locked_until}.`
      );
    }
    // Auto-unlock after cooldown
    user.account_status = 'ACTIVE';
    user.failed_login_attempts = 0;
    user.locked_until = undefined;
  }

  if (user.account_status !== 'ACTIVE') {
    return jsonError(403, 'ACCOUNT_INACTIVE', `User account is ${user.account_status}.`);
  }

  const valid = verifyPassword(password, user.password_hash);
  if (!valid) {
    user.failed_login_attempts += 1;
    if (user.failed_login_attempts >= MAX_FAILED_ATTEMPTS) {
      user.account_status = 'LOCKED';
      user.locked_until = new Date(Date.now() + LOCK_DURATION_MS).toISOString();
    }

    logAudit({
      acting_user_id: user.user_id,
      acting_role: user.assigned_role,
      branch_id: user.home_branch_id,
      event_name: 'EVENT_LOGIN_FAILED',
      entity_type: 'USER',
      entity_id: user.user_id,
      details_jsonb: { failed_attempts: user.failed_login_attempts }
    });

    return jsonError(401, 'INVALID_CREDENTIALS', 'Invalid username or password.', {
      failed_attempts: user.failed_login_attempts,
      remaining_attempts: Math.max(0, MAX_FAILED_ATTEMPTS - user.failed_login_attempts)
    });
  }

  // Successful auth — reset counters and enforce single active session (NFR-SES-002)
  user.failed_login_attempts = 0;
  user.locked_until = undefined;
  user.last_login_at = new Date().toISOString();

  const { token, jti, expiresInSeconds } = await signAccessToken(user);
  db.active_sessions.set(user.user_id, jti);

  const branch = db.branches.find(b => b.branch_id === user.home_branch_id);

  logAudit({
    acting_user_id: user.user_id,
    acting_role: user.assigned_role,
    branch_id: user.home_branch_id,
    event_name: 'EVENT_USER_LOGIN',
    entity_type: 'USER',
    entity_id: user.user_id
  });

  const response = jsonSuccess({
    access_token: token,
    token_type: 'Bearer',
    expires_in_seconds: expiresInSeconds,
    user: {
      user_id: user.user_id,
      employee_number: user.employee_number,
      username: user.username,
      full_name: user.full_name,
      mobile_phone: user.mobile_phone,
      role: user.assigned_role,
      tenant_id: user.tenant_id,
      home_branch_id: user.home_branch_id,
      home_branch_code: branch?.branch_code,
      home_branch_name: branch?.branch_name
    }
  });
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

export const POST = databaseRoute(handlePOST, true);
