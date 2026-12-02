import { Activity, Building2, CheckCircle2, ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { LoadingState } from '@/components/ui';
import { useCommandStore } from '../../store/useCommandStore';
import { CheckpointStrip } from './CheckpointStrip';
import { ClientHaveMissingGrid } from './ClientHaveMissingGrid';
import { KpiCard, ModePill, SectionHeader, SopGateStepper, TrackingTickBar } from './RebootPrimitives';

function deriveOnboardingSignal(items: { present: boolean }[]) {
  const have = items.filter((i) => i.present).length;
  const missing = items.filter((i) => !i.present).length;
  const total = Math.max(1, have + missing);
  const pct = Math.round((have / total) * 100);
  return {
    have,
    missing,
    pct,
    uptime: missing === 0 && have > 0 ? '100% verified' : `${pct}% setup (${missing} missing)`,
    inactiveFrom: missing === 0 && have > 0 ? undefined : Math.max(2, Math.round((pct / 100) * 48)),
  };
}

function OnboardingKpiGrid({
  clientsCount,
  clientName,
  sig,
  captured,
  totalCheckpoints,
}: {
  clientsCount: number;
  clientName: string;
  sig: ReturnType<typeof deriveOnboardingSignal>;
  captured: number;
  totalCheckpoints: number;
}) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <KpiCard
        icon={Building2}
        iconTone="bg-[var(--cd-indigo-bg)] text-[var(--cd-accent)]"
        badge="Active"
        badgeTone="info"
        label="Active Accounts"
        value={String(clientsCount)}
        sub={clientName}
      />
      <KpiCard
        icon={CheckCircle2}
        iconTone="bg-[var(--cd-emerald-bg)] text-[var(--cd-emerald-fg)]"
        badge={`${sig.pct}%`}
        badgeTone={sig.missing === 0 ? 'success' : 'warning'}
        label="Setup Verified"
        value={`${sig.have} / ${sig.have + sig.missing}`}
        sub="Tracking & compliance"
      />
      <KpiCard
        icon={ShieldAlert}
        iconTone={sig.missing > 0 ? 'bg-[var(--cd-amber-bg)] text-[var(--cd-amber-fg)]' : 'bg-[var(--cd-emerald-bg)] text-[var(--cd-emerald-fg)]'}
        badge={sig.missing > 0 ? 'Action needed' : 'Clear'}
        badgeTone={sig.missing > 0 ? 'warning' : 'success'}
        label="Missing Tags"
        value={String(sig.missing)}
        sub="Required before launch"
      />
      <KpiCard
        icon={Activity}
        iconTone="bg-[var(--cd-indigo-bg)] text-[var(--cd-accent)]"
        badge="Checkpoints"
        badgeTone="info"
        label="Captured"
        value={`${captured} / ${totalCheckpoints}`}
        sub="SOP milestones"
      />
    </div>
  );
}

function OnboardingStepperCard({ sig }: { sig: ReturnType<typeof deriveOnboardingSignal> }) {
  return (
    <div className="divide-y divide-[var(--cd-border)] overflow-hidden rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] shadow-[var(--cd-shadow-card)]">
      <div className="p-4">
        <SopGateStepper
          steps={[
            { label: 'Account & Pixel', status: sig.have > 0 ? 'done' : 'current' },
            { label: 'CallRail Whisper', status: sig.pct >= 50 ? 'done' : 'current' },
            { label: 'Proof Gate', status: sig.missing === 0 ? 'done' : 'current' },
            { label: 'Live Launch', status: sig.missing === 0 ? 'current' : 'pending' },
          ]}
        />
      </div>
      <div className="p-4">
        <TrackingTickBar
          label="CallRail + GA4 + Google Ads Signal"
          uptime={sig.uptime}
          inactiveFrom={sig.inactiveFrom}
          dips={[]}
        />
      </div>
    </div>
  );
}

export function RebootOnboardingView() {
  const overview = useCommandStore((s) => s.rebootOverview);
  const selectedClient = useCommandStore((s) => s.selectedRebootClient);
  const profile = useCommandStore((s) => s.clientProfile);
  const loadClientProfile = useCommandStore((s) => s.loadClientProfile);
  const selectRebootClient = useCommandStore((s) => s.selectRebootClient);
  const captureSopCheckpoint = useCommandStore((s) => s.captureSopCheckpoint);
  const [selectedCheckpoint, setSelectedCheckpoint] = useState('day_0');

  const clients = overview?.clients ?? [];
  const activeKey = selectedClient ?? clients[0]?.client_id ?? 'sns-roofing';

  useEffect(() => {
    if (!profile || profile.client.client_id !== activeKey) {
      void loadClientProfile(activeKey);
    }
  }, [activeKey, profile, loadClientProfile]);

  if (!profile) {
    return <LoadingState labelKey="clientProfile" variant="page" size="md" className="flex-1" />;
  }

  const sig = deriveOnboardingSignal(profile.completeness);
  const captured = profile.seo_checkpoints.filter((c) => c.captured).length;

  return (
    <div className="flex-1 space-y-5 overflow-y-auto p-4 pb-16 md:p-6 md:pb-16" data-testid="reboot-onboarding-view">
      <SectionHeader
        title="Onboarding & Tracking"
        subtitle="Account setup completeness, tracking tag verification & launch readiness."
        right={
          <>
            <ModePill mode={profile.mode} />
            <select
              aria-label="Switch Onboarding Client"
              value={activeKey}
              onChange={(e) => selectRebootClient(e.target.value, 'onboarding_tracking')}
              className="h-9 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-surface)] px-3 text-[12.5px] font-medium text-[var(--cd-text)]"
            >
              {clients.map((cl) => (
                <option key={cl.client_id} value={cl.client_id}>
                  {cl.display_name}
                </option>
              ))}
            </select>
          </>
        }
      />

      <OnboardingKpiGrid
        clientsCount={clients.length}
        clientName={profile.client.display_name}
        sig={sig}
        captured={captured}
        totalCheckpoints={profile.seo_checkpoints.length || 5}
      />

      <OnboardingStepperCard sig={sig} />

      <CheckpointStrip
        checkpoints={profile.seo_checkpoints}
        selectedKey={selectedCheckpoint}
        onSelect={setSelectedCheckpoint}
        onCapture={(cpKey) => void captureSopCheckpoint(activeKey, 'seo', cpKey)}
      />

      <ClientHaveMissingGrid completeness={profile.completeness} audit={profile.health_audit} />
    </div>
  );
}
