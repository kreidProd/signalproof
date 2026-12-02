import { useEffect, useState } from 'react';
import { useCommandStore } from '../../store/useCommandStore';
import { LoadingState } from '@/components/ui';
import { labels, t } from '@/config/labels';
import { CheckpointStrip } from './CheckpointStrip';
import { ClientAdsDetail } from './ClientAdsDetail';
import { ClientAnalyticsCards } from './ClientAnalyticsCards';
import { ClientAuditChat } from './ClientAuditChat';
import { ClientHaveMissingGrid } from './ClientHaveMissingGrid';
import { ClientOpsLanesPanel } from './ClientOpsLanesPanel';
import { formatCount, formatPct, formatUsd, KpiCard, ModePill, TrackingTickBar } from './RebootPrimitives';

type ProfileSection = 'summary' | 'phases' | 'ads' | 'analytics';

const SECTION_TABS: { id: ProfileSection; label: string }[] = [
  { id: 'summary', label: 'COO / CRO & Missing' },
  { id: 'phases', label: 'Checkpoints & Phases' },
  { id: 'ads', label: 'Google Ads & Keywords' },
  { id: 'analytics', label: t.analytics.tabLabel },
];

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
    return (
      <div className="space-y-5">
        <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4 shadow-[var(--cd-shadow-card)]">
          <TrackingTickBar label="CallRail + GA4 Signal · 90d" uptime="99.4% verified" />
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
          <button type="button" onClick={() => onOpenTab('ads_sop')} className="cd-btn-secondary text-[12px]">
            Open Full Ads SOP
          </button>
          <button type="button" onClick={() => onOpenTab('seo_sop')} className="cd-btn-secondary text-[12px]">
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

export function RebootClientProfile() {
  const overview = useCommandStore((s) => s.rebootOverview);
  const selectedClient = useCommandStore((s) => s.selectedRebootClient);
  const profile = useCommandStore((s) => s.clientProfile);
  const loading = useCommandStore((s) => s.clientProfileLoading);
  const selectRebootClient = useCommandStore((s) => s.selectRebootClient);
  const loadClientProfile = useCommandStore((s) => s.loadClientProfile);
  const sendClientChat = useCommandStore((s) => s.sendClientChat);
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
    <div className="flex flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden" data-testid="reboot-client-profile">
      <div className="flex-1 p-4 md:p-6 space-y-5 lg:overflow-y-auto">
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
              className="rounded-lg border border-[var(--cd-border)] bg-[var(--cd-surface)] px-3 py-1.5 text-[12.5px] text-[var(--cd-text)]"
            >
              {clients.map((cl) => (
                <option key={cl.client_id} value={cl.client_id}>
                  {cl.display_name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <KpiCard label="Spend" value={formatUsd(c.spend)} sub={c.goal_window ?? 'No cycle window'} />
          <KpiCard label="Inspections" value={formatCount(c.inspections)} sub={`Goal ${formatCount(c.goal_target)}`} />
          <KpiCard label="Pace" value={formatPct(c.pace_pct)} sub={c.health} />
          <KpiCard label="MC P(Hit Goal)" value={formatPct(c.monte_carlo.hit_goal_prob_pct)} sub={`P50 ${Math.round(c.monte_carlo.p50_inspections)}`} />
        </div>

        <div className="flex flex-wrap gap-1.5 border-b border-[var(--cd-border)] pb-3">
          {SECTION_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              data-testid={`profile-tab-${t.id}`}
              onClick={() => setSection(t.id)}
              className={`rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors ${
                section === t.id
                  ? 'bg-[var(--cd-selected)] text-[var(--cd-text)]'
                  : 'text-[var(--cd-muted)] hover:bg-[var(--cd-hover)] hover:text-[var(--cd-text)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <ProfileSectionBody
          section={section}
          profile={profile}
          onCaptureCheckpoint={(cpKey) => void captureSopCheckpoint(activeKey, 'seo', cpKey)}
          onOpenTab={setRebootTab}
        />
      </div>

      <div className="border-t border-[var(--cd-border)] p-4 lg:border-t-0 lg:border-l">
        <ClientAuditChat
          messages={profile.chat_history}
          onSend={(msg) => void sendClientChat(activeKey, msg)}
        />
      </div>
    </div>
  );
}
