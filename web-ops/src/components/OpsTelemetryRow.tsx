import type { PipelineFunnel, RevenueSummary, SystemHealth } from '../types';

interface Props {
  revenue: RevenueSummary;
  health: SystemHealth;
  funnel: PipelineFunnel;
}

export function OpsTelemetryRow({ revenue, health, funnel }: Props) {
  const milestonePct = Math.min(100, Math.round((revenue.netCashUsd / revenue.nextTierTargetUsd) * 100));
  const ramPct = Math.min(100, Math.round((health.sidecarRamMb / health.sidecarMaxRamMb) * 100));
  const ramWarn = health.sidecarRamMb > health.sidecarMaxRamMb * 0.85;
  const funnelSteps = [
    { label: 'Harvested', value: funnel.harvested },
    { label: 'Scanned', value: funnel.scanned },
    { label: 'Grade A', value: funnel.gradeA },
    { label: 'Enriched', value: funnel.enriched },
    { label: 'Synced', value: funnel.synced },
  ];

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span className="font-medium uppercase tracking-wider">Reinvestment Milestone</span>
          <span>{milestonePct}%</span>
        </div>
        <div className="mt-2 text-sm font-medium text-white">
          {revenue.reinvestTierName} → {revenue.nextTierName ?? 'max'} (${revenue.nextTierTargetUsd.toLocaleString()})
        </div>
        <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
          <div className="h-full bg-emerald-500" style={{ width: `${milestonePct}%` }} />
        </div>
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span className="font-medium uppercase tracking-wider">Queue & Sidecar RAM</span>
          <span>{health.queuedJobs} queued / {health.runningJobs} running</span>
        </div>
        <div className="mt-2 text-sm font-medium text-white">
          {health.sidecarRamMb} MB / {health.sidecarMaxRamMb} MB ({ramPct}%)
        </div>
        <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
          <div
            className={`h-full ${ramWarn ? 'bg-amber-500' : 'bg-sky-500'}`}
            style={{ width: `${ramPct}%` }}
          />
        </div>
        <div className="mt-2 text-xs text-slate-400">
          Bounce rate: {health.bounceRatePct}% ({health.bounceBreakerTripped ? 'HALTED' : 'OK <= 2.5%'})
        </div>
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="text-xs font-medium uppercase tracking-wider text-slate-400">Grade-A Pipeline Funnel</div>
        <div className="mt-3 grid grid-cols-5 gap-2 text-center">
          {funnelSteps.map((step) => (
            <div key={step.label} className="rounded-lg bg-slate-950/60 p-2">
              <div className="text-base font-semibold text-white">{step.value}</div>
              <div className="text-[11px] text-slate-400">{step.label}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
