'use client';

import React, { useState } from 'react';
import { DirectorySettings } from '@/components/views/DirectorySettings';
import { audioFeedbackEnabled, prepareAudioFeedback, setAudioFeedback } from '@/lib/audio-feedback';
import { BillingView } from '@/components/views/BillingView';
import { Card, CardHeader } from '@/components/ui/Card';
import { Compass, Settings, Wifi } from 'lucide-react';

interface SettingsViewProps {
  workflowGuidance: boolean;
  billingToken?: string;
  directoryToken?: string;
  onWorkflowGuidanceChange: (enabled: boolean) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ workflowGuidance, onWorkflowGuidanceChange, billingToken, directoryToken }) => {
  const [section, setSection] = useState<'general' | 'billing' | 'directory'>('general');
  const [audio, setAudio] = useState(audioFeedbackEnabled);
  const directoryOpen = section === 'directory' && !!directoryToken;
  const billingOpen = section === 'billing' && !!billingToken;
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <div className="p-2.5 bg-brand-primary/10 text-brand-primary rounded-xl">
          <Settings className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-base font-bold text-text-primary">System Settings</h2>
          <p className="text-xs text-text-secondary">
            {billingToken ? 'Workspace preferences and business billing' : 'Workspace preferences and connectivity'}
          </p>
        </div>
      </div>

      {(billingToken || directoryToken) && <nav aria-label="Settings sections" className="flex flex-wrap gap-2 border-b border-border-primary pb-2">
        <button type="button" aria-pressed={!billingOpen && !directoryOpen} onClick={() => setSection('general')}
          className="min-h-11 rounded-lg px-3 text-sm font-semibold text-text-secondary aria-pressed:bg-bg-tertiary aria-pressed:text-text-primary">General</button>
        {billingToken && <button type="button" aria-pressed={billingOpen} onClick={() => setSection('billing')}
          className="min-h-11 rounded-lg px-3 text-sm font-semibold text-text-secondary aria-pressed:bg-bg-tertiary aria-pressed:text-text-primary">Billing</button>}
        {directoryToken && <button type="button" aria-pressed={directoryOpen} onClick={() => setSection('directory')}
          className="min-h-11 rounded-lg px-3 text-sm font-semibold text-text-secondary aria-pressed:bg-bg-tertiary aria-pressed:text-text-primary">Staff &amp; drivers</button>}
      </nav>}
      {directoryOpen && directoryToken ? <DirectorySettings token={directoryToken} /> : billingOpen && billingToken ? <BillingView token={billingToken} /> : <div className="workspace-section-enter max-w-2xl space-y-4">
      <Card variant="default" padding="lg">
        <CardHeader title="Workflow guidance" icon={<Compass size={18} aria-hidden="true" />} />
        <label className="flex min-h-12 cursor-pointer items-center justify-between gap-4 rounded-xl border border-border-primary bg-bg-tertiary/40 p-4">
          <span>
            <span className="block text-sm font-semibold">Show workflow guidance</span>
            <span id="workflow-guidance-description" className="block text-xs text-text-secondary">Show step-by-step hints and shortcuts to the next screen.</span>
          </span>
          <input type="checkbox" role="switch" aria-label="Show workflow guidance" aria-describedby="workflow-guidance-description"
            className="peer sr-only" checked={workflowGuidance}
            onChange={event => onWorkflowGuidanceChange(event.target.checked)} />
          <span aria-hidden="true" className="relative h-6 w-11 shrink-0 rounded-full border border-border-secondary bg-bg-input after:absolute after:left-0.5 after:top-0.5 after:size-[18px] after:rounded-full after:bg-text-muted peer-checked:border-brand-primary peer-checked:bg-brand-primary peer-checked:after:translate-x-5 peer-checked:after:bg-bg-input peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-brand-primary" />
        </label>
      </Card>

      <Card variant="default" padding="lg">
        <CardHeader title="Sound feedback" />
        <label className="flex min-h-12 cursor-pointer items-center justify-between gap-4 rounded-xl border border-border-primary bg-bg-tertiary/40 p-4">
          <span><span className="block text-sm font-semibold">Play sounds for important actions</span>
            <span className="block text-xs text-text-secondary">Hear a short tone after confirmations or validation failures.</span></span>
          <input type="checkbox" role="switch" className="size-5 shrink-0 accent-brand-primary"
            checked={audio} onChange={event => {
              const enabled = event.target.checked;
              setAudioFeedback(enabled);
              setAudio(enabled);
              if (enabled) prepareAudioFeedback();
            }} />
        </label>
      </Card>

      <Card variant="default" padding="lg">
        <CardHeader title="Connectivity" />
        <div className="space-y-4">
          <div className="flex items-center justify-between p-4 bg-bg-tertiary/40 rounded-xl border border-border-primary">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-info-bg text-info rounded-lg">
                <Wifi className="w-4 h-4" />
              </div>
              <div>
                <p className="font-semibold text-sm text-text-primary">Online-only changes</p>
                <p className="text-xs text-text-muted">Connect to save changes to workspace records.</p>
              </div>
            </div>
            <span className="flex items-center gap-1.5 text-xs text-success font-medium bg-success-bg border border-success-border px-2.5 py-0.5 rounded-full">
              <span className="w-1.5 h-1.5 rounded-full bg-success" /> Enforced
            </span>
          </div>
        </div>
      </Card>

      </div>}
    </div>
  );
};
