'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { User, Parcel, Manifest, NavView } from '@/types';
import { StaffLogin } from '@/components/StaffLogin';
import { DispatchWorkspace } from '@/components/views/DispatchWorkspace';
import { TenantOperations } from '@/components/views/TenantOperations';
import { manifestFromApi, parcelFromApi } from '@/lib/parcel-api';
import type { DbParcel } from '@/lib/server/db';
import { WorkflowGuide, type WorkflowUpdate } from '@/components/WorkflowGuide';
import { saveStoredParcels } from '@/lib/storage';
import { Header, HeaderNotification } from '@/components/Header';
import { OfflineBanner } from '@/components/OfflineBanner';
import { SidebarRail, canRoleAccessView, NAV_ITEMS, getViewGroup } from '@/components/SidebarRail';
import { BookingForm } from '@/components/BookingForm';
import { ManifestPrinter } from '@/components/ManifestPrinter';
import { CollectionReceipt } from '@/components/CollectionReceipt';
import { CashierReconciliation } from '@/components/CashierReconciliation';
import { ParcelRoster } from '@/components/ParcelRoster';
import { WaybillPrinter } from '@/components/WaybillPrinter';
import { DashboardView } from '@/components/views/DashboardView';
import { ParcelTrackingView } from '@/components/views/ParcelTrackingView';
import { ExceptionsReturnsView } from '@/components/views/ExceptionsReturnsView';
import { TariffsView } from '@/components/views/TariffsView';
import { BranchesView } from '@/components/views/BranchesView';
import { PaymentsTransactionsView } from '@/components/views/PaymentsTransactionsView';
import { ReportsView } from '@/components/views/ReportsView';
import { SettingsView } from '@/components/views/SettingsView';
import { JourneysView } from '@/components/views/JourneysView';
import { BillingView } from '@/components/views/BillingView';
import {
  EmployeesView,
  VehiclesDriversView,
  AuditLogsView,
  ProfileView,
} from '@/components/views/ManagementViews';
import { createCommandPaletteItems, CommandPalette } from '@/components/ui/CommandPalette';
import { useToast } from '@/components/ui/Toast';

export default function Home() {
  return <StaffLogin>{(user, token, signOut) => user.role === 'DRIVER' ? <JourneysView key={user.id} user={user} token={token} signOut={signOut} /> : <Workspace key={user.id} currentUser={user} token={token} signOut={signOut} />}</StaffLogin>;
}

function Workspace({ currentUser, token, signOut }: { currentUser: User; token: string; signOut: () => void }) {
  const [darkMode, setDarkMode] = useState(() => {
    try { return localStorage.getItem('pcms-workspace-theme') === 'dark'; }
    catch { return false; }
  });
  const [showWorkflowGuide, setShowWorkflowGuide] = useState(() => {
    try { return localStorage.getItem('pcms-workflow-guidance') !== 'off'; }
    catch { return true; }
  });

  function changeWorkflowGuidance(enabled: boolean) {
    setShowWorkflowGuide(enabled);
    try { localStorage.setItem('pcms-workflow-guidance', enabled ? 'on' : 'off'); }
    catch { /* The current session can still change the setting. */ }
  }

  function toggleTheme() {
    const next = !darkMode;
    setDarkMode(next);
    try { localStorage.setItem('pcms-workspace-theme', next ? 'dark' : 'light'); }
    catch { /* The current session can still switch themes. */ }
  }

  const [activeBranchId, setActiveBranchId] = useState(
    currentUser.role === 'SYS_ADMIN' || currentUser.role === 'HO_ADMIN' ? 'ALL' : currentUser.homeBranchId
  );
  const [parcels, setParcels] = useState<Parcel[]>([]);
  const [manifests, setManifests] = useState<Manifest[]>([]);
  const [parcelRefresh, refreshParcels] = useState(0);
  const [parcelLoadError, setParcelLoadError] = useState(false);

  useEffect(() => {

    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch('/api/v1/parcels', { headers: { Authorization: 'Bearer ' + token },
          cache: 'no-store', signal: controller.signal });
        if (!response.ok) throw new Error('Could not load parcels');
        const { data }: { data: DbParcel[] } = await response.json();
        const manifestsResponse = await fetch('/api/v1/manifests', { headers: { Authorization: 'Bearer ' + token },
          cache: 'no-store', signal: controller.signal });
        if (!manifestsResponse.ok) throw new Error('Could not refresh manifests.');
        const manifestList = await manifestsResponse.json();
        if (!controller.signal.aborted) {
          setManifests(manifestList.data.map(manifestFromApi));
          setParcels(data.map(parcelFromApi));
          setParcelLoadError(false);
        }
      } catch {
        if (!controller.signal.aborted) setParcelLoadError(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [currentUser.tenantId, parcelRefresh, token]);

  // Print modals
  const [selectedParcelForPrint, setSelectedParcelForPrint] = useState<Parcel | null>(null);
  const [selectedManifestForPrint, setSelectedManifestForPrint] = useState<Manifest | null>(null);
  const [collectionReceiptReference, setCollectionReceiptReference] = useState<string | null>(null);

  // Navigation & shell state
  const [activeView, setActiveView] = useState<NavView>('dashboard');
  const [workflowUpdate, setWorkflowUpdate] = useState<WorkflowUpdate | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  const { showSuccess, showInfo } = useToast();

  const navigateTo = useCallback(
    (view: NavView) => {
      if (!canRoleAccessView(currentUser.role, view)) {
        showInfo('Access Restricted', `Role ${currentUser.role} does not have permission for that module.`);
        return;
      }
      setActiveView(view);
      if (view !== activeView) setWorkflowUpdate(null);
      if (typeof window !== 'undefined') {
        window.location.hash = `#/${view}`;
      }
    },
    [activeView, currentUser.role, showInfo]
  );

  // Command palette items
  const commandItems = useMemo(
    () =>
      createCommandPaletteItems({
        navigate: (view: string) => navigateTo(view as NavView),
        newParcel: () => navigateTo('booking'),
        newManifest: () => navigateTo('manifests'),
        printWaybill: (ref: string) => {
          const parcel = parcels.find(p => p.trackingReference === ref);
          if (parcel) setSelectedParcelForPrint(parcel);
        },
        printManifest: (id: string) => {
          const manifest = manifests.find(m => m.id === id);
          if (manifest) setSelectedManifestForPrint(manifest);
        },
      }).filter(item => {
        if (item.id === 'new-parcel') return canRoleAccessView(currentUser.role, 'booking');
        if (item.id === 'new-manifest' || item.id === 'view-manifests') return canRoleAccessView(currentUser.role, 'manifests');
        if (item.id === 'receiving') return canRoleAccessView(currentUser.role, 'receiving');
        if (item.id === 'collections') return canRoleAccessView(currentUser.role, 'collection');
        if (item.id === 'reconciliation') return canRoleAccessView(currentUser.role, 'reconciliation');
        if (item.id === 'reports') return canRoleAccessView(currentUser.role, 'reports');
        return true;
      }),
    [navigateTo, parcels, manifests, currentUser.role]
  );

  const handleParcelCreated = useCallback(
    (newParcel: Parcel) => {
      setParcels(prev => [newParcel, ...prev]);
      setSelectedParcelForPrint(newParcel);
      setWorkflowUpdate({ view: 'booking', next: 'manifests', action: 'Open dispatch',
        message: `${newParcel.trackingReference} is paid and ready for dispatch. Attach the waybill before handing the parcel to dispatch.` });
      showSuccess('Parcel Registered', `${newParcel.trackingReference} created and waybill queued for print.`);
    },
    [showSuccess]
  );

  const handleParcelsUpdate = useCallback((updated: Parcel[]) => {
    setParcels(updated);
    saveStoredParcels(updated);
    const status = activeView === 'receiving' ? 'AWAITING_COLLECTION' : activeView === 'collection' ? 'COLLECTED' : null;
    const changed = status && updated.find(parcel => parcel.currentStatus === status &&
      parcels.some(previous => previous.id === parcel.id && previous.currentStatus !== status));
    if (changed) {
      setWorkflowUpdate(activeView === 'receiving'
        ? { view: 'receiving', next: 'collection', action: 'Open collections',
            message: `${changed.trackingReference} is ready for collection. Finish any remaining parcels on this manifest before moving on.` }
        : { view: 'collection', next: 'roster', action: 'Open inventory',
            message: `${changed.trackingReference} was collected. Give the collector the receipt or stay here to process another pickup.` });
    }
  }, [activeView, parcels]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(o => !o);
        return;
      }
      // Ctrl/Cmd+B toggles the rail — ignored while typing so it never
      // swallows the browser/editor bold shortcut.
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b' && !typing) {
        e.preventDefault();
        // Sidebar now manages its own collapsed state internally
        // The collapse button in the sidebar handles the toggle
        return;
      }
      if (e.key === 'Escape') {
        setCommandPaletteOpen(false);
        setIsMobileSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Scoped metrics
  const isGlobalAdmin = currentUser.role === 'SYS_ADMIN' || currentUser.role === 'HO_ADMIN';
  const branchParcels = useMemo(() => {
    if (isGlobalAdmin && activeBranchId === 'ALL') return parcels;
    const branchId = isGlobalAdmin ? activeBranchId : currentUser.homeBranchId;
    return parcels.filter(
      p =>
        p.originBranchId === branchId ||
        p.destinationBranchId === branchId ||
        p.currentCustodyBranchId === branchId
    );
  }, [parcels, isGlobalAdmin, activeBranchId, currentUser.homeBranchId]);

  const readyForDispatchCount = branchParcels.filter(p => p.currentStatus === 'READY_FOR_DISPATCH').length;
  const inTransitCount = branchParcels.filter(p =>
    ['MANIFESTED', 'DISPATCHED', 'IN_TRANSIT', 'ARRIVED_AT_BRANCH'].includes(p.currentStatus)
  ).length;
  const awaitingCollectionCount = branchParcels.filter(p => p.currentStatus === 'AWAITING_COLLECTION').length;
  const exceptionsCount = branchParcels.filter(p =>
    ['DAMAGED', 'MISSING', 'OVERDUE'].includes(p.currentStatus)
  ).length;

  const notifications: HeaderNotification[] = useMemo(() => {
    const list: HeaderNotification[] = [];
    if (exceptionsCount > 0) {
      list.push({
        id: 'notif-exc',
        title: `${exceptionsCount} Discrepancy / Overdue Parcel(s)`,
        description: 'Review quarantine or return-to-sender items.',
        severity: 'error',
        targetView: 'exceptions',
      });
    }
    const inboundArrived = manifests.filter(
      m =>
        (isGlobalAdmin && activeBranchId === 'ALL' ? true : m.destinationBranchId === currentUser.homeBranchId) &&
        (m.status === 'DISPATCHED' || m.status === 'ARRIVED')
    ).length;
    if (inboundArrived > 0) {
      list.push({
        id: 'notif-recv',
        title: `${inboundArrived} Inbound Manifest(s) Pending`,
        description: 'Piece-by-piece receiving verification required (DEC-002).',
        severity: 'info',
        targetView: 'receiving',
      });
    }
    if (awaitingCollectionCount > 0) {
      list.push({
        id: 'notif-col',
        title: `${awaitingCollectionCount} Parcel(s) Awaiting Pickup`,
        description: 'Ready for OTP & photo ID customer handover.',
        severity: 'warning',
        targetView: 'collection',
      });
    }
    return list;
  }, [exceptionsCount, manifests, isGlobalAdmin, activeBranchId, currentUser.homeBranchId, awaitingCollectionCount]);

  const currentNavItem = (NAV_ITEMS.find(i => 'id' in i && i.id === activeView) as { id: NavView; label: string } | undefined) || (NAV_ITEMS[0] as { id: NavView; label: string });

  return (
    <div
      className={`app-backdrop ${darkMode ? 'black-workspace' : ''} min-h-screen bg-bg-primary text-text-primary flex flex-col font-sans selection:bg-brand-primary selection:text-text-inverse`}
    >
      <OfflineBanner />

      {commandPaletteOpen && <CommandPalette
        isOpen
        onClose={() => setCommandPaletteOpen(false)}
        items={commandItems}
        placeholder="Search parcels, manifests, customers, or modules..."
      />}

      <SidebarRail
        activeView={activeView}
        onSelectView={navigateTo}
        isMobileOpen={isMobileSidebarOpen}
        onMobileClose={() => setIsMobileSidebarOpen(false)}
        currentUser={currentUser}
        activeBranchId={activeBranchId}
        badgeCounts={{
          ready: readyForDispatchCount,
          transit: inTransitCount,
          collection: awaitingCollectionCount,
          exceptions: exceptionsCount,
          roster: branchParcels.length,
        }}
      />

      {/* Main Content Area */}
      <div className="app-shell flex-1 flex flex-col min-w-0 pb-20 lg:pb-0">
        <Header
          darkMode={darkMode}
          onToggleTheme={toggleTheme}
          currentUser={currentUser}
          onSignOut={signOut}
          activeBranchId={activeBranchId}
          onBranchChange={setActiveBranchId}
          activeViewTitle={currentNavItem.label}
          activeGroupLabel={getViewGroup(activeView)}
          onNavigate={navigateTo}
          onCommandPalette={() => setCommandPaletteOpen(true)}
          commandPaletteOpen={commandPaletteOpen}
          notifications={notifications}
          onMobileMenuClick={() => setIsMobileSidebarOpen(true)}
        />

        <main id="workspace-content" className="workspace-content flex-1 min-w-0 w-full max-w-7xl mx-auto px-3 py-4 sm:px-5 sm:py-5 lg:px-8 lg:py-8">
          {activeView !== 'dashboard' && (
            <div className="workspace-page-title">
              <p>{getViewGroup(activeView)}</p>
              <h1>{currentNavItem.label}</h1>
            </div>
          )}
          <div key={activeView} className="workspace-view min-w-0">
          {showWorkflowGuide && <WorkflowGuide view={activeView} role={currentUser.role} update={workflowUpdate} onNavigate={navigateTo} />}
          {parcelLoadError && <p role="alert" className="mb-3 text-sm text-error">Could not refresh parcels.{' '}
            <button type="button" className="underline" onClick={() => refreshParcels(value => value + 1)}>Retry</button></p>}
          {activeView === 'manifests' && <DispatchWorkspace key={activeBranchId} token={token}
            branchId={activeBranchId === 'ALL' ? currentUser.homeBranchId : activeBranchId || currentUser.homeBranchId}
            onPrint={ref => setSelectedManifestForPrint(manifests.find(m => m.manifestNumber === ref) ?? null)}
            onChange={() => refreshParcels(value => value + 1)} />}
          {(activeView === 'receiving' || activeView === 'collection') && (
            <TenantOperations key={activeView} stage={activeView} token={token} legacyIdentity={!currentUser.tenantId}
              branchId={activeBranchId === 'ALL' ? currentUser.homeBranchId : activeBranchId || currentUser.homeBranchId}
              manager={currentUser.role === 'BRANCH_MGR' || currentUser.role === 'SYS_ADMIN'}
              onPrintManifest={ref => setSelectedManifestForPrint(manifests.find(m => m.manifestNumber === ref) ?? null)}
              onPrintReceipt={setCollectionReceiptReference}
              onComplete={(operation, reference) => {
                refreshParcels(value => value + 1);
                if (operation === 'Dispatch manifest') setWorkflowUpdate({ view: 'manifests', next: 'receiving',
                  action: 'Open receiving', message: reference + ' is dispatched. The destination branch can now record its arrival.' });
                if (operation === 'Assign storage') setWorkflowUpdate({ view: 'receiving', next: 'collection',
                  action: 'Open collections', message: reference + ' is ready for pickup.' });
                if (activeView === 'collection') setWorkflowUpdate({ view: 'collection', next: 'roster',
                  action: 'Open inventory', message: reference + ' was released.' });
              }} />
          )}
          {activeView === 'dashboard' && (
            <DashboardView
              parcels={parcels}
              manifests={manifests}
              currentUser={currentUser}
              activeBranchId={activeBranchId}
              onNavigate={navigateTo}
              onSelectParcel={setSelectedParcelForPrint}
            />
          )}

          {activeView === 'booking' && (
            <BookingForm currentUser={currentUser} token={token} onParcelCreated={handleParcelCreated} />
          )}

          {activeView === 'tracking' && (
            <ParcelTrackingView
              parcels={parcels}
              currentUser={currentUser}
              onSelectParcel={setSelectedParcelForPrint}
            />
          )}

          {currentUser.tenantId && (activeView === 'exceptions' || activeView === 'reconciliation') &&
            <p className="text-sm text-text-secondary">This operation is currently available through the authenticated PCMS API.</p>}
          {activeView === 'exceptions' && !currentUser.tenantId && (
            <ExceptionsReturnsView
              parcels={parcels}
              currentUser={currentUser}
              onParcelsUpdate={handleParcelsUpdate}
            />
          )}

          {activeView === 'roster' && (
            <ParcelRoster
              onRegister={canRoleAccessView(currentUser.role, 'booking') ? () => navigateTo('booking') : undefined}
              parcels={parcels}
              currentUser={currentUser}
              onSelectParcel={setSelectedParcelForPrint}
              onPrintReceipt={setCollectionReceiptReference}
            />
          )}

          {activeView === 'payments' && (
            <PaymentsTransactionsView
              parcels={parcels}
              currentUser={currentUser}
              onSelectParcel={setSelectedParcelForPrint}
            />
          )}

          {activeView === 'reconciliation' && !currentUser.tenantId && (
            <CashierReconciliation currentUser={currentUser} parcels={parcels} />
          )}

          {activeView === 'billing' && (
            <BillingView token={token} />
          )}

          {activeView === 'tariffs' && <TariffsView />}

          {activeView === 'branches' && (
            <BranchesView parcels={parcels} currentUser={currentUser} />
          )}

          {activeView === 'employees' && <EmployeesView token={token} />}

          {activeView === 'vehicles' && (
            <div className="space-y-4">
              <JourneysView user={currentUser} token={token} branch={activeBranchId} />
              <VehiclesDriversView manifests={manifests} currentUser={currentUser} />
            </div>
          )}

          {activeView === 'reports' && (
            <ReportsView parcels={parcels} manifests={manifests} currentUser={currentUser} />
          )}

          {activeView === 'audit' && <AuditLogsView token={token} />}

          {activeView === 'settings' && (
            <SettingsView directoryToken={
              ((currentUser.id === 'u-admin' && currentUser.role === 'SYS_ADMIN' && !currentUser.tenantId) ||
                (currentUser.role === 'HO_ADMIN' && currentUser.tenantId)) ? token : undefined
            } billingToken={
              ((currentUser.tenantId && ['BRANCH_MGR', 'HO_ADMIN', 'SYS_ADMIN'].includes(currentUser.role)) ||
                (!currentUser.tenantId && currentUser.id === 'u-admin' && currentUser.role === 'SYS_ADMIN')) ? token : undefined
            } workflowGuidance={showWorkflowGuide} onWorkflowGuidanceChange={changeWorkflowGuidance} />
          )}

          {activeView === 'profile' && (
            <ProfileView currentUser={currentUser} />
          )}
          </div>
        </main>

        <footer className="border-t border-border-primary bg-bg-secondary/50 py-4 px-6 text-center text-text-muted text-[11px]">
          Platinum Courier Management System • Progressive Web App (PWA) • Built on SRS Baseline v1.0
        </footer>
      </div>

      {selectedParcelForPrint && (
        <WaybillPrinter key={selectedParcelForPrint.id} token={token} parcel={selectedParcelForPrint} onClose={() => setSelectedParcelForPrint(null)} />
      )}

      {selectedManifestForPrint && (
        <ManifestPrinter
          manifest={selectedManifestForPrint}
          parcels={parcels}
          onClose={() => setSelectedManifestForPrint(null)}
        />
      )}

      {collectionReceiptReference && (
        <CollectionReceipt
          key={collectionReceiptReference}
          reference={collectionReceiptReference}
          token={token}
          onClose={() => setCollectionReceiptReference(null)}
        />
      )}
    </div>
  );
}
