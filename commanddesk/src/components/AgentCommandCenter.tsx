import { useEffect } from 'react';
import { AlertTriangle, RefreshCw, ShieldAlert } from 'lucide-react';
import { useCommandStore } from '../store/useCommandStore';
import type { AgentRun, ReinvestmentHeadroom, TelemetryPayload, WatchdogEvent } from '../types/domain';

function buildKpis(telemetry: TelemetryPayload | null) {
  if (!telemetry) {
    return [
      { label: 'Stripe MRR', value: '—' },
      { label: 'Month 1 Net', value: '—' },
      { label: 'Domains', value: '—' },
      { label: 'Daily Scans', value: '—' },
      { label: 'Grade A Hit', value: '—' },
      { label: 'Bounce Rate', value: '—' },
    ];
  }
  return [
    { label: 'Stripe MRR', value: `$${telemetry.stripe_mrr_usd.toLocaleString()}` },
    {
      label: 'Month 1 Net',
      value: `$${telemetry.month1_net_usd.toLocaleString()}`,
      sub: `Target $${telemetry.month1_target_usd.toLocaleString()}`,
    },
    { label: 'Domains', value: String(telemetry.active_monitored_domains) },
    { label: 'Daily Scans', value: telemetry.daily_scans.toLocaleString() },
    { label: 'Grade A Hit', value: `${telemetry.grade_a_hit_rate_pct}%` },
    { label: 'Bounce Rate', value: `${telemetry.inbox_bounce_rate_pct}%` },
  ];
}

function HeadroomMeter({ headroom }: { headroom?: ReinvestmentHeadroom }) {
  const utilPct = Math.min(100, Math.max(0, headroom?.utilization_pct ?? 0));
  const summary = headroom
    ? `$${headroom.available_usd.toLocaleString()} avail · $${headroom.monthly_burn_usd.toLocaleString()} burn / $${headroom.safe_cap_usd.toLocaleString()} cap (${utilPct}%)`
    : 'Loading...';
  return (
    <div data-testid="headroom-meter" className="space-y-2 rounded-lg border border-white/[0.06] bg-[#16171A] p-4">
      <div className="flex items-center justify-between text-[12px]">
        <span className="font-medium text-[#F7F8F8]">Reinvestment Headroom</span>
        <span className="text-[#8A8F98]">{summary}</span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.06]">
        <div
          style={{ width: `${utilPct}%` }}
          className={`h-full transition-all ${utilPct > 85 ? 'bg-[#E5484D]' : 'bg-[#5E6AD2]'}`}
        />
      </div>
    </div>
  );
}

interface KillswitchesCardProps {
  scannerPaused: boolean;
  outboundPaused: boolean;
  onToggleScanner: () => void;
  onToggleOutbound: () => void;
}

function KillswitchesCard({
  scannerPaused,
  outboundPaused,
  onToggleScanner,
  onToggleOutbound,
}: KillswitchesCardProps) {
  return (
    <div className="space-y-3 rounded-lg border border-white/[0.06] bg-[#16171A] p-4">
      <div className="flex items-center gap-2 text-[13px] font-semibold text-[#F7F8F8]">
        <ShieldAlert className="h-4 w-4 text-[#E5484D]" />
        <span>Safety Killswitches</span>
      </div>
      <button
        type="button"
        data-testid="killswitch-scanner"
        onClick={onToggleScanner}
        className={`flex h-10 w-full items-center justify-between rounded-lg border px-3.5 text-[13px] font-medium transition-colors ${
          scannerPaused
            ? 'border-[#E5484D]/50 bg-[#2B161A] text-[#F7F8F8]'
            : 'border-white/[0.08] bg-[#101113] text-[#F7F8F8] hover:border-white/[0.15]'
        }`}
      >
        <span>Scanner Pipeline</span>
        <span className="text-[12px] text-[#9EA3AE]">{scannerPaused ? 'PAUSED' : 'ACTIVE'}</span>
      </button>
      <button
        type="button"
        data-testid="killswitch-outbound"
        onClick={onToggleOutbound}
        className={`flex h-10 w-full items-center justify-between rounded-lg border px-3.5 text-[13px] font-medium transition-colors ${
          outboundPaused
            ? 'border-[#E5484D]/50 bg-[#2B161A] text-[#F7F8F8]'
            : 'border-white/[0.08] bg-[#101113] text-[#F7F8F8] hover:border-white/[0.15]'
        }`}
      >
        <span>Outbound Sequencer</span>
        <span className="text-[12px] text-[#9EA3AE]">{outboundPaused ? 'PAUSED' : 'ACTIVE'}</span>
      </button>
    </div>
  );
}

const SEVERITY_COLORS: Record<WatchdogEvent['severity'], string> = {
  critical: 'text-[#E5484D]',
  warn: 'text-[#F2C94C]',
  ok: 'text-[#8A8F98]',
};

function WatchdogStreamCard({
  events,
  onCreateBlocked,
}: {
  events: WatchdogEvent[];
  onCreateBlocked: (idx: number) => void;
}) {
  return (
    <div className="space-y-2 rounded-lg border border-white/[0.06] bg-[#16171A] p-4 lg:col-span-2">
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-semibold text-[#F7F8F8]">Watchdog Stream</span>
        <span className="text-[11px] text-[#8A8F98]">{events.length} events</span>
      </div>
      <div className="space-y-1.5">
        {events.map((evt, idx) => (
          <div
            key={evt.id}
            className="flex items-center justify-between gap-3 rounded border border-white/[0.06] bg-[#101113] px-3 py-2 text-[12px]"
          >
            <div className="flex min-w-0 items-center gap-2">
              <AlertTriangle className={`h-3.5 w-3.5 shrink-0 ${SEVERITY_COLORS[evt.severity]}`} />
              <span className="font-mono text-[11px] text-[#8A8F98]">{evt.component}</span>
              <span className="truncate text-[#F7F8F8]">{evt.message}</span>
            </div>
            <button
              type="button"
              data-testid={`btn-create-blocked-issue-${idx}`}
              onClick={() => onCreateBlocked(idx)}
              className="cd-btn-secondary !h-8 !px-3 !text-[12px] shrink-0"
            >
              Create Blocked Issue
            </button>
          </div>
        ))}
        {events.length === 0 && (
          <div className="py-4 text-center text-[12px] text-[#8A8F98]">No watchdog alerts.</div>
        )}
      </div>
    </div>
  );
}

function AgentRunsTable({ runs }: { runs: AgentRun[] }) {
  return (
    <div data-testid="agent-runs-table" className="overflow-hidden rounded-lg border border-white/[0.06] bg-[#16171A]">
      <div className="border-b border-white/[0.06] px-4 py-2.5 text-[13px] font-semibold text-[#F7F8F8]">
        Recent Agent Runs
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-[12px]">
          <thead className="border-b border-white/[0.06] bg-[#101113] text-[#8A8F98]">
            <tr>
              <th className="px-4 py-2 font-medium">Runner</th>
              <th className="px-4 py-2 font-medium">Iter</th>
              <th className="px-4 py-2 font-medium">Status</th>
              <th className="px-4 py-2 font-medium">Tests</th>
              <th className="px-4 py-2 font-medium">Duration</th>
              <th className="px-4 py-2 font-medium">Summary</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.06]">
            {runs.map((run) => (
              <tr key={run.id} className="hover:bg-[#1D1F24]/50">
                <td className="px-4 py-2 font-medium text-[#F7F8F8]">{run.runner_name}</td>
                <td className="px-4 py-2 text-[#8A8F98]">#{run.iteration}</td>
                <td className="px-4 py-2 text-[#F7F8F8]">{run.status}</td>
                <td className="px-4 py-2 text-[#8A8F98]">
                  {run.tests_passed} pass / {run.tests_failed} fail
                </td>
                <td className="px-4 py-2 text-[#8A8F98]">{run.duration_ms}ms</td>
                <td className="max-w-[320px] truncate px-4 py-2 text-[#8A8F98]">{run.summary}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AgentCommandCenter() {
  const telemetry = useCommandStore((s) => s.telemetry);
  const agentRuns = useCommandStore((s) => s.agentRuns);
  const projects = useCommandStore((s) => s.projects);
  const loadTelemetry = useCommandStore((s) => s.loadTelemetry);
  const toggleKillswitch = useCommandStore((s) => s.toggleKillswitch);
  const createIssue = useCommandStore((s) => s.createIssue);

  useEffect(() => {
    void loadTelemetry();
  }, [loadTelemetry]);

  const kpis = buildKpis(telemetry);
  const scannerPaused = telemetry?.killswitches.scanner_paused ?? false;
  const outboundPaused = telemetry?.killswitches.outbound_paused ?? false;
  const events = telemetry?.watchdog_events ?? [];
  const runs = telemetry?.agent_runs ?? agentRuns;

  async function handleCreateBlockedFromEvent(idx: number) {
    const evt = events[idx];
    const projectId = projects[0]?.id;
    if (!evt || !projectId) return;
    await createIssue({
      project_id: projectId,
      title: `[Watchdog] ${evt.component}: ${evt.message}`,
      state: 'blocked',
      priority: 1,
      needs_user_input: true,
    });
  }

  return (
    <div data-testid="agent-command-center" className="flex-1 overflow-y-auto bg-[#08090A] p-6">
      <div className="mx-auto max-w-5xl space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-[16px] font-semibold text-[#F7F8F8]">Agent Command Center</h1>
            <p className="text-[12px] text-[#8A8F98]">
              Live SignalProof telemetry, killswitches, watchdog stream, and autonomous runner runs.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadTelemetry()}
            className="flex h-8 items-center gap-1.5 rounded border border-white/[0.06] bg-[#16171A] px-3 text-[12px] text-[#F7F8F8] hover:bg-[#1D1F24]"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#8A8F98]" />
            <span>Refresh</span>
          </button>
        </div>

        <div data-testid="kpi-strip" className="grid grid-cols-3 gap-3 lg:grid-cols-6">
          {kpis.map((kpi) => (
            <div key={kpi.label} className="rounded-lg border border-white/[0.06] bg-[#16171A] p-3">
              <div className="text-[11px] text-[#8A8F98]">{kpi.label}</div>
              <div className="mt-1 text-[16px] font-semibold text-[#F7F8F8]">{kpi.value}</div>
              {kpi.sub && <div className="mt-0.5 text-[11px] text-[#8A8F98]">{kpi.sub}</div>}
            </div>
          ))}
        </div>

        <HeadroomMeter headroom={telemetry?.reinvestment_headroom} />

        <div className="grid gap-4 lg:grid-cols-3">
          <KillswitchesCard
            scannerPaused={scannerPaused}
            outboundPaused={outboundPaused}
            onToggleScanner={() => void toggleKillswitch({ scanner_paused: !scannerPaused })}
            onToggleOutbound={() => void toggleKillswitch({ outbound_paused: !outboundPaused })}
          />
          <WatchdogStreamCard
            events={events}
            onCreateBlocked={(idx) => void handleCreateBlockedFromEvent(idx)}
          />
        </div>

        <AgentRunsTable runs={runs} />
      </div>
    </div>
  );
}
