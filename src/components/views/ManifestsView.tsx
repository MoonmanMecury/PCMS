'use client';

import React, { useState } from 'react';
import { Parcel, User, Manifest } from '@/types';
import { BRANCHES } from '@/lib/constants';
import {
  getStoredManifests,
  saveStoredManifests,
  saveStoredParcels,
  generateNextManifestNumber
} from '@/lib/storage';
import { playSuccessChime } from '@/lib/audio-feedback';
import {
  Truck,
  Plus,
  Printer,
  ShieldCheck,
  CheckCircle2,
  Calendar,
  Layers,
  ArrowRight
} from 'lucide-react';

interface ManifestsViewProps {
  parcels: Parcel[];
  currentUser: User;
  onParcelsUpdate: (updated: Parcel[]) => void;
  onSelectManifestForPrint: (manifest: Manifest) => void;
}

export const ManifestsView: React.FC<ManifestsViewProps> = ({
  parcels,
  currentUser,
  onParcelsUpdate,
  onSelectManifestForPrint
}) => {
  const [manifests, setManifests] = useState<Manifest[]>(() => getStoredManifests());
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Ready parcels for dispatch originating at this branch
  const originBranch = BRANCHES.find(b => b.id === currentUser.homeBranchId);
  const readyParcels = parcels.filter(
    p => p.originBranchId === currentUser.homeBranchId && p.currentStatus === 'READY_FOR_DISPATCH'
  );

  // Form states for new manifest
  const availableDests = BRANCHES.filter(b => b.id !== currentUser.homeBranchId);
  const [destBranchId, setDestBranchId] = useState(availableDests[0]?.id || '');
  const [vehicleReg, setVehicleReg] = useState('BAE 4920 ZM');
  const [driverName, setDriverName] = useState('Mabvuto Tembo');
  const [driverPhone, setDriverPhone] = useState('+260 977 445566');
  const [sealNumber, setSealNumber] = useState('');
  const [selectedParcelIds, setSelectedParcelIds] = useState<string[]>([]);

  // Parcels that match destination
  const matchingParcels = readyParcels.filter(p => p.destinationBranchId === destBranchId);

  const toggleSelectAll = () => {
    if (selectedParcelIds.length === matchingParcels.length) {
      setSelectedParcelIds([]);
    } else {
      setSelectedParcelIds(matchingParcels.map(p => p.id));
    }
  };

  const toggleSelectParcel = (id: string) => {
    setSelectedParcelIds(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const handleCreateManifest = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedParcelIds.length === 0) {
      alert('Please select at least one parcel to include in the manifest.');
      return;
    }

    const dest = BRANCHES.find(b => b.id === destBranchId);
    const manifestNumber = generateNextManifestNumber(originBranch?.code || 'LUS', dest?.code || 'DEST');

    const manifestParcels = parcels.filter(p => selectedParcelIds.includes(p.id));
    const totalWeight = manifestParcels.reduce((sum, p) => sum + p.dimensions.chargeableWeightKg, 0);
    const totalValue = manifestParcels.reduce((sum, p) => sum + p.declaredValueZmw, 0);

    const newManifest: Manifest = {
      id: 'm-' + Date.now(),
      manifestNumber,
      originBranchId: currentUser.homeBranchId,
      destinationBranchId: destBranchId,
      status: 'DISPATCHED',
      vehicleRegistration: vehicleReg,
      driverFullName: driverName,
      driverPhone: driverPhone,
      tamperSealNumber: sealNumber,
      parcelIds: selectedParcelIds,
      totalWeightKg: totalWeight,
      totalDeclaredValueZmw: totalValue,
      carrierType: 'INTERNAL_FLEET',
      dispatchedAt: new Date().toISOString(),
      createdAt: new Date().toISOString()
    };

    // Update parcels to DISPATCHED
    const updatedParcels = parcels.map(p => {
      if (selectedParcelIds.includes(p.id)) {
        return {
          ...p,
          currentStatus: 'DISPATCHED' as const,
          currentCustodyHolderType: 'IN_TRANSIT_CARRIER' as const,
          currentCustodyHolderId: vehicleReg,
          lastUpdatedTimestamp: new Date().toISOString()
        };
      }
      return p;
    });

    const updatedManifests = [newManifest, ...manifests];
    setManifests(updatedManifests);
    saveStoredManifests(updatedManifests);
    saveStoredParcels(updatedParcels);
    onParcelsUpdate(updatedParcels);

    playSuccessChime();
    setShowCreateModal(false);
    setSelectedParcelIds([]);
    onSelectManifestForPrint(newManifest);
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="bg-white border border-border-primary rounded-2xl p-6 shadow-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-text-primary flex items-center gap-2">
            <Truck className="w-5 h-5 text-brand-primary" />
            Inter-Branch Transit Manifests & Dispatch
          </h2>
          <p className="text-xs text-text-secondary mt-1">
            Generate official inter-branch transfer manifests, lock tamper seals, and transfer custody to carrier fleet.
          </p>
        </div>

        <button
          onClick={() => {
            setSealNumber('SEAL-' + Math.floor(10000 + Math.random() * 90000));
            setShowCreateModal(true);
          }}
          className="bg-[#D4F53C] hover:bg-[#D4F53C] text-[#0B0F14] font-bold text-xs px-4 py-2.5 rounded-xl flex items-center gap-2 shadow-lg shadow-amber-500/20 transition-all cursor-pointer"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          <span>Create Dispatch Manifest</span>
        </button>
      </div>

      {/* Manifests List */}
      <div className="bg-white border border-border-primary rounded-2xl p-6 shadow-xl">
        <h3 className="text-sm font-bold text-text-primary mb-4 flex items-center gap-2">
          <Layers className="w-4 h-4 text-text-secondary" />
          <span>Active & Historical Transit Manifests ({manifests.length})</span>
        </h3>

        {manifests.length === 0 ? (
          <div className="text-center py-12 text-text-muted text-xs">
            No transit manifests created yet. Click &quot;Create Dispatch Manifest&quot; to bundle ready parcels.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {manifests.map(manifest => {
              const orig = BRANCHES.find(b => b.id === manifest.originBranchId);
              const dest = BRANCHES.find(b => b.id === manifest.destinationBranchId);

              return (
                <div
                  key={manifest.id}
                  className="bg-bg-card border border-border-primary rounded-xl p-4 hover:border-border-primary transition-all shadow-md flex flex-col justify-between"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between">
                      <div>
                        <span className="font-mono text-xs font-bold text-brand-primary block">
                          {manifest.manifestNumber}
                        </span>
                        <div className="flex items-center gap-1.5 text-xs text-text-secondary mt-1 font-semibold">
                          <span>{orig?.city}</span>
                          <ArrowRight className="w-3.5 h-3.5 text-brand-primary" />
                          <span>{dest?.city}</span>
                        </div>
                      </div>
                      <span className="text-[10px] bg-blue-500/20 text-blue-400 border border-blue-500/30 px-2 py-0.5 rounded font-mono font-bold">
                        {manifest.status}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[11px] bg-white p-2.5 rounded-lg border border-border-primary">
                      <div>
                        <span className="text-text-muted block">Vehicle Reg</span>
                        <span className="font-mono text-text-primary">{manifest.vehicleRegistration || 'N/A'}</span>
                      </div>
                      <div>
                        <span className="text-text-muted block">Tamper Seal</span>
                        <span className="font-mono text-brand-primary/90">{manifest.tamperSealNumber || 'N/A'}</span>
                      </div>
                      <div>
                        <span className="text-text-muted block">Driver Name</span>
                        <span className="text-text-primary">{manifest.driverFullName || 'Fleet Driver'}</span>
                      </div>
                      <div>
                        <span className="text-text-muted block">Parcels Bundled</span>
                        <span className="font-bold text-text-primary">{manifest.parcelIds.length} Consignments</span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 mt-3 border-t border-border-primary flex items-center justify-between">
                    <span className="text-[10px] text-text-muted flex items-center gap-1">
                      <Calendar className="w-3 h-3" />
                      {new Date(manifest.createdAt).toLocaleDateString()}
                    </span>
                    <button
                      onClick={() => onSelectManifestForPrint(manifest)}
                      className="bg-bg-tertiary hover:bg-bg-tertiary text-brand-primary hover:text-brand-primary text-xs font-semibold px-3 py-1.5 rounded-lg flex items-center gap-1.5 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Print Manifest</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Create Manifest Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-bg-card backdrop-blur-sm">
          <div className="bg-white border border-border-primary rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="p-4 sm:p-6 border-b border-border-primary flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-text-primary flex items-center gap-2">
                  <Truck className="w-5 h-5 text-brand-primary" />
                  New Inter-Branch Transit Manifest
                </h3>
                <p className="text-xs text-text-secondary">Bundle ready parcels for vehicle dispatch</p>
              </div>
              <button
                onClick={() => setShowCreateModal(false)}
                className="text-text-secondary hover:text-text-primary p-1 rounded-lg hover:bg-bg-tertiary"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateManifest} className="p-6 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-text-secondary mb-1">
                    Destination Branch Hub
                  </label>
                  <select
                    value={destBranchId}
                    onChange={e => {
                      setDestBranchId(e.target.value);
                      setSelectedParcelIds([]);
                    }}
                    className="w-full bg-bg-tertiary border border-border-primary rounded-lg px-3 py-2 text-xs text-text-primary"
                  >
                    {availableDests.map(b => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.code})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-text-secondary mb-1">
                    Vehicle Registration Number
                  </label>
                  <input
                    type="text"
                    value={vehicleReg}
                    onChange={e => setVehicleReg(e.target.value)}
                    required
                    className="w-full bg-bg-tertiary border border-border-primary rounded-lg px-3 py-2 text-xs font-mono text-text-primary"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-text-secondary mb-1">
                    Driver Full Name
                  </label>
                  <input
                    type="text"
                    value={driverName}
                    onChange={e => setDriverName(e.target.value)}
                    required
                    className="w-full bg-bg-tertiary border border-border-primary rounded-lg px-3 py-2 text-xs text-text-primary"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-text-secondary mb-1">
                    Driver Mobile Phone
                  </label>
                  <input
                    type="text"
                    value={driverPhone}
                    onChange={e => setDriverPhone(e.target.value)}
                    required
                    className="w-full bg-bg-tertiary border border-border-primary rounded-lg px-3 py-2 text-xs font-mono text-text-primary"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-text-secondary mb-1">
                    Tamper-Evident Security Seal Number
                  </label>
                  <input
                    type="text"
                    value={sealNumber}
                    onChange={e => setSealNumber(e.target.value)}
                    required
                    className="w-full bg-bg-tertiary border border-amber-500/40 rounded-lg px-3 py-2 text-xs font-mono text-brand-primary"
                  />
                </div>
              </div>

              {/* Parcel Selection Table */}
              <div className="pt-2">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-text-secondary">
                    Available Staged Parcels ({matchingParcels.length})
                  </span>
                  {matchingParcels.length > 0 && (
                    <button
                      type="button"
                      onClick={toggleSelectAll}
                      className="text-xs text-brand-primary hover:text-brand-primary font-medium cursor-pointer"
                    >
                      {selectedParcelIds.length === matchingParcels.length ? 'Deselect All' : 'Select All'}
                    </button>
                  )}
                </div>

                {matchingParcels.length === 0 ? (
                  <div className="bg-bg-card border border-border-primary rounded-xl p-4 text-center text-xs text-text-secondary">
                    No parcels marked &quot;READY_FOR_DISPATCH&quot; heading to this destination.
                  </div>
                ) : (
                  <div className="border border-border-primary rounded-xl max-h-48 overflow-y-auto divide-y divide-[#E6EBFB]">
                    {matchingParcels.map(p => {
                      const isSelected = selectedParcelIds.includes(p.id);
                      return (
                        <div
                          key={p.id}
                          onClick={() => toggleSelectParcel(p.id)}
                          className={`p-3 flex items-center justify-between cursor-pointer hover:bg-[#EDF1FF] transition-colors ${
                            isSelected ? 'bg-[#D4F53C]/10' : ''
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => {}}
                              className="w-4 h-4 rounded text-brand-primary bg-bg-tertiary border-border-primary"
                            />
                            <div>
                              <p className="font-mono text-xs font-bold text-text-primary">
                                {p.trackingReference}
                              </p>
                              <p className="text-[10px] text-text-secondary">
                                To: {p.recipientName} ({p.recipientPhone})
                              </p>
                            </div>
                          </div>
                          <div className="text-right text-xs font-mono text-text-secondary">
                            {p.dimensions.chargeableWeightKg} kg
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Submit Buttons */}
              <div className="pt-4 border-t border-border-primary flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-text-secondary hover:text-text-primary hover:bg-bg-tertiary rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={selectedParcelIds.length === 0}
                  className="px-5 py-2.5 bg-[#D4F53C] hover:bg-[#D4F53C] disabled:opacity-50 text-[#0B0F14] font-bold text-xs rounded-xl flex items-center gap-2 shadow-md cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4 stroke-[2.5]" />
                  <span>Dispatch Manifest ({selectedParcelIds.length})</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
