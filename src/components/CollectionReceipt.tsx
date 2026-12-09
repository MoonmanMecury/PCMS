'use client';

import React from 'react';
import { Parcel } from '@/types';
import { BRANCHES } from '@/lib/constants';
import { BarcodeRenderer } from './BarcodeRenderer';
import { Printer, X, CheckCircle, ShieldAlert, UserCheck, Calendar } from 'lucide-react';

interface CollectionReceiptProps {
  parcel: Parcel;
  onClose: () => void;
}

export const CollectionReceipt: React.FC<CollectionReceiptProps> = ({
  parcel,
  onClose
}) => {
  const originBranch = BRANCHES.find(b => b.id === parcel.originBranchId);
  const destBranch = BRANCHES.find(b => b.id === parcel.destinationBranchId);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#F4F6FF] backdrop-blur-sm">
      <div className="bg-white border border-[#DDE3F5] rounded-2xl w-full max-w-xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Modal Controls Bar */}
        <div className="px-6 py-4 border-b border-[#DDE3F5] flex items-center justify-between bg-[#F4F6FF] no-print">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-emerald-500/10 text-emerald-400 rounded-lg">
              <CheckCircle className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#0B0F14] uppercase tracking-wider">
                Official Collection Release Voucher
              </h2>
              <p className="text-xs text-[#4C5873] font-mono">{parcel.trackingReference}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handlePrint}
              className="px-4 py-2 bg-[#D4F53C] hover:bg-[#D4F53C] text-[#0B0F14] text-xs font-bold rounded-lg flex items-center gap-1.5 transition-all shadow-md active:scale-95 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Print Handover Voucher</span>
            </button>
            <button
              onClick={onClose}
              className="p-2 text-[#4C5873] hover:text-[#0B0F14] hover:bg-[#EDF1FF] rounded-lg transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Document Body */}
        <div className="flex-1 overflow-y-auto p-6 bg-white printable-document">
          <div className="max-w-lg mx-auto bg-white text-[#0B0F14] p-6 rounded-xl shadow-lg border border-[#E6EBFB] text-xs font-sans">
            
            {/* Header */}
            <div className="border-b-2 border-[#E3E8F8] pb-3 mb-4 text-center">
              <h1 className="text-xl font-black uppercase tracking-tight text-[#0B0F14]">
                PLATINUM COURIER
              </h1>
              <p className="text-[10px] uppercase font-bold tracking-widest text-emerald-700">
                Official Consignment Handover & Custody Discharge Receipt
              </p>
              <p className="text-[9px] text-[#59657D] mt-0.5">
                Terminal Delivery State (TRN-009) • Customer Handover
              </p>

              <div className="mt-2 flex justify-center">
                <BarcodeRenderer value={parcel.trackingReference} type="barcode" height={35} width={1.6} />
              </div>
            </div>

            {/* Handover Details */}
            <div className="space-y-3 mb-4">
              <div className="bg-slate-50 p-3 rounded border border-[#E6EBFB] grid grid-cols-2 gap-2 text-[10px]">
                <div>
                  <span className="text-[#59657D] block uppercase">Tracking Reference:</span>
                  <span className="font-mono font-bold text-[#0B0F14] text-xs">{parcel.trackingReference}</span>
                </div>
                <div>
                  <span className="text-[#59657D] block uppercase">Collection Date:</span>
                  <span className="font-mono text-[#0B1A5C]">{new Date(parcel.lastUpdatedTimestamp).toLocaleString()}</span>
                </div>
                <div>
                  <span className="text-[#59657D] block uppercase">Collection Branch:</span>
                  <span className="font-semibold text-[#0B1A5C]">{destBranch?.name} ({destBranch?.code})</span>
                </div>
                <div>
                  <span className="text-[#59657D] block uppercase">Origin Branch:</span>
                  <span className="font-semibold text-[#0B1A5C]">{originBranch?.code}</span>
                </div>
              </div>

              {/* Collector Details Card */}
              <div className="bg-emerald-50/70 p-3.5 rounded border border-emerald-200 text-[11px] space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[9px] uppercase font-black tracking-wider text-emerald-800">
                    {parcel.isProxyCollection ? 'AUTHORISED PROXY COLLECTOR' : 'REGISTERED RECIPIENT COLLECTOR'}
                  </span>
                  {parcel.collectorIdNumber === 'MANAGER_OVERRIDE' && (
                    <span className="px-1.5 py-0.5 rounded text-[8px] font-black bg-red-100 text-red-700 uppercase">
                      MANAGER OVERRIDE (OVR-001)
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <span className="text-[9px] text-[#59657D] block">Name of Collector:</span>
                    <span className="font-bold text-[#0B0F14] text-xs">
                      {parcel.collectorName || parcel.recipientName}
                    </span>
                  </div>
                  <div>
                    <span className="text-[9px] text-[#59657D] block">National ID / Verification:</span>
                    <span className="font-mono font-bold text-[#0B0F14]">
                      {parcel.collectorIdType || 'NRC'}: {parcel.collectorIdNumber || 'VERIFIED'}
                    </span>
                  </div>
                </div>

                {parcel.isProxyCollection && (
                  <p className="text-[9px] text-[#4C5873] italic pt-1 border-t border-emerald-200">
                    Collected on behalf of registered recipient: <strong>{parcel.recipientName}</strong> ({parcel.recipientPhone})
                  </p>
                )}
              </div>

              {/* Consignment Specs */}
              <div className="border border-[#E6EBFB] rounded p-3 text-[10px] space-y-1">
                <div className="flex justify-between">
                  <span className="text-[#59657D]">Goods Description:</span>
                  <span className="font-semibold text-[#0B1A5C]">{parcel.goodsDescription}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#59657D]">Chargeable Weight:</span>
                  <span className="font-mono text-[#0B1A5C]">{parcel.dimensions.chargeableWeightKg} kg</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#59657D]">Declared Value:</span>
                  <span className="font-mono text-[#0B1A5C]">ZMW {parcel.declaredValueZmw.toLocaleString()}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#59657D]">Payment Status:</span>
                  <span className="font-bold text-emerald-700 font-mono">PAID IN FULL ({parcel.paymentMethod})</span>
                </div>
              </div>
            </div>

            {/* Signature Acknowledgment */}
            <div className="border-t border-[#D7DFF3] pt-3 text-[10px] space-y-3">
              <p className="text-[9px] text-[#4C5873]">
                I hereby acknowledge receipt of the above consignment in good exterior condition and release Platinum Courier of all further transit custody liability.
              </p>

              <div className="grid grid-cols-2 gap-4 pt-2">
                <div>
                  <span className="text-[9px] text-[#4C5873] block mb-4">Customer / Collector Signature:</span>
                  <div className="border-b border-dashed border-slate-400"></div>
                </div>
                <div>
                  <span className="text-[9px] text-[#4C5873] block mb-4">Handover Clerk Signature:</span>
                  <div className="border-b border-dashed border-slate-400"></div>
                </div>
              </div>
            </div>

          </div>
        </div>
      </div>
    </div>
  );
};
