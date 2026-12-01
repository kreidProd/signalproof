import type {
  IntelHypothesis,
  IntelLesson,
  IntelResearchJob,
  NotificationRule,
} from '../../types/domain';
import { useCommandStore } from '../../store/useCommandStore';
import { KpiCard, ModePill, SectionHeader } from './RebootPrimitives';

function GoogleWatchSection({
  jobs,
  hypotheses,
}: {
  jobs: IntelResearchJob[];
  hypotheses: IntelHypothesis[];
}) {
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
          Monthly Google Ads policy checks, weekly Search/AI Mode market research, and active hypotheses.
        </p>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-2">
          <div className="text-[11.5px] font-semibold uppercase tracking-wide text-[var(--cd-muted)]">
            Research Jobs ({jobs.length})
          </div>
          <div className="divide-y divide-[var(--cd-border)] rounded-lg border border-[var(--cd-border)]">
            {jobs.slice(0, 6).map((j) => (
              <div key={j.id} className="p-3 text-[12.5px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-medium text-[var(--cd-text)]">{j.kind}</span>
                  <span className="rounded bg-[var(--cd-hover)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--cd-muted)]">
                    {j.status || 'queued'}
                  </span>
                </div>
                {j.gaps && <p className="mt-1 text-[12px] text-[var(--cd-muted)]">{j.gaps}</p>}
              </div>
            ))}
          </div>
        </div>
        <div className="space-y-2">
          <div className="text-[11.5px] font-semibold uppercase tracking-wide text-[var(--cd-muted)]">
            Active Market Hypotheses ({hypotheses.length})
          </div>
          <div className="divide-y divide-[var(--cd-border)] rounded-lg border border-[var(--cd-border)]">
            {hypotheses.slice(0, 5).map((h) => (
              <div key={h.id} className="p-3 text-[12.5px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-[var(--cd-text)]">{h.niche || 'roofing'}</span>
                  <span className="font-mono text-[11px] text-[var(--cd-muted)]">
                    {h.strength || h.status}
                  </span>
                </div>
                <p className="mt-1 text-[12px] text-[var(--cd-text)]">{h.statement}</p>
                {h.caveat && <p className="mt-0.5 text-[11px] text-[var(--cd-muted)]">{h.caveat}</p>}
              </div>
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
        {items.slice(0, 8).map((l) => (
          <div key={l.id} className="py-2.5 text-[12.5px]">
            <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--cd-muted)]">
              <span className="font-mono">{l.scope || 'ops'}</span>
              <span>{l.client_key || 'portfolio'}</span>
            </div>
            <p className="mt-1 font-medium text-[var(--cd-text)]">{l.lesson}</p>
            {l.decision_it_changes && (
              <p className="mt-1 text-[11.5px] text-[var(--cd-muted)]">
                Action: {l.decision_it_changes}
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

const HYBRID_MUTE_KEYS = new Set([
  'spend_pacing_off',
  'creative_fatigue',
  'morning_brief',
  'onboarding_step_overdue',
  'signed_paid_launch_clock_started',
]);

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
          <span className="font-mono text-[11px] text-[var(--cd-muted)]">
            {rules.filter((r) => r.enabled).length}/{rules.length} enabled
          </span>
          <button
            type="button"
            data-testid="intel-hybrid-preset-btn"
            onClick={onApplyHybrid}
            className="rounded-lg border border-[var(--cd-border)] bg-[var(--cd-hover)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-selected)]"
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
              <tr key={r.trigger_key} className="h-11 border-b border-[var(--cd-border)] last:border-b-0">
                <td className="py-2 pr-3 font-mono text-[11.5px] text-[var(--cd-muted)]">{r.seat}</td>
                <td className="py-2 pr-3 font-medium text-[var(--cd-text)]">{r.name}</td>
                <td className="py-2 pr-3 text-[var(--cd-muted)]">{r.level}</td>
                <td className="py-2 pr-3 text-[var(--cd-muted)]">{r.frequency}</td>
                <td className="py-2 text-right">
                  <button
                    type="button"
                    data-testid={`rule-toggle-${r.trigger_key}`}
                    onClick={() => onToggle(r.trigger_key, !r.enabled)}
                    className="rounded-md px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors"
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

export function RebootIntelView() {
  const intel = useCommandStore((s) => s.rebootIntel);
  const coo = useCommandStore((s) => s.rebootCoo);
  const toggleRule = useCommandStore((s) => s.toggleNotificationRule);
  const loadRebootData = useCommandStore((s) => s.loadRebootData);
  const setRebootTab = useCommandStore((s) => s.setRebootTab);

  if (!intel) {
    return (
      <div className="flex flex-1 items-center justify-center text-[13px] text-[var(--cd-muted)]">
        Loading Intel & Research...
      </div>
    );
  }

  const activeRules = intel.notification_rules.filter((r) => r.enabled).length;
  const applyHybridPreset = () => {
    for (const r of intel.notification_rules) {
      const shouldEnable = !HYBRID_MUTE_KEYS.has(r.trigger_key);
      if (r.enabled !== shouldEnable) {
        void toggleRule(r.trigger_key, shouldEnable);
      }
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 pb-8 md:p-6 space-y-6" data-testid="reboot-intel-view">
      <SectionHeader
        title="Intel & Research — Google Shifts, Working vs Not & Alert Controls"
        subtitle="Portfolio-wide learning, Google Search & AI Mode tracking, and hybrid Slack notification rules."
        right={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="intel-refresh-btn"
              onClick={() => void loadRebootData()}
              className="rounded-lg border border-[var(--cd-border)] bg-[var(--cd-surface)] px-2.5 py-1 text-[12px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)]"
            >
              Refresh
            </button>
            <button
              type="button"
              onClick={() => setRebootTab('coo')}
              className="rounded-lg border border-[var(--cd-border)] bg-[var(--cd-surface)] px-2.5 py-1 text-[12px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)]"
            >
              View Incidents ({coo?.open_incidents ?? 0})
            </button>
            <ModePill mode={intel.mode} />
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          label="Open Health Incidents"
          value={String(coo?.open_incidents ?? 0)}
          sub="From COO heartbeats"
        />
        <KpiCard label="What's Working" value={String(intel.working_lessons.length)} sub="Verified wins" />
        <KpiCard label="What's Not Working / Guardrails" value={String(intel.not_working_lessons.length)} sub="Watch / avoid" />
        <KpiCard
          label="Active Slack Rules"
          value={`${activeRules}/${intel.notification_rules.length}`}
          sub="Hybrid pager config"
        />
      </div>

      <NotificationRulesTable
        rules={intel.notification_rules}
        onToggle={(key, next) => void toggleRule(key, next)}
        onApplyHybrid={applyHybridPreset}
      />

      <GoogleWatchSection jobs={intel.research_jobs} hypotheses={intel.hypotheses} />

      <div data-testid="intel-lessons-grid" className="grid gap-4 lg:grid-cols-2">
        <LessonColumn title="What's Working" tone="good" items={intel.working_lessons} />
        <LessonColumn title="What's Not Working / Guardrails" tone="bad" items={intel.not_working_lessons} />
      </div>
    </div>
  );
}
