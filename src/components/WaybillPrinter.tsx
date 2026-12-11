'use client';

import React, { useEffect, useState } from 'react';
import { Parcel } from '@/types';
import { BarcodeRenderer } from './BarcodeRenderer';
import { BRANCHES } from '@/lib/constants';
import { Printer, X } from 'lucide-react';

interface WaybillPrinterProps {
  parcel: Parcel;
  onClose: () => void;
  token: string;
}

export const WaybillPrinter: React.FC<WaybillPrinterProps> = ({ parcel, onClose, token }) => {
  const originBranch = BRANCHES.find(b => b.id === parcel.originBranchId);
  const destBranch = BRANCHES.find(b => b.id === parcel.destinationBranchId);

  const [history, setHistory] = useState<{ event_id: number; timestamp_utc: string; previous_status?: string; new_status: string; branch_id: string; acting_user_id: string; related_entity_id?: string }[]>();
  const [historyError, setHistoryError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/v1/parcels/' + encodeURIComponent(parcel.id), {
      headers: { Authorization: 'Bearer ' + token }, signal: controller.signal,
    }).then(async response => {
      if (!response.ok) throw Error('Could not load parcel history');
      const result = await response.json();
      setHistory(result.data.custody_history);
    }).catch(() => { if (!controller.signal.aborted) setHistoryError(true); });
    return () => controller.abort();
  }, [parcel.id, token]);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4 backdrop-blur-sm overflow-y-auto">
      <div className="bg-white rounded-xl shadow-2xl max-w-2xl w-full p-6 text-[#0B0F14] border border-[#E6EBFB]">
        <div className="flex justify-between items-center pb-4 border-b border-[#E6EBFB]">
          <div>
            <h2 className="text-xl font-bold text-[#0B0F14] flex items-center gap-2">
              <Printer className="w-5 h-5 text-[#2449C9]" />
              Waybill & Consignment Documents
            </h2>
            <p className="text-xs text-[#59657D]">Ref: {parcel.trackingReference}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handlePrint}
              className="bg-[#D4F53C] hover:bg-[#2449C9] text-[#0B0F14] font-bold px-4 py-2 rounded-lg text-sm flex items-center gap-1.5 shadow-sm transition-all"
            >
              <Printer className="w-4 h-4" /> Print Document
            </button>
            <button
              onClick={onClose}
              className="p-2 text-[#4C5873] hover:text-[#4C5873] rounded-lg hover:bg-slate-100"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <details className="mt-3 print:hidden">
          <summary className="cursor-pointer text-sm font-semibold">Movement history</summary>
          {historyError ? <p>Could not load movement history.</p> : !history ? <p>Loading history…</p> : history.length === 0 ? <p>No movements recorded.</p> :
            <ol className="max-h-40 space-y-2 overflow-y-auto text-xs">{[...history].sort((a, b) => a.timestamp_utc.localeCompare(b.timestamp_utc)).map(event => (
              <li key={event.event_id}>
                <strong>{event.previous_status?.replaceAll('_', ' ') ?? 'New parcel'} → {event.new_status.replaceAll('_', ' ')}</strong>
                <p>{new Date(event.timestamp_utc).toLocaleString()} · {BRANCHES.find(b => b.id === event.branch_id)?.name ?? event.branch_id} · {event.acting_user_id}</p>
                {event.related_entity_id && <p>Related record {event.related_entity_id}</p>}
              </li>
            ))}</ol>}
        </details>

        {/* Printable Area */}
        <div className="print-area mt-4 border-2 border-dashed border-[#D7DFF3] p-6 rounded-lg bg-slate-50 text-[#0B0F14] font-mono text-xs">
          {/* Header */}
          <div className="border-b-2 border-[#E3E8F8] pb-3 flex justify-between items-start">
            <div>
              <h1 className="text-lg font-black tracking-widest text-[#0B0F14]">PLATINUM COURIER</h1>
              <p className="text-[10px] text-[#4C5873]">CENTRALIZED LOGISTICS NETWORK</p>
              <p className="text-[10px]">Origin: {originBranch?.name || parcel.originBranchId}</p>
            </div>
            <div className="text-right">
              <span className="inline-block bg-white text-[#2449C9] font-black px-2 py-0.5 text-sm rounded">
                DEST: {destBranch?.name || parcel.destinationBranchId}
              </span>
              <p className="text-[10px] text-[#59657D] mt-1">Date: {new Date(parcel.bookingTimestamp).toLocaleDateString()}</p>
            </div>
          </div>

          {/* Barcode Section */}
          <div className="py-4 my-2 border-b border-[#D7DFF3] text-center bg-white rounded border">
            <BarcodeRenderer value={parcel.id} type="both" width={1.5} height={60} showText={false} />
            <p className="mt-2 break-all">Parcel ID {parcel.id}</p>
            <p>{parcel.trackingReference}</p>
          </div>

          {/* Sender & Recipient Grid */}
          <div className="grid grid-cols-2 gap-4 py-3 border-b border-[#D7DFF3] text-[11px]">
            <div className="border-r border-[#E6EBFB] pr-2">
              <span className="font-bold text-[#59657D] block uppercase text-[9px]">SENDER</span>
              <p className="font-bold text-[#0B0F14]">{parcel.senderName}</p>
              <p className="text-[#334261]">{parcel.senderPhone}</p>
              {parcel.senderNationalId && <p className="text-[#59657D]">ID: {parcel.senderNationalId}</p>}
            </div>
            <div className="pl-2">
              <span className="font-bold text-[#59657D] block uppercase text-[9px]">RECIPIENT (COLLECTOR)</span>
              <p className="font-bold text-[#0B0F14]">{parcel.recipientName}</p>
              <p className="text-[#334261]">{parcel.recipientPhone}</p>
              <p className="text-[#4C5873]">{parcel.recipientAddress || 'Counter Pickup'}</p>
            </div>
          </div>

          {/* Dimensions & Commodity */}
          <div className="grid grid-cols-3 gap-2 py-3 border-b border-[#D7DFF3] text-[11px]">
            <div>
              <span className="font-bold text-[#59657D] block uppercase text-[9px]">ACTUAL WEIGHT</span>
              <p className="font-bold">{parcel.dimensions.actualWeightKg} kg</p>
            </div>
            <div>
              <span className="font-bold text-[#59657D] block uppercase text-[9px]">VOLUMETRIC</span>
              <p className="font-bold">{parcel.dimensions.volumetricWeightKg} kg</p>
            </div>
            <div>
              <span className="font-bold text-[#59657D] block uppercase text-[9px]">CHARGEABLE WT</span>
              <p className="font-bold text-[#0B1A5C] font-mono text-sm">{parcel.dimensions.chargeableWeightKg} kg</p>
            </div>
          </div>

          {/* Commodity & Handling */}
          <div className="py-2 border-b border-[#D7DFF3] text-[10px]">
            <p><span className="font-bold">Goods:</span> {parcel.goodsDescription}</p>
            <div className="flex gap-4 mt-1">
              <span>Declared Value: K{parcel.declaredValueZmw.toFixed(2)}</span>
              {parcel.isFragile && <span className="text-red-600 font-bold">⚠️ FRAGILE</span>}
              {parcel.isPerishable && <span className="text-red-600 font-bold">⏱️ PERISHABLE</span>}
            </div>
          </div>

          {/* Financial Summary */}
          <div className="pt-3 flex justify-between items-center text-xs">
            <div>
              <p className="text-[10px] text-[#4C5873]">Payment: <span className="font-bold text-[#0B0F14]">{parcel.paymentMethod || 'PREPAID'}</span></p>
              <p className="text-[10px] text-[#59657D]">Receipt: {parcel.paymentReceiptNumber || 'N/A'}</p>
            </div>
            <div className="text-right">
              <span className="text-[10px] text-[#4C5873] block">TOTAL PAID (INCL VAT)</span>
              <span className="text-base font-black text-[#0B0F14] font-mono">ZMW {parcel.pricing.totalPayableZmw.toFixed(2)}</span>
            </div>
          </div>

          {/* Footer Note */}
          <div className="mt-4 pt-2 border-t border-[#D7DFF3] text-[9px] text-[#4C5873] text-center">
            Recipient must present SMS OTP and National Registration Card (NRC) for collection.
          </div>
        </div>
      </div>
    </div>
  );
};
