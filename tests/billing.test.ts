import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { 
  createBillingLedger, 
  recordUsage, 
  issueInvoice, 
  invoiceBalance, 
  invoiceStatus,
  lusakaPeriod,
  sumNgwee,
  reviewPayment,
  submitPartialPayment,
  reviewPartialPayment,
  openDispute,
  resolveDispute,
  voidInvoice,
  billingSuspended,
  reconcileBillingAccount,
  runBillingCycle,
  setLencoConfig,
  getLencoConfig,
  setTenantActive,
  type BillingLedger
} from '../src/lib/server/billing-ledger.ts';

describe('Billing Ledger Core Functions', () => {
  let ledger: BillingLedger;
  const now = '2026-12-10T10:00:00Z';
  const tenantId = 'tenant-001';
  const parcelId = 'parcel-001';
  const trackingRef = 'PLT-20261210-00001';

  beforeEach(() => {
    ledger = createBillingLedger();
    ledger.tenants = [{ id: tenantId, name: 'Test Business', createdAt: '2026-01-01T00:00:00Z', isActive: true }];
  });

  describe('lusakaPeriod', () => {
    it('should return correct period for a given timestamp', () => {
      assert.equal(lusakaPeriod('2026-12-10T10:00:00Z'), '2026-12');
      assert.equal(lusakaPeriod('2026-01-01T00:00:00Z'), '2026-01');
    });
  });

  describe('sumNgwee', () => {
    it('should sum integers correctly', () => {
      assert.equal(sumNgwee([100, 200, 300]), 600);
    });

    it('should throw on unsafe integers', () => {
      assert.throws(() => sumNgwee([Number.MAX_SAFE_INTEGER, 1]));
    });

    it('should throw on negative values', () => {
      assert.throws(() => sumNgwee([-1]));
    });
  });

  describe('recordUsage', () => {
    it('should create a charge for a COLLECTED parcel with PAID payment', () => {
      const charge = recordUsage(ledger, {
        tenantId,
        parcelId,
        trackingReference: trackingRef,
        completedAt: now,
        status: 'COLLECTED',
        paymentStatus: 'PAID',
      });

      assert.notEqual(charge, null);
      assert.equal(charge?.tenantId, tenantId);
      assert.equal(charge?.parcelId, parcelId);
      assert.equal(charge?.feeNgwee, 50); // default fee
    });

    it('should not create charge for non-COLLECTED status', () => {
      const charge = recordUsage(ledger, {
        tenantId,
        parcelId,
        trackingReference: trackingRef,
        completedAt: now,
        status: 'DISPATCHED',
        paymentStatus: 'PAID',
      });
      assert.equal(charge, null);
    });

    it('should not create charge for unpaid parcel', () => {
      const charge = recordUsage(ledger, {
        tenantId,
        parcelId,
        trackingReference: trackingRef,
        completedAt: now,
        status: 'COLLECTED',
        paymentStatus: 'PENDING',
      });
      assert.equal(charge, null);
    });

    it('should prevent duplicate charges for same parcel', () => {
      recordUsage(ledger, { tenantId, parcelId, trackingReference: trackingRef, completedAt: now, status: 'COLLECTED', paymentStatus: 'PAID' });
      const charge2 = recordUsage(ledger, { tenantId, parcelId, trackingReference: trackingRef, completedAt: now, status: 'COLLECTED', paymentStatus: 'PAID' });
      assert.notEqual(charge2, null);
      assert.equal(ledger.charges.length, 1);
    });

    it('should use idempotency key to prevent duplicates', () => {
      const charge1 = recordUsage(ledger, { tenantId, parcelId, trackingReference: trackingRef, completedAt: now, status: 'COLLECTED', paymentStatus: 'PAID' });
      // Manually add a second charge with same idempotency key
      ledger.charges.push({ ...charge1!, id: 'different-id', idempotencyKey: charge1!.id });
      const charge2 = recordUsage(ledger, { tenantId, parcelId, trackingReference: trackingRef, completedAt: now, status: 'COLLECTED', paymentStatus: 'PAID' });
      assert.equal(charge2?.id, charge1!.id);
    });
  });

  describe('issueInvoice', () => {
    beforeEach(() => {
      // Add some charges for the tenant
      recordUsage(ledger, { tenantId, parcelId: 'p-1', trackingReference: 'PLT-20261101-00001', completedAt: '2026-11-01T10:00:00Z', status: 'COLLECTED', paymentStatus: 'PAID' });
      recordUsage(ledger, { tenantId, parcelId: 'p-2', trackingReference: 'PLT-20261102-00002', completedAt: '2026-11-02T10:00:00Z', status: 'COLLECTED', paymentStatus: 'PAID' });
    });

    it('should create invoice for closed period', () => {
      const invoice = issueInvoice(ledger, { id: tenantId, name: 'Test Business' }, '2026-11', now);
      assert.notEqual(invoice, null);
      assert.equal(invoice?.period, '2026-11');
      assert.equal(invoice?.lineItems.length, 2);
      assert.equal(invoice?.totalNgwee, 100); // 2 * 50
    });

    it('should not create invoice for current or future period', () => {
      assert.throws(() => issueInvoice(ledger, { id: tenantId, name: 'Test Business' }, lusakaPeriod(now), now));
      assert.throws(() => issueInvoice(ledger, { id: tenantId, name: 'Test Business' }, '2026-12', now));
    });

    it('should return existing invoice if already issued', () => {
      const invoice1 = issueInvoice(ledger, { id: tenantId, name: 'Test Business' }, '2026-11', now);
      const invoice2 = issueInvoice(ledger, { id: tenantId, name: 'Test Business' }, '2026-11', now);
      assert.equal(invoice1?.id, invoice2?.id);
    });

    it('should exclude reversed charges', () => {
      ledger.reversals = [{ chargeId: ledger.charges[0].id, reason: 'Test reversal', at: now, actor: 'admin' }];
      const invoice = issueInvoice(ledger, { id: tenantId, name: 'Test Business' }, '2026-11', now);
      assert.equal(invoice?.lineItems.length, 1);
    });
  });

  describe('invoiceBalance', () => {
    it('should return 0 for fully paid invoice', () => {
      recordUsage(ledger, { tenantId, parcelId: 'p-1', trackingReference: 'PLT-20261101-00001', completedAt: '2026-11-01T10:00:00Z', status: 'COLLECTED', paymentStatus: 'PAID' });
      const invoice = issueInvoice(ledger, { id: tenantId, name: 'Test Business' }, '2026-11', now);
      
      ledger.payments.push({
        id: 'pay-1', invoiceId: invoice!.id, tenantId, reference: 'REF-1',
        paidOn: '2026-11-15', submittedAt: now, amountNgwee: 100, status: 'APPROVED'
      });
      
      assert.equal(invoiceBalance(ledger, invoice!), 0);
    });

    it('should return balance for partially paid invoice', () => {
      recordUsage(ledger, { tenantId, parcelId: 'p-1', trackingReference: 'PLT-20261101-00001', completedAt: '2026-11-01T10:00:00Z', status: 'COLLECTED', paymentStatus: 'PAID' });
      const invoice = issueInvoice(ledger, { id: tenantId, name: 'Test Business' }, '2026-11', now);
      
      ledger.payments.push({
        id: 'pay-1', invoiceId: invoice!.id, tenantId, reference: 'REF-1',
        paidOn: '2026-11-15', submittedAt: now, amountNgwee: 20, status: 'APPROVED'
      });
      
      assert.equal(invoiceBalance(ledger, invoice!), 30);
    });
  });

  describe('invoiceStatus', () => {
    it('should return PAID for zero balance', () => {
      recordUsage(ledger, { tenantId, parcelId: 'p-1', trackingReference: 'PLT-20261101-00001', completedAt: '2026-11-01T10:00:00Z', status: 'COLLECTED', paymentStatus: 'PAID' });
      const invoice = issueInvoice(ledger, { id: tenantId, name: 'Test Business' }, '2026-11', now);
      
      ledger.payments.push({
        id: 'pay-1', invoiceId: invoice!.id, tenantId, reference: 'REF-1',
        paidOn: '2026-11-15', submittedAt: now, amountNgwee: 100, status: 'APPROVED'
      });
      
      assert.equal(invoiceStatus(ledger, invoice!, now), 'PAID');
    });

    it('should return PENDING_VERIFICATION for pending payment', () => {
      recordUsage(ledger, { tenantId, parcelId: 'p-1', trackingReference: 'PLT-20261101-00001', completedAt: '2026-11-01T10:00:00Z', status: 'COLLECTED', paymentStatus: 'PAID' });
      const invoice = issueInvoice(ledger, { id: tenantId, name: 'Test Business' }, '2026-11', now);
      
      ledger.payments.push({
        id: 'pay-1', invoiceId: invoice!.id, tenantId, reference: 'REF-1',
        paidOn: '2026-11-15', submittedAt: now, amountNgwee: 50, status: 'PENDING'
      });
      
      assert.equal(invoiceStatus(ledger, invoice!, now), 'PENDING_VERIFICATION');
    });

    it('should return OVERDUE for past due date', () => {
      const pastDue = '2026-12-20T10:00:00Z';
      recordUsage(ledger, { tenantId, parcelId: 'p-1', trackingReference: 'PLT-20261101-00001', completedAt: '2026-11-01T10:00:00Z', status: 'COLLECTED', paymentStatus: 'PAID' });
      const invoice = issueInvoice(ledger, { id: tenantId, name: 'Test Business' }, '2026-11', '2026-12-01T10:00:00Z');
      
      assert.equal(invoiceStatus(ledger, invoice!, pastDue), 'OVERDUE');
    });
  });

  describe('Payment Review', () => {
    it('should approve valid payment', () => {
      recordUsage(ledger, { tenantId, parcelId: 'p-1', trackingReference: 'PLT-20261101-00001', completedAt: '2026-11-01T10:00:00Z', status: 'COLLECTED', paymentStatus: 'PAID' });
      const invoice = issueInvoice(ledger, { id: tenantId, name: 'Test Business' }, '2026-11', now);
      
      ledger.payments.push({
        id: 'pay-1', invoiceId: invoice!.id, tenantId, reference: 'REF-1',
        paidOn: '2026-11-15', submittedAt: now, amountNgwee: 50, status: 'PENDING'
      });
      
      const payment = reviewPayment(ledger, 'pay-1', 'APPROVED', 'admin', now);
      assert.equal(payment.status, 'APPROVED');
      assert.equal(payment.reviewedBy, 'admin');
    });

    it('should reject payment exceeding balance', () => {
      recordUsage(ledger, { tenantId, parcelId: 'p-1', trackingReference: 'PLT-20261101-00001', completedAt: '2026-11-01T10:00:00Z', status: 'COLLECTED', paymentStatus: 'PAID' });
      const invoice = issueInvoice(ledger, { id: tenantId, name: 'Test Business' }, '2026-11', now);
      
      ledger.payments.push({
        id: 'pay-1', invoiceId: invoice!.id, tenantId, reference: 'REF-1',
        paidOn: '2026-11-15', submittedAt: now, amountNgwee: 200, status: 'PENDING'
      });
      
      assert.throws(() => reviewPayment(ledger, 'pay-1', 'APPROVED', 'admin', now), /exceeds the outstanding balance/);
    });

    it('should require reason for rejection', () => {
      recordUsage(ledger, { tenantId, parcelId: 'p-1', trackingReference: 'PLT-20261101-00001', completedAt: '2026-11-01T10:00:00Z', status: 'COLLECTED', paymentStatus: 'PAID' });
      const invoice = issueInvoice(ledger, { id: tenantId, name: 'Test Business' }, '2026-11', now);
      
      ledger.payments.push({
        id: 'pay-1', invoiceId: invoice!.id, tenantId, reference: 'REF-1',
        paidOn: '2026-11-15', submittedAt: now, amountNgwee: 50, status: 'PENDING'
      });
      
      assert.throws(() => reviewPayment(ledger, 'pay-1', 'REJECTED', 'admin', now), /Provide a rejection reason/);
    });
  });

  describe('Partial Payments', () => {
    it('should submit partial payment', () => {
      recordUsage(ledger, { tenantId, parcelId: 'p-1', trackingReference: 'PLT-20261101-00001', completedAt: '2026-11-01T10:00:00Z', status: 'COLLECTED', paymentStatus: 'PAID' });
      const invoice = issueInvoice(ledger, { id: tenantId, name: 'Test Business' }, '2026-11', now);
      
      const partial = submitPartialPayment(ledger, {
        invoiceId: invoice!.id,
        tenantId,
        reference: 'PART-1',
        paidOn: '2026-11-15',
        amountNgwee: 30,
      }, now, 'admin');
      
      assert.equal(partial.amountNgwee, 30);
      assert.equal(partial.status, 'PENDING');
      assert.equal(partial.isPartial, true);
    });

    it('should review partial payment', () => {
      recordUsage(ledger, { tenantId, parcelId: 'p-1', trackingReference: 'PLT-20261101-00001', completedAt: '2026-11-01T10:00:00Z', status: 'COLLECTED', paymentStatus: 'PAID' });
      const invoice = issueInvoice(ledger, { id: tenantId, name: 'Test Business' }, '2026-11', now);
      
      const partial = submitPartialPayment(ledger, {
        invoiceId: invoice!.id,
        tenantId,
        reference: 'PART-1',
        paidOn: '2026-11-15',
        amountNgwee: 30,
      }, now, 'admin');
      
      const reviewed = reviewPartialPayment(ledger, partial.id, 'APPROVED', 'admin', now);
      assert.equal(reviewed.status, 'APPROVED');
    });
  });

  describe('Disputes', () => {
    it('should open dispute for outstanding invoice', () => {
      recordUsage(ledger, { tenantId, parcelId: 'p-1', trackingReference: 'PLT-20261101-00001', completedAt: '2026-11-01T10:00:00Z', status: 'COLLECTED', paymentStatus: 'PAID' });
      const invoice = issueInvoice(ledger, { id: tenantId, name: 'Test Business' }, '2026-11', now);
      
      const dispute = openDispute(ledger, { invoiceId: invoice!.id, tenantId, reason: 'Incorrect charge' }, now, 'admin');
      assert.equal(dispute.status, 'OPEN');
      assert.equal(dispute.reason, 'Incorrect charge');
    });

    it('should resolve dispute', () => {
      recordUsage(ledger, { tenantId, parcelId: 'p-1', trackingReference: 'PLT-20261101-00001', completedAt: '2026-11-01T10:00:00Z', status: 'COLLECTED', paymentStatus: 'PAID' });
      const invoice = issueInvoice(ledger, { id: tenantId, name: 'Test Business' }, '2026-11', now);
      
      const dispute = openDispute(ledger, { invoiceId: invoice!.id, tenantId, reason: 'Incorrect charge' }, now, 'admin');
      const resolved = resolveDispute(ledger, dispute.id, 'Charge verified as correct', 'admin', now);
      assert.equal(resolved.status, 'RESOLVED');
      assert.equal(resolved.resolution, 'Charge verified as correct');
    });
  });

  describe('Invoice Voiding', () => {
    it('should void invoice with zero balance', () => {
      recordUsage(ledger, { tenantId, parcelId: 'p-1', trackingReference: 'PLT-20261101-00001', completedAt: '2026-11-01T10:00:00Z', status: 'COLLECTED', paymentStatus: 'PAID' });
      const invoice = issueInvoice(ledger, { id: tenantId, name: 'Test Business' }, '2026-11', now);
      
      ledger.payments.push({
        id: 'pay-1', invoiceId: invoice!.id, tenantId, reference: 'REF-1',
        paidOn: '2026-11-15', submittedAt: now, amountNgwee: 50, status: 'APPROVED'
      });
      
      const voided = voidInvoice(ledger, invoice!.id, 'admin', now, 'Duplicate invoice');
      assert.equal(voided.status, 'VOIDED');
      assert.equal(voided.voidReason, 'Duplicate invoice');
    });

    it('should not void invoice with outstanding balance', () => {
      recordUsage(ledger, { tenantId, parcelId: 'p-1', trackingReference: 'PLT-20261101-00001', completedAt: '2026-11-01T10:00:00Z', status: 'COLLECTED', paymentStatus: 'PAID' });
      const invoice = issueInvoice(ledger, { id: tenantId, name: 'Test Business' }, '2026-11', now);
      
      assert.throws(() => voidInvoice(ledger, invoice!.id, 'admin', now, 'Duplicate invoice'), /Cannot void invoice with outstanding balance/);
    });
  });

  describe('Billing Suspension & Reactivation', () => {
    it('should suspend account for overdue invoice', () => {
      recordUsage(ledger, { tenantId, parcelId: 'p-1', trackingReference: 'PLT-20261101-00001', completedAt: '2026-11-01T10:00:00Z', status: 'COLLECTED', paymentStatus: 'PAID' });
      const invoice = issueInvoice(ledger, { id: tenantId, name: 'Test Business' }, '2026-11', '2026-12-01T10:00:00Z');
      
      const pastDue = '2026-12-10T10:00:00Z';
      assert.equal(billingSuspended(ledger, tenantId, pastDue), true);
    });

    it('should reactivate account after payment', () => {
      recordUsage(ledger, { tenantId, parcelId: 'p-1', trackingReference: 'PLT-20261101-00001', completedAt: '2026-11-01T10:00:00Z', status: 'COLLECTED', paymentStatus: 'PAID' });
      const invoice = issueInvoice(ledger, { id: tenantId, name: 'Test Business' }, '2026-11', '2026-12-01T10:00:00Z');
      
      ledger.payments.push({
        id: 'pay-1', invoiceId: invoice!.id, tenantId, reference: 'REF-1',
        paidOn: '2026-12-05', submittedAt: '2026-12-05T10:00:00Z', amountNgwee: 50, status: 'APPROVED'
      });
      
      const pastDue = '2026-12-10T10:00:00Z';
      assert.equal(billingSuspended(ledger, tenantId, pastDue), false);
    });

    it('should reconcile account status', () => {
      recordUsage(ledger, { tenantId, parcelId: 'p-1', trackingReference: 'PLT-20261101-00001', completedAt: '2026-11-01T10:00:00Z', status: 'COLLECTED', paymentStatus: 'PAID' });
      const invoice = issueInvoice(ledger, { id: tenantId, name: 'Test Business' }, '2026-11', '2026-12-01T10:00:00Z');
      
      const pastDue = '2026-12-10T10:00:00Z';
      const state = reconcileBillingAccount(ledger, tenantId, pastDue);
      assert.equal(state, 'SUSPENDED');
      assert.equal(ledger.enforcement.length, 1);
    });
  });

  describe('Lenco Configuration', () => {
    it('should set Lenco config', () => {
      const config = setLencoConfig(ledger, {
        recipient: 'Platinum Courier Ltd',
        mobile: '+260 971 234567',
        instructions: 'Pay to Platinum Courier',
        referenceInstructions: 'Use invoice number as reference',
        accountName: 'Platinum Courier Ltd',
        accountNumber: '123456789',
        isActive: true,
      }, 'admin', now);
      
      assert.equal(config.recipient, 'Platinum Courier Ltd');
      assert.equal(config.isActive, true);
    });

    it('should get Lenco config', () => {
      setLencoConfig(ledger, {
        recipient: 'Platinum Courier Ltd',
        mobile: '+260 971 234567',
        instructions: 'Pay to Platinum Courier',
        referenceInstructions: 'Use invoice number as reference',
        isActive: true,
      }, 'admin', now);
      
      const config = getLencoConfig(ledger);
      assert.notEqual(config, undefined);
      assert.equal(config?.recipient, 'Platinum Courier Ltd');
    });
  });

  describe('Tenant Active Status', () => {
    it('should toggle tenant active status', () => {
      const tenant = setTenantActive(ledger, tenantId, false, 'admin', now);
      assert.equal(tenant.isActive, false);
      
      const tenant2 = setTenantActive(ledger, tenantId, true, 'admin', now);
      assert.equal(tenant2.isActive, true);
    });
  });

  describe('Monthly Billing Cycle', () => {
    it('should generate invoices for all tenants with charges', () => {
      // Add charges for different periods
      recordUsage(ledger, { tenantId, parcelId: 'p-1', trackingReference: 'PLT-20261001-00001', completedAt: '2026-10-01T10:00:00Z', status: 'COLLECTED', paymentStatus: 'PAID' });
      recordUsage(ledger, { tenantId, parcelId: 'p-2', trackingReference: 'PLT-20261101-00002', completedAt: '2026-11-01T10:00:00Z', status: 'COLLECTED', paymentStatus: 'PAID' });
      
      const result = runBillingCycle(ledger, ledger.tenants!, '2026-12-01T10:00:00Z');
      
      assert.ok(result.invoicesGenerated >= 2);
    });
  });
});