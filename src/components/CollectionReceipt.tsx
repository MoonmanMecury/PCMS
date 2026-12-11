'use client';

import { useEffect, useState } from 'react';
import { Printer, X } from 'lucide-react';
import { BRANCHES } from '@/lib/constants';
import type { DbCollectionRecord, DbParcel } from '@/lib/server/db';
import { BarcodeRenderer } from './BarcodeRenderer';
import { Button } from './ui/Button';

function branchLabel(id: string) {
  return BRANCHES.find(branch => branch.id === id)?.name ?? id;
}

export function CollectionReceipt({ reference, token, onClose }: {
  reference: string;
  token: string;
  onClose: () => void;
}) {
  const [receipt, setReceipt] = useState<{ parcel: DbParcel; collection_record: DbCollectionRecord } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    async function loadReceipt() {
      try {
        const response = await fetch('/api/v1/parcels/' + encodeURIComponent(reference), {
          headers: { Authorization: 'Bearer ' + token },
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!response.ok) throw new Error('Unable to load collection');
        const { data } = await response.json();
        if (!data?.collection_record || data.parcel?.current_parcel_status !== 'COLLECTED') {
          throw new Error('Missing collection record');
        }
        setReceipt(data);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void loadReceipt();
    return () => controller.abort();
  }, [reference, token]);

  const parcel = receipt?.parcel;
  const collection = receipt?.collection_record;

  return (
    <div className="collection-receipt-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3 backdrop-blur-sm sm:p-6">
      <section role="dialog" aria-modal="true" aria-labelledby="collection-receipt-title"
        className="collection-receipt-panel flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-bg-primary shadow-2xl">
        <header className="no-print flex items-center justify-between gap-2 border-b border-border-primary p-3 sm:p-5">
          <h2 id="collection-receipt-title" className="text-sm font-semibold text-text-primary">Collection receipt</h2>
          <div className="flex shrink-0 items-center gap-1">
            <Button size="sm" disabled={!receipt} leftIcon={<Printer size={16} />} onClick={() => window.print()}>Print receipt</Button>
            <Button variant="ghost" size="icon" aria-label="Close collection receipt" onClick={onClose}><X size={19} /></Button>
          </div>
        </header>

        {parcel && collection ? (
          <article className="print-area collection-receipt-paper overflow-y-auto bg-white p-4 text-sm text-slate-950 sm:p-7">
            <div className="border-b border-slate-200 pb-4 text-center">
              <h3 className="text-xl font-bold">Platinum Courier</h3>
              <p>Parcel collection receipt</p>
              <div className="mt-2 flex justify-center">
                <BarcodeRenderer value={parcel.tracking_reference} height={32} width={1.4} showText={false} />
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-3 break-words py-4 text-xs sm:text-sm">
              {[
                ['Receipt number', collection.release_receipt_number],
                ['Tracking reference', parcel.tracking_reference],
                ['Collected at (CAT)', new Intl.DateTimeFormat('en-ZM', {
                  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Lusaka',
                }).format(new Date(collection.collection_timestamp))],
                ['Collection branch', branchLabel(collection.branch_id)],
                ['Origin branch', branchLabel(parcel.origin_branch_id)],
                ['Verification', collection.is_manager_override ? 'Manager-authorized release' : 'OTP verified'],
                ['Collector name', collection.collector_full_name],
                ['Collector phone', collection.collector_phone],
                ['Collected by', collection.is_proxy_collection ? 'Authorized proxy' : 'Registered recipient'],
                ...(collection.is_proxy_collection ? [['Registered recipient', parcel.recipient_name]] : []),
                ['Goods', parcel.description_of_goods],
                ['Chargeable weight', parcel.chargeable_weight_kg + ' kg'],
                ['Declared value', 'ZMW ' + parcel.declared_value_zmw.toFixed(2)],
                ['Payment status', parcel.payment_status.replaceAll('_', ' ')],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-slate-600">{label}</dt>
                  <dd className="font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
            <footer className="grid grid-cols-2 gap-4 border-t border-slate-200 pt-6 text-xs">
              <p className="border-t border-slate-400 pt-2">Collector signature</p>
              <p className="border-t border-slate-400 pt-2">Handover clerk signature</p>
            </footer>
          </article>
        ) : (
          <p className="p-5 text-sm text-text-secondary" role={failed ? 'alert' : 'status'}>
            {failed ? 'No saved collection receipt could be loaded for this parcel.' : 'Loading collection receipt…'}
          </p>
        )}
      </section>
    </div>
  );
}
