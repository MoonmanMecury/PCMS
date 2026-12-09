'use client';

import React, { useEffect, useState } from 'react';
import type { Branch, Parcel, User } from '@/types';
import type { DbBranch } from '@/lib/server/db';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Building2, Phone, MapPin } from 'lucide-react';

interface BranchesViewProps {
  parcels: Parcel[];
  currentUser: User;
}

export const BranchesView: React.FC<BranchesViewProps> = ({
  parcels,
  currentUser,
}) => {
  const [branches, setBranches] = useState<Branch[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function loadBranches() {
      try {
        const response = await fetch('/api/v1/branches', { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) throw new Error('Branch directory unavailable');
        const { data }: { data: DbBranch[] } = await response.json();
        const directory = data.map(branch => ({
          id: branch.branch_id, name: branch.branch_name, code: branch.branch_code,
          city: branch.city_town, phone: branch.contact_phone, isHub: branch.is_hub,
        }));
        if (!controller.signal.aborted) setBranches(directory);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void loadBranches();
    return () => controller.abort();
  }, [attempt]);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="p-2.5 bg-brand-primary/10 text-brand-primary rounded-xl">
          <Building2 className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-base font-bold text-text-primary">Platinum Nationwide Branch Network</h2>
          <p className="text-xs text-text-secondary">
            Operational transit network, primary sorting hubs, and regional commercial depots
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {failed ? <p role="alert">Could not load the branch directory. <button className="underline" onClick={() => { setFailed(false); setAttempt(value => value + 1); }}>Retry</button></p>
          : branches === null ? <p role="status">Loading branches…</p>
          : branches.length === 0 && <p>No active branches.</p>}
        {branches?.map(branch => {
          const isCurrentBranch = branch.id === currentUser.homeBranchId;
          const stagedAtBranch = parcels.filter(p => p.currentCustodyBranchId === branch.id).length;

          return (
            <Card
              key={branch.id}
              variant={isCurrentBranch ? 'interactive' : 'default'}
              padding="lg"
              className={isCurrentBranch ? 'ring-1 ring-brand-primary/40' : ''}
            >
              <div className="flex items-start justify-between mb-3">
                <Badge variant="brand" className="font-mono">
                  {branch.code}
                </Badge>
                <Badge variant={branch.isHub ? 'info' : 'neutral'}>
                  {branch.isHub ? 'Major Sorting Hub' : 'Commercial Depot'}
                </Badge>
              </div>

              <h3 className="text-base font-bold text-text-primary mb-1">{branch.name}</h3>
              <p className="text-xs text-text-secondary flex items-center gap-1.5 mb-3">
                <MapPin className="w-3.5 h-3.5 text-text-muted" /> {branch.city}, Zambia
              </p>

              <div className="flex items-center gap-2 text-xs text-text-secondary bg-bg-tertiary/50 p-2.5 rounded-xl border border-border-primary mb-4">
                <Phone className="w-3.5 h-3.5 text-brand-primary" />
                <span className="font-mono">{branch.phone}</span>
              </div>

              <div className="pt-3 border-t border-border-primary flex items-center justify-between text-xs">
                <span className="text-text-muted">Custody in this preview</span>
                <span className="font-mono font-bold text-text-primary">{stagedAtBranch} consignments</span>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
};
