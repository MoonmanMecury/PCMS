import { billingSuspended, invoiceBalance, lusakaPeriod, runBillingCycle, type BillingLedger } from './billing-ledger';

export function triggerBillingAutomation(ledger: BillingLedger, now: string) {
  const previousTransitions = ledger.enforcement.length;
  const previousReminders = ledger.reminders?.length ?? 0;
  const { invoicesGenerated } = runBillingCycle(ledger, ledger.tenants ?? [], now);
  const transitions = ledger.enforcement.slice(previousTransitions);
  return {
    invoicesGenerated,
    remindersSent: (ledger.reminders?.length ?? 0) - previousReminders,
    accountsSuspended: transitions.filter(entry => entry.state === 'SUSPENDED').length,
    accountsReactivated: transitions.filter(entry => entry.state === 'ACTIVE').length,
    errors: [],
  };
}

export function getBillingAutomationStatus(ledger: BillingLedger) {
  const now = new Date().toISOString();
  const activeTenants = (ledger.tenants ?? []).filter(t => t.isActive !== false);
  
  return {
    activeTenants: activeTenants.length,
    suspendedTenants: activeTenants.filter(t => billingSuspended(ledger, t.id, now)).length,
    totalInvoices: ledger.invoices.length,
    outstandingInvoices: ledger.invoices.filter(i => invoiceBalance(ledger, i) > 0 && i.status !== 'VOIDED').length,
    pendingPayments: ledger.payments.filter(p => p.status === 'PENDING').length,
    pendingPartialPayments: (ledger.partialPayments ?? []).filter(p => p.status === 'PENDING').length,
    openDisputes: (ledger.disputes ?? []).filter(d => d.status === 'OPEN').length,
    currentPeriod: lusakaPeriod(now),
    paymentWindowDays: ledger.paymentWindowDays,
    feePerTransaction: ledger.feeNgwee,
  };
}
