import { ArrowRight, CheckCircle2, Compass } from 'lucide-react';
import type { NavView, UserRole } from '@/types';
import { canRoleAccessView } from './SidebarRail';

type Step = { view: NavView; label: string; hint: string };

const steps: Step[] = [
  { view: 'booking', label: 'Register parcel', hint: 'Enter the sender and collector details, choose the destination, then record payment and print the waybill. Offer the sender a WhatsApp receipt if requested.' },
  { view: 'manifests', label: 'Dispatch', hint: 'Choose a destination route, add the parcels ready for dispatch, then seal and dispatch the manifest.' },
  { view: 'receiving', label: 'Receive', hint: 'Open the arriving manifest and match each parcel to it. Assign a storage location for verified parcels and record any discrepancies before closing the manifest.' },
  { view: 'collection', label: 'Release', hint: 'Find the parcel awaiting collection and complete pickup verification. Print the collection receipt after confirming the handover.' },
];

export type WorkflowUpdate = {
  view: NavView;
  message: string;
  next: NavView;
  action: string;
};

export function WorkflowGuide({ view, role, update, onNavigate }: {
  view: NavView;
  role: UserRole;
  update: WorkflowUpdate | null;
  onNavigate: (view: NavView) => void;
}) {
  const current = steps.find(step => step.view === view);
  const suggested = steps.find(step => canRoleAccessView(role, step.view));
  const completed = update?.view === view ? update : null;
  if (!current && !(view === 'dashboard' && suggested)) return null;

  const action = completed
    ? (canRoleAccessView(role, completed.next) ? { view: completed.next, label: completed.action } : { view: 'tracking' as const, label: 'Open parcel tracking' })
    : view === 'dashboard' && suggested?.view !== 'booking' ? suggested : undefined;

  return (
    <section aria-label="Parcel workflow" className="mb-4 rounded-xl border border-border-primary bg-bg-card px-4 py-3">
      <ol aria-label="Parcel journey" className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-2 text-xs text-text-secondary">
        {steps.map(step => (
          <li key={step.view} aria-current={view === step.view ? 'step' : undefined}
            className="flex items-center gap-2 aria-[current=step]:font-semibold aria-[current=step]:text-brand-primary">
            {step !== steps[0] && <span className="w-3 border-t border-border-secondary" aria-hidden="true" />}
            <span className="size-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />
            {step.label}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 items-start gap-2 text-sm" role={completed ? 'status' : undefined}>
          {completed ? <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-success" aria-hidden="true" />
            : <Compass size={17} className="mt-0.5 shrink-0 text-brand-primary" aria-hidden="true" />}
          <p>{completed?.message ?? current?.hint ?? 'Choose a step for your shift, or use tracking to find a parcel.'}</p>
        </div>
        {action && <button type="button" onClick={() => onNavigate(action.view)}
          className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border-primary bg-bg-secondary px-3 text-sm font-semibold text-brand-primary hover:bg-bg-tertiary">
          {action.label}<ArrowRight size={15} aria-hidden="true" />
        </button>}
      </div>
    </section>
  );
}
