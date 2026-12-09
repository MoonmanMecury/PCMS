'use client';

import React from 'react';
import { User } from '@/types';
import { BRANCHES, DEMO_USERS } from '@/lib/constants';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Settings, Wifi } from 'lucide-react';

export const SettingsView: React.FC = () => {
  return (
    <div className="space-y-6 max-w-2xl">
      <div className="flex items-center gap-3">
        <div className="p-2.5 bg-brand-primary/10 text-brand-primary rounded-xl">
          <Settings className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-base font-bold text-text-primary">System Settings</h2>
          <p className="text-xs text-text-secondary">
            Workspace connectivity policy
          </p>
        </div>
      </div>

      <Card variant="default" padding="lg">
        <CardHeader title="Connectivity" />
        <div className="space-y-4">
          <div className="flex items-center justify-between p-4 bg-bg-tertiary/40 rounded-xl border border-border-primary">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-info-bg text-info rounded-lg">
                <Wifi className="w-4 h-4" />
              </div>
              <div>
                <p className="font-semibold text-sm text-text-primary">Online-First Policy (DEC-007)</p>
                <p className="text-xs text-text-muted">Unverified offline state mutations are strictly blocked</p>
              </div>
            </div>
            <span className="flex items-center gap-1.5 text-xs text-success font-medium bg-success-bg border border-success-border px-2.5 py-0.5 rounded-full">
              <span className="w-1.5 h-1.5 rounded-full bg-success animate-pulse" /> Enforced
            </span>
          </div>
        </div>
      </Card>

    </div>
  );
};
