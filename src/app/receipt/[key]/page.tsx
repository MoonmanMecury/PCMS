import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { findReceipt } from '@/lib/server/receipt';
import { withDatabase } from '@/lib/server/db';

export const metadata = { title: 'Verify payment receipt | Platinum Courier', robots: { index: false, follow: false } };

type Props = { params: Promise<{ key: string }> };
export default function VerifyReceipt(props: Props) {
  return <Suspense fallback={<main role="status">Checking payment record…</main>}><PaymentRecord {...props} /></Suspense>;
}

async function PaymentRecord({ params }: Props) {
  const { key } = await params;
  const receipt = await withDatabase(() => findReceipt(key));
  if (!receipt) notFound();
  const { payment, parcel, route } = receipt;
  return <main className="min-h-dvh grid place-items-center bg-bg-primary p-5">
    <article className="w-full max-w-md space-y-4 rounded-2xl border border-border-primary bg-bg-card p-5 sm:p-6">
      <p className="text-sm font-semibold text-text-secondary">Platinum Courier</p><h1 className="font-serif text-3xl text-text-primary">Payment verification</h1>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-primary bg-bg-secondary p-4">
        <span className="text-sm text-text-secondary">{payment.payment_status.replaceAll('_', ' ')}</span>
        <strong className="text-xl font-semibold tabular-nums">ZMW {payment.total_amount_zmw.toFixed(2)}</strong>
      </div>
      <dl className="divide-y divide-border-primary">{Object.entries({ Receipt: payment.receipt_number, Tracking: parcel.tracking_reference, Route: route,
        Method: payment.payment_method.replaceAll('_', ' '), Issued: payment.payment_timestamp }).map(([label,value]) =>
        <div key={label} className="grid grid-cols-[5rem_minmax(0,1fr)] gap-3 py-2"><dt className="text-sm text-text-secondary">{label}</dt><dd className="break-words text-sm tabular-nums">{value}</dd></div>)}</dl>
      <a className="inline-flex min-h-11 items-center rounded-lg border border-border-primary px-3 text-sm font-semibold text-brand-primary hover:bg-bg-tertiary" href={'/api/v1/receipts/' + key + '/pdf'}>Download PDF receipt</a>
    </article>
  </main>;
}
