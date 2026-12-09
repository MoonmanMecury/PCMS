import { databaseRoute } from '@/lib/server/db';
import { jsonSuccess } from '@/lib/server/http';
import { db } from '@/lib/server/db';

// GET /api/v1/branches — Retrieve all authorized branch operational locations
async function handleGET() {
  const activeBranches = db.branches.filter(b => b.is_active);
  return jsonSuccess(activeBranches, 200, {
    count: activeBranches.length,
    timestamp: new Date().toISOString()
  });
}

export const GET = databaseRoute(handleGET);
