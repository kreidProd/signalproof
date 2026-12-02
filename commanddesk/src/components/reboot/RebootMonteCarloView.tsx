import { Activity, DollarSign, Play, TrendingUp } from 'lucide-react';
import { useEffect, useState } from 'react';
import { LoadingState } from '@/components/ui';
import { api } from '../../lib/api';
import type { MlSimulationPayload, MlStatusPayload } from '../../types/domain';
import { formatUsd, KpiCard, ModePill, MonteCarloBar, PaginationBar, SectionHeader } from './RebootPrimitives';

const SCENARIOS = [
  { key: 'baseline', label: 'Baseline' },
  { key: 'optimal_realloc', label: 'Optimal Realloc' },
  { key: 'storm_surge', label: 'Storm Surge (+45%)' },
  { key: 'cpc_spike', label: 'CPC Spike (+30%)' },
  { key: 'margin_shock', label: 'Margin Shock (-20%)' },
  { key: 'scale_2x', label: 'Scale 2x Budget' },
];

export function RebootMonteCarloView() {
  const [status, setStatus] = useState<MlStatusPayload | null>(null);
  const [scenario, setScenario] = useState('baseline');
  const [sim, setSim] = useState<MlSimulationPayload | null>(null);
  const [running, setRunning] = useState(false);
  const [page, setPage] = useState(1);

  useEffect(() => {
    let active = true;
    void api.fetchRebootMlStatus().then((res) => {
      if (active) setStatus(res);
    });
    return () => {
      active = false;
    };
  }, []);

  const runTrials = async (scKey: string) => {
    if (!status) return;
    setRunning(true);
    try {
      const orgId = status.accounts[0]?.org_id ?? 'sns-roofing';
      const res = await api.runRebootMlSimulation(orgId, scKey, status.weights);
      setSim(res);
      setPage(1);
    } finally {
      setRunning(false);
    }
  };

  if (!status) {
    return <LoadingState labelKey="mlOptimizer" variant="page" size="md" className="flex-1" />;
  }

  const rows = sim?.markets ?? [];
  const visible = rows.slice((page - 1) * 5, page * 5);

  return (
    <div className="flex h-full flex-col gap-4 overflow-hidden p-4 md:p-6" data-testid="reboot-monte-carlo-view">
      <SectionHeader
        title="Monte Carlo"
        subtitle="10,000-trial stress-testing & market win probabilities (isolated from ML training)."
        right={
          <>
            <ModePill mode={status.mode} />
            <button
              type="button"
              disabled={running}
              onClick={() => void runTrials(scenario)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--cd-cta-bg)] px-3 text-[12px] font-medium text-[var(--cd-cta-fg)] hover:opacity-90 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {running ? 'Running...' : 'Run 10k Trials'}
            </button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          icon={DollarSign}
          iconTone="bg-[var(--cd-indigo-bg)] text-[var(--cd-accent)]"
          badge="Weekly"
          badgeTone="info"
          label="Simulated Spend"
          value={sim ? formatUsd(sim.total_spend_usd) : '—'}
          sub={scenario}
        />
        <KpiCard
          icon={Activity}
          iconTone="bg-[var(--cd-amber-bg)] text-[var(--cd-amber-fg)]"
          badge="P10"
          badgeTone="warning"
          label="P10 Downside"
          value={sim ? formatUsd(sim.p10_net_profit_usd) : '—'}
          sub="Conservative"
        />
        <KpiCard
          icon={TrendingUp}
          iconTone="bg-[var(--cd-emerald-bg)] text-[var(--cd-emerald-fg)]"
          badge="P50"
          badgeTone="success"
          label="P50 Median"
          value={sim ? formatUsd(sim.p50_net_profit_usd) : '—'}
          sub="Expected profit"
        />
        <KpiCard
          icon={TrendingUp}
          iconTone="bg-[var(--cd-emerald-bg)] text-[var(--cd-emerald-fg)]"
          badge="P90"
          badgeTone="success"
          label="P90 Upside"
          value={sim ? formatUsd(sim.p90_net_profit_usd) : '—'}
          sub="Best case"
        />
      </div>

      <div className="flex flex-wrap gap-1.5">
        {SCENARIOS.map((sc) => (
          <button
            key={sc.key}
            type="button"
            onClick={() => {
              setScenario(sc.key);
              void runTrials(sc.key);
            }}
            className={`h-8 rounded-lg px-3 text-[12px] font-medium ${
              scenario === sc.key
                ? 'bg-[var(--cd-cta-bg)] text-[var(--cd-cta-fg)]'
                : 'border border-[var(--cd-border)] bg-[var(--cd-surface)] text-[var(--cd-muted)] hover:bg-[var(--cd-hover)]'
            }`}
          >
            {sc.label}
          </button>
        ))}
      </div>

      <div className="flex min-h-0 flex-1 flex-col justify-between overflow-hidden rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] shadow-[var(--cd-shadow-card)]">
        <table className="w-full text-left text-[12.5px]">
          <thead>
            <tr className="border-b border-[var(--cd-border)] bg-[var(--cd-sidebar)] text-[11px] font-semibold uppercase text-[var(--cd-muted)]">
              <th className="px-4 py-2.5">Market / Campaign</th>
              <th className="px-3 py-2.5">Sim Spend</th>
              <th className="px-3 py-2.5">P10</th>
              <th className="px-3 py-2.5">Expected</th>
              <th className="px-3 py-2.5">P90</th>
              <th className="px-4 py-2.5">Win Prob</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((m) => (
              <tr key={m.market_geo} className="border-b border-[var(--cd-border)] last:border-b-0">
                <td className="px-4 py-2.5 font-medium text-[var(--cd-text)]">{m.market_geo}</td>
                <td className="px-3 py-2.5 font-mono tabular-nums">{formatUsd(m.simulated_weekly_spend_usd)}</td>
                <td className="px-3 py-2.5 font-mono tabular-nums">{formatUsd(m.p10_net_profit_usd)}</td>
                <td className="px-3 py-2.5 font-mono tabular-nums">{formatUsd(m.expected_net_profit_usd)}</td>
                <td className="px-3 py-2.5 font-mono tabular-nums">{formatUsd(m.p90_net_profit_usd)}</td>
                <td className="px-4 py-2.5">
                  <MonteCarloBar probPct={m.prob_profitable_pct} band="" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && (
          <div className="p-8 text-center text-[13px] text-[var(--cd-muted)]">
            Click &ldquo;Run 10k Trials&rdquo; or pick a scenario above to simulate.
          </div>
        )}
        <PaginationBar page={page} pageSize={5} total={rows.length} onPageChange={setPage} />
      </div>
    </div>
  );
}
