import { Activity, CalendarCheck, CreditCard, TrendingUp } from 'lucide-react';
import { useEffect, useState } from 'react';
import { LoadingState } from '@/components/ui';
import { labels, t } from '@/config/labels';
import { useCommandStore } from '../../store/useCommandStore';
import { CheckpointStrip } from './CheckpointStrip';
import { ClientAdsDetail } from './ClientAdsDetail';
import { ClientAnalyticsCards } from './ClientAnalyticsCards';
import {
  cleanHint,
  formatClientName,
  formatCount,
  formatPct,
  formatUsd,
  KpiCard,
  ModePill,
  NeedsKendallBell,
  PaginationBar,
} from './RebootPrimitives';

type ProfileSection = 'action' | 'phases' | 'ads' | 'analytics';

const SECTION_TABS: { id: ProfileSection; label: string }[] = [
  { id: 'action', label: 'Action Queue' },
  { id: 'phases', label: 'Checkpoints & Phases' },
  { id: 'ads', label: 'Google Ads & Campaigns' },
  { id: 'analytics', label: t.analytics.tabLabel },
];

const CP_OFFSETS: Record<string, number> = { day_0: 0, day_14: 14, day_30: 30, day_60: 60, day_90: 90 };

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

function ActionQueueTab({
  clientId,
  items,
}: {
  clientId: string;
  items: NonNullable<ReturnType<typeof useCommandStore.getState>['clientProfile']>['completeness'];
}) {
  const showToast = useCommandStore((s) => s.showToast);
  const [page, setPage] = useState(1);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [draftVal, setDraftVal] = useState('');
  const [overrides, setOverrides] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem(`reboot:clientOverrides:${clientId}`) ?? '{}') as Record<string, string>;
    } catch {
      return {};
    }
  });

  const isVenue = clientId.toLowerCase() === 'paula-hartley-clayton';
  const pending = items.filter(
    (i) => !i.present && !overrides[i.key] && !(isVenue && i.key === 'lsa_verification'),
  );
  const visible = pending.slice((page - 1) * 5, page * 5);

  const saveFix = () => {
    if (!editingKey || !draftVal.trim()) return;
    const next = { ...overrides, [editingKey]: draftVal.trim() };
    setOverrides(next);
    localStorage.setItem(`reboot:clientOverrides:${clientId}`, JSON.stringify(next));
    setEditingKey(null);
    setDraftVal('');
    showToast('Saved configuration');
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col justify-between overflow-hidden rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)]">
      {editingKey && (
        <div className="flex items-center gap-2 border-b border-[var(--cd-border)] bg-[var(--cd-canvas)] px-4 py-2.5">
          <span className="text-[12px] font-medium text-[var(--cd-text)]">Configure {editingKey}:</span>
          <input
            type="text"
            value={draftVal}
            onChange={(e) => setDraftVal(e.target.value)}
            placeholder="Enter ID, URL, or value..."
            className="h-7 flex-1 rounded-md border border-[var(--cd-border)] bg-[var(--cd-surface)] px-2.5 text-[12px]"
          />
          <button
            type="button"
            onClick={saveFix}
            className="inline-flex h-7 items-center rounded-md bg-[var(--cd-cta-bg)] px-3 text-[12px] font-medium text-[var(--cd-cta-fg)]"
          >
            Save
          </button>
          <button
            type="button"
            onClick={() => setEditingKey(null)}
            className="inline-flex h-7 items-center rounded-md border border-[var(--cd-border)] px-2.5 text-[12px]"
          >
            Cancel
          </button>
        </div>
      )}

      <div className="divide-y divide-[var(--cd-border)]">
        {visible.map((item) => (
          <div key={item.key} className="flex items-center justify-between gap-3 px-4 py-2.5">
            <div>
              <div className="text-[13px] font-medium text-[var(--cd-text)]">{item.label}</div>
              <div className="text-[11.5px] text-[var(--cd-muted)]">
                {item.category} · {cleanHint(item.action_hint)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingKey(item.key);
                setDraftVal(item.value ?? '');
              }}
              className="inline-flex h-7 shrink-0 items-center rounded-md bg-[var(--cd-cta-bg)] px-3 text-[12px] font-medium text-[var(--cd-cta-fg)] hover:opacity-90"
            >
              Fix / Edit
            </button>
          </div>
        ))}
        {visible.length === 0 && (
          <div className="p-8 text-center text-[13px] text-[var(--cd-muted)]">
            All required tracking &amp; setup items are configured.
          </div>
        )}
      </div>

      <PaginationBar page={page} pageSize={5} total={pending.length} onPageChange={setPage} />
    </div>
  );
}

function deriveLaunchDate(clientId: string, goalWindow: string | null | undefined): string {
  const saved = localStorage.getItem(`reboot:launchDate:${clientId}`);
  if (saved) return saved;
  const m = goalWindow?.match(/\d{4}-\d{2}-\d{2}/);
  return m ? m[0] : new Date().toISOString().slice(0, 10);
}

function formatShortDate(baseIso: string, days: number): string {
  const d = new Date(`${baseIso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return '—';
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function CheckpointsTab({
  profile,
  launchDate,
  onCapture,
  onOpenTab,
}: {
  profile: NonNullable<ReturnType<typeof useCommandStore.getState>['clientProfile']>;
  launchDate: string;
  onCapture: (cpKey: string) => void;
  onOpenTab: (tab: 'ads_sop' | 'seo_sop') => void;
}) {
  const [selectedKey, setSelectedKey] = useState(profile.seo_checkpoints[0]?.checkpoint_key ?? 'day_0');
  const computedCheckpoints = profile.seo_checkpoints.map((cp) => ({
    ...cp,
    target_date: formatShortDate(launchDate, CP_OFFSETS[cp.checkpoint_key] ?? 0),
  }));
  const active =
    computedCheckpoints.find((c) => c.checkpoint_key === selectedKey) ?? computedCheckpoints[0];
  const metricEntries = active ? Object.entries(active.metrics ?? {}) : [];

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden">
      <CheckpointStrip
        checkpoints={computedCheckpoints}
        selectedKey={selectedKey}
        onSelect={setSelectedKey}
        onCapture={onCapture}
      />
      {active && (
        <div className="flex min-h-0 flex-1 flex-col justify-between overflow-hidden rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cd-border)] pb-3">
            <div>
              <div className="text-[13.5px] font-semibold text-[var(--cd-text)]">
                {active.label} · {active.target_date}
              </div>
              <div className="mt-0.5 text-[12px] text-[var(--cd-muted)]">
                {active.captured
                  ? `Captured ${active.measures_captured} of ${active.measures_total} measures`
                  : 'Not captured yet — click Capture to snapshot baseline'}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenTab('ads_sop')}
                className="inline-flex h-7 items-center rounded-md border border-[var(--cd-border)] px-3 text-[12px] font-medium"
              >
                Ads SOP
              </button>
              <button
                type="button"
                onClick={() => onCapture(active.checkpoint_key)}
                className="inline-flex h-7 items-center rounded-md bg-[var(--cd-cta-bg)] px-3 text-[12px] font-medium text-[var(--cd-cta-fg)]"
              >
                {active.captured ? 'Re-capture' : 'Capture Checkpoint'}
              </button>
            </div>
          </div>

          {metricEntries.length > 0 ? (
            <div className="mt-3 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
              {metricEntries.slice(0, 8).map(([k, v]) => (
                <div key={k} className="rounded-lg border border-[var(--cd-border)] bg-[var(--cd-canvas)] p-2.5">
                  <div className="truncate text-[11px] text-[var(--cd-muted)]">{k.replace(/_/g, ' ')}</div>
                  <div className="mt-0.5 font-mono text-[14px] font-medium text-[var(--cd-text)]">{v}</div>
                </div>
              ))}
            </div>
          ) : (
            <div className="m-auto text-[12.5px] text-[var(--cd-muted)]">
              No measures recorded yet for {active.label}.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ProfileTabBody({
  section,
  activeKey,
  profile,
  launchDate,
  onCapture,
  onOpenTab,
}: {
  section: ProfileSection;
  activeKey: string;
  profile: NonNullable<ReturnType<typeof useCommandStore.getState>['clientProfile']>;
  launchDate: string;
  onCapture: (cpKey: string) => void;
  onOpenTab: (tab: 'ads_sop' | 'seo_sop') => void;
}) {
  if (section === 'action') return <ActionQueueTab clientId={activeKey} items={profile.completeness} />;
  if (section === 'phases') {
    return (
      <CheckpointsTab
        profile={profile}
        launchDate={launchDate}
        onCapture={onCapture}
        onOpenTab={onOpenTab}
      />
    );
  }
  if (section === 'ads') return <ClientAdsDetail ads={profile.ads_detail} />;
  return <ClientAnalyticsCards ga4={profile.ga4} clarity={profile.clarity} bing={profile.bing} />;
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
  const [section, setSection] = useState<ProfileSection>('action');

  const clients = overview ? overview.clients : [];
  const activeKey = selectedClient ?? clients[0]?.client_id ?? 'sns-roofing';
  const [launchDate, setLaunchDate] = useState(() => deriveLaunchDate(activeKey, profile?.client.goal_window));

  useEffect(() => {
    setLaunchDate(deriveLaunchDate(activeKey, profile?.client.goal_window));
  }, [activeKey, profile?.client.goal_window]);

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
  const isVenue = c.client_id.toLowerCase() === 'paula-hartley-clayton';

  return (
    <div className="flex h-full flex-col gap-4 overflow-hidden p-4 md:p-6" data-testid="reboot-client-profile">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cd-border)] pb-3">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--cd-muted)]">
            <span>{c.market ?? 'Market unset'} · Arc CRM</span>
            <span className="rounded-full border border-[var(--cd-border)] bg-[var(--cd-surface)] px-2 py-0.5 text-[10px]">
              {isVenue ? 'Venue' : 'Roofing'}
            </span>
          </div>
          <h1 className="text-[18px] font-semibold text-[var(--cd-text)]">
            {formatClientName(c.client_id, c.display_name)}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-[12px] text-[var(--cd-muted)]">
            <span>Launch (Day 0)</span>
            <input
              type="date"
              value={launchDate}
              onChange={(e) => {
                setLaunchDate(e.target.value);
                localStorage.setItem(`reboot:launchDate:${activeKey}`, e.target.value);
              }}
              className="h-8 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-surface)] px-2 text-[12px] text-[var(--cd-text)]"
            />
          </label>
          <ModePill mode={profile.mode} />
          <select
            aria-label="Switch Client Profile"
            value={activeKey}
            onChange={(e) => selectRebootClient(e.target.value, 'client_profile')}
            className="h-8 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-surface)] px-2.5 text-[12.5px] font-medium text-[var(--cd-text)]"
          >
            {clients.map((cl) => (
              <option key={cl.client_id} value={cl.client_id}>
                {formatClientName(cl.client_id, cl.display_name)}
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
              className={`-mb-px border-b-2 pb-2 text-[13px] transition-colors ${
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

      <ProfileTabBody
        section={section}
        activeKey={activeKey}
        profile={profile}
        launchDate={launchDate}
        onCapture={(cpKey) => void captureSopCheckpoint(activeKey, 'seo', cpKey)}
        onOpenTab={setRebootTab}
      />
    </div>
  );
}
