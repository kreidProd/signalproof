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
  sub: string;
  badgeBg: string;
  badgeFg: string;
  stroke: string;
  spark: number[];
  icon: typeof DollarSign;
}

function MiniSparkline({ points, stroke }: { points: number[]; stroke: string }) {
  const w = 68;
  const h = 24;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = Math.max(1, max - min);
  const d = points
    .map((val, idx) => {
      const x = (idx / Math.max(1, points.length - 1)) * w;
      const y = h - ((val - min) / span) * (h - 4) - 2;
      return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="shrink-0 overflow-visible">
      <path d={d} fill="none" stroke={stroke} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function buildKpis(telemetry: TelemetryPayload | null): KpiCardData[] {
  const mrr = telemetry ? `$${telemetry.stripe_mrr_usd.toLocaleString()}` : '—';
  const net = telemetry ? `$${telemetry.month1_net_usd.toLocaleString()}` : '—';
  const target = telemetry ? `Target $${telemetry.month1_target_usd.toLocaleString()}` : 'Target';
  const domains = telemetry ? telemetry.active_monitored_domains.toLocaleString() : '—';
  const scans = telemetry ? telemetry.daily_scans.toLocaleString() : '—';
  const gradeA = telemetry ? `${telemetry.grade_a_hit_rate_pct}%` : '—';
  const bounce = telemetry ? `${telemetry.inbox_bounce_rate_pct}%` : '—';

  return [
    {
      label: 'Stripe MRR',
      value: mrr,
      sub: '+18% MoM',
      badgeBg: 'var(--cd-emerald-bg)',
      badgeFg: 'var(--cd-emerald-fg)',
      stroke: '#10B981',
      spark: [320, 390, 410, 480, 540, 590, 640],
      icon: DollarSign,
    },
    {
      label: 'Month 1 Net',
      value: net,
      sub: target,
      badgeBg: 'var(--cd-indigo-bg)',
      badgeFg: 'var(--cd-indigo-fg)',
      stroke: '#6366F1',
      spark: [120, 210, 330, 420, 510, 580, 640],
      icon: TrendingUp,
    },
    {
      label: 'Active Domains',
      value: domains,
      sub: 'Monitored',
      badgeBg: 'var(--cd-cyan-bg)',
      badgeFg: 'var(--cd-cyan-fg)',
      stroke: '#06B6D4',
      spark: [880, 960, 1040, 1180, 1270, 1360, 1420],
      icon: Globe,
    },
    {
      label: 'Daily Scans',
      value: scans,
      sub: '24h volume',
      badgeBg: 'var(--cd-violet-bg)',
      badgeFg: 'var(--cd-violet-fg)',
      stroke: '#A855F7',
      spark: [3100, 3450, 3900, 4120, 4400, 4620, 4850],
      icon: Activity,
    },
    {
      label: 'Grade A Hit',
      value: gradeA,
      sub: 'Lead quality',
      badgeBg: 'var(--cd-amber-bg)',
      badgeFg: 'var(--cd-amber-fg)',
      stroke: '#F59E0B',
      spark: [12.1, 13.8, 14.4, 15.9, 16.5, 17.8, 18.4],
      icon: Award,
    },
    {
      label: 'Bounce Rate',
      value: bounce,
      sub: 'Healthy',
      badgeBg: 'var(--cd-teal-bg)',
      badgeFg: 'var(--cd-teal-fg)',
      stroke: '#14B8A6',
      spark: [1.9, 1.6, 1.4, 1.2, 1.1, 0.9, 0.8],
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
      : 'bg-gradient-to-r from-[#6366F1] via-[#06B6D4] to-[#10B981]';

  return (
    <div data-testid="headroom-meter" className="cd-card space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[15px] font-semibold text-[var(--cd-text)]">Reinvestment Headroom</span>
        <div className="flex items-center gap-2 text-[12px]">
          <span
            className="rounded-md px-2.5 py-1 font-semibold"
            style={{ backgroundColor: 'var(--cd-emerald-bg)', color: 'var(--cd-emerald-fg)' }}
          >
            {avail}
          </span>
          {cap && (
            <span
              className="rounded-md px-2.5 py-1 font-medium"
              style={{ backgroundColor: 'var(--cd-indigo-bg)', color: 'var(--cd-indigo-fg)' }}
            >
              {cap}
            </span>
          )}
        </div>
      </div>
      <div className="h-3 w-full overflow-hidden rounded-full bg-[var(--cd-subtle)]">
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
      className="flex h-12 w-full items-center justify-between rounded-xl border border-[var(--cd-border)] bg-[var(--cd-subtle)] px-4 text-[13.5px] font-medium text-[var(--cd-text)] transition-colors hover:border-[var(--cd-border-strong)] hover:bg-[var(--cd-hover)]"
    >
      <span>{label}</span>
      <span
        className="flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold"
        style={
          paused
            ? { backgroundColor: 'var(--cd-rose-bg)', color: 'var(--cd-rose-fg)' }
            : { backgroundColor: 'var(--cd-emerald-bg)', color: 'var(--cd-emerald-fg)' }
        }
      >
        <span
          className="h-1.5 w-1.5 rounded-full"
          style={{ backgroundColor: paused ? 'var(--cd-rose-fg)' : 'var(--cd-emerald-fg)' }}
        />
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
    <div className="cd-card space-y-3.5 p-5">
      <div className="flex items-center gap-2.5 text-[14px] font-semibold text-[var(--cd-text)]">
        <span
          className="flex h-7 w-7 items-center justify-center rounded-lg"
          style={{ backgroundColor: 'var(--cd-rose-bg)', color: 'var(--cd-rose-fg)' }}
        >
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

const SEVERITY_STYLE: Record<WatchdogEvent['severity'], { bg: string; fg: string; accent: string }> = {
  critical: { bg: 'var(--cd-rose-bg)', fg: 'var(--cd-rose-fg)', accent: '#EF4444' },
  warn: { bg: 'var(--cd-amber-bg)', fg: 'var(--cd-amber-fg)', accent: '#F59E0B' },
  ok: { bg: 'var(--cd-emerald-bg)', fg: 'var(--cd-emerald-fg)', accent: '#10B981' },
};

function WatchdogStreamCard({
  events,
  onCreateBlocked,
}: {
  events: WatchdogEvent[];
  onCreateBlocked: (idx: number) => void;
}) {
  return (
    <div className="cd-card space-y-3.5 p-5 lg:col-span-2">
      <div className="flex items-center justify-between">
        <span className="text-[14px] font-semibold text-[var(--cd-text)]">Watchdog Stream</span>
        <span
          className="rounded-md px-2.5 py-0.5 text-[11.5px] font-semibold"
          style={{ backgroundColor: 'var(--cd-indigo-bg)', color: 'var(--cd-indigo-fg)' }}
        >
          {events.length} events
        </span>
      </div>
      <div className="space-y-2.5">
        {events.map((evt, idx) => {
          const theme = SEVERITY_STYLE[evt.severity] ?? SEVERITY_STYLE.ok;
          return (
            <div
              key={evt.id}
              style={{ borderLeftColor: theme.accent }}
              className="flex min-h-[56px] items-center justify-between gap-3 rounded-xl border border-[var(--cd-border)] border-l-2 bg-[var(--cd-subtle)] px-4 py-3 text-[13px]"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <AlertTriangle className="h-4 w-4 shrink-0" style={{ color: theme.fg }} />
                <span
                  className="shrink-0 whitespace-nowrap rounded-md px-2 py-0.5 font-mono text-[11.5px] font-semibold"
                  style={{ backgroundColor: theme.bg, color: theme.fg }}
                >
                  {evt.component}
                </span>
                <span className="truncate text-[var(--cd-text)]">{evt.message}</span>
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
          <div className="py-6 text-center text-[13px] text-[var(--cd-muted)]">No watchdog alerts.</div>
        )}
      </div>
    </div>
  );
}

function statusPillStyle(status: string): { backgroundColor: string; color: string } {
  if (status === 'passed') return { backgroundColor: 'var(--cd-emerald-bg)', color: 'var(--cd-emerald-fg)' };
  if (status === 'failed') return { backgroundColor: 'var(--cd-rose-bg)', color: 'var(--cd-rose-fg)' };
  return { backgroundColor: 'var(--cd-indigo-bg)', color: 'var(--cd-indigo-fg)' };
}

function AgentRunsTable({ runs }: { runs: AgentRun[] }) {
  return (
    <div data-testid="agent-runs-table" className="cd-card overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--cd-border)] px-5 py-3.5">
        <span className="text-[14px] font-semibold text-[var(--cd-text)]">Recent Agent Runs</span>
        <span className="rounded-md bg-[var(--cd-subtle)] px-2.5 py-0.5 text-[11.5px] font-medium text-[var(--cd-muted)]">
          {runs.length} logged
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead className="border-b border-[var(--cd-border)] bg-[var(--cd-sidebar)] text-[12px] text-[var(--cd-muted)]">
            <tr>
              <th className="px-5 py-2.5 font-medium">Runner</th>
              <th className="px-4 py-2.5 font-medium">Iter</th>
              <th className="px-4 py-2.5 font-medium">Status</th>
              <th className="px-4 py-2.5 font-medium">Tests</th>
              <th className="px-4 py-2.5 font-medium">Duration</th>
              <th className="px-5 py-2.5 font-medium">Summary</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--cd-border)]">
            {runs.map((run) => (
              <tr key={run.id} className="hover:bg-[var(--cd-hover)]">
                <td className="whitespace-nowrap px-5 py-3.5 font-medium text-[var(--cd-text)]">{run.runner_name}</td>
                <td className="whitespace-nowrap px-4 py-3.5 text-[var(--cd-muted)]">#{run.iteration}</td>
                <td className="whitespace-nowrap px-4 py-3.5">
                  <span
                    className="rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold"
                    style={statusPillStyle(run.status)}
                  >
                    {run.status}
                  </span>
                </td>
                <td className="whitespace-nowrap px-4 py-3.5 text-[var(--cd-text)]">
                  {run.tests_passed} pass / {run.tests_failed} fail
                </td>
                <td className="whitespace-nowrap px-4 py-3.5 text-[var(--cd-muted)]">{run.duration_ms}ms</td>
                <td className="max-w-[460px] truncate px-5 py-3.5 text-[var(--cd-muted)]">{run.summary}</td>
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
    <div data-testid="agent-command-center" className="flex-1 overflow-y-auto bg-[var(--cd-canvas)] p-6 lg:p-7">
      <div className="w-full space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="text-[20px] font-semibold tracking-tight text-[var(--cd-text)]">Agent Command Center</h1>
            <p className="mt-0.5 text-[13.5px] text-[var(--cd-muted)]">
              Live SignalProof telemetry, killswitches, watchdog stream, and autonomous runner runs.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadTelemetry()}
            className="cd-btn-secondary flex items-center gap-2"
          >
            <RefreshCw className="h-4 w-4 text-[var(--cd-muted)]" />
            <span>Refresh</span>
          </button>
        </div>

        <div data-testid="kpi-strip" className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
          {kpis.map((kpi) => {
            const Icon = kpi.icon;
            return (
              <div key={kpi.label} className="cd-card flex min-h-[136px] flex-col justify-between p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-medium text-[var(--cd-muted)]">{kpi.label}</span>
                  <span
                    className="flex h-7 w-7 items-center justify-center rounded-lg"
                    style={{ backgroundColor: kpi.badgeBg, color: kpi.badgeFg }}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                </div>
                <div className="mt-2 text-[28px] font-semibold leading-none tracking-tight text-[var(--cd-text)]">
                  {kpi.value}
                </div>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <span
                    className="rounded-md px-2 py-0.5 text-[11px] font-semibold"
                    style={{ backgroundColor: kpi.badgeBg, color: kpi.badgeFg }}
                  >
                    {kpi.sub}
                  </span>
                  <MiniSparkline points={kpi.spark} stroke={kpi.stroke} />
                </div>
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
