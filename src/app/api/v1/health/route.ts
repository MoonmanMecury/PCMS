import { NextResponse } from 'next/server';
import { db, withDatabase } from '@/lib/server/db';

// GET /api/v1/health
export async function GET() {
  let branchesLoaded: number;
  try {
    branchesLoaded = await withDatabase(() => db.branches.length);
  } catch {
    return NextResponse.json({ status: 'UNAVAILABLE', service: 'pcms-api' }, { status: 503 });
  }
  return NextResponse.json({
    status: 'OK',
    service: 'pcms-api',
    version: '1.0.0',
    storage_mode: process.env.PCMS_DATABASE_URL ? 'POSTGRES' : 'IN_MEMORY_SANDBOX',
    branches_loaded: branchesLoaded,
    timestamp: new Date().toISOString()
  });
}
