'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { prepareAudioFeedback, playSuccessChime, playErrorBuzzer } from '@/lib/audio-feedback';
import { AnimatedNumber } from '@/components/ui/AnimatedNumber';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import type { BillingInvoice, BillingPayment, UsageCharge, PartialPayment, BillingDispute, LencoPaymentConfig } from '@/lib/server/billing-ledger';

type Invoice = Omit<BillingInvoice, 'status'> & { balanceNgwee: number; refundDueNgwee: number; status: string; effectiveDueAt: string; daysRemaining: number; dispute?: { status?: string; reason: string; resolution?: string } };
type Payment = Omit<BillingPayment, 'proof'> & { hasProof: boolean };
type PartialPaymentItem = PartialPayment & { hasProof: boolean };
type DisputeItem = BillingDispute;
interface BillingData {
  platform: boolean;
  invoices: Invoice[];
  payments: Payment[];
  partialPayments: PartialPaymentItem[];
  charges: UsageCharge[];
  tenants: { id: string; name: string; suspended: boolean; isActive?: boolean }[];
  branches?: { id: string; name: string }[];
  staff?: { id: string; name: string; tenantId?: string }[];
  enforcement?: { tenantId: string; state: string; changedAt: string }[];
  reminders: { invoiceId: string; day: number }[];
  refunds: BillingData['credits'];
  credits: { id: string; invoiceId: string; amountNgwee: number; reason: string }[];
  destination?: { recipient: string; mobile: string; instructions: string; referenceInstructions: string };
  lencoConfig?: LencoPaymentConfig;
  feeNgwee: number;
  paymentWindowDays: number;
  drafts?: BillingInvoice[];
  audit?: { action: string; actor: string; at: string; target: string; reason?: string }[];
  disputes?: DisputeItem[];
}

const money = (ngwee: number) => 'ZMW ' + (ngwee / 100).toFixed(2);
const label = (status: string) => status === 'PENDING' ? 'Pending verification' :
  status.charAt(0) + status.slice(1).toLowerCase().replaceAll('_', ' ');

function BillingStatus({ status }: { status: string }) {
  const tone = status === 'PAID' || status === 'APPROVED' || status === 'ACTIVE' ? 'bg-success-bg text-success' :
    status === 'OVERDUE' || status === 'REJECTED' || status === 'SUSPENDED' ? 'bg-error-bg text-error' :
    'bg-bg-tertiary text-text-secondary';
  return <span className={'inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ' + tone}>{label(status)}</span>;
}

function UsageChart({ invoices, currentCount }: { invoices: Invoice[]; currentCount: number }) {
  const current = new Date();
  // Zambia uses UTC+2 year-round.
  current.setTime(current.getTime() + 2 * 60 * 60 * 1000);
  const counts = new Map<string, number>();
  for (const invoice of invoices) counts.set(invoice.period, (counts.get(invoice.period) ?? 0) + invoice.lineItems.length);
  const months = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth() - 5 + index, 1));
    const period = date.toISOString().slice(0, 7);
    return { period, label: date.toLocaleDateString('en-ZM', { month: 'short', timeZone: 'UTC' }),
      count: index === 5 ? currentCount : counts.get(period) ?? 0 };
  });
  const max = Math.max(...months.map(month => month.count));
  return <Card>
    <CardHeader title="Billable collections" subtitle="Last 6 months. Current month is in progress." />
    {max === 0 ? <p className="text-sm text-text-secondary">No billable collections in this period.</p> :
      <figure aria-label="Billable collections by month">
        <ul className="space-y-3">{months.map((month, index) =>
          <li key={month.period} className="grid grid-cols-[3rem_minmax(0,1fr)_3rem] items-center gap-3 text-sm">
            <span className="text-text-secondary">{month.label}</span>
            <span aria-hidden="true" className="h-2.5 overflow-hidden rounded-full bg-bg-tertiary">
              <span data-current={index === 5 ? 'true' : undefined} className={'billing-chart-bar block h-full rounded-full ' + (index === 5 ? 'bg-brand-primary' : 'bg-brand-primary/60')}
                style={{ width: (month.count / max * 100) + '%' }} />
            </span>
            <span className="text-right font-semibold tabular-nums"><AnimatedNumber value={month.count} /></span>
          </li>)}</ul>
      </figure>}
  </Card>;
}
const input = 'block w-full rounded-lg border border-border-primary bg-bg-input px-3 py-2 text-sm';

function Field({ name, caption, type = 'text', value, min, max, required = true }: {
  name: string; caption: string; type?: string; min?: string; max?: number; value?: string | number; required?: boolean;
}) {
  return <label className="block text-sm">{caption}<input name={name} type={type} min={min} max={max} defaultValue={value}
    autoComplete={type === 'password' ? 'new-password' : undefined} required={required} className={input} /></label>;
}

function Select({ name, caption, options, value = '' }: { value?: string; name: string; caption: string; options: { id: string; name: string }[] }) {
  return <label className="block text-sm">{caption}<select name={name} required defaultValue={value} className={input}>
    <option value="" disabled>Select {caption.toLowerCase()}</option>
    {options.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
  </select></label>;
}

export function BillingView({ token }: { token: string }) {
  const [data, setData] = useState<BillingData | null>(null);
  const [selection, setSelection] = useState('');
  const [section, setSection] = useState<'overview' | 'records' | 'administration'>('overview');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const selectedInvoicePanel = useRef<HTMLDivElement>(null);
  const paymentsPanel = useRef<HTMLDivElement>(null);
  const [reviewQueue, setReviewQueue] = useState(false);

  useEffect(() => {
    if (section !== 'records') return;
    if (selection) selectedInvoicePanel.current?.focus();
    else if (reviewQueue) paymentsPanel.current?.focus();
  }, [reviewQueue, section, selection]);
  const headers = { Authorization: 'Bearer ' + token };

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch('/api/v1/billing', {
          headers: { Authorization: 'Bearer ' + token }, signal: controller.signal, cache: 'no-store',
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || 'Could not load billing.');
        if (!controller.signal.aborted) setData(result.data);
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load billing.');
      }
    }
    void load();
    return () => controller.abort();
  }, [revision, token]);

  async function save(event: FormEvent<HTMLFormElement>, action: string, extra: Record<string, string> = {}) {
    event.preventDefault();
    if (busy) return;
    const confirmation = ['submit', 'review', 'reconcile', 'refund', 'hold', 'partial_submit', 'partial_review', 'dispute_open', 'dispute_resolve', 'lenco_configure', 'void_invoice', 'tenant_toggle'].includes(action);
    if (confirmation) prepareAudioFeedback();
    const form = event.currentTarget;
    const values = new FormData(form);
    const body: Record<string, unknown> = { ...Object.fromEntries(values), ...extra, action };
    setBusy(true);
    setMessage('');
    setError('');
    try {
      for (const key of ['amountNgwee', 'feeNgwee', 'days']) {
        if (typeof body[key] === 'string') body[key] = Number(body[key]);
      }
      const proof = values.get('proof');
      delete body.proof;
      if (proof instanceof File && proof.size > 0) {
        if (proof.size > 1_048_576) throw new Error('Select a proof file of 1 MB or less.');
        body.proof = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error('Could not read proof.'));
          reader.readAsDataURL(proof);
        });
      }
      const response = await fetch('/api/v1/billing', {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'Could not save billing action.');
      form.reset();
      if (confirmation) playSuccessChime();
      if (action === 'submit') setMessage('Payment submitted for verification.');
      else if (action === 'partial_submit') setMessage('Partial payment submitted for verification.');
      else if (action === 'dispute_open') setMessage('Dispute opened.');
      else if (action === 'dispute_resolve') setMessage('Dispute resolved.');
      else if (action === 'lenco_configure') setMessage('Lenco configuration saved.');
      else if (action === 'void_invoice') setMessage('Invoice voided.');
      else if (action === 'tenant_toggle') setMessage('Business account status updated.');
      else setMessage('Billing action saved.');
      setRevision(value => value + 1);
    } catch (cause) {
      if (confirmation) playErrorBuzzer();
      setError(cause instanceof Error ? cause.message : 'Could not save billing action.');
    } finally { setBusy(false); }
  }

  async function download(query: string, filename: string) {
    setError('');
    try {
      const response = await fetch('/api/v1/billing?' + query, { headers });
      if (!response.ok) throw new Error('Download unavailable.');
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch { setError('Download unavailable.'); }
  }

  function openInvoice(id: string) {
    setReviewQueue(false);
    setSelection(id);
    setSection('records');
  }

  const form = (action: string, title: string, content: ReactNode, extra?: Record<string, string>) =>
    <form className="space-y-3 rounded-lg border border-border-primary p-4" onSubmit={event => void save(event, action, extra)}>
      <h3 className="text-sm font-semibold">{title}</h3>{content}
      <Button type="submit" size="sm" disabled={busy}>{title}</Button>
    </form>;

  if (!data) return <p role={error ? 'alert' : 'status'}>{error || 'Loading business billing...'}</p>;
  const invoice = data.invoices.find(item => item.id === selection);
  const outstanding = data.invoices.reduce((total, item) => total + item.balanceNgwee, 0);
  const suspended = data.tenants.filter(tenant => tenant.suspended).length;
  const verified = [...data.payments, ...(data.partialPayments ?? [])].filter(payment => payment.status === 'APPROVED');
  const partialPaymentsAll = data.partialPayments || [];
  const displayedPayments = invoice ? data.payments.filter(payment => payment.invoiceId === invoice.id) : data.payments;
  const displayedPartialPayments = invoice ? partialPaymentsAll.filter(p => p.invoiceId === invoice.id) : partialPaymentsAll;
  const pending = data.payments.filter(payment => payment.status === 'PENDING');
  const pendingPartial = partialPaymentsAll.filter(p => p.status === 'PENDING');
  const nextInvoice = data.invoices.filter(item => item.balanceNgwee > 0)
    .sort((a, b) => a.effectiveDueAt.localeCompare(b.effectiveDueAt))[0];
  const accrued = data.charges.reduce((total, charge) => total + charge.feeNgwee, 0);
  const activeBusinesses = data.tenants.length - suspended;
  const openDisputes = data.disputes?.filter(d => d.status === 'OPEN').length ?? 0;
  const sections = [
    { id: 'overview', name: 'Overview' },
    { id: 'records', name: 'Invoices & payments' },
    ...(data.platform ? [{ id: 'administration', name: 'Administration' } as const] : []),
  ] as const;
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-semibold text-text-primary">Billing</h2>
      <nav aria-label="Billing sections" className="flex flex-wrap gap-1 rounded-xl border border-border-primary bg-bg-tertiary/40 p-1">
        {sections.map(item => <button key={item.id} type="button" aria-pressed={section === item.id}
          className="min-h-10 rounded-lg px-3 text-sm font-semibold text-text-secondary aria-pressed:bg-bg-input aria-pressed:text-text-primary aria-pressed:shadow-sm"
          onClick={() => { setReviewQueue(false); setSection(item.id); }}>{item.name}</button>)}
      </nav>
    </div>
    {error && <p role="alert" className="text-error">{error}</p>}
    {message && <p role="status" className="text-success">{message}</p>}
    {section === 'overview' && <div className="workspace-section-enter space-y-4">
    <Card padding="lg" className="overflow-hidden">
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(15rem,0.65fr)]">
        <div className="min-w-0 space-y-2">
          <h3 className="text-sm font-semibold text-text-secondary">Outstanding balance</h3>
          <p className="break-words text-4xl font-semibold tracking-tight tabular-nums text-text-primary sm:text-5xl"><AnimatedNumber value={outstanding} currency /></p>
          <p className="text-sm text-text-secondary">{outstanding > 0 ? 'Across issued invoices' : 'No invoice balance to pay'}</p>
        </div>
        <div className="space-y-3 rounded-xl border border-border-primary bg-bg-tertiary/40 p-4">
          {data.platform ? <>
            <p className="text-sm font-semibold">Payment review</p>
            <p className="text-sm text-text-secondary">{pending.length === 0 && pendingPartial.length === 0 ? 'No payments awaiting verification' :
              (pending.length + pendingPartial.length) + (pending.length + pendingPartial.length === 1 ? ' payment awaiting verification' : ' payments awaiting verification')}</p>
            <p className="text-sm text-text-secondary">{openDisputes > 0 ? `⚠ ${openDisputes} open dispute${openDisputes > 1 ? 's' : ''}` : ''}</p>
            <Button type="button" size="sm" variant={(pending.length || pendingPartial.length) ? 'primary' : 'secondary'} onClick={() => {
              setSelection(''); setReviewQueue((pending.length || pendingPartial.length) > 0); setSection('records');
            }}>{(pending.length || pendingPartial.length) ? 'Review payments' : 'View invoices'}</Button>
          </> : <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold">Account status</p>
              <BillingStatus status={suspended ? 'SUSPENDED' : 'ACTIVE'} />
            </div>
            {suspended > 0 && <p className="text-sm text-error">New operations are restricted. Billing and records are still available.</p>}
            {nextInvoice && <div className="space-y-2 border-t border-border-primary pt-3">
              <div className="flex flex-wrap items-center gap-2"><BillingStatus status={nextInvoice.status} />
                <span className="text-sm font-semibold tabular-nums">{money(nextInvoice.balanceNgwee)}</span>
              </div>
              <p className="text-sm text-text-secondary">
                Due {nextInvoice.effectiveDueAt.slice(0, 10)}
                {nextInvoice.status === 'OUTSTANDING' && ' / ' + nextInvoice.daysRemaining + ' days left'}
              </p>
            </div>}
            <Button type="button" size="sm" variant={nextInvoice ? 'primary' : 'secondary'} onClick={() => {
              if (nextInvoice) openInvoice(nextInvoice.id);
              else { setSelection(''); setSection('records'); }
            }}>{nextInvoice ? 'Open outstanding invoice' : 'View invoices'}</Button>
          </>}
        </div>
      </div>
    </Card>
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <UsageChart invoices={data.invoices} currentCount={data.charges.length} />
      <Card>
        <CardHeader title="This month" />
        <dl className="divide-y divide-border-primary text-sm [&>div]:flex [&>div]:flex-wrap [&>div]:justify-between [&>div]:gap-x-3 [&>div]:py-2.5 [&_dt]:text-text-secondary [&_dd]:font-semibold [&_dd]:tabular-nums">
          <div><dt>Billable collections</dt><dd><AnimatedNumber value={data.charges.length} /></dd></div>
          <div><dt>Accrued usage fees</dt><dd><AnimatedNumber value={accrued} currency /></dd></div>
        </dl>
        {data.platform && <div className="mt-3 border-t border-border-primary pt-3">
          <p className="text-sm font-semibold">Business accounts</p>
          <p className="mt-1 text-sm text-text-secondary">{activeBusinesses} active / {suspended} suspended</p>
        </div>}
      </Card>
    </div>
    {data.platform && <Card><CardHeader title="Business accounts" />
      <ul className="space-y-2">{data.tenants.map(tenant => {
        const invoices = data.invoices.filter(item => item.tenantId === tenant.id);
        const last = invoices.at(-1);
        return <li key={tenant.id} className="rounded-lg border border-border-primary p-3 text-sm">
          <strong>{tenant.name}</strong> · {tenant.suspended ? 'Suspended' : 'Active'} · {tenant.isActive === false ? 'Inactive' : ''}
          <dl className="grid grid-cols-2 gap-3 py-3 sm:grid-cols-3 [&_dt]:text-xs [&_dt]:text-text-secondary [&_dd]:mt-1 [&_dd]:font-semibold [&_dd]:tabular-nums">
            <div><dt>Collections this month</dt><dd>{data.charges.filter(charge => charge.tenantId === tenant.id).length}</dd></div>
            <div><dt>Outstanding</dt><dd>{money(invoices.reduce((sum, item) => sum + item.balanceNgwee, 0))}</dd></div>
            <div><dt>Verified payments</dt><dd>{money(verified.filter(payment => payment.tenantId === tenant.id).reduce((sum, payment) => sum + payment.amountNgwee, 0))}</dd></div>
          </dl>
          {last && <Button type="button" size="sm" variant="secondary" onClick={() => openInvoice(last.id)}>Latest invoice · {last.issuedAt.slice(0, 10)}</Button>}
        </li>;
      })}</ul>
    </Card>}
    </div>}
    {section === 'records' && <div className="workspace-section-enter space-y-4">
    <Card>
      <CardHeader title="Invoices" action={<Button type="button" variant="secondary" size="sm"
        onClick={() => void download('export=invoices', 'platinum-billing.csv')}>Export CSV</Button>} />
      {data.invoices.length === 0 && <p className="text-sm text-text-secondary">No invoices have been issued.</p>}
      <ul className="space-y-2">
        {[...data.invoices].sort((a, b) => b.period.localeCompare(a.period)).map(item => <li key={item.id}
          className="grid gap-3 rounded-lg border border-border-primary p-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
          <div className="min-w-0">
            <p className="break-words font-semibold">{data.platform ? item.businessName + ' / ' : ''}{item.period}</p>
            <p className="text-xs text-text-secondary">Issued {item.issuedAt.slice(0, 10)} / Due {item.effectiveDueAt.slice(0, 10)}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2"><BillingStatus status={item.status} />
            <span className="font-semibold tabular-nums">{money(item.balanceNgwee)} due</span>
          </div>
          <Button variant="secondary" size="sm" type="button" aria-pressed={selection === item.id}
            onClick={() => { if (selection === item.id) setSelection(''); else openInvoice(item.id); }}>{selection === item.id ? 'Close invoice' : 'View invoice'}</Button>
        </li>)}
      </ul>
    </Card>
    {invoice && <Card ref={selectedInvoicePanel} tabIndex={-1} role="region" aria-label="Selected invoice"
      className="workspace-section-enter space-y-4 scroll-mt-24 focus-visible:outline-2 focus-visible:outline-brand-primary">
      <CardHeader title={'Invoice · ' + invoice.period}
        subtitle={invoice.businessName + ' · Issued ' + invoice.issuedAt.slice(0, 10) + ' · Due ' + invoice.effectiveDueAt.slice(0, 10)}
        action={<Button type="button" size="sm" onClick={() => void download('invoice=' + encodeURIComponent(invoice.id), 'platinum-invoice.pdf')}>PDF invoice</Button>} />
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-primary pb-4">
        <dl className="flex flex-wrap gap-x-6 gap-y-3 [&_dt]:text-xs [&_dt]:text-text-secondary [&_dd]:tabular-nums">
          <div><dt>Amount due</dt><dd className="text-2xl font-semibold"><AnimatedNumber value={invoice.balanceNgwee} currency /></dd></div>
          <div><dt>Invoice total</dt><dd className="text-base font-semibold"><AnimatedNumber value={invoice.totalNgwee} currency /></dd></div>
        </dl>
        <BillingStatus status={invoice.status} />
      </div>
      <p className="break-all text-sm text-text-secondary">Invoice number {invoice.id}</p>
      {invoice.status === 'OUTSTANDING' && <p className="text-sm">{invoice.daysRemaining} days left to pay</p>}
      {invoice.status === 'VOIDED' && <p className="text-sm text-warning">Voided · {invoice.voidReason}</p>}
      {invoice.dispute && <p className="text-sm">{invoice.dispute.resolution ? 'Dispute resolved · ' + invoice.dispute.resolution : 'Disputed · ' + invoice.dispute.reason}</p>}
      {data.credits.filter(credit => credit.invoiceId === invoice.id).map(credit =>
        <p key={credit.id} className="text-sm">Credit note · {money(credit.amountNgwee)} · {credit.reason}</p>)}
      <details><summary className="cursor-pointer text-sm font-semibold">Transaction breakdown ({invoice.lineItems.length})</summary>
        <ul className="mt-2 space-y-1 text-sm">{invoice.lineItems.map(line => <li key={line.id}>{line.trackingReference} · {money(line.feeNgwee)}</li>)}</ul>
      </details>
      {/* Lenco Payment Configuration Display */}
      {data.lencoConfig && data.lencoConfig.isActive ? <div className="rounded-lg bg-brand-primary/10 border border-brand-primary/30 p-3 text-sm">
        <div className="flex items-center gap-2 mb-2">
          <Badge variant="brand" size="sm">LENCO</Badge>
          <strong>{data.lencoConfig.recipient}</strong>
        </div>
        <p className="font-mono">{data.lencoConfig.mobile}</p>
        <p>{data.lencoConfig.instructions}</p>
        {data.lencoConfig.referenceInstructions && <p><strong>Reference:</strong> {data.lencoConfig.referenceInstructions}</p>}
      </div> : data.destination ? <div className="rounded-lg bg-bg-tertiary p-3 text-sm">
        <strong>Lenco · {data.destination.recipient}</strong><p>{data.destination.mobile}</p>
        <p>{data.destination.instructions}</p><p>{data.destination.referenceInstructions}</p>
      </div> : <p className="text-sm text-text-muted">Payment destination has not been configured.</p>}
      {/* Payment Submission Forms */}
      {invoice.balanceNgwee > 0 && <>
        {!data.platform && form('submit', 'Submit full payment', <>
          <Field name="amountNgwee" caption="Amount paid in ngwee (100 ngwee = ZMW 1)" type="number" value={invoice.balanceNgwee} />
          <Field name="reference" caption="Payment reference" /><Field name="paidOn" caption="Payment date" type="date" />
          <label className="block text-sm">Payment proof (optional, up to 1 MB)<input className={input} name="proof" type="file" accept="application/pdf,image/png,image/jpeg" /></label>
        </>, { invoiceId: invoice.id })}
        {!data.platform && form('partial_submit', 'Submit partial payment', <>
          <Field name="amountNgwee" caption="Partial amount in ngwee" type="number" min="1" max={invoice.balanceNgwee} />
          <Field name="reference" caption="Payment reference" /><Field name="paidOn" caption="Payment date" type="date" />
          <label className="block text-sm">Payment proof (optional, up to 1 MB)<input className={input} name="proof" type="file" accept="application/pdf,image/png,image/jpeg" /></label>
          <p className="text-xs text-text-muted">This will create a partial payment that can be combined with others to settle the invoice.</p>
        </>, { invoiceId: invoice.id })}
        {!data.platform && (!invoice.dispute || !!invoice.dispute.resolution) && form('dispute_open', 'Raise dispute', <Field name="reason" caption="Dispute reason" />, { invoiceId: invoice.id })}
        {data.platform && <div className="grid gap-3 lg:grid-cols-3">
          {form('extend', 'Extend deadline', <><Field name="until" caption="New deadline" type="date" /><Field name="reason" caption="Reason" /></>, { invoiceId: invoice.id })}
          {form('reconcile', 'Record verified full payment', <>
            <Field name="amountNgwee" caption="Verified amount in ngwee" type="number" />
            <Field name="reference" caption="Payment reference" /><Field name="paidOn" caption="Payment date" type="date" />
            <Field name="reason" caption="Verification source" />
          </>, { invoiceId: invoice.id })}
          {form('void_invoice', 'Void invoice', <Field name="reason" caption="Void reason (required)" />, { invoiceId: invoice.id })}
        </div>}
      </>}
      {/* Partial Payments Display */}
      {displayedPartialPayments.length > 0 && <div className="space-y-3 border-t border-border-primary pt-4">
        <h4 className="text-sm font-semibold text-text-secondary">Partial Payments ({displayedPartialPayments.length})</h4>
        {[...displayedPartialPayments].sort((a, b) =>
          Number(b.status === 'PENDING') - Number(a.status === 'PENDING') || b.submittedAt.localeCompare(a.submittedAt)).map(payment => <div key={payment.id} className="space-y-2 rounded-lg border border-border-primary p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2"><strong className="break-all">{payment.reference}</strong>
            <span className="tabular-nums">{money(payment.amountNgwee)}</span><Badge variant={payment.status === 'APPROVED' ? 'success' : payment.status === 'PENDING' ? 'warning' : 'error'}>{payment.status}</Badge></div>
          <p className="text-text-secondary">Paid {payment.paidOn} · Submitted {payment.submittedAt.slice(0, 10)} {payment.reviewedAt && '· Reviewed ' + payment.reviewedAt.slice(0, 10)}</p>
          {payment.reason && <p>{payment.reason}</p>}
          {payment.hasProof && <Button variant="secondary" type="button" size="sm" onClick={() => void download('proof=' + encodeURIComponent(payment.id), 'payment-proof')}>Download proof</Button>}
          {data.platform && payment.status === 'PENDING' && form('partial_review', 'Record decision', <>
            <Select name="decision" caption="Decision" options={[{ id: 'APPROVED', name: 'Approve' }, { id: 'REJECTED', name: 'Reject' }]} />
            <Field name="reason" caption="Reason (required for rejection)" required={false} />
          </>, { paymentId: payment.id })}
        </div>)}
      </div>}
      {/* Disputes Display */}
      {invoice.dispute && <div className="space-y-3 border-t border-border-primary pt-4">
        <h4 className="text-sm font-semibold text-text-secondary">Dispute</h4>
        <div className="rounded-lg border border-border-primary p-3 text-sm">
          <p><strong>Status:</strong> {invoice.dispute.status === 'RESOLVED' ? 'Resolved' : invoice.dispute.status === 'ESCALATED' ? 'Escalated' : 'Open'}</p>
          <p><strong>Reason:</strong> {invoice.dispute.reason}</p>
          {invoice.dispute.resolution && <p><strong>Resolution:</strong> {invoice.dispute.resolution}</p>}
        </div>
        {data.platform && invoice.dispute.status === 'OPEN' && form('dispute_resolve', 'Resolve dispute', <Field name="reason" caption="Resolution" />, { invoiceId: invoice.id })}
      </div>}
      {invoice.refundDueNgwee > 0 && <p className="text-sm text-warning">Refund due · {money(invoice.refundDueNgwee)}</p>}
      {data.refunds.filter(refund => refund.invoiceId === invoice.id).map(refund =>
        <p key={refund.id} className="text-sm">Verified refund · {money(refund.amountNgwee)} · {refund.reason}</p>)}
      {data.platform && invoice.totalNgwee > 0 && form('credit', 'Issue credit', <>
        <Field name="amountNgwee" caption="Credit in ngwee" type="number" /><Field name="reason" caption="Reason" />
      </>, { invoiceId: invoice.id })}
      {data.platform && invoice.refundDueNgwee > 0 && form('refund', 'Record verified refund', <>
        <Field name="amountNgwee" caption="Refund in ngwee" type="number" /><Field name="reference" caption="Refund reference" />
        <Field name="reason" caption="Verification source" />
      </>, { invoiceId: invoice.id })}
    </Card>}
    {(data.charges.length > 0 || (data.platform && !!invoice?.lineItems.length)) && <Card className="space-y-3">
      <CardHeader title="Current month transactions" />
      <details><summary className="cursor-pointer text-sm">View {data.charges.length} transactions</summary>
        <ul className="mt-2 space-y-1 text-sm">{data.charges.map(charge =>
          <li key={charge.id}>{charge.trackingReference} · {charge.completedAt.slice(0, 10)} · {money(charge.feeNgwee)}</li>)}</ul>
      </details>
      {data.platform && form('reverse', 'Reverse usage charge', <>
        <Select name="chargeId" caption="Transaction" options={[...data.charges, ...(invoice?.lineItems ?? [])].map(charge =>
          ({ id: charge.id, name: charge.trackingReference + ' · ' + charge.period }))} />
        <Field name="reason" caption="Refund or reversal reason" />
      </>)}
    </Card>}
    <Card ref={paymentsPanel} tabIndex={-1} role="region" aria-label="Payment history"
      className="space-y-3 scroll-mt-24 focus-visible:outline-2 focus-visible:outline-brand-primary">
      <CardHeader title="Payments" subtitle={invoice ? 'Payments for ' + invoice.period : undefined} />
      {invoice && <Button variant="secondary" size="sm" type="button" onClick={() => setSelection('')}>Show all invoices and payments</Button>}
      {!displayedPayments.length && !displayedPartialPayments.length && <p className="text-sm text-text-secondary">No payment submissions yet.</p>}
      {/* Full Payments */}
      {[...displayedPayments].sort((a, b) =>
        Number(b.status === 'PENDING') - Number(a.status === 'PENDING') || b.submittedAt.localeCompare(a.submittedAt)).map(payment => <div key={payment.id} className="space-y-2 rounded-lg border border-border-primary p-3 text-sm">
        <div className="flex flex-wrap items-center gap-2"><strong className="break-all">{payment.reference}</strong>
          <span className="tabular-nums">{money(payment.amountNgwee)}</span><BillingStatus status={payment.status} /></div>
        <p className="text-text-secondary">Paid {payment.paidOn} · Submitted {payment.submittedAt.slice(0, 10)} {payment.reviewedAt && '· Reviewed ' + payment.reviewedAt.slice(0, 10)}</p>
        {payment.reason && <p>{payment.reason}</p>}
        {payment.hasProof && <Button variant="secondary" type="button" size="sm" onClick={() => void download('proof=' + encodeURIComponent(payment.id), 'payment-proof')}>Download proof</Button>}
        {data.platform && payment.status === 'PENDING' && form('review', 'Record decision', <>
          <Select name="decision" caption="Decision" options={[{ id: 'APPROVED', name: 'Approve' }, { id: 'REJECTED', name: 'Reject' }]} />
          <Field name="reason" caption="Reason (required for rejection)" required={false} />
        </>, { paymentId: payment.id })}
      </div>)}
      {/* Partial Payments */}
      {displayedPartialPayments.length > 0 && <div className="space-y-3 border-t border-border-primary pt-4">
        <h4 className="text-sm font-semibold text-text-secondary">Partial Payments ({displayedPartialPayments.length})</h4>
        {[...displayedPartialPayments].sort((a, b) =>
          Number(b.status === 'PENDING') - Number(a.status === 'PENDING') || b.submittedAt.localeCompare(a.submittedAt)).map(payment => <div key={payment.id} className="space-y-2 rounded-lg border border-border-primary p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2"><strong className="break-all">{payment.reference}</strong>
            <span className="tabular-nums">{money(payment.amountNgwee)}</span><Badge variant={payment.status === 'APPROVED' ? 'success' : payment.status === 'PENDING' ? 'warning' : 'error'}>{payment.status}</Badge></div>
          <p className="text-text-secondary">Paid {payment.paidOn} · Submitted {payment.submittedAt.slice(0, 10)} {payment.reviewedAt && '· Reviewed ' + payment.reviewedAt.slice(0, 10)}</p>
          {payment.reason && <p>{payment.reason}</p>}
          {payment.hasProof && <Button variant="secondary" type="button" size="sm" onClick={() => void download('proof=' + encodeURIComponent(payment.id), 'payment-proof')}>Download proof</Button>}
          {data.platform && payment.status === 'PENDING' && form('partial_review', 'Record decision', <>
            <Select name="decision" caption="Decision" options={[{ id: 'APPROVED', name: 'Approve' }, { id: 'REJECTED', name: 'Reject' }]} />
            <Field name="reason" caption="Reason (required for rejection)" required={false} />
          </>, { paymentId: payment.id })}
        </div>)}
      </div>}
    </Card>
    </div>}
    {data.platform && section === 'administration' && <Card className="workspace-section-enter space-y-4">
      <CardHeader title="Platform administration" />
      <div className="grid gap-3 lg:grid-cols-2">
        {form('tenant', 'Create business', <Field name="name" caption="Business name" />)}
        {form('draft', 'Generate or refresh invoice draft', <><Select name="tenantId" caption="Business" options={data.tenants} /><Field name="period" caption="Billing month" type="month" /></>)}
        {form('issue', 'Issue closed-period invoice', <><Select name="tenantId" caption="Business" options={data.tenants} /><Field name="period" caption="Billing month" type="month" /></>)}
        {data.drafts?.map(draft => <p key={draft.id} className="text-sm">Draft · {draft.businessName} · {draft.period} · {draft.lineItems.length} collections · {money(draft.totalNgwee)}</p>)}
        {form('hold', 'Update account access', <>
          <Select name="tenantId" caption="Business" options={data.tenants} />
          <Select name="state" caption="Access" options={[{ id: 'ACTIVE', name: 'Reactivate' }, { id: 'SUSPENDED', name: 'Suspend' }]} />
          <Field name="reason" caption="Reason" />
        </>)}
        {form('assign', 'Assign existing staff', <>
          <Select name="tenantId" caption="Business" options={data.tenants} />
          <Select name="userId" caption="Unassigned staff" options={(data.staff ?? []).filter(user => !user.tenantId)} />
        </>)}
        {form('tenant_toggle', 'Toggle business active status', <>
          <Select name="tenantId" caption="Business" options={data.tenants} />
          <Select name="state" caption="Status" options={[{ id: 'ACTIVE', name: 'Activate' }, { id: 'INACTIVE', name: 'Deactivate' }]} />
          <Field name="reason" caption="Reason" />
        </>)}
        {form('lenco_configure', 'Configure Lenco payment destination', <>
          <Field name="feeNgwee" caption="Fee per collection (ngwee)" type="number" value={data.feeNgwee} />
          <Field name="days" caption="Payment window (days)" type="number" value={data.paymentWindowDays} />
          <hr className="my-2 border-border-primary" />
          <p className="text-xs font-semibold text-text-secondary mb-2">Lenco Payment Configuration</p>
          <Field name="recipient" caption="Recipient name" value={data.lencoConfig?.recipient ?? data.destination?.recipient} required={false} />
          <Field name="mobile" caption="Mobile money number" value={data.lencoConfig?.mobile ?? data.destination?.mobile} required={false} />
          <Field name="accountName" caption="Account name (optional)" value={data.lencoConfig?.accountName} required={false} />
          <Field name="accountNumber" caption="Account number (optional)" value={data.lencoConfig?.accountNumber} required={false} />
          <Field name="instructions" caption="Payment instructions" value={data.lencoConfig?.instructions ?? data.destination?.instructions} required={false} />
          <Field name="referenceInstructions" caption="Reference instructions" value={data.lencoConfig?.referenceInstructions ?? data.destination?.referenceInstructions} required={false} />
          <Select name="isActive" caption="Status" options={[{ id: 'true', name: 'Active' }, { id: 'false', name: 'Inactive' }]} value={data.lencoConfig?.isActive ? 'true' : 'false'} />
        </>)}
      </div>
      <details><summary className="cursor-pointer text-sm font-semibold">Account access history</summary>
        <ul className="mt-2 text-sm">{data.enforcement?.slice().reverse().map((entry, i) =>
          <li key={i}>{entry.changedAt} · {data.tenants.find(tenant => tenant.id === entry.tenantId)?.name} · {entry.state}</li>)}</ul>
      </details>
      <details><summary className="cursor-pointer text-sm font-semibold">Billing audit log ({data.audit?.length ?? 0})</summary>
        <ul className="mt-2 text-sm">{data.audit?.slice().reverse().map((entry, i) => <li className="border-b border-border-primary py-2"
          key={i}>{entry.at} · {entry.action} · {entry.actor} · {entry.target} {entry.reason}</li>)}</ul>
      </details>
      <details><summary className="cursor-pointer text-sm font-semibold">Open disputes ({data.disputes?.filter(d => d.status === 'OPEN').length ?? 0})</summary>
        <ul className="mt-2 text-sm">{(data.disputes ?? []).filter(d => d.status === 'OPEN').slice().reverse().map((dispute, i) => <li className="border-b border-border-primary py-2" key={i}>
          {dispute.openedAt.slice(0, 10)} · {data.tenants.find(t => t.id === dispute.tenantId)?.name} · Invoice {dispute.invoiceId} · {dispute.reason}
        </li>)}</ul>
      </details>
    </Card>}
  </div>;
}
