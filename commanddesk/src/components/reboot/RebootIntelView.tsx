import { Bell, CheckCircle2, ShieldAlert, XCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { LoadingState } from '@/components/ui';
import type {
  IntelHypothesis,
  IntelLesson,
  IntelResearchJob,
  NotificationRule,
} from '../../types/domain';
import { useCommandStore } from '../../store/useCommandStore';
import { KpiCard, ModePill, SectionHeader } from './RebootPrimitives';

const INTEL_SECTIONS = ['All', 'Slack Rules', 'Google Watch', 'Working', 'Guardrails'] as const;
type IntelSection = (typeof INTEL_SECTIONS)[number];

const HYBRID_MUTE_KEYS = new Set([
  'spend_pacing_off',
  'creative_fatigue',
  'morning_brief',
  'onboarding_step_overdue',
  'signed_paid_launch_clock_started',
]);

function GoogleWatchSection({
  jobs,
  hypotheses,
}: {
  jobs: IntelResearchJob[];
  hypotheses: IntelHypothesis[];
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  return (
    <div
      data-testid="intel-google-watch"
      className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4 space-y-4"
    >
      <div>
        <h2 className="text-[13.5px] font-semibold text-[var(--cd-text)]">
          Google & Platform Shift Watch
        </h2>
        <p className="text-[11.5px] text-[var(--cd-muted)]">
          Click any item to expand full context.
        </p>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-2">
          <div className="text-[11.5px] font-semibold uppercase tracking-wide text-[var(--cd-muted)]">
            Research Jobs ({jobs.length})
          </div>
          <div className="divide-y divide-[var(--cd-border)] rounded-lg border border-[var(--cd-border)]">
            {jobs.slice(0, 6).map((j) => (
              <button
                key={j.id}
                type="button"
                onClick={() => setExpandedId(expandedId === j.id ? null : j.id)}
                className="w-full p-3 text-left text-[12.5px] hover:bg-[var(--cd-hover)] transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-medium text-[var(--cd-text)]">{j.kind}</span>
                  <span className="rounded bg-[var(--cd-hover)] px-2 py-0.5 font-mono text-[11px] text-[var(--cd-muted)]">
                    {j.status || 'queued'}
                  </span>
                </div>
                {j.gaps && (
                  <p className={`mt-1 text-[12px] text-[var(--cd-muted)] ${expandedId === j.id ? '' : 'line-clamp-1'}`}>
                    {j.gaps}
                  </p>
                )}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-2">
          <div className="text-[11.5px] font-semibold uppercase tracking-wide text-[var(--cd-muted)]">
            Active Market Hypotheses ({hypotheses.length})
          </div>
          <div className="divide-y divide-[var(--cd-border)] rounded-lg border border-[var(--cd-border)]">
            {hypotheses.slice(0, 5).map((h) => (
              <button
                key={h.id}
                type="button"
                onClick={() => setExpandedId(expandedId === h.id ? null : h.id)}
                className="w-full p-3 text-left text-[12.5px] hover:bg-[var(--cd-hover)] transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-[var(--cd-text)]">{h.niche || 'roofing'}</span>
                  <span className="font-mono text-[11px] text-[var(--cd-muted)]">
                    {h.strength || h.status}
                  </span>
                </div>
                <p className="mt-1 text-[12.5px] text-[var(--cd-text)]">{h.statement}</p>
                {expandedId === h.id && h.caveat && (
                  <p className="mt-1 text-[11.5px] text-[var(--cd-muted)]">Note: {h.caveat}</p>
                )}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function LessonColumn({
  title,
  tone,
  items,
}: {
  title: string;
  tone: 'good' | 'bad';
  items: IntelLesson[];
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  return (
    <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4">
      <div className="flex items-center justify-between">
        <h3 className="text-[13.5px] font-semibold text-[var(--cd-text)]">{title}</h3>
        <span
          className="rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold"
          style={{
            backgroundColor: tone === 'good' ? 'var(--cd-emerald-bg)' : 'rgba(239,68,68,0.12)',
            color: tone === 'good' ? 'var(--cd-emerald-fg)' : '#EF4444',
          }}
        >
          {items.length}
        </span>
      </div>
      <div className="mt-3 divide-y divide-[var(--cd-border)]">
        {items.slice(0, 10).map((l) => (
          <button
            key={l.id}
            type="button"
            onClick={() => setExpandedId(expandedId === l.id ? null : l.id)}
            className="w-full py-2.5 text-left text-[12.5px] hover:bg-[var(--cd-hover)] rounded px-1.5 transition-colors"
          >
            <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--cd-muted)]">
              <span className="font-mono">{l.scope || 'ops'}</span>
              <span>{l.client_key || 'portfolio'}</span>
            </div>
            <p className="mt-1 font-medium text-[var(--cd-text)]">{l.lesson}</p>
            {expandedId === l.id && l.decision_it_changes && (
              <p className="mt-1 text-[11.5px] text-[var(--cd-muted)]">
                Action: {l.decision_it_changes}
              </p>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}

function NotificationRulesTable({
  rules,
  onToggle,
  onApplyHybrid,
}: {
  rules: NotificationRule[];
  onToggle: (key: string, next: boolean) => void;
  onApplyHybrid: () => void;
}) {
  return (
    <div
      data-testid="intel-notification-rules"
      className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[13.5px] font-semibold text-[var(--cd-text)]">
            Hybrid Slack Notification Rules
          </h2>
          <p className="text-[11.5px] text-[var(--cd-muted)]">
            Keep critical #ops-alerts & #intel active while muting noisy per-client Slack pings.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-mono text-[11.5px] text-[var(--cd-muted)]">
            {rules.filter((r) => r.enabled).length}/{rules.length} enabled
          </span>
          <button
            type="button"
            data-testid="intel-hybrid-preset-btn"
            onClick={onApplyHybrid}
            className="inline-flex h-9 items-center rounded-lg border border-[var(--cd-border)] bg-[var(--cd-hover)] px-3.5 text-[13px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-selected)]"
          >
            Apply Hybrid Preset
          </button>
        </div>
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[600px] border-collapse text-left text-[12.5px]">
          <thead>
            <tr className="border-b border-[var(--cd-border)] text-[11.5px] text-[var(--cd-muted)]">
              <th className="py-2 pr-3">Seat</th>
              <th className="py-2 pr-3">Rule</th>
              <th className="py-2 pr-3">Level</th>
              <th className="py-2 pr-3">Frequency</th>
              <th className="py-2 text-right">Slack</th>
            </tr>
          </thead>
          <tbody>
            {rules.map((r) => (
              <tr key={r.trigger_key} className="h-12 border-b border-[var(--cd-border)] last:border-b-0">
                <td className="py-2 pr-3 font-mono text-[11.5px] text-[var(--cd-muted)]">{r.seat}</td>
                <td className="py-2 pr-3 font-medium text-[var(--cd-text)]">{r.name}</td>
                <td className="py-2 pr-3 text-[var(--cd-muted)]">{r.level}</td>
                <td className="py-2 pr-3 text-[var(--cd-muted)]">{r.frequency}</td>
                <td className="py-2 text-right">
                  <button
                    type="button"
                    data-testid={`rule-toggle-${r.trigger_key}`}
                    onClick={() => onToggle(r.trigger_key, !r.enabled)}
                    className="inline-flex h-7 items-center rounded-md px-3 font-mono text-[12px] font-semibold transition-colors"
                    style={{
                      backgroundColor: r.enabled ? 'var(--cd-emerald-bg)' : 'var(--cd-hover)',
                      color: r.enabled ? 'var(--cd-emerald-fg)' : 'var(--cd-muted)',
                    }}
                  >
                    {r.enabled ? 'On' : 'Muted'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function filterIntelData(
  intel: NonNullable<ReturnType<typeof useCommandStore.getState>['rebootIntel']>,
  query: string,
) {
  const q = query.trim().toLowerCase();
  const has = (val: string) => !q || val.toLowerCase().includes(q);
  return {
    rules: intel.notification_rules.filter(
      (r) => has(r.name) || has(r.seat) || has(r.trigger_key),
    ),
    jobs: intel.research_jobs.filter((j) => has(j.kind) || has(j.gaps)),
    hyps: intel.hypotheses.filter((h) => has(h.statement) || has(h.niche)),
    wins: intel.working_lessons.filter((l) => has(l.lesson) || has(l.scope)),
    guardrails: intel.not_working_lessons.filter((l) => has(l.lesson) || has(l.scope)),
  };
}

function IntelSections({
  section,
  filtered,
  onToggle,
  onApplyHybrid,
}: {
  section: IntelSection;
  filtered: ReturnType<typeof filterIntelData>;
  onToggle: (key: string, next: boolean) => void;
  onApplyHybrid: () => void;
}) {
  const show = (target: IntelSection) => section === 'All' || section === target;
  return (
    <>
      {show('Slack Rules') && (
        <NotificationRulesTable
          rules={filtered.rules}
          onToggle={onToggle}
          onApplyHybrid={onApplyHybrid}
        />
      )}
      {show('Google Watch') && <GoogleWatchSection jobs={filtered.jobs} hypotheses={filtered.hyps} />}
      {(show('Working') || show('Guardrails')) && (
        <div data-testid="intel-lessons-grid" className="grid gap-4 lg:grid-cols-2">
          {show('Working') && <LessonColumn title="What's Working" tone="good" items={filtered.wins} />}
          {show('Guardrails') && (
            <LessonColumn title="What's Not Working / Guardrails" tone="bad" items={filtered.guardrails} />
          )}
        </div>
      )}
    </>
  );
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
        label="What's Not Working / Guardrails"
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

export function RebootIntelView() {
  const intel = useCommandStore((s) => s.rebootIntel);
  const coo = useCommandStore((s) => s.rebootCoo);
  const toggleRule = useCommandStore((s) => s.toggleNotificationRule);
  const loadRebootData = useCommandStore((s) => s.loadRebootData);
  const setRebootTab = useCommandStore((s) => s.setRebootTab);
  const [query, setQuery] = useState('');
  const [section, setSection] = useState<IntelSection>('All');

  const filtered = useMemo(
    () => (intel ? filterIntelData(intel, query) : null),
    [intel, query],
  );

  if (!intel || !filtered) {
    return <LoadingState labelKey="intel" variant="page" size="md" className="flex-1" />;
  }

  const activeRules = intel.notification_rules.filter((r) => r.enabled).length;
  const applyHybridPreset = () => {
    for (const r of intel.notification_rules) {
      const shouldEnable = !HYBRID_MUTE_KEYS.has(r.trigger_key);
      if (r.enabled !== shouldEnable) void toggleRule(r.trigger_key, shouldEnable);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 pb-20 md:p-6 space-y-5" data-testid="reboot-intel-view">
      <SectionHeader
        title="Intel & Research — Google Shifts, Working vs Not & Alert Controls"
        subtitle="Searchable intelligence, Slack toggles, and working vs. guardrail learnings."
        right={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="intel-refresh-btn"
              onClick={() => void loadRebootData()}
              className="inline-flex h-9 items-center rounded-lg border border-[var(--cd-border)] bg-[var(--cd-surface)] px-3.5 text-[13px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)]"
            >
              Refresh
            </button>
            <button
              type="button"
              onClick={() => setRebootTab('coo')}
              className="inline-flex h-9 items-center rounded-lg border border-[var(--cd-border)] bg-[var(--cd-surface)] px-3.5 text-[13px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)]"
            >
              View Incidents ({coo?.open_incidents ?? 0})
            </button>
            <ModePill mode={intel.mode} />
          </div>
        }
      />

      <IntelKpiGrid
        openIncidents={coo?.open_incidents ?? 0}
        workingCount={intel.working_lessons.length}
        guardrailsCount={intel.not_working_lessons.length}
        activeRules={activeRules}
        totalRules={intel.notification_rules.length}
      />

      <div
        data-testid="intel-filter-bar"
        className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-3"
      >
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search Google shifts, lessons, Slack rules..."
          className="h-9 min-w-[210px] flex-1 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-canvas)] px-3 text-[13px] text-[var(--cd-text)] placeholder:text-[var(--cd-muted)]"
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {INTEL_SECTIONS.map((sec) => (
            <button
              key={sec}
              type="button"
              onClick={() => setSection(sec)}
              className={`h-9 rounded-lg px-3.5 text-[13px] font-medium transition-colors ${
                section === sec
                  ? 'bg-[var(--cd-text)] text-[var(--cd-surface)]'
                  : 'border border-[var(--cd-border)] text-[var(--cd-muted)] hover:bg-[var(--cd-hover)]'
              }`}
            >
              {sec}
            </button>
          ))}
        </div>
      </div>

      <IntelSections
        section={section}
        filtered={filtered}
        onToggle={(key, next) => void toggleRule(key, next)}
        onApplyHybrid={applyHybridPreset}
      />
    </div>
  );
}
