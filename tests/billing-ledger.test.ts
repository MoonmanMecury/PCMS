import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createBillingLedger, effectiveDueAt, invoiceBalance, invoiceStatus, issueInvoice,
  lusakaPeriod, recordUsage, reconcileBillingAccount, reviewPayment, runBillingCycle,
} from '../src/lib/server/billing-ledger.ts';

const tenant = { id: 'courier-a', name: 'Courier A' };
const completed = {
  tenantId: tenant.id, parcelId: 'parcel-a', trackingReference: 'PLT-001',
  completedAt: '2026-11-30T21:59:59Z', status: 'COLLECTED', paymentStatus: 'PAID',
};
const issuedAt = '2026-12-01T08:00:00.000Z';

test('records 50 ngwee once for a completed paid parcel', () => {
  const ledger = createBillingLedger();
  assert.equal(recordUsage(ledger, completed)?.feeNgwee, 50);
  assert.equal(recordUsage(ledger, { ...completed, completedAt: '2026-12-01T00:00:00Z' })?.period, '2026-11');
  assert.equal(ledger.charges.length, 1);
  assert.equal(lusakaPeriod('2026-11-30T22:00:00Z'), '2026-12');
});

test('does not bill internal movements, failed, cancelled, refunded, or unassigned parcels', () => {
  const ledger = createBillingLedger();
  for (const status of ['REGISTERED', 'IN_TRANSIT', 'MANIFESTED', 'DISPATCHED', 'RECEIVED', 'MISSING', 'VOIDED', 'CANCELLED']) {
    assert.equal(recordUsage(ledger, { ...completed, status }), null);
  }
  assert.equal(recordUsage(ledger, { ...completed, paymentStatus: 'REVERSED_REFUND' }), null);
  assert.equal(recordUsage(ledger, { ...completed, tenantId: undefined }), null);
  assert.equal(ledger.charges.length, 0);
});

test('issues a tenant-specific monthly snapshot and safely replays after loading stored state', () => {
  const ledger = createBillingLedger();
  recordUsage(ledger, completed);
  ledger.feeNgwee = 60;
  recordUsage(ledger, { ...completed, parcelId: 'parcel-b' });
  recordUsage(ledger, { ...completed, parcelId: 'parcel-c', tenantId: 'courier-b' });
  assert.throws(() => issueInvoice(ledger, tenant, '2026-12', issuedAt));
  const invoice = issueInvoice(ledger, tenant, '2026-11', issuedAt);
  assert.equal(invoice.totalNgwee, 110);
  assert.equal(invoice.lineItems.length, 2);
  assert.equal(invoice.dueAt, '2026-12-08T08:00:00.000Z');
  const recovered = JSON.parse(JSON.stringify(ledger));
  assert.deepEqual(issueInvoice(recovered, tenant, '2026-11', invoice.dueAt), invoice);
  assert.equal(recovered.invoices.length, 1);
});

test('uses verified partial payments, protects timely pending payments, and honors extensions', () => {
  const ledger = createBillingLedger();
  recordUsage(ledger, completed);
  const invoice = issueInvoice(ledger, tenant, '2026-11', issuedAt);
  const payment = { id: 'payment-a', invoiceId: invoice.id, tenantId: tenant.id, reference: 'REF-A',
    submittedAt: issuedAt, paidOn: '2026-12-01', amountNgwee: 20, status: 'PENDING' as const };
  ledger.payments.push(payment);
  assert.equal(invoiceBalance(ledger, invoice), 50);
  assert.equal(invoiceStatus(ledger, invoice, invoice.dueAt), 'PENDING_VERIFICATION');
  reviewPayment(ledger, payment.id, 'APPROVED', 'admin', invoice.dueAt);
  assert.equal(invoiceBalance(ledger, invoice), 30);
  assert.equal(invoiceStatus(ledger, invoice, invoice.dueAt), 'OVERDUE');
  const until = '2026-12-10T08:00:00.000Z';
  ledger.extensions.push({ invoiceId: invoice.id, until, reason: 'Bank delay', actorId: 'admin', createdAt: invoice.dueAt });
  assert.equal(effectiveDueAt(ledger, invoice), until);
  assert.equal(invoiceStatus(ledger, invoice, invoice.dueAt), 'OUTSTANDING');
  ledger.payments.push({ ...payment, id: 'second', status: 'PENDING', amountNgwee: 30 });
  reviewPayment(ledger, 'second', 'APPROVED', 'admin', until);
  assert.equal(invoiceStatus(ledger, invoice, until), 'PAID');
  assert.equal(invoice.totalNgwee, 50);
});

test('rejects with a reason and does not count a payment belonging to another tenant', () => {
  const ledger = createBillingLedger();
  recordUsage(ledger, completed);
  const invoice = issueInvoice(ledger, tenant, '2026-11', issuedAt);
  const payment = { id: 'local', invoiceId: invoice.id, tenantId: tenant.id, reference: 'REF-A',
    submittedAt: issuedAt, paidOn: '2026-12-01', amountNgwee: 50, status: 'PENDING' as const };
  ledger.payments.push(payment, { ...payment, id: 'foreign', tenantId: 'courier-b' });
  assert.throws(() => reviewPayment(ledger, 'foreign', 'APPROVED', 'admin', invoice.dueAt));
  assert.throws(() => reviewPayment(ledger, 'local', 'REJECTED', 'admin', invoice.dueAt));
  reviewPayment(ledger, 'local', 'REJECTED', 'admin', invoice.dueAt, 'Reference could not be verified');
  assert.equal(invoiceStatus(ledger, invoice, invoice.dueAt), 'OVERDUE');
  assert.equal(invoiceBalance(ledger, invoice), 50);
});

test('catches up on missed periods and logs suspension or reactivation once', () => {
  const ledger = createBillingLedger();
  recordUsage(ledger, completed);
  recordUsage(ledger, { ...completed, parcelId: 'older', completedAt: '2026-10-15T08:00:00Z' });
  const recovered = JSON.parse(JSON.stringify(ledger));
  runBillingCycle(recovered, [tenant], issuedAt);
  runBillingCycle(recovered, [tenant], issuedAt);
  assert.equal(recovered.invoices.length, 2);
  const dueAt = recovered.invoices[0].dueAt;
  assert.equal(reconcileBillingAccount(recovered, tenant.id, dueAt), 'SUSPENDED');
  assert.equal(reconcileBillingAccount(recovered, tenant.id, dueAt), 'SUSPENDED');
  for (const invoice of recovered.invoices) {
    recovered.credits.push({ id: invoice.id, invoiceId: invoice.id, amountNgwee: invoice.totalNgwee,
      reason: 'Verified correction', actorId: 'admin', createdAt: dueAt });
  }
  assert.equal(reconcileBillingAccount(recovered, tenant.id, dueAt), 'ACTIVE');
  assert.deepEqual(recovered.enforcement.map((entry: {state: string}) => entry.state), ['SUSPENDED', 'ACTIVE']);
});


test('issues empty periods after onboarding and records one reminder per invoice per day', () => {
  const ledger = createBillingLedger();
  recordUsage(ledger, completed);
  const businesses = [tenant, { id: 'empty', name: 'No usage', createdAt: '2026-10-15T08:00:00Z' }];
  runBillingCycle(ledger, businesses, issuedAt);
  assert.equal(ledger.invoices.filter(invoice => invoice.tenantId === 'empty').length, 2);
  assert.ok(ledger.invoices.filter(invoice => invoice.tenantId === 'empty').every(invoice => invoice.totalNgwee === 0));
  const tomorrow = new Date(Date.parse(issuedAt) + 86_400_000).toISOString();
  runBillingCycle(ledger, businesses, tomorrow);
  runBillingCycle(ledger, businesses, tomorrow);
  assert.equal(ledger.reminders?.length, 1);
  assert.equal(ledger.reminders?.[0].tenantId, tenant.id);
});
