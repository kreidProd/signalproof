import { useEffect } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  DollarSign,
  Globe,
  MailCheck,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import { useCommandStore } from '../store/useCommandStore';
import type { AgentRun, ReinvestmentHeadroom, TelemetryPayload, WatchdogEvent } from '../types/domain';

interface KpiCardData {
  label: string;
  value: string;
  sub?: string;
  borderTop: string;
  iconBg: string;
  icon: typeof DollarSign;
}

function buildKpis(telemetry: TelemetryPayload | null): KpiCardData[] {
  const mrr = telemetry ? `$${telemetry.stripe_mrr_usd.toLocaleString()}` : '—';
  const net = telemetry ? `$${telemetry.month1_net_usd.toLocaleString()}` : '—';
  const target = telemetry ? `Target $${telemetry.month1_target_usd.toLocaleString()}` : undefined;
  const domains = telemetry ? telemetry.active_monitored_domains.toLocaleString() : '—';
  const scans = telemetry ? telemetry.daily_scans.toLocaleString() : '—';
  const gradeA = telemetry ? `${telemetry.grade_a_hit_rate_pct}%` : '—';
  const bounce = telemetry ? `${telemetry.inbox_bounce_rate_pct}%` : '—';

  return [
    {
      label: 'Stripe MRR',
      value: mrr,
      sub: 'Live MRR',
      borderTop: 'border-t-2 border-t-[#10B981]',
      iconBg: 'bg-[#0F2E22] text-[#6EE7B7]',
      icon: DollarSign,
    },
    {
      label: 'Month 1 Net',
      value: net,
      sub: target,
      borderTop: 'border-t-2 border-t-[#6366F1]',
      iconBg: 'bg-[#1E223D] text-[#C7D2FE]',
      icon: TrendingUp,
    },
    {
      label: 'Active Domains',
      value: domains,
      sub: 'Monitored',
      borderTop: 'border-t-2 border-t-[#06B6D4]',
      iconBg: 'bg-[#0E2933] text-[#67E8F9]',
      icon: Globe,
    },
    {
      label: 'Daily Scans',
      value: scans,
      sub: '24h volume',
      borderTop: 'border-t-2 border-t-[#A855F7]',
      iconBg: 'bg-[#261A3A] text-[#D8B4FE]',
      icon: Activity,
    },
    {
      label: 'Grade A Hit',
      value: gradeA,
      sub: 'Lead quality',
      borderTop: 'border-t-2 border-t-[#F59E0B]',
      iconBg: 'bg-[#30230E] text-[#FCD34D]',
      icon: Award,
    },
    {
      label: 'Bounce Rate',
      value: bounce,
      sub: 'Inbox health',
      borderTop: 'border-t-2 border-t-[#14B8A6]',
      iconBg: 'bg-[#0D2B2A] text-[#5EEAD4]',
      icon: MailCheck,
    },
  ];
}

function HeadroomMeter({ headroom }: { headroom?: ReinvestmentHeadroom }) {
  const utilPct = Math.min(100, Math.max(0, headroom?.utilization_pct ?? 0));
  const avail = headroom ? `$${headroom.available_usd.toLocaleString()} avail` : 'Loading...';
  const cap = headroom
    ? `$${headroom.monthly_burn_usd.toLocaleString()} burn / $${headroom.safe_cap_usd.toLocaleString()} cap (${utilPct}%)`
    : '';
  const barFill =
    utilPct > 85
      ? 'bg-gradient-to-r from-[#F59E0B] to-[#EF4444]'
      : 'bg-gradient-to-r from-[#5E6AD2] via-[#38BDF8] to-[#10B981]';

  return (
    <div
      data-testid="headroom-meter"
      className="space-y-3 rounded-xl border border-white/[0.08] bg-[#13151B] p-5 shadow-[0_2px_8px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.05)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[15px] font-semibold text-[#F7F8F8]">Reinvestment Headroom</span>
        <div className="flex items-center gap-2 text-[12px]">
          <span className="rounded-md bg-[#0F2E22] px-2.5 py-1 font-medium text-[#6EE7B7]">{avail}</span>
          {cap && <span className="rounded-md bg-[#1E223D] px-2.5 py-1 font-medium text-[#C7D2FE]">{cap}</span>}
        </div>
      </div>
      <div className="h-3 w-full overflow-hidden rounded-full bg-[#1D202A]">
        <div style={{ width: `${utilPct}%` }} className={`h-full rounded-full transition-all ${barFill}`} />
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

function KillswitchButton({
  testId,
  label,
  paused,
  onClick,
}: {
  testId: string;
  label: string;
  paused: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      className={`flex h-12 w-full items-center justify-between rounded-xl border px-4 text-[13.5px] font-medium transition-colors ${
        paused
          ? 'border-[#E5484D]/50 bg-[#2B161A] text-[#F7F8F8]'
          : 'border-white/[0.08] bg-[#101113] text-[#F7F8F8] hover:border-white/[0.16] hover:bg-[#171920]'
      }`}
    >
      <span>{label}</span>
      <span
        className={`flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${
          paused ? 'bg-[#33161B] text-[#FDA4AF]' : 'bg-[#0F2E22] text-[#6EE7B7]'
        }`}
      >
        <span className={`h-1.5 w-1.5 rounded-full ${paused ? 'bg-[#FDA4AF]' : 'bg-[#6EE7B7]'}`} />
        <span>{paused ? 'PAUSED' : 'ACTIVE'}</span>
      </span>
    </button>
  );
}

function KillswitchesCard({
  scannerPaused,
  outboundPaused,
  onToggleScanner,
  onToggleOutbound,
}: KillswitchesCardProps) {
  return (
    <div className="space-y-3.5 rounded-xl border border-white/[0.08] bg-[#13151B] p-5 shadow-[0_2px_8px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.05)]">
      <div className="flex items-center gap-2 text-[14px] font-semibold text-[#F7F8F8]">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#33161B] text-[#FDA4AF]">
          <ShieldAlert className="h-4 w-4" />
        </span>
        <span>Safety Killswitches</span>
      </div>
      <KillswitchButton
        testId="killswitch-scanner"
        label="Scanner Pipeline"
        paused={scannerPaused}
        onClick={onToggleScanner}
      />
      <KillswitchButton
        testId="killswitch-outbound"
        label="Outbound Sequencer"
        paused={outboundPaused}
        onClick={onToggleOutbound}
      />
    </div>
  );
}

const SEVERITY_COLORS: Record<WatchdogEvent['severity'], { icon: string; border: string; badge: string }> = {
  critical: { icon: 'text-[#FDA4AF]', border: 'border-l-[#EF4444]', badge: 'bg-[#33161B] text-[#FDA4AF]' },
  warn: { icon: 'text-[#FCD34D]', border: 'border-l-[#F59E0B]', badge: 'bg-[#30230E] text-[#FCD34D]' },
  ok: { icon: 'text-[#6EE7B7]', border: 'border-l-[#10B981]', badge: 'bg-[#0F2E22] text-[#6EE7B7]' },
};

function WatchdogStreamCard({
  events,
  onCreateBlocked,
}: {
  events: WatchdogEvent[];
  onCreateBlocked: (idx: number) => void;
}) {
  return (
    <div className="space-y-3.5 rounded-xl border border-white/[0.08] bg-[#13151B] p-5 shadow-[0_2px_8px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.05)] lg:col-span-2">
      <div className="flex items-center justify-between">
        <span className="text-[14px] font-semibold text-[#F7F8F8]">Watchdog Stream</span>
        <span className="rounded-md bg-[#1E223D] px-2.5 py-0.5 text-[11.5px] font-medium text-[#C7D2FE]">
          {events.length} events
        </span>
      </div>
      <div className="space-y-2.5">
        {events.map((evt, idx) => {
          const theme = SEVERITY_COLORS[evt.severity] ?? SEVERITY_COLORS.ok;
          return (
            <div
              key={evt.id}
              className={`flex min-h-[56px] items-center justify-between gap-3 rounded-xl border border-white/[0.07] border-l-2 ${theme.border} bg-[#101113] px-4 py-3 text-[13px]`}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <AlertTriangle className={`h-4 w-4 shrink-0 ${theme.icon}`} />
                <span className={`shrink-0 whitespace-nowrap rounded-md px-2 py-0.5 font-mono text-[11.5px] font-medium ${theme.badge}`}>
                  {evt.component}
                </span>
                <span className="truncate text-[#F7F8F8]">{evt.message}</span>
              </div>
              <button
                type="button"
                data-testid={`btn-create-blocked-issue-${idx}`}
                onClick={() => onCreateBlocked(idx)}
                className="cd-btn-secondary shrink-0 whitespace-nowrap"
              >
                Create Blocked Issue
              </button>
            </div>
          );
        })}
        {events.length === 0 && (
          <div className="py-6 text-center text-[13px] text-[#8A8F98]">No watchdog alerts.</div>
        )}
      </div>
    </div>
  );
}

function statusPillClass(status: string): string {
  if (status === 'passed') return 'bg-[#0F2E22] text-[#6EE7B7]';
  if (status === 'failed') return 'bg-[#33161B] text-[#FDA4AF]';
  return 'bg-[#1E223D] text-[#C7D2FE]';
}

function AgentRunsTable({ runs }: { runs: AgentRun[] }) {
  return (
    <div
      data-testid="agent-runs-table"
      className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#13151B] shadow-[0_2px_8px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.05)]"
    >
      <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-3.5">
        <span className="text-[14px] font-semibold text-[#F7F8F8]">Recent Agent Runs</span>
        <span className="rounded-md bg-[#181A20] px-2.5 py-0.5 text-[11.5px] font-medium text-[#9EA3AE]">
          {runs.length} logged
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead className="border-b border-white/[0.06] bg-[#101113] text-[12px] text-[#8A8F98]">
            <tr>
              <th className="px-5 py-2.5 font-medium">Runner</th>
              <th className="px-4 py-2.5 font-medium">Iter</th>
              <th className="px-4 py-2.5 font-medium">Status</th>
              <th className="px-4 py-2.5 font-medium">Tests</th>
              <th className="px-4 py-2.5 font-medium">Duration</th>
              <th className="px-5 py-2.5 font-medium">Summary</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.06]">
            {runs.map((run) => (
              <tr key={run.id} className="hover:bg-[#191B23]">
                <td className="whitespace-nowrap px-5 py-3.5 font-medium text-[#F7F8F8]">{run.runner_name}</td>
                <td className="whitespace-nowrap px-4 py-3.5 text-[#8A8F98]">#{run.iteration}</td>
                <td className="whitespace-nowrap px-4 py-3.5">
                  <span className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-medium ${statusPillClass(run.status)}`}>
                    {run.status}
                  </span>
                </td>
                <td className="whitespace-nowrap px-4 py-3.5 text-[#D0D4DC]">
                  {run.tests_passed} pass / {run.tests_failed} fail
                </td>
                <td className="whitespace-nowrap px-4 py-3.5 text-[#8A8F98]">{run.duration_ms}ms</td>
                <td className="max-w-[460px] truncate px-5 py-3.5 text-[#9EA3AE]">{run.summary}</td>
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
    <div data-testid="agent-command-center" className="flex-1 overflow-y-auto bg-[#08090A] p-6 lg:p-7">
      <div className="w-full space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="text-[18px] font-semibold tracking-tight text-[#F7F8F8]">Agent Command Center</h1>
            <p className="mt-0.5 text-[13px] text-[#8A8F98]">
              Live SignalProof telemetry, killswitches, watchdog stream, and autonomous runner runs.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadTelemetry()}
            className="cd-btn-secondary flex items-center gap-2"
          >
            <RefreshCw className="h-4 w-4 text-[#9EA3AE]" />
            <span>Refresh</span>
          </button>
        </div>

        <div data-testid="kpi-strip" className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
          {kpis.map((kpi) => {
            const Icon = kpi.icon;
            return (
              <div
                key={kpi.label}
                className={`flex min-h-[124px] flex-col justify-between rounded-xl border border-white/[0.08] ${kpi.borderTop} bg-[#13151B] p-5 shadow-[0_2px_8px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.05)]`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-[#9EA3AE]">{kpi.label}</span>
                  <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${kpi.iconBg}`}>
                    <Icon className="h-4 w-4" />
                  </span>
                </div>
                <div className="mt-2 text-[28px] font-semibold leading-none tracking-tight text-[#F7F8F8]">
                  {kpi.value}
                </div>
                {kpi.sub && <div className="mt-2 text-[11.5px] text-[#8A8F98]">{kpi.sub}</div>}
              </div>
            );
          })}
        </div>

        <HeadroomMeter headroom={telemetry?.reinvestment_headroom} />

        <div className="grid gap-5 lg:grid-cols-3">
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
