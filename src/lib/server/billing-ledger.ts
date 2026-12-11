export interface UsageCharge {
  readonly id: string;
  readonly tenantId: string;
  readonly parcelId: string;
  readonly trackingReference: string;
  readonly completedAt: string;
  readonly period: string;
  readonly feeNgwee: number;
  readonly idempotencyKey: string; // Unique key to prevent duplicate charges
}

export interface PartialPayment extends BillingPayment { readonly isPartial: true }

export interface BillingInvoice {
  readonly id: string;
  readonly tenantId: string;
  readonly businessName: string;
  readonly period: string;
  readonly issuedAt: string;
  readonly dueAt: string;
  readonly lineItems: readonly UsageCharge[];
  readonly totalNgwee: number;
  readonly status: 'DRAFT' | 'ISSUED' | 'VOIDED';
  readonly voidedAt?: string;
  readonly voidedBy?: string;
  readonly voidReason?: string;
}

export interface BillingPayment {
  readonly id: string;
  readonly invoiceId: string;
  readonly tenantId: string;
  readonly reference: string;
  readonly submittedAt: string;
  readonly paidOn: string;
  readonly amountNgwee: number;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewedAt?: string;
  reviewedBy?: string;
  reason?: string;
  proof?: { mediaType: string; base64: string };
  readonly submittedBy?: string;
  readonly isPartial?: boolean;
  readonly appliedToInvoiceId?: string; // For partial payments across multiple invoices
}

export interface BillingAdjustment {
  readonly id: string;
  readonly invoiceId: string;
  readonly amountNgwee: number;
  readonly reason: string;
  readonly actorId: string;
  readonly createdAt: string;
  readonly type?: 'CREDIT' | 'REFUND' | 'DISPUTE_ADJUSTMENT';
}

export interface LencoPaymentConfig {
  provider: 'LENCO';
  recipient: string;
  mobile: string;
  instructions: string;
  referenceInstructions: string;
  accountName?: string;
  accountNumber?: string;
  isActive: boolean;
  updatedAt: string;
  updatedBy: string;
}

export interface BillingDispute {
  readonly id: string;
  readonly invoiceId: string;
  readonly tenantId: string;
  readonly openedBy?: string;
  readonly openedAt: string;
  readonly reason: string;
  status: 'OPEN' | 'RESOLVED' | 'ESCALATED';
  resolvedAt?: string;
  resolution?: string;
  resolvedBy?: string;
}

export interface BillingLedger {
  tenants?: { id: string; name: string; createdAt?: string; isActive?: boolean }[];
  holds?: { tenantId: string; suspended: boolean; at: string; actor: string; reason: string }[];
  reminders?: { invoiceId: string; tenantId: string; day: number; createdAt: string }[];
  refunds?: BillingAdjustment[];
  reversals?: { chargeId: string; reason: string; at: string; actor: string }[];
  destination?: { recipient: string; mobile: string; instructions: string; referenceInstructions: string };
  lencoConfig?: LencoPaymentConfig;
  audit?: { action: string; actor: string; at: string; target: string; reason?: string }[];
  disputes?: BillingDispute[];
  feeNgwee: number;
  paymentWindowDays: number;
  charges: UsageCharge[];
  drafts?: BillingInvoice[];
  voids?: { invoiceId: string; at: string; actor: string; reason: string }[];
  invoices: BillingInvoice[];
  payments: BillingPayment[];
  partialPayments?: PartialPayment[];
  credits: BillingAdjustment[];
  extensions: { invoiceId: string; until: string; reason: string; actorId: string; createdAt: string }[];
  enforcement: { tenantId: string; state: 'ACTIVE' | 'SUSPENDED'; changedAt: string; invoiceIds: string[] }[];
}

export function createBillingLedger(): BillingLedger {
  return { feeNgwee: 50, paymentWindowDays: 7, charges: [], invoices: [], payments: [], partialPayments: [], credits: [], extensions: [], enforcement: [], tenants: [] };
}

export function lusakaPeriod(timestamp: string) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Africa/Lusaka', year: 'numeric', month: '2-digit',
  }).formatToParts(new Date(timestamp));
  return parts.find(part => part.type === 'year')!.value + '-' + parts.find(part => part.type === 'month')!.value;
}

export function sumNgwee(values: Iterable<number>) {
  let sum = 0;
  for (const value of values) {
    if (!Number.isSafeInteger(value) || value < 0 || !Number.isSafeInteger(sum + value)) {
      throw new RangeError('Invalid amount in ngwee');
    }
    sum += value;
  }
  return sum;
}

export function recordUsage(ledger: BillingLedger, parcel: {
  tenantId?: string;
  parcelId: string;
  trackingReference: string;
  completedAt: string;
  status: string;
  paymentStatus: string;
}) {
  if (!parcel.tenantId || parcel.status !== 'COLLECTED' || parcel.paymentStatus !== 'PAID') return null;
  const id = parcel.tenantId + ':' + parcel.parcelId;
  const existing = ledger.charges.find(charge => charge.id === id);
  if (existing) return existing;
  const charge = {
    id, idempotencyKey: id, tenantId: parcel.tenantId, parcelId: parcel.parcelId, trackingReference: parcel.trackingReference,
    completedAt: parcel.completedAt, period: lusakaPeriod(parcel.completedAt), feeNgwee: sumNgwee([ledger.feeNgwee]),
  };
  ledger.charges.push(charge);
  return charge;
}

function calculateInvoice(ledger: BillingLedger, tenant: { id: string; name: string }, period: string, now: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period) || period >= lusakaPeriod(now)) {
    throw new RangeError('Only closed billing periods can be issued');
  }
  const lineItems = ledger.charges.filter(charge => charge.tenantId === tenant.id && charge.period === period &&
    !ledger.reversals?.some(reversal => reversal.chargeId === charge.id))
    .map(charge => ({ ...charge }));
  const invoice: BillingInvoice = {
    status: 'ISSUED', id: tenant.id + ':' + period, tenantId: tenant.id, businessName: tenant.name, period,
    issuedAt: now, dueAt: new Date(Date.parse(now) + ledger.paymentWindowDays * 86400000).toISOString(),
    lineItems, totalNgwee: sumNgwee(lineItems.map(charge => charge.feeNgwee)),
  };
  return invoice;
}

export function generateDraft(ledger: BillingLedger, tenant: { id: string; name: string }, period: string, now: string) {
  const draft: BillingInvoice = { ...calculateInvoice(ledger, tenant, period, now), status: 'DRAFT' };
  if (ledger.invoices.some(invoice => invoice.id === draft.id)) throw new Error('This invoice has already been issued');
  ledger.drafts = [...(ledger.drafts ?? []).filter(item => item.id !== draft.id), draft];
  return draft;
}

export function issueInvoice(ledger: BillingLedger, tenant: { id: string; name: string }, period: string, now: string) {
  const existing = ledger.invoices.find(invoice => invoice.tenantId === tenant.id && invoice.period === period);
  if (existing) return existing;
  const invoice = calculateInvoice(ledger, tenant, period, now);
  ledger.drafts = ledger.drafts?.filter(item => item.id !== invoice.id);
  ledger.invoices.push(invoice);
  return invoice;
}

export function invoiceCreditCapacity(ledger: BillingLedger, invoice: BillingInvoice) {
  return invoice.totalNgwee - sumNgwee(ledger.credits.filter(credit => credit.invoiceId === invoice.id).map(credit => credit.amountNgwee));
}

export function allPayments(ledger: BillingLedger) {
  return [...ledger.payments, ...(ledger.partialPayments ?? [])];
}

function invoiceNetBalance(ledger: BillingLedger, invoice: BillingInvoice) {
  const paid = sumNgwee(allPayments(ledger).filter(p => p.invoiceId === invoice.id && p.tenantId === invoice.tenantId && p.status === 'APPROVED')
    .map(p => p.amountNgwee));
  const refunded = sumNgwee((ledger.refunds ?? []).filter(refund => refund.invoiceId === invoice.id).map(refund => refund.amountNgwee));
  return invoiceCreditCapacity(ledger, invoice) - paid + refunded;
}

export function invoiceBalance(ledger: BillingLedger, invoice: BillingInvoice) {
  return Math.max(0, invoiceNetBalance(ledger, invoice));
}

export function invoiceRefundDue(ledger: BillingLedger, invoice: BillingInvoice) {
  return Math.max(0, -invoiceNetBalance(ledger, invoice));
}

export function effectiveDueAt(ledger: BillingLedger, invoice: BillingInvoice) {
  return ledger.extensions.filter(extension => extension.invoiceId === invoice.id)
    .reduce((latest, extension) => extension.until > latest ? extension.until : latest, invoice.dueAt);
}

function settlementStatus(ledger: BillingLedger, invoice: BillingInvoice, now: string) {
  if (ledger.voids?.some(v => v.invoiceId === invoice.id) || invoice.status === 'VOIDED') return 'VOIDED';
  if (invoiceBalance(ledger, invoice) === 0) return 'PAID';
  const dueAt = effectiveDueAt(ledger, invoice);
  if (allPayments(ledger).some(p => p.invoiceId === invoice.id && p.tenantId === invoice.tenantId &&
    p.status === 'PENDING' && p.submittedAt <= dueAt)) return 'PENDING_VERIFICATION';
  return now >= dueAt ? 'OVERDUE' : 'OUTSTANDING';
}

export function invoiceStatus(ledger: BillingLedger, invoice: BillingInvoice, now: string) {
  const status = settlementStatus(ledger, invoice, now);
  if (status !== 'PAID' && status !== 'VOIDED' && ledger.disputes?.some(d => d.invoiceId === invoice.id && !d.resolvedAt)) return 'DISPUTED';
  return status;
}

export function reviewPayment(ledger: BillingLedger, paymentId: string, decision: 'APPROVED' | 'REJECTED',
  actorId: string, now: string, reason?: string) {
  const payment = ledger.payments.find(item => item.id === paymentId);
  if (!payment || payment.status !== 'PENDING') throw new Error('Payment is not pending review');
  const invoice = ledger.invoices.find(item => item.id === payment.invoiceId && item.tenantId === payment.tenantId);
  if (!invoice) throw new Error('Payment invoice unavailable');
  if (decision === 'APPROVED' && (!Number.isSafeInteger(payment.amountNgwee) || payment.amountNgwee <= 0 ||
    payment.amountNgwee > invoiceBalance(ledger, invoice))) throw new RangeError('Payment exceeds the outstanding balance or is invalid');
  if (decision === 'REJECTED' && !reason?.trim()) throw new Error('Provide a rejection reason');
  payment.status = decision;
  payment.reviewedBy = actorId;
  payment.reviewedAt = now;
  payment.reason = reason?.trim();
  return payment;
}

export function overdueInvoices(ledger: BillingLedger, tenantId: string, now: string) {
  return ledger.invoices.filter(invoice => invoice.tenantId === tenantId && settlementStatus(ledger, invoice, now) === 'OVERDUE');
}

export function billingSuspended(ledger: BillingLedger, tenantId: string, now: string) {
  return ledger.tenants?.some(t => t.id === tenantId && t.isActive === false) || !!ledger.holds?.findLast(entry => entry.tenantId === tenantId)?.suspended ||
    overdueInvoices(ledger, tenantId, now).length > 0;
}

export function reconcileBillingAccount(ledger: BillingLedger, tenantId: string, now: string) {
  const invoiceIds = overdueInvoices(ledger, tenantId, now).map(invoice => invoice.id);
  const state = billingSuspended(ledger, tenantId, now) ? 'SUSPENDED' : 'ACTIVE';
  const history = ledger.enforcement ??= [];
  const previous = history.findLast(event => event.tenantId === tenantId);
  if (state !== (previous?.state ?? 'ACTIVE')) {
    history.push({ tenantId, state, invoiceIds, changedAt: now });
  }
  return state;
}

/** Process all closed periods with recorded usage, including periods missed while offline. */
export function runBillingCycle(ledger: BillingLedger, tenants: readonly { id: string; name: string; createdAt?: string }[], now: string) {
  const initialCount = ledger.invoices.length;
  const currentPeriod = lusakaPeriod(now);
  for (const tenant of tenants) {
    const periods = new Set(ledger.charges
      .filter(charge => charge.tenantId === tenant.id && charge.period < currentPeriod)
      .map(charge => charge.period));
    if (tenant.createdAt) {
      const firstPeriod = lusakaPeriod(tenant.createdAt);
      const periodStart = new Date(firstPeriod + '-01T00:00:00Z');
      while (periodStart.toISOString().slice(0, 7) < currentPeriod) {
        periods.add(periodStart.toISOString().slice(0, 7));
        periodStart.setUTCMonth(periodStart.getUTCMonth() + 1);
      }
    }
    for (const period of periods) {
      const count = ledger.invoices.length;
      const invoice = issueInvoice(ledger, tenant, period, now);
      if (ledger.invoices.length > count) (ledger.audit ??= []).push({ action: 'issue', actor: 'scheduler', at: now, target: invoice.id });
    }
    for (const invoice of ledger.invoices.filter(item => item.tenantId === tenant.id)) {
      if (invoiceStatus(ledger, invoice, now) !== 'OUTSTANDING') continue;
      const day = Math.floor((Date.parse(now) - Date.parse(invoice.issuedAt)) / 86_400_000);
      if (day > 0 && !ledger.reminders?.some(item => item.invoiceId === invoice.id && item.day === day)) {
        (ledger.reminders ??= []).push({ invoiceId: invoice.id, tenantId: tenant.id, day, createdAt: now });
      }
    }
    reconcileBillingAccount(ledger, tenant.id, now);
  }
  return { invoicesGenerated: ledger.invoices.length - initialCount };
}

// Lenco Payment Configuration
export function setLencoConfig(ledger: BillingLedger, config: Omit<LencoPaymentConfig, 'provider' | 'updatedAt' | 'updatedBy'>, actorId: string, now: string): LencoPaymentConfig {
  const lencoConfig: LencoPaymentConfig = {
    provider: 'LENCO',
    ...config,
    updatedAt: now,
    updatedBy: actorId,
  };
  ledger.lencoConfig = lencoConfig;
  return lencoConfig;
}

export function getLencoConfig(ledger: BillingLedger): LencoPaymentConfig | undefined {
  return ledger.lencoConfig;
}

// Partial Payment Functions
export function submitPartialPayment(ledger: BillingLedger, payment: {
  invoiceId: string;
  tenantId: string;
  reference: string;
  paidOn: string;
  amountNgwee: number;
  proof?: { mediaType: string; base64: string };
}, now: string, actorId: string): PartialPayment {
  const partialPayment: PartialPayment = {
    id: crypto.randomUUID(),
    invoiceId: payment.invoiceId,
    tenantId: payment.tenantId,
    reference: payment.reference,
    paidOn: payment.paidOn,
    submittedAt: now,
    amountNgwee: payment.amountNgwee,
    status: 'PENDING',
    proof: payment.proof,
    isPartial: true, submittedBy: actorId,
  };
  (ledger.partialPayments ??= []).push(partialPayment);
  return partialPayment;
}

export function reviewPartialPayment(ledger: BillingLedger, partialPaymentId: string, decision: 'APPROVED' | 'REJECTED',
  actorId: string, now: string, reason?: string): PartialPayment {
  const partialPayment = ledger.partialPayments?.find(item => item.id === partialPaymentId);
  if (!partialPayment || partialPayment.status !== 'PENDING') throw new Error('Partial payment is not pending review');
  const invoice = ledger.invoices.find(item => item.id === partialPayment.invoiceId && item.tenantId === partialPayment.tenantId);
  if (!invoice) throw new Error('Partial payment invoice unavailable');
  if (decision === 'APPROVED' && (!Number.isSafeInteger(partialPayment.amountNgwee) || partialPayment.amountNgwee <= 0 ||
    partialPayment.amountNgwee > invoiceBalance(ledger, invoice))) throw new RangeError('Partial payment exceeds the outstanding balance or is invalid');
  if (decision === 'REJECTED' && !reason?.trim()) throw new Error('Provide a rejection reason');
  partialPayment.status = decision;
  partialPayment.reviewedBy = actorId;
  partialPayment.reviewedAt = now;
  partialPayment.reason = reason?.trim();
  reconcileBillingAccount(ledger, partialPayment.tenantId, now);
  return partialPayment;
}

// Dispute Functions
export function openDispute(ledger: BillingLedger, dispute: {
  invoiceId: string;
  tenantId: string;
  reason: string;
}, now: string, actorId: string): BillingDispute {
  const billingDispute: BillingDispute = {
    id: crypto.randomUUID(),
    invoiceId: dispute.invoiceId,
    tenantId: dispute.tenantId,
    openedAt: now, openedBy: actorId,
    reason: dispute.reason,
    status: 'OPEN',
  };
  (ledger.disputes ??= []).push(billingDispute);
  return billingDispute;
}

export function resolveDispute(ledger: BillingLedger, disputeId: string, resolution: string, actorId: string, now: string): BillingDispute {
  const dispute = ledger.disputes?.find(d => d.id === disputeId);
  if (!dispute) throw new Error('Dispute not found');
  if (dispute.status !== 'OPEN') throw new Error('Dispute is not open');
  dispute.status = 'RESOLVED';
  dispute.resolution = resolution;
  dispute.resolvedAt = now;
  dispute.resolvedBy = actorId;
  return dispute;
}

export function getDisputes(ledger: BillingLedger, tenantId?: string): BillingDispute[] {
  return (ledger.disputes ?? []).filter(d => !tenantId || d.tenantId === tenantId);
}

// Invoice voiding
export function voidInvoice(ledger: BillingLedger, invoiceId: string, actorId: string, now: string, reason: string): BillingInvoice {
  const invoice = ledger.invoices.find(i => i.id === invoiceId);
  if (!invoice) throw new Error('Invoice not found');
  if (invoice.status === 'VOIDED' || ledger.voids?.some(v => v.invoiceId === invoiceId)) throw new Error('Invoice already voided');
  if (invoiceBalance(ledger, invoice) > 0) throw new Error('Cannot void invoice with outstanding balance');
  (ledger.voids ??= []).push({ invoiceId, at: now, actor: actorId, reason });
  return { ...invoice, status: 'VOIDED', voidedAt: now, voidedBy: actorId, voidReason: reason };
}

// Get tenant by ID
export function getTenant(ledger: BillingLedger, tenantId: string) {
  return ledger.tenants?.find(t => t.id === tenantId);
}

// Set tenant active/inactive
export function setTenantActive(ledger: BillingLedger, tenantId: string, isActive: boolean, actorId: string, now: string) {
  const tenant = getTenant(ledger, tenantId);
  if (!tenant) throw new Error('Tenant not found');
  tenant.isActive = isActive;
  (ledger.audit ??= []).push({ action: isActive ? 'tenant_activate' : 'tenant_deactivate', actor: actorId, at: now, target: tenantId });
  return tenant;
}
