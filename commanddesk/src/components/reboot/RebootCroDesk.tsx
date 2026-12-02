import { CalendarCheck, CheckCircle2, DollarSign, TrendingUp, Users } from 'lucide-react';
import { useCommandStore } from '../../store/useCommandStore';
import { LoadingState } from '@/components/ui';
import { formatCount, formatPct, formatUsd, KpiCard, ModePill, MonteCarloBar, SectionHeader } from './RebootPrimitives';
import { summarizeClientSop } from './sopCoupling';

function CroClientConversionTable() {
  const overview = useCommandStore((s) => s.rebootOverview);
  const sops = useCommandStore((s) => s.rebootSops);
  const approvals = useCommandStore((s) => s.rebootApprovals);
  const selectClient = useCommandStore((s) => s.selectRebootClient);
  const clients = (overview?.clients ?? []).filter((c) => c.active);

  return (
    <div
      data-testid="cro-client-conversion"
      className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[13.5px] font-semibold text-[var(--cd-text)]">
            Client Conversion & Retention Health
          </h2>
          <p className="text-[11.5px] text-[var(--cd-muted)]">
            Active client unit economics paired with Ads & SEO/GEO SOP delivery progress.
          </p>
        </div>
        <span className="font-mono text-[11px] text-[var(--cd-muted)]">
          {clients.length} active
        </span>
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[720px] border-collapse text-left text-[12.5px]">
          <thead>
            <tr className="border-b border-[var(--cd-border)] text-[11.5px] text-[var(--cd-muted)]">
              <th className="py-2 pr-3">Client</th>
              <th className="py-2 pr-3">Spend</th>
              <th className="py-2 pr-3">Leads</th>
              <th className="py-2 pr-3">Insp / Goal</th>
              <th className="py-2 pr-3">Signed</th>
              <th className="py-2 pr-3">CPI</th>
              <th className="py-2 pr-3">Hit Goal (Proj.)</th>
              <th className="py-2 pr-3">SOP %</th>
              <th className="py-2">Checkpoints</th>
            </tr>
          </thead>
          <tbody>
            {clients.map((c) => {
              const summary = summarizeClientSop(c.client_id, sops, approvals);
              const totalGates = summary.adsTotal + summary.seoTotal;
              const doneGates = summary.adsDone + summary.seoDone;
              const sopPct = totalGates > 0 ? (doneGates / totalGates) * 100 : 0;
              return (
                <tr key={c.client_id} className="h-11 border-b border-[var(--cd-border)] last:border-b-0">
                  <td className="py-2 pr-3">
                    <button
                      type="button"
                      onClick={() => selectClient(c.client_id, 'client_profile')}
                      className="font-medium text-[var(--cd-text)] hover:underline text-left"
                    >
                      {c.display_name}
                    </button>
                  </td>
                  <td className="py-2 pr-3 font-mono tabular-nums">{formatUsd(c.spend)}</td>
                  <td className="py-2 pr-3 font-mono tabular-nums">{formatCount(c.leads)}</td>
                  <td className="py-2 pr-3 font-mono tabular-nums">
                    {formatCount(c.inspections)} / {formatCount(c.goal_target)}
                  </td>
                  <td className="py-2 pr-3 font-mono tabular-nums">{formatCount(c.signed)}</td>
                  <td className="py-2 pr-3 font-mono tabular-nums">{formatUsd(c.cost_per_inspection)}</td>
                  <td className="py-2 pr-3">
                    <MonteCarloBar probPct={c.monte_carlo?.hit_goal_prob_pct ?? 0} band="" />
                  </td>
                  <td className="py-2 pr-3 font-mono tabular-nums">{formatPct(sopPct)}</td>
                  <td className="py-2 font-mono tabular-nums text-[var(--cd-muted)]">
                    {summary.checkpointsDone}/{summary.checkpointsTotal}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function CroIntelWatchCard() {
  const intel = useCommandStore((s) => s.rebootIntel);
  const setTab = useCommandStore((s) => s.setRebootTab);
  const jobs = (intel?.research_jobs ?? []).slice(0, 2);
  const win = intel?.working_lessons[0];
  const watch = intel?.not_working_lessons[0];

  return (
    <div
      data-testid="cro-intel-watch"
      className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[13.5px] font-semibold text-[var(--cd-text)]">
            Google & Market Intel Feed
          </h2>
          <p className="text-[11.5px] text-[var(--cd-muted)]">
            Latest Google Search / Ads shifts & portfolio learnings powering CRO decisions.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setTab('intel')}
          className="rounded-lg border border-[var(--cd-border)] px-2.5 py-1 text-[12px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)]"
        >
          Open Intel & Research
        </button>
      </div>
      <div className="grid gap-3 md:grid-cols-3 text-[12px]">
        <div className="rounded-lg border border-[var(--cd-border)] p-3">
          <div className="text-[11px] font-semibold text-[var(--cd-muted)]">Google / Platform Watch</div>
          {jobs.map((j) => (
            <div key={j.id} className="mt-1.5 text-[var(--cd-text)]">
              <span className="font-mono text-[11px] text-[var(--cd-muted)]">{j.kind}: </span>
              {j.gaps || j.status}
            </div>
          ))}
        </div>
        <div className="rounded-lg border border-[var(--cd-border)] p-3">
          <div className="text-[11px] font-semibold text-emerald-500">Working</div>
          <div className="mt-1.5 text-[var(--cd-text)]">{win ? win.lesson : 'No verified wins yet'}</div>
        </div>
        <div className="rounded-lg border border-[var(--cd-border)] p-3">
          <div className="text-[11px] font-semibold text-red-500">Not Working / Watch</div>
          <div className="mt-1.5 text-[var(--cd-text)]">{watch ? watch.lesson : 'None flagged'}</div>
        </div>
      </div>
    </div>
  );
}

export function RebootCroDesk() {
  const cro = useCommandStore((s) => s.rebootCro);

  if (!cro) {
    return <LoadingState labelKey="croDesk" variant="page" size="md" className="flex-1" />;
  }

  const f = cro.funnel;
  const mc = cro.monte_carlo;

  return (
    <div className="flex-1 overflow-y-auto p-4 pb-16 md:p-6 md:pb-16 space-y-6" data-testid="reboot-cro-view">
      <SectionHeader
        title="CRO Desk — Reboot Sales Funnel & Monte Carlo Revenue"
        subtitle="Connects -> Booked -> Showed -> Closed (Book rate bounded <= 100%, $1M+ gate at >= 70 Google reviews)."
        right={<ModePill mode={cro.mode} />}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <KpiCard
          icon={CalendarCheck}
          iconTone="bg-[var(--cd-indigo-bg)] text-[var(--cd-accent)]"
          badge="Funnel"
          badgeTone="info"
          label="Book Rate"
          value={formatPct(f.book_rate_pct)}
          sub={`${f.booked} / ${f.connects} connects`}
        />
        <KpiCard
          icon={Users}
          iconTone="bg-[var(--cd-indigo-bg)] text-[var(--cd-accent)]"
          badge="Showed"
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
          icon={TrendingUp}
          iconTone="bg-[var(--cd-emerald-bg)] text-[var(--cd-emerald-fg)]"
          badge=">= 70 rev"
          badgeTone="success"
          label="Over $1M Band"
          value={String(cro.over_1m_count)}
          sub={`${cro.under_1m_count} under $1M (<70 rev)`}
        />
        <KpiCard
          icon={DollarSign}
          iconTone="bg-[var(--cd-emerald-bg)] text-[var(--cd-emerald-fg)]"
          badge="Pipeline"
          badgeTone="success"
          label="Active Pipeline"
          value={formatUsd(cro.active_pipeline_usd)}
          sub="Zero PII aggregates"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4">
          <h2 className="text-[13.5px] font-semibold text-[var(--cd-text)]">Pipeline by Stage</h2>
          <div className="mt-3 divide-y divide-[var(--cd-border)]">
            {cro.stage_counts.map((st) => (
              <div key={st.stage} className="flex h-11 items-center justify-between text-[13px]">
                <span className="font-medium text-[var(--cd-text)]">{st.stage}</span>
                <div className="flex items-center gap-4 font-mono tabular-nums">
                  <span>{st.count}</span>
                  <span className="text-[var(--cd-muted)]">{formatUsd(st.total_value_usd)}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div
          data-testid="cro-monte-carlo-card"
          className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-[13.5px] font-semibold text-[var(--cd-text)]">
              Monte Carlo Revenue Forecast ({mc.trials.toLocaleString()} trials)
            </h2>
            <span className="font-mono text-[12px] font-semibold text-[var(--cd-emerald-fg)]">
              {formatPct(mc.hit_target_prob_pct)} P(Hit $20k)
            </span>
          </div>
          <div className="grid grid-cols-3 gap-3 text-[12.5px]">
            <div className="rounded-lg border border-[var(--cd-border)] p-3">
              <div className="text-[11px] text-[var(--cd-muted)]">P10 Conservative</div>
              <div className="mt-1 font-mono text-[16px] font-semibold tabular-nums">{formatUsd(mc.p10_mrr_usd)}</div>
              <div className="text-[11px] text-[var(--cd-muted)]">{mc.p10_closed.toFixed(1)} deals</div>
            </div>
            <div className="rounded-lg border border-[var(--cd-border)] bg-[var(--cd-hover)] p-3">
              <div className="text-[11px] text-[var(--cd-muted)]">P50 Median</div>
              <div className="mt-1 font-mono text-[16px] font-semibold tabular-nums">{formatUsd(mc.p50_mrr_usd)}</div>
              <div className="text-[11px] text-[var(--cd-muted)]">{mc.p50_closed.toFixed(1)} deals</div>
            </div>
            <div className="rounded-lg border border-[var(--cd-border)] p-3">
              <div className="text-[11px] text-[var(--cd-muted)]">P90 Upside</div>
              <div className="mt-1 font-mono text-[16px] font-semibold tabular-nums">{formatUsd(mc.p90_mrr_usd)}</div>
              <div className="text-[11px] text-[var(--cd-muted)]">{mc.p90_closed.toFixed(1)} deals</div>
            </div>
          </div>
          <div className="text-[12px] text-[var(--cd-muted)]">
            Median Setup Fees: <strong className="font-mono text-[var(--cd-text)]">{formatUsd(mc.p50_setup_fees_usd)}</strong>
          </div>
        </div>
      </div>

      <CroClientConversionTable />

      <CroIntelWatchCard />
    </div>
  );
}
