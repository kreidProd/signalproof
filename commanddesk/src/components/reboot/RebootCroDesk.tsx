import { useCommandStore } from '../../store/useCommandStore';
import { formatPct, formatUsd, KpiCard, ModePill, SectionHeader } from './RebootPrimitives';

export function RebootCroDesk() {
  const cro = useCommandStore((s) => s.rebootCro);

  if (!cro) {
    return (
      <div className="flex flex-1 items-center justify-center text-[13px] text-[var(--cd-muted)]">
        Loading CRO Desk...
      </div>
    );
  }

  const f = cro.funnel;
  const mc = cro.monte_carlo;

  return (
    <div className="flex-1 overflow-y-auto p-4 pb-8 md:p-6 space-y-6" data-testid="reboot-cro-view">
      <SectionHeader
        title="CRO Desk — Reboot Sales Funnel & Monte Carlo Revenue"
        subtitle="Connects -> Booked -> Showed -> Closed (Book rate bounded <= 100%, $1M+ gate at >= 70 Google reviews)."
        right={<ModePill mode={cro.mode} />}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <KpiCard label="Book Rate" value={formatPct(f.book_rate_pct)} sub={`${f.booked} / ${f.connects} connects`} />
        <KpiCard label="Show Rate" value={formatPct(f.show_rate_pct)} sub={`${f.showed} / ${f.booked} booked`} />
        <KpiCard label="Close Rate" value={formatPct(f.close_rate_pct)} sub={`${f.closed} / ${f.showed} showed`} />
        <KpiCard label="Over $1M Band" value={String(cro.over_1m_count)} sub={`${cro.under_1m_count} under $1M (<70 rev)`} />
        <KpiCard label="Active Pipeline" value={formatUsd(cro.active_pipeline_usd)} sub="Zero PII aggregates" />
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
            <span className="font-mono text-[12px] font-semibold text-emerald-500">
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
    </div>
  );
}
