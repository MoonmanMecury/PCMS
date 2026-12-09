// PCMS Backend — Cryptographic Primitives (Zero circular dependencies)
// Implements DEC-015 (Salted HMAC-SHA256 OTP) and password hashing

import crypto from 'crypto';

const OTP_PEPPER =
  process.env.OTP_PEPPER || 'pcms-otp-hmac-pepper-dev-only-change-in-prod';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function generateNumericOtp(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

export function generateSalt(): string {
  return crypto.randomBytes(16).toString('hex');
}

export function hashOtp(otp: string, salt: string): string {
  return crypto
    .createHmac('sha256', OTP_PEPPER)
    .update(`${salt}:${otp}`)
    .digest('hex');
}

export function verifyOtpHash(otp: string, salt: string, storedHash: string): boolean {
  const candidate = Buffer.from(hashOtp(otp, salt), 'hex');
  const expected = Buffer.from(storedHash, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}
