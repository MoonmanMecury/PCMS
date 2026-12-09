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
    <article className="w-full max-w-md space-y-4 rounded-2xl border border-border-primary bg-bg-card p-7">
      <p>Platinum Courier</p><h1 className="font-serif text-3xl">Payment verification</h1>
      <strong>{payment.payment_status.replaceAll('_', ' ')} · ZMW {payment.total_amount_zmw.toFixed(2)}</strong>
      <dl>{Object.entries({ Receipt: payment.receipt_number, Tracking: parcel.tracking_reference, Route: route,
        Method: payment.payment_method.replaceAll('_', ' '), Issued: payment.payment_timestamp }).map(([label,value]) =>
        <div key={label} className="py-2 border-b border-border-primary"><dt className="text-xs text-text-muted">{label}</dt><dd>{value}</dd></div>)}</dl>
      <a className="underline" href={'/api/v1/receipts/' + key + '/pdf'}>Download PDF receipt</a>
    </article>
  </main>;
}
