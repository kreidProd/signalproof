import { CalendarCheck, CheckCircle2, DollarSign, Users } from 'lucide-react';
import { useState } from 'react';
import { LoadingState } from '@/components/ui';
import { useCommandStore } from '../../store/useCommandStore';
import {
  formatClientName,
  formatCount,
  formatPct,
  formatUsd,
  KpiCard,
  ModePill,
  MonteCarloBar,
  PaginationBar,
  SectionHeader,
} from './RebootPrimitives';
import { summarizeClientSop } from './sopCoupling';

type CroTab = 'conversion' | 'forecast';

export function RebootCroDesk() {
  const cro = useCommandStore((s) => s.rebootCro);
  const overview = useCommandStore((s) => s.rebootOverview);
  const sops = useCommandStore((s) => s.rebootSops);
  const approvals = useCommandStore((s) => s.rebootApprovals);
  const selectClient = useCommandStore((s) => s.selectRebootClient);
  const [tab, setTab] = useState<CroTab>('conversion');
  const [page, setPage] = useState(1);

  if (!cro) {
    return <LoadingState labelKey="croDesk" variant="page" size="md" className="flex-1" />;
  }

  const f = cro.funnel;
  const mc = cro.monte_carlo;
  const clients = (overview?.clients ?? []).filter((c) => c.active);
  const visible = clients.slice((page - 1) * 5, page * 5);

  return (
    <div className="flex h-full flex-col gap-4 overflow-hidden p-4 md:p-6" data-testid="reboot-cro-view">
      <SectionHeader
        title="CRO Desk"
        subtitle="Connects -> Booked -> Showed -> Closed funnel & Monte Carlo revenue forecast."
        right={<ModePill mode={cro.mode} />}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          icon={CalendarCheck}
          iconTone="bg-[var(--cd-indigo-bg)] text-[var(--cd-accent)]"
          badge="Connects"
          badgeTone="info"
          label="Book Rate"
          value={formatPct(f.book_rate_pct)}
          sub={`${f.booked} / ${f.connects} connects`}
        />
        <KpiCard
          icon={Users}
          iconTone="bg-[var(--cd-indigo-bg)] text-[var(--cd-accent)]"
          badge="Booked"
          badgeTone="info"
          label="Show Rate"
          value={formatPct(f.show_rate_pct)}
          sub={`${f.showed} / ${f.booked} booked`}
        />
        <KpiCard
          icon={CheckCircle2}
          iconTone="bg-[var(--cd-emerald-bg)] text-[var(--cd-emerald-fg)]"
          badge="Closed"
          badgeTone="success"
          label="Close Rate"
          value={formatPct(f.close_rate_pct)}
          sub={`${f.closed} / ${f.showed} showed`}
        />
        <KpiCard
          icon={DollarSign}
          iconTone="bg-[var(--cd-emerald-bg)] text-[var(--cd-emerald-fg)]"
          badge={`${cro.over_1m_count} >$1M`}
          badgeTone="success"
          label="Active Pipeline"
          value={formatUsd(cro.active_pipeline_usd)}
          sub="Live Arc CRM pipeline"
        />
      </div>

      <div className="flex items-center gap-6 border-b border-[var(--cd-border)]">
        <button
          type="button"
          onClick={() => setTab('conversion')}
          className={`-mb-px border-b-2 pb-2 text-[13px] ${
            tab === 'conversion'
              ? 'border-[var(--cd-accent)] font-semibold text-[var(--cd-text)]'
              : 'border-transparent font-medium text-[var(--cd-muted)]'
          }`}
        >
          Client Conversion
        </button>
        <button
          type="button"
          onClick={() => setTab('forecast')}
          className={`-mb-px border-b-2 pb-2 text-[13px] ${
            tab === 'forecast'
              ? 'border-[var(--cd-accent)] font-semibold text-[var(--cd-text)]'
              : 'border-transparent font-medium text-[var(--cd-muted)]'
          }`}
        >
          Revenue Forecast
        </button>
      </div>

      {tab === 'conversion' ? (
        <div
          data-testid="cro-client-conversion"
          className="flex min-h-0 flex-1 flex-col justify-between overflow-hidden rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)]"
        >
          <table className="w-full text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-[var(--cd-border)] bg-[var(--cd-sidebar)] text-[11px] font-semibold uppercase text-[var(--cd-muted)]">
                <th className="px-4 py-2.5">Client</th>
                <th className="px-3 py-2.5">Spend</th>
                <th className="px-3 py-2.5">Leads</th>
                <th className="px-3 py-2.5">Insp / Goal</th>
                <th className="px-3 py-2.5">CPI</th>
                <th className="px-3 py-2.5">Hit Goal (Proj.)</th>
                <th className="px-4 py-2.5">SOP %</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((c) => {
                const summary = summarizeClientSop(c.client_id, sops, approvals);
                const total = summary.adsTotal + summary.seoTotal;
                const sopPct = total > 0 ? ((summary.adsDone + summary.seoDone) / total) * 100 : 0;
                return (
                  <tr key={c.client_id} className="border-b border-[var(--cd-border)] last:border-b-0">
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => selectClient(c.client_id, 'client_profile')}
                        className="font-medium text-[var(--cd-text)]"
                      >
                        {formatClientName(c.client_id, c.display_name)}
                      </button>
                    </td>
                    <td className="px-3 py-2.5 font-mono tabular-nums">{formatUsd(c.spend)}</td>
                    <td className="px-3 py-2.5 font-mono tabular-nums">{formatCount(c.leads)}</td>
                    <td className="px-3 py-2.5 font-mono tabular-nums">
                      {formatCount(c.inspections)} / {formatCount(c.goal_target)}
                    </td>
                    <td className="px-3 py-2.5 font-mono tabular-nums">{formatUsd(c.cost_per_inspection)}</td>
                    <td className="px-3 py-2.5">
                      <MonteCarloBar probPct={c.monte_carlo?.hit_goal_prob_pct ?? 0} band="" />
                    </td>
                    <td className="px-4 py-2.5 font-mono tabular-nums">{formatPct(sopPct)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <PaginationBar page={page} pageSize={5} total={clients.length} onPageChange={setPage} />
        </div>
      ) : (
        <div
          data-testid="cro-monte-carlo-card"
          className="grid flex-1 grid-cols-1 gap-4 overflow-hidden lg:grid-cols-2"
        >
          <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4">
            <h2 className="text-[13.5px] font-semibold text-[var(--cd-text)]">Pipeline by Stage</h2>
            <div className="mt-3 divide-y divide-[var(--cd-border)]">
              {cro.stage_counts.slice(0, 6).map((st) => (
                <div key={st.stage} className="flex h-10 items-center justify-between text-[13px]">
                  <span className="font-medium text-[var(--cd-text)]">{st.stage}</span>
                  <span className="font-mono text-[var(--cd-muted)]">
                    {st.count} · {formatUsd(st.total_value_usd)}
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[13.5px] font-semibold text-[var(--cd-text)]">
                Monte Carlo Forecast ({mc.trials.toLocaleString()} trials)
              </h2>
              <span className="font-mono text-[12px] font-semibold text-[var(--cd-emerald-fg)]">
                {formatPct(mc.hit_target_prob_pct)} P(Hit $20k)
              </span>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-lg border border-[var(--cd-border)] p-3">
                <div className="text-[11px] text-[var(--cd-muted)]">P10 Conservative</div>
                <div className="mt-1 font-mono text-[18px] font-medium tabular-nums">{formatUsd(mc.p10_mrr_usd)}</div>
                <div className="text-[11px] text-[var(--cd-muted)]">{mc.p10_closed.toFixed(1)} deals</div>
              </div>
              <div className="rounded-lg border border-[var(--cd-border)] bg-[var(--cd-canvas)] p-3">
                <div className="text-[11px] text-[var(--cd-muted)]">P50 Median</div>
                <div className="mt-1 font-mono text-[18px] font-medium tabular-nums">{formatUsd(mc.p50_mrr_usd)}</div>
                <div className="text-[11px] text-[var(--cd-muted)]">{mc.p50_closed.toFixed(1)} deals</div>
              </div>
              <div className="rounded-lg border border-[var(--cd-border)] p-3">
                <div className="text-[11px] text-[var(--cd-muted)]">P90 Upside</div>
                <div className="mt-1 font-mono text-[18px] font-medium tabular-nums">{formatUsd(mc.p90_mrr_usd)}</div>
                <div className="text-[11px] text-[var(--cd-muted)]">{mc.p90_closed.toFixed(1)} deals</div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
