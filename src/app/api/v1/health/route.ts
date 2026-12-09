import { NextResponse } from 'next/server';
import { db } from '@/lib/server/db';

// GET /api/v1/health
export async function GET() {
  return NextResponse.json({
    status: 'OK',
    service: 'pcms-api',
    version: '1.0.0',
    storage_mode: process.env.DATABASE_URL ? 'POSTGRES' : 'IN_MEMORY_SANDBOX',
    branches_loaded: db.branches.length,
    timestamp: new Date().toISOString()
  });
}
