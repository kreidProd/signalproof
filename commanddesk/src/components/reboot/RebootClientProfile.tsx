import { Activity, CalendarCheck, CreditCard, TrendingUp } from 'lucide-react';
import { useEffect, useState } from 'react';
import { LoadingState } from '@/components/ui';
import { labels, t } from '@/config/labels';
import { useCommandStore } from '../../store/useCommandStore';
import { CheckpointStrip } from './CheckpointStrip';
import { ClientAdsDetail } from './ClientAdsDetail';
import { ClientAnalyticsCards } from './ClientAnalyticsCards';
import { ClientHaveMissingGrid } from './ClientHaveMissingGrid';
import { ClientOpsLanesPanel } from './ClientOpsLanesPanel';
import {
  formatCount,
  formatPct,
  formatUsd,
  KpiCard,
  ModePill,
  NeedsKendallBell,
  TrackingTickBar,
} from './RebootPrimitives';

type ProfileSection = 'summary' | 'phases' | 'ads' | 'analytics';

const SECTION_TABS: { id: ProfileSection; label: string }[] = [
  { id: 'summary', label: 'COO / CRO & Missing' },
  { id: 'phases', label: 'Checkpoints & Phases' },
  { id: 'ads', label: 'Google Ads & Keywords' },
  { id: 'analytics', label: t.analytics.tabLabel },
];

function deriveTrackingSignal(items: { present: boolean }[]) {
  const have = items.filter((i) => i.present).length;
  const missing = items.filter((i) => !i.present).length;
  const total = Math.max(1, have + missing);
  const pct = Math.round((have / total) * 100);
  if (missing === 0 && have > 0) {
    return { uptime: '100% verified', inactiveFrom: undefined, dips: [] as number[] };
  }
  return {
    uptime: `${pct}% setup (${missing} missing)`,
    inactiveFrom: Math.max(2, Math.round((pct / 100) * 48)),
    dips: [] as number[],
  };
}

function ProfileSectionBody({
  section,
  profile,
  onCaptureCheckpoint,
  onOpenTab,
}: {
  section: ProfileSection;
  profile: NonNullable<ReturnType<typeof useCommandStore.getState>['clientProfile']>;
  onCaptureCheckpoint: (cpKey: string) => void;
  onOpenTab: (tab: 'ads_sop' | 'seo_sop') => void;
}) {
  if (section === 'summary') {
    const signal = deriveTrackingSignal(profile.completeness);
    return (
      <div className="space-y-5">
        <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4 shadow-[var(--cd-shadow-card)]">
          <TrackingTickBar
            label="Tracking & Setup Signal"
            uptime={signal.uptime}
            inactiveFrom={signal.inactiveFrom}
            dips={signal.dips}
          />
        </div>
        <ClientOpsLanesPanel lanes={profile.ops_lanes} />
        <ClientHaveMissingGrid completeness={profile.completeness} audit={profile.health_audit} />
      </div>
    );
  }
  if (section === 'phases') {
    return (
      <div className="space-y-5">
        <CheckpointStrip
          checkpoints={profile.seo_checkpoints}
          selectedKey="day_0"
          onSelect={() => {}}
          onCapture={onCaptureCheckpoint}
        />
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => onOpenTab('ads_sop')}
            className="inline-flex h-7 items-center rounded-md border border-[var(--cd-border)] bg-[var(--cd-surface)] px-3 text-[12px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)]"
          >
            Open Full Ads SOP
          </button>
          <button
            type="button"
            onClick={() => onOpenTab('seo_sop')}
            className="inline-flex h-7 items-center rounded-md border border-[var(--cd-border)] bg-[var(--cd-surface)] px-3 text-[12px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)]"
          >
            Open Full SEO/GEO SOP
          </button>
        </div>
      </div>
    );
  }
  if (section === 'ads') {
    return <ClientAdsDetail ads={profile.ads_detail} />;
  }
  return <ClientAnalyticsCards ga4={profile.ga4} clarity={profile.clarity} bing={profile.bing} />;
}

function ProfileKpiGrid({
  c,
}: {
  c: NonNullable<ReturnType<typeof useCommandStore.getState>['clientProfile']>['client'];
}) {
  const paceTone = c.health === 'On pace' ? 'success' : 'warning';
  const goalTone = c.monte_carlo.hit_goal_prob_pct >= 70 ? 'success' : 'warning';
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <KpiCard
        icon={CreditCard}
        iconTone="bg-[var(--cd-indigo-bg)] text-[var(--cd-accent)]"
        badge={c.goal_window ?? 'Cycle'}
        badgeTone="info"
        label="Spend"
        value={formatUsd(c.spend)}
        sub={c.goal_window ?? 'No cycle window'}
      />
      <KpiCard
        icon={CalendarCheck}
        iconTone="bg-[var(--cd-indigo-bg)] text-[var(--cd-accent)]"
        badge={`Goal ${formatCount(c.goal_target)}`}
        badgeTone="info"
        label="Inspections"
        value={formatCount(c.inspections)}
        sub="Booked inspections"
      />
      <KpiCard
        icon={Activity}
        iconTone={
          paceTone === 'success'
            ? 'bg-[var(--cd-emerald-bg)] text-[var(--cd-emerald-fg)]'
            : 'bg-[var(--cd-amber-bg)] text-[var(--cd-amber-fg)]'
        }
        badge={c.health}
        badgeTone={paceTone}
        label="Pace"
        value={formatPct(c.pace_pct)}
        sub="Month-to-date"
      />
      <KpiCard
        icon={TrendingUp}
        iconTone="bg-[var(--cd-emerald-bg)] text-[var(--cd-emerald-fg)]"
        badge={`P50 ${Math.round(c.monte_carlo.p50_inspections)}`}
        badgeTone={goalTone}
        label="Hit Goal (Proj.)"
        value={formatPct(c.monte_carlo.hit_goal_prob_pct)}
        sub="Monte Carlo odds"
      />
    </div>
  );
}

export function RebootClientProfile() {
  const overview = useCommandStore((s) => s.rebootOverview);
  const selectedClient = useCommandStore((s) => s.selectedRebootClient);
  const profile = useCommandStore((s) => s.clientProfile);
  const loading = useCommandStore((s) => s.clientProfileLoading);
  const selectRebootClient = useCommandStore((s) => s.selectRebootClient);
  const loadClientProfile = useCommandStore((s) => s.loadClientProfile);
  const captureSopCheckpoint = useCommandStore((s) => s.captureSopCheckpoint);
  const setRebootTab = useCommandStore((s) => s.setRebootTab);
  const [section, setSection] = useState<ProfileSection>('summary');

  const clients = overview ? overview.clients : [];
  const firstId = clients[0] ? clients[0].client_id : 'sns-roofing';
  const activeKey = selectedClient ?? firstId;

  useEffect(() => {
    if (!profile || profile.client.client_id !== activeKey) {
      void loadClientProfile(activeKey);
    }
  }, [activeKey, profile, loadClientProfile]);

  if (!profile) {
    return loading ? (
      <LoadingState labelKey="clientProfile" variant="page" size="md" className="flex-1" />
    ) : (
      <div className="flex flex-1 items-center justify-center text-[13px] text-[var(--cd-muted)]">
        {labels.empty.clientProfileSelect}
      </div>
    );
  }

  const c = profile.client;

  return (
    <div className="flex-1 overflow-y-auto p-4 pb-16 md:p-6 md:pb-16 space-y-5" data-testid="reboot-client-profile">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cd-border)] pb-4">
        <div>
          <div className="text-[11px] font-semibold tracking-wider text-[var(--cd-muted)] uppercase">
            {c.market ?? 'Market unset'} · {c.crm_source ?? 'No CRM'}
          </div>
          <h1 className="text-[18px] font-semibold text-[var(--cd-text)]">{c.display_name}</h1>
        </div>
        <div className="flex items-center gap-2">
          <ModePill mode={profile.mode} />
          <select
            aria-label="Switch Client Profile"
            value={activeKey}
            onChange={(e) => selectRebootClient(e.target.value, 'client_profile')}
            className="h-9 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-surface)] px-3 text-[12.5px] font-medium text-[var(--cd-text)]"
          >
            {clients.map((cl) => (
              <option key={cl.client_id} value={cl.client_id}>
                {cl.display_name}
              </option>
            ))}
          </select>
          <NeedsKendallBell />
        </div>
      </div>

      <ProfileKpiGrid c={c} />

      <div className="flex flex-wrap gap-6 border-b border-[var(--cd-border)]">
        {SECTION_TABS.map((tab) => {
          const isAct = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`profile-tab-${tab.id}`}
              onClick={() => setSection(tab.id)}
              className={`-mb-px border-b-2 pb-2.5 text-[13px] transition-colors ${
                isAct
                  ? 'border-[var(--cd-accent)] font-semibold text-[var(--cd-text)]'
                  : 'border-transparent font-medium text-[var(--cd-muted)] hover:text-[var(--cd-text)]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <ProfileSectionBody
        section={section}
        profile={profile}
        onCaptureCheckpoint={(cpKey) => void captureSopCheckpoint(activeKey, 'seo', cpKey)}
        onOpenTab={setRebootTab}
      />
    </div>
  );
}
