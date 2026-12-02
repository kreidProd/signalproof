import { Bell, CheckCircle2, ShieldAlert, XCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { LoadingState } from '@/components/ui';
import { useCommandStore } from '../../store/useCommandStore';
import { KpiCard, ModePill, PaginationBar, SectionHeader } from './RebootPrimitives';

const INTEL_TABS = ['Shifts & Wins', 'Research Digest', 'Guardrails', 'Slack Rules'] as const;
type IntelTab = (typeof INTEL_TABS)[number];

const HYBRID_MUTE_KEYS = new Set([
  'spend_pacing_off',
  'creative_fatigue',
  'morning_brief',
  'onboarding_step_overdue',
  'signed_paid_launch_clock_started',
]);

function formatJobTitle(kind: string): string {
  const map: Record<string, string> = {
    phase0_brain: 'Phase 0 Market Brain',
    phase1_language: 'Phase 1 Customer Language',
    phase2_angles: 'Phase 2 Ad Angles',
  };
  return map[kind] ?? kind.replace(/_/g, ' ');
}

function IntelKpiGrid({
  openIncidents,
  workingCount,
  guardrailsCount,
  activeRules,
  totalRules,
}: {
  openIncidents: number;
  workingCount: number;
  guardrailsCount: number;
  activeRules: number;
  totalRules: number;
}) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <KpiCard
        icon={ShieldAlert}
        iconTone={openIncidents > 0 ? 'bg-[var(--cd-amber-bg)] text-[var(--cd-amber-fg)]' : 'bg-[var(--cd-emerald-bg)] text-[var(--cd-emerald-fg)]'}
        badge={openIncidents > 0 ? 'Alert' : 'Clear'}
        badgeTone={openIncidents > 0 ? 'warning' : 'success'}
        label="Open Health Incidents"
        value={String(openIncidents)}
        sub="From COO heartbeats"
      />
      <KpiCard
        icon={CheckCircle2}
        iconTone="bg-[var(--cd-emerald-bg)] text-[var(--cd-emerald-fg)]"
        badge="Verified"
        badgeTone="success"
        label="What's Working"
        value={String(workingCount)}
        sub="Verified wins"
      />
      <KpiCard
        icon={XCircle}
        iconTone="bg-[var(--cd-red-bg)] text-[var(--cd-red-fg)]"
        badge="Guardrails"
        badgeTone="error"
        label="Guardrails"
        value={String(guardrailsCount)}
        sub="Watch / avoid"
      />
      <KpiCard
        icon={Bell}
        iconTone="bg-[var(--cd-indigo-bg)] text-[var(--cd-accent)]"
        badge="Slack"
        badgeTone="info"
        label="Active Slack Rules"
        value={`${activeRules}/${totalRules}`}
        sub="Hybrid pager config"
      />
    </div>
  );
}

function intelTotalFor(tab: IntelTab, lists: { wins: unknown[]; jobs: unknown[]; guardrails: unknown[]; rules: unknown[] }) {
  if (tab === 'Shifts & Wins') return lists.wins.length;
  if (tab === 'Research Digest') return lists.jobs.length;
  if (tab === 'Guardrails') return lists.guardrails.length;
  return lists.rules.length;
}

export function RebootIntelView() {
  const intel = useCommandStore((s) => s.rebootIntel);
  const coo = useCommandStore((s) => s.rebootCoo);
  const toggleRule = useCommandStore((s) => s.toggleNotificationRule);
  const [tab, setTab] = useState<IntelTab>('Shifts & Wins');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);

  const q = query.trim().toLowerCase();
  const has = (val: string) => !q || val.toLowerCase().includes(q);

  const lists = useMemo(() => {
    if (!intel) return { wins: [], jobs: [], guardrails: [], rules: [] };
    return {
      wins: intel.working_lessons.filter((l) => has(l.lesson) || has(l.scope)),
      jobs: intel.research_jobs.filter((j) => has(j.kind) || has(j.gaps)),
      guardrails: intel.not_working_lessons.filter((l) => has(l.lesson) || has(l.scope)),
      rules: intel.notification_rules.filter((r) => has(r.name) || has(r.seat)),
    };
  }, [intel, q]);

  if (!intel) {
    return <LoadingState labelKey="intel" variant="page" size="md" className="flex-1" />;
  }

  const activeRules = intel.notification_rules.filter((r) => r.enabled).length;
  const applyHybridPreset = () => {
    for (const r of intel.notification_rules) {
      const shouldEnable = !HYBRID_MUTE_KEYS.has(r.trigger_key);
      if (r.enabled !== shouldEnable) void toggleRule(r.trigger_key, shouldEnable);
    }
  };

  const pageSize = 5;
  const activeTotal = intelTotalFor(tab, lists);

  return (
    <div className="flex h-full flex-col gap-4 overflow-hidden p-4 md:p-6" data-testid="reboot-intel-view">
      <SectionHeader
        title="Intel & Research"
        subtitle="Digestible market shifts, research briefs, guardrails & Slack controls."
        right={<ModePill mode={intel.mode} />}
      />

      <IntelKpiGrid
        openIncidents={coo?.open_incidents ?? 0}
        workingCount={intel.working_lessons.length}
        guardrailsCount={intel.not_working_lessons.length}
        activeRules={activeRules}
        totalRules={intel.notification_rules.length}
      />

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cd-border)]">
        <div className="flex items-center gap-6">
          {INTEL_TABS.map((t) => {
            const isAct = tab === t;
            return (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setTab(t);
                  setPage(1);
                }}
                className={`-mb-px border-b-2 pb-2 text-[13px] transition-colors ${
                  isAct
                    ? 'border-[var(--cd-accent)] font-semibold text-[var(--cd-text)]'
                    : 'border-transparent font-medium text-[var(--cd-muted)] hover:text-[var(--cd-text)]'
                }`}
              >
                {t}
              </button>
            );
          })}
        </div>
        <div className="mb-2 flex items-center gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search intel..."
            className="h-8 w-56 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-surface)] px-3 text-[12.5px] text-[var(--cd-text)]"
          />
          {tab === 'Slack Rules' && (
            <button
              type="button"
              data-testid="intel-hybrid-preset-btn"
              onClick={applyHybridPreset}
              className="inline-flex h-8 items-center rounded-lg border border-[var(--cd-border)] bg-[var(--cd-surface)] px-3 text-[12px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)]"
            >
              Hybrid Preset
            </button>
          )}
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col justify-between overflow-hidden rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] shadow-[var(--cd-shadow-card)]">
        <div className="divide-y divide-[var(--cd-border)]">
          {tab === 'Shifts & Wins' &&
            lists.wins.slice((page - 1) * pageSize, page * pageSize).map((l) => (
              <div key={l.id} className="px-4 py-2.5">
                <div className="text-[13px] font-medium text-[var(--cd-text)]">{l.lesson}</div>
                <div className="text-[11.5px] text-[var(--cd-muted)]">{l.scope}</div>
              </div>
            ))}
          {tab === 'Research Digest' &&
            lists.jobs.slice((page - 1) * pageSize, page * pageSize).map((j) => (
              <div key={j.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-[var(--cd-text)]">{formatJobTitle(j.kind)}</div>
                  <div className="truncate text-[12px] text-[var(--cd-muted)]">
                    {j.gaps || 'Completed market scan — no open gaps.'}
                  </div>
                </div>
                <span className="shrink-0 rounded-full border border-[var(--cd-border)] bg-[var(--cd-canvas)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--cd-muted)]">
                  {j.status || 'queued'}
                </span>
              </div>
            ))}
          {tab === 'Guardrails' &&
            lists.guardrails.slice((page - 1) * pageSize, page * pageSize).map((l) => (
              <div key={l.id} className="px-4 py-2.5">
                <div className="text-[13px] font-medium text-[var(--cd-text)]">{l.lesson}</div>
                <div className="text-[11.5px] text-[var(--cd-muted)]">{l.scope}</div>
              </div>
            ))}
          {tab === 'Slack Rules' &&
            lists.rules.slice((page - 1) * pageSize, page * pageSize).map((r) => (
              <div key={r.trigger_key} className="flex items-center justify-between gap-3 px-4 py-2">
                <div>
                  <div className="text-[13px] font-medium text-[var(--cd-text)]">{r.name}</div>
                  <div className="text-[11.5px] text-[var(--cd-muted)]">
                    {r.seat} · {r.level} · {r.frequency}
                  </div>
                </div>
                <button
                  type="button"
                  data-testid={`rule-toggle-${r.trigger_key}`}
                  onClick={() => void toggleRule(r.trigger_key, !r.enabled)}
                  className="inline-flex h-7 items-center rounded-md px-3 font-mono text-[12px] font-semibold"
                  style={{
                    backgroundColor: r.enabled ? 'var(--cd-emerald-bg)' : 'var(--cd-hover)',
                    color: r.enabled ? 'var(--cd-emerald-fg)' : 'var(--cd-muted)',
                  }}
                >
                  {r.enabled ? 'On' : 'Muted'}
                </button>
              </div>
            ))}
        </div>
        <PaginationBar page={page} pageSize={pageSize} total={activeTotal} onPageChange={setPage} />
      </div>
    </div>
  );
}
