import { Activity, ArrowLeft, CalendarCheck, CreditCard, TrendingUp } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CompactPagination, FilterBar, SectionCard, SetupStatusRow } from '@/components/arc';
import { LoadingState } from '@/components/ui';
import { labels } from '@/config/labels';
import { api } from '@/lib/api';
import { useCommandStore } from '../../store/useCommandStore';
import { CheckpointStrip } from './CheckpointStrip';
import { ClientAdsDetail } from './ClientAdsDetail';
import { ClientAnalyticsCards } from './ClientAnalyticsCards';
import { ClientDirectoryView } from './ClientDirectoryView';
import { ClientMonteCarloTab } from './ClientMonteCarloTab';
import { GbpPostQueueTab } from './GbpPostQueueTab';
import {
  cleanHint,
  formatClientName,
  formatCount,
  formatPct,
  formatUsd,
  KpiCard,
  ModePill,
  NeedsKendallBell,
} from './RebootPrimitives';

type ProfileSection = 'setup' | 'ads' | 'seo' | 'analytics' | 'monte_carlo';

const SECTION_TABS: { id: ProfileSection; label: string }[] = [
  { id: 'setup', label: 'Overview & Setup' },
  { id: 'ads', label: 'Google Ads' },
  { id: 'seo', label: 'SEO/GEO & Checkpoints' },
  { id: 'analytics', label: 'Analytics' },
  { id: 'monte_carlo', label: 'Monte Carlo' },
];

const CP_OFFSETS: Record<string, number> = { day_0: 0, day_14: 14, day_30: 30, day_60: 60, day_90: 90 };
const SETUP_PAGE_SIZE = 7;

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
        sub={`${formatCount(c.leads)} leads · ${formatCount(c.signed)} signed`}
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

function SetupOverviewTab({
  clientId,
  items,
  onSaveConfig,
}: {
  clientId: string;
  items: NonNullable<ReturnType<typeof useCommandStore.getState>['clientProfile']>['completeness'];
  onSaveConfig: (key: string, val: string) => void;
}) {
  const [filter, setFilter] = useState<'all' | 'missing' | 'configured'>('all');
  const [page, setPage] = useState(1);
  const [overrides, setOverrides] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem(`reboot:clientOverrides:${clientId}`) ?? '{}') as Record<string, string>;
    } catch {
      return {};
    }
  });

  const isVenue = clientId.toLowerCase() === 'paula-hartley-clayton';
  const normalized = items
    .filter((i) => !(isVenue && i.key === 'lsa_verification_status'))
    .map((i) => ({
      ...i,
      effectiveValue: overrides[i.key] ?? i.value,
      configured: Boolean(overrides[i.key] || i.present),
    }));

  const missingCount = normalized.filter((i) => !i.configured).length;
  const configuredCount = normalized.length - missingCount;
  const filtered = normalized.filter((i) => {
    if (filter === 'missing') return !i.configured;
    if (filter === 'configured') return i.configured;
    return true;
  });
  const visible = filtered.slice((page - 1) * SETUP_PAGE_SIZE, page * SETUP_PAGE_SIZE);

  return (
    <div className="flex flex-col gap-3">
      <FilterBar
        chips={[
          { id: 'all', label: 'All', count: normalized.length },
          { id: 'missing', label: 'Missing', count: missingCount },
          { id: 'configured', label: 'Configured', count: configuredCount },
        ]}
        activeChips={[filter]}
        onToggleChip={(id: string) => {
          setFilter(id as 'all' | 'missing' | 'configured');
          setPage(1);
        }}
      />
      <SectionCard
        title="Client Setup & Tracking"
        description={`${configuredCount} of ${normalized.length} configured`}
        flush
        footer={
          filtered.length > SETUP_PAGE_SIZE ? (
            <CompactPagination
              page={page}
              pageSize={SETUP_PAGE_SIZE}
              total={filtered.length}
              onPageChange={setPage}
            />
          ) : undefined
        }
      >
        <div className="divide-y divide-[var(--cd-border)]">
          {visible.map((item) => (
            <SetupStatusRow
              key={item.key}
              label={item.label}
              value={item.effectiveValue}
              hint={`${item.category} · ${cleanHint(item.action_hint)}`}
              onSave={(val) => {
                const next = { ...overrides, [item.key]: val };
                setOverrides(next);
                localStorage.setItem(`reboot:clientOverrides:${clientId}`, JSON.stringify(next));
                onSaveConfig(item.key, val);
              }}
            />
          ))}
          {visible.length === 0 && (
            <div className="px-4 py-6 text-center text-[12px] text-[var(--cd-muted)]">
              No setup items in this filter.
            </div>
          )}
        </div>
      </SectionCard>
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

function CheckpointMeasuresGrid({ entries }: { entries: [string, string | number][] }) {
  if (entries.length === 0) {
    return (
      <div className="py-4 text-center text-[12px] text-[var(--cd-muted)]">
        No measures recorded yet for this checkpoint.
      </div>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      {entries.slice(0, 8).map(([k, v]) => (
        <div key={k} className="rounded-lg border border-[var(--cd-border)] bg-[var(--cd-canvas)] p-2.5">
          <div className="truncate text-[11px] text-[var(--cd-muted)]">{k.replace(/_/g, ' ')}</div>
          <div className="mt-0.5 font-mono text-[14px] font-medium text-[var(--cd-text)]">{v}</div>
        </div>
      ))}
    </div>
  );
}

function CheckpointsAndSeoTab({
  clientId,
  profile,
  launchDate,
  onCapture,
  onOpenTab,
}: {
  clientId: string;
  profile: NonNullable<ReturnType<typeof useCommandStore.getState>['clientProfile']>;
  launchDate: string;
  onCapture: (cpKey: string) => void;
  onOpenTab: (tab: 'ads_sop' | 'seo_sop') => void;
}) {
  const [selectedKey, setSelectedKey] = useState(profile.seo_checkpoints[0]?.checkpoint_key ?? 'day_0');
  const [showGbpQueue, setShowGbpQueue] = useState(false);

  const computedCheckpoints = profile.seo_checkpoints.map((cp) => ({
    ...cp,
    target_date: formatShortDate(launchDate, CP_OFFSETS[cp.checkpoint_key] ?? 0),
  }));
  const active =
    computedCheckpoints.find((c) => c.checkpoint_key === selectedKey) ?? computedCheckpoints[0];
  const metricEntries = active ? Object.entries(active.metrics ?? {}) : [];

  if (showGbpQueue) {
    return (
      <div className="flex flex-col gap-3">
        <button
          type="button"
          onClick={() => setShowGbpQueue(false)}
          className="inline-flex h-7 w-fit items-center gap-1 rounded-md border border-[var(--cd-border)] bg-[var(--cd-surface)] px-2.5 text-[12px] font-medium"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Checkpoints
        </button>
        <GbpPostQueueTab clientId={clientId} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <CheckpointStrip
        checkpoints={computedCheckpoints}
        selectedKey={selectedKey}
        onSelect={setSelectedKey}
        onCapture={onCapture}
      />
      {active && (
        <SectionCard
          title={`${active.label} · ${active.target_date}`}
          description={
            active.captured
              ? `Captured ${active.measures_captured} of ${active.measures_total} measures`
              : 'Not captured yet — click Capture to snapshot baseline'
          }
          actions={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowGbpQueue(true)}
                className="inline-flex h-7 items-center rounded-md border border-[var(--cd-border)] px-2.5 text-[12px] font-medium"
              >
                GBP Queue
              </button>
              <button
                type="button"
                onClick={() => onOpenTab('seo_sop')}
                className="inline-flex h-7 items-center rounded-md border border-[var(--cd-border)] px-2.5 text-[12px] font-medium"
              >
                SEO SOP
              </button>
              <button
                type="button"
                onClick={() => onCapture(active.checkpoint_key)}
                className="inline-flex h-7 items-center rounded-md bg-[var(--cd-cta-bg)] px-3 text-[12px] font-medium text-[var(--cd-cta-fg)]"
              >
                {active.captured ? 'Re-capture' : 'Capture'}
              </button>
            </div>
          }
        >
          <CheckpointMeasuresGrid entries={metricEntries} />
        </SectionCard>
      )}
    </div>
  );
}

function HubTabBody({
  section,
  activeKey,
  displayName,
  profile,
  launchDate,
  onSaveConfig,
  onCapture,
  onOpenTab,
}: {
  section: ProfileSection;
  activeKey: string;
  displayName: string;
  profile: NonNullable<ReturnType<typeof useCommandStore.getState>['clientProfile']>;
  launchDate: string;
  onSaveConfig: (field: string, value: string) => void;
  onCapture: (cpKey: string) => void;
  onOpenTab: (tab: 'ads_sop' | 'seo_sop') => void;
}) {
  if (section === 'setup') {
    return <SetupOverviewTab clientId={activeKey} items={profile.completeness} onSaveConfig={onSaveConfig} />;
  }
  if (section === 'ads') {
    return <ClientAdsDetail ads={profile.ads_detail} brandName={displayName} />;
  }
  if (section === 'seo') {
    return (
      <CheckpointsAndSeoTab
        clientId={activeKey}
        profile={profile}
        launchDate={launchDate}
        onCapture={onCapture}
        onOpenTab={onOpenTab}
      />
    );
  }
  if (section === 'analytics') {
    return (
      <ClientAnalyticsCards
        ga4={profile.ga4}
        clarity={profile.clarity}
        bing={profile.bing}
        onConfigure={onSaveConfig}
      />
    );
  }
  return <ClientMonteCarloTab client={profile.client} />;
}

const ALLOWED_CONFIG_FIELDS = new Set([
  'google_ads_customer_id',
  'google_ads_conversion_id',
  'ga4_property_id',
  'clarity_project_id',
  'bing_site_url',
  'launch_date',
]);

function ClientHubHeader({
  displayName,
  market,
  isVenue,
  mode,
  launchDate,
  onBack,
  onLaunchChange,
}: {
  displayName: string;
  market: string | null;
  isVenue: boolean;
  mode: string;
  launchDate: string;
  onBack: () => void;
  onLaunchChange: (date: string) => void;
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--cd-border)] pb-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--cd-muted)]">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1 rounded border border-[var(--cd-border)] bg-[var(--cd-surface)] px-1.5 py-0.5 text-[10.5px] font-medium normal-case text-[var(--cd-text)] hover:bg-[var(--cd-hover)]"
          >
            <ArrowLeft className="h-3 w-3" /> All Clients
          </button>
          <span className="truncate">{market ?? 'Market unset'} · Arc CRM</span>
          <span className="rounded-full border border-[var(--cd-border)] bg-[var(--cd-surface)] px-2 py-0.5 text-[10px]">
            {isVenue ? 'Venue' : 'Roofing'}
          </span>
        </div>
        <h1 className="mt-0.5 truncate text-[18px] font-semibold text-[var(--cd-text)]">{displayName}</h1>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 text-[12px] text-[var(--cd-muted)]">
          <span>Launch</span>
          <input
            type="date"
            value={launchDate}
            onChange={(e) => onLaunchChange(e.target.value)}
            className="h-8 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-surface)] px-2 text-[12px] text-[var(--cd-text)]"
          />
        </label>
        <ModePill mode={mode} />
        <NeedsKendallBell />
      </div>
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
  const showToast = useCommandStore((s) => s.showToast);

  const [inHub, setInHub] = useState(Boolean(selectedClient));
  const [section, setSection] = useState<ProfileSection>('setup');

  const clients = overview ? overview.clients : [];
  const activeKey = selectedClient ?? clients[0]?.client_id ?? 'sns-roofing';
  const [launchDate, setLaunchDate] = useState(() => deriveLaunchDate(activeKey, profile?.client.goal_window));

  useEffect(() => {
    setLaunchDate(deriveLaunchDate(activeKey, profile?.client.goal_window));
  }, [activeKey, profile?.client.goal_window]);

  useEffect(() => {
    if (inHub && (!profile || profile.client.client_id !== activeKey)) {
      void loadClientProfile(activeKey);
    }
  }, [inHub, activeKey, profile, loadClientProfile]);

  const persistConfig = (field: string, value: string) => {
    if (!ALLOWED_CONFIG_FIELDS.has(field)) {
      showToast('Saved locally');
      return;
    }
    void api
      .updateRebootClientConfig(activeKey, field, value)
      .then(() => {
        showToast('Saved configuration');
        void loadClientProfile(activeKey);
      })
      .catch(() => showToast('Saved locally (offline)'));
  };

  if (!inHub) {
    return (
      <ClientDirectoryView
        clients={clients}
        onSelectClient={(id) => {
          selectRebootClient(id, 'client_profile');
          setInHub(true);
        }}
      />
    );
  }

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
  const displayName = formatClientName(c.client_id, c.display_name);

  return (
    <div className="flex flex-col gap-3 p-4 md:p-5" data-testid="reboot-client-profile">
      <ClientHubHeader
        displayName={displayName}
        market={c.market}
        isVenue={isVenue}
        mode={profile.mode}
        launchDate={launchDate}
        onBack={() => setInHub(false)}
        onLaunchChange={(val) => {
          setLaunchDate(val);
          localStorage.setItem(`reboot:launchDate:${activeKey}`, val);
          persistConfig('launch_date', val);
        }}
      />

      <ProfileKpiGrid c={c} />

      <div className="flex flex-wrap gap-5 border-b border-[var(--cd-border)]">
        {SECTION_TABS.map((tab) => {
          const isAct = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`profile-tab-${tab.id}`}
              onClick={() => setSection(tab.id)}
              className={`border-b-2 pb-2 text-[12.5px] font-medium transition-colors ${
                isAct
                  ? 'border-[var(--cd-accent)] text-[var(--cd-text)]'
                  : 'border-transparent text-[var(--cd-muted)] hover:text-[var(--cd-text)]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <HubTabBody
        section={section}
        activeKey={activeKey}
        displayName={displayName}
        profile={profile}
        launchDate={launchDate}
        onSaveConfig={persistConfig}
        onCapture={(cpKey) => void captureSopCheckpoint(activeKey, 'seo', cpKey)}
        onOpenTab={setRebootTab}
      />
    </div>
  );
}
