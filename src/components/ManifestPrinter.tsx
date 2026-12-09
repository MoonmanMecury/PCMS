'use client';

import React from 'react';
import { Manifest, Parcel } from '@/types';
import { BRANCHES } from '@/lib/constants';
import { BarcodeRenderer } from './BarcodeRenderer';
import { Printer, X, ShieldCheck, Truck, MapPin, Calendar, UserCheck } from 'lucide-react';

interface ManifestPrinterProps {
  manifest: Manifest;
  parcels: Parcel[];
  onClose: () => void;
}

export const ManifestPrinter: React.FC<ManifestPrinterProps> = ({
  manifest,
  parcels,
  onClose
}) => {
  const originBranch = BRANCHES.find(b => b.id === manifest.originBranchId);
  const destBranch = BRANCHES.find(b => b.id === manifest.destinationBranchId);

  // Manifest parcels
  const manifestParcels = parcels.filter(p => manifest.parcelIds.includes(p.id));
  const totalWeight = manifestParcels.reduce((sum, p) => sum + p.dimensions.chargeableWeightKg, 0);
  const totalValue = manifestParcels.reduce((sum, p) => sum + p.declaredValueZmw, 0);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#F4F6FF] backdrop-blur-sm">
      <div className="bg-white border border-[#DDE3F5] rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Modal Controls Bar */}
        <div className="px-6 py-4 border-b border-[#DDE3F5] flex items-center justify-between bg-[#F4F6FF] no-print">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-[#D4F53C]/10 text-[#2449C9] rounded-lg">
              <Truck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#0B0F14] uppercase tracking-wider">Inter-Branch Transit Manifest</h2>
              <p className="text-xs text-[#4C5873] font-mono">{manifest.manifestNumber}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handlePrint}
              className="px-4 py-2 bg-[#D4F53C] hover:bg-[#D4F53C] text-[#0B0F14] text-xs font-bold rounded-lg flex items-center gap-2 transition-all shadow-md active:scale-95 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Print Official Manifest</span>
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
        <div className="flex-1 overflow-y-auto p-6 sm:p-8 bg-white printable-document">
          <div className="max-w-3xl mx-auto bg-white text-[#0B0F14] p-8 rounded-xl shadow-lg border border-[#E6EBFB] text-xs font-sans">
            
            {/* Header & Logo */}
            <div className="border-b-2 border-[#E3E8F8] pb-4 mb-4">
              <div className="flex items-start justify-between">
                <div>
                  <h1 className="text-2xl font-black uppercase tracking-tight text-[#0B0F14]">
                    PLATINUM COURIER
                  </h1>
                  <p className="text-[10px] uppercase font-bold tracking-widest text-[#2449C9]">
                    Domestic Logistics Network • Official Dispatch Manifest
                  </p>
                  <p className="text-[9px] text-[#59657D] mt-1">Single-Leg Trunk Route Transfer (DEC-001)</p>
                </div>
                <div className="text-right">
                  <span className="inline-block px-3 py-1 bg-white text-[#2449C9] text-[10px] font-black uppercase rounded tracking-wider">
                    {manifest.status}
                  </span>
                  <p className="text-[10px] text-[#59657D] mt-1 font-mono">
                    Created: {new Date(manifest.createdAt).toLocaleDateString()} {new Date(manifest.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </p>
                </div>
              </div>

              {/* Barcode representation of manifest number */}
              <div className="mt-3 flex justify-center bg-white p-2 border border-[#E6EBFB] rounded">
                <BarcodeRenderer value={manifest.manifestNumber} type="barcode" height={40} width={1.8} />
              </div>
            </div>

            {/* Leg Route Details Grid */}
            <div className="grid grid-cols-2 gap-4 bg-slate-50 p-4 rounded-lg border border-[#E6EBFB] mb-5">
              <div>
                <p className="text-[9px] font-bold uppercase text-[#4C5873] flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-emerald-600" /> Origin Branch (Dispatching)
                </p>
                <p className="font-bold text-sm text-[#0B0F14] mt-0.5">{originBranch?.name}</p>
                <p className="text-[10px] text-[#4C5873] font-mono">Code: {originBranch?.code} • {originBranch?.city}</p>
                <p className="text-[10px] text-[#59657D]">{originBranch?.phone}</p>
              </div>

              <div>
                <p className="text-[9px] font-bold uppercase text-[#4C5873] flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-blue-600" /> Destination Branch (Receiving)
                </p>
                <p className="font-bold text-sm text-[#0B0F14] mt-0.5">{destBranch?.name}</p>
                <p className="text-[10px] text-[#4C5873] font-mono">Code: {destBranch?.code} • {destBranch?.city}</p>
                <p className="text-[10px] text-[#59657D]">{destBranch?.phone}</p>
              </div>
            </div>

            {/* Vehicle & Custody Details Grid */}
            <div className="grid grid-cols-4 gap-3 bg-amber-50/60 p-3.5 rounded-lg border border-amber-200/80 mb-5 text-[11px]">
              <div>
                <span className="text-[9px] uppercase font-bold text-[#59657D] block">Vehicle Reg</span>
                <span className="font-mono font-bold text-[#0B0F14]">{manifest.vehicleRegistration || 'PENDING'}</span>
              </div>
              <div>
                <span className="text-[9px] uppercase font-bold text-[#59657D] block">Carrier Fleet</span>
                <span className="font-semibold text-[#0B1A5C]">{manifest.carrierType === 'INTERNAL_FLEET' ? 'Internal Fleet' : '3rd-Party Carrier'}</span>
              </div>
              <div>
                <span className="text-[9px] uppercase font-bold text-[#59657D] block">Driver Name</span>
                <span className="font-bold text-[#0B0F14]">{manifest.driverFullName || 'UNASSIGNED'}</span>
                <span className="text-[9px] text-[#59657D] block font-mono">{manifest.driverPhone}</span>
              </div>
              <div>
                <span className="text-[9px] uppercase font-bold text-[#59657D] block">Tamper Seal #</span>
                <span className="font-mono font-bold text-red-600 flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {manifest.tamperSealNumber || 'UNSEALED'}
                </span>
              </div>
            </div>

            {/* Line Items Table */}
            <div className="mb-6">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-bold text-xs uppercase tracking-wider text-[#0B1A5C]">
                  Consignment Line Items ({manifestParcels.length} Pieces)
                </h3>
                <span className="text-[10px] text-[#59657D]">
                  Aggregate Weight: <strong className="text-[#0B0F14] font-mono">{totalWeight.toFixed(1)} kg</strong> | Declared Value: <strong className="text-[#0B0F14] font-mono">ZMW {totalValue.toLocaleString()}</strong>
                </span>
              </div>

              <div className="border border-[#D7DFF3] rounded overflow-hidden">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-100 border-b border-[#D7DFF3] text-[9px] font-bold uppercase text-[#4C5873]">
                      <th className="py-2 px-2.5">#</th>
                      <th className="py-2 px-2.5">Tracking Number</th>
                      <th className="py-2 px-2.5">Sender</th>
                      <th className="py-2 px-2.5">Recipient</th>
                      <th className="py-2 px-2.5">Description</th>
                      <th className="py-2 px-2.5 text-right">Chg Wt</th>
                      <th className="py-2 px-2.5 text-right">Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6EBFB] text-[10px]">
                    {manifestParcels.map((parcel, idx) => (
                      <tr key={parcel.id} className="hover:bg-slate-50">
                        <td className="py-2 px-2.5 text-[#4C5873] font-mono">{idx + 1}</td>
                        <td className="py-2 px-2.5 font-mono font-bold text-[#0B0F14]">{parcel.trackingReference}</td>
                        <td className="py-2 px-2.5 text-[#334261]">{parcel.senderName}</td>
                        <td className="py-2 px-2.5 text-[#334261]">{parcel.recipientName}</td>
                        <td className="py-2 px-2.5 text-[#4C5873] max-w-[150px] truncate">{parcel.goodsDescription}</td>
                        <td className="py-2 px-2.5 text-right font-mono font-semibold">{parcel.dimensions.chargeableWeightKg} kg</td>
                        <td className="py-2 px-2.5 text-right font-mono text-[#4C5873]">K{parcel.declaredValueZmw}</td>
                      </tr>
                    ))}
                    {manifestParcels.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-6 text-center text-[#4C5873] italic">
                          No parcels attached to this manifest yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-100 font-bold border-t border-[#D7DFF3] text-[10px]">
                      <td colSpan={5} className="py-2 px-2.5 text-right uppercase">Manifest Totals:</td>
                      <td className="py-2 px-2.5 text-right font-mono text-[#0B0F14]">{totalWeight.toFixed(1)} kg</td>
                      <td className="py-2 px-2.5 text-right font-mono text-[#0B0F14]">ZMW {totalValue.toLocaleString()}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* Handover & Signatures Section (WF-04) */}
            <div className="border-t border-[#D7DFF3] pt-4 mt-6">
              <p className="text-[9px] font-bold uppercase tracking-wider text-[#59657D] mb-4">
                Chain of Custody Handover Sign-Off (Origin Dispatch Bay)
              </p>

              <div className="grid grid-cols-2 gap-8 text-[10px]">
                {/* Dispatch Clerk Sign */}
                <div className="border border-[#E6EBFB] p-3 rounded">
                  <div className="flex items-center gap-1.5 font-bold text-[#0B1A5C] mb-6">
                    <UserCheck className="w-3.5 h-3.5 text-[#2449C9]" />
                    <span>Origin Dispatch Clerk Certification</span>
                  </div>
                  <div className="space-y-3">
                    <div className="border-b border-dashed border-[#D7DFF3] pb-1">
                      <span className="text-[9px] text-[#4C5873] block">Staff Name / ID:</span>
                      <span className="font-semibold text-[#334261]">Chimwemwe Phiri (EMP-0021)</span>
                    </div>
                    <div className="border-b border-dashed border-[#D7DFF3] pb-4">
                      <span className="text-[9px] text-[#4C5873] block">Signature:</span>
                    </div>
                    <div>
                      <span className="text-[9px] text-[#4C5873] block">Date & Time:</span>
                      <span className="font-mono text-[#4C5873]">{manifest.dispatchedAt ? new Date(manifest.dispatchedAt).toLocaleString() : '____________________'}</span>
                    </div>
                  </div>
                </div>

                {/* Driver Transit Custody Sign */}
                <div className="border border-[#E6EBFB] p-3 rounded">
                  <div className="flex items-center gap-1.5 font-bold text-[#0B1A5C] mb-6">
                    <Truck className="w-3.5 h-3.5 text-blue-600" />
                    <span>Driver Cargo Acceptance Certification</span>
                  </div>
                  <div className="space-y-3">
                    <div className="border-b border-dashed border-[#D7DFF3] pb-1">
                      <span className="text-[9px] text-[#4C5873] block">Driver Name:</span>
                      <span className="font-semibold text-[#334261]">{manifest.driverFullName || '__________________________'}</span>
                    </div>
                    <div className="border-b border-dashed border-[#D7DFF3] pb-4">
                      <span className="text-[9px] text-[#4C5873] block">Signature:</span>
                    </div>
                    <div>
                      <span className="text-[9px] text-[#4C5873] block">Seal Checked Intact:</span>
                      <span className="font-mono text-[#4C5873]">[  ] YES — Verified #{manifest.tamperSealNumber || '________'}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Legal Notice */}
              <p className="text-[8px] text-[#4C5873] text-center mt-6 uppercase tracking-wider">
                This manifest constitutes an authoritative legal transfer of custody. Tampering with security seals or unauthorized unloading constitutes an offense under Zambian transit regulations.
              </p>
            </div>

          </div>
        </div>
      </div>
    </div>
  );
};
