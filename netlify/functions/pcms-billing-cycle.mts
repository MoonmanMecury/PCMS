import { createBillingLedger, runBillingCycle } from '../../src/lib/server/billing-ledger';
import { db, withDatabase } from '../../src/lib/server/db';

export const config = { schedule: '15 * * * *' };

export default async function billingCycle() {
  if (!process.env.PCMS_DATABASE_URL) return new Response('Database unavailable', { status: 503 });
  await withDatabase(() => {
    const ledger = db.billing ??= createBillingLedger();
    runBillingCycle(ledger, ledger.tenants ?? [], new Date().toISOString());
  }, true);
  return new Response(null, { status: 204 });
}
