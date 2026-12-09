'use client';

import React, { useSyncExternalStore } from 'react';
import { WifiOff, AlertTriangle } from 'lucide-react';

function subscribeToConnectivity(onChange: () => void) {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

export const OfflineBanner: React.FC = () => {
  const isOffline = useSyncExternalStore(subscribeToConnectivity, () => !navigator.onLine, () => false);

  if (!isOffline) return null;

  return (
    <div className="bg-red-600 text-white px-4 py-2 text-xs font-semibold flex items-center justify-between sticky top-0 z-50 shadow-md">
      <div className="flex items-center gap-2">
        <WifiOff className="w-4 h-4 animate-pulse" />
        <span>NETWORK CONNECTION LOST — SYSTEM OFFLINE. Digital custody and payment transactions are strictly disabled (DEC-007).</span>
      </div>
      <div className="flex items-center gap-1.5 bg-red-800/80 px-2 py-0.5 rounded text-[11px]">
        <AlertTriangle className="w-3.5 h-3.5 text-brand-primary" />
        <span>Use Manual Paper Waybill SOP</span>
      </div>
    </div>
  );
};
