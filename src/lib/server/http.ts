// PCMS Backend — Standardized HTTP Response, Validation & Idempotency Helpers

import { NextRequest, NextResponse } from 'next/server';
import { db } from './db';
import { AuthResult } from './auth';

export function jsonSuccess<T>(data: T, status = 200, meta?: Record<string, unknown>) {
  return NextResponse.json(
    {
      status: 'SUCCESS',
      data,
      ...(meta ? { meta } : {})
    },
    { status }
  );
}

export function jsonError(
  status: number,
  errorCode: string,
  message: string,
  extra?: Record<string, unknown>
) {
  return NextResponse.json(
    {
      status: 'ERROR',
      error_code: errorCode,
      message,
      ...(extra || {})
    },
    { status }
  );
}

export function authFailureResponse(res: Extract<AuthResult, { ok: false }>) {
  return jsonError(res.status, res.errorCode, res.message);
}

export async function parseJsonBody<T = Record<string, unknown>>(
  req: NextRequest
): Promise<{ ok: true; body: T } | { ok: false; response: NextResponse }> {
  try {
    const body = (await req.json()) as T;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return {
        ok: false,
        response: jsonError(400, 'INVALID_JSON', 'Request body must be a valid JSON object.')
      };
    }
    return { ok: true, body };
  } catch {
    return {
      ok: false,
      response: jsonError(400, 'INVALID_JSON', 'Malformed JSON payload.')
    };
  }
}

/**
 * Checks Idempotency-Key header for mutating endpoints (BR/API spec).
 * Scoped by method + path + key so identical replays return the cached response.
 */
export function checkIdempotency(req: NextRequest, scopeKey: string): NextResponse | null {
  const idemKey = req.headers.get('idempotency-key')?.trim();
  if (!idemKey) return null;

  const cacheKey = `${scopeKey}:${idemKey}`;
  const cached = db.idempotency_cache.get(cacheKey);
  if (!cached) return null;

  return NextResponse.json(cached.body, {
    status: cached.status,
    headers: { 'X-Idempotent-Replay': 'true' }
  });
}

export function storeIdempotencyResult(
  req: NextRequest,
  scopeKey: string,
  status: number,
  data: unknown
) {
  const idemKey = req.headers.get('idempotency-key')?.trim();
  if (!idemKey) return;

  db.idempotency_cache.set(`${scopeKey}:${idemKey}`, {
    status,
    body: { status: 'SUCCESS', data }
  });
}

export function isValidZambianPhone(phone: unknown): boolean {
  if (typeof phone !== 'string') return false;
  const cleaned = phone.replace(/[\s-]/g, '');
  return /^(\+260|0)[579]\d{8}$/.test(cleaned);
}
