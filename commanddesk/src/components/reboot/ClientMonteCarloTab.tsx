import { KeyValueList, SectionCard } from '@/components/arc';
import type { RebootClientRow } from '../../types/domain';
import { formatCount, formatPct, formatUsd, MonteCarloBar } from './RebootPrimitives';

export function ClientMonteCarloTab({ client }: { client: RebootClientRow }) {
  const mc = client.monte_carlo;
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2" data-testid="client-monte-carlo">
      <SectionCard title="10,000-Trial Goal Forecast" description={client.goal_window ?? 'Current cycle'}>
        <div className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-canvas)] px-3 py-2">
          <span className="text-[12px] font-medium text-[var(--cd-text)]">Hit Goal Probability</span>
          <MonteCarloBar probPct={mc.hit_goal_prob_pct} band={mc.risk_band} />
        </div>
        <KeyValueList
          items={[
            { label: 'P10 Downside', value: `${Math.round(mc.p10_inspections)} inspections` },
            { label: 'P50 Median', value: `${Math.round(mc.p50_inspections)} inspections` },
            { label: 'P90 Upside', value: `${Math.round(mc.p90_inspections)} inspections` },
            { label: 'Goal Target', value: formatCount(client.goal_target) },
          ]}
        />
      </SectionCard>

      <SectionCard title="Unit Economics & Pace" description="Live cycle projections">
        <KeyValueList
          items={[
            { label: 'Cycle Spend', value: formatUsd(client.spend) },
            { label: 'Cost / Inspection', value: formatUsd(client.cost_per_inspection) },
            { label: 'Projected CPI (P50)', value: formatUsd(mc.p50_cpi_usd) },
            { label: 'Projected Spend (P50)', value: formatUsd(mc.p50_spend_usd) },
            { label: 'Risk Band', value: mc.risk_band },
            { label: 'Current Pace', value: formatPct(client.pace_pct) },
          ]}
        />
      </SectionCard>
    </div>
  );
}
