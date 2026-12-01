import { useCommandStore } from '../../store/useCommandStore';
import { KpiCard, ModePill, SectionHeader } from './RebootPrimitives';

export function RebootCooDesk() {
  const coo = useCommandStore((s) => s.rebootCoo);

  if (!coo) {
    return (
      <div className="flex flex-1 items-center justify-center text-[13px] text-[var(--cd-muted)]">
        Loading COO Desk...
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 pb-8 md:p-6 space-y-6" data-testid="reboot-coo-view">
      <SectionHeader
        title="COO Desk — Fulfillment, Agents, Heartbeats & Storm Ops"
        subtitle="Real-time visibility into scheduled runners, NWS storm triggers, and Ads change-log verdicts."
        right={<ModePill mode={coo.mode} />}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Agents" value={String(coo.agents.length)} sub="Propose-only fleet" />
        <KpiCard
          label="Heartbeats"
          value={String(coo.heartbeats.length)}
          sub={`${coo.open_incidents} open incident(s)`}
        />
        <KpiCard
          label="Storm Clients"
          value={String(coo.storm_clients.filter((c) => c.enabled).length)}
          sub="NWS hail-triggered"
        />
        <KpiCard label="Change Log" value={String(coo.change_log.length)} sub="Recent tracked bets" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4">
          <h2 className="text-[13.5px] font-semibold text-[var(--cd-text)]">Job Heartbeats</h2>
          <div className="mt-3 divide-y divide-[var(--cd-border)]">
            {coo.heartbeats.map((hb) => (
              <div key={hb.job} className="flex h-11 items-center justify-between text-[12.5px]">
                <div>
                  <span className="font-mono font-medium text-[var(--cd-text)]">{hb.job}</span>
                  <span className="ml-2 text-[11px] text-[var(--cd-muted)]">every {hb.expected_every}</span>
                </div>
                <span
                  className="rounded-md px-2 py-0.5 text-[11px] font-semibold"
                  style={{
                    backgroundColor: hb.is_incident ? 'rgba(239,68,68,0.12)' : 'var(--cd-emerald-bg)',
                    color: hb.is_incident ? '#EF4444' : 'var(--cd-emerald-fg)',
                  }}
                >
                  {hb.is_incident ? `Incident (${hb.last_status})` : hb.last_status}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4">
          <h2 className="text-[13.5px] font-semibold text-[var(--cd-text)]">Storm Readiness</h2>
          <div className="mt-3 divide-y divide-[var(--cd-border)]">
            {coo.storm_clients.map((sc) => (
              <div key={sc.client_key} className="flex h-11 items-center justify-between text-[12.5px]">
                <div>
                  <span className="font-medium text-[var(--cd-text)]">{sc.display_name}</span>
                  <span className="ml-2 text-[11px] text-[var(--cd-muted)]">
                    {sc.counties.join(', ') || 'No counties'}
                  </span>
                </div>
                <span className="font-mono text-[11.5px] text-[var(--cd-muted)]">
                  {sc.auto_apply ? 'Auto' : 'Slack Gate'} · {sc.budget_multiplier ?? 1.5}x
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4">
        <h2 className="text-[13.5px] font-semibold text-[var(--cd-text)]">Recent Ads Change Log</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-[var(--cd-border)] text-[11.5px] text-[var(--cd-muted)]">
                <th className="py-2 pr-3">ID</th>
                <th className="py-2 pr-3">Client</th>
                <th className="py-2 pr-3">Kind</th>
                <th className="py-2 pr-3">Origin</th>
                <th className="py-2 pr-3">Verdict</th>
                <th className="py-2">Date</th>
              </tr>
            </thead>
            <tbody>
              {coo.change_log.map((cl) => (
                <tr key={cl.id} className="h-11 border-b border-[var(--cd-border)] last:border-b-0">
                  <td className="py-2 pr-3 font-mono text-[var(--cd-muted)]">#{cl.id}</td>
                  <td className="py-2 pr-3 font-medium text-[var(--cd-text)]">{cl.client_key}</td>
                  <td className="py-2 pr-3">{cl.kind}</td>
                  <td className="py-2 pr-3 text-[var(--cd-muted)]">{cl.origin}</td>
                  <td className="py-2 pr-3">{cl.verdict ?? '—'}</td>
                  <td className="py-2 font-mono text-[var(--cd-muted)]">{cl.effective_date ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
