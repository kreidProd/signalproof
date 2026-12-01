import type { RevenueSummary } from '../types';

interface Props {
  revenue: RevenueSummary;
}

export function OpsRevenueCards({ revenue }: Props) {
  const setupCash = revenue.setup497Count * 497;
  const cards = [
    { label: 'Recurring MRR', value: `$${revenue.mrrUsd.toLocaleString()}`, sub: `${revenue.monitor249Count} x $249 + ${revenue.agency499Count} x $499` },
    { label: '$497 Setup Cash', value: `$${setupCash.toLocaleString()}`, sub: `${revenue.setup497Count} fix packs sold` },
    { label: 'Net Cash Collected', value: `$${revenue.netCashUsd.toLocaleString()}`, sub: `Tier: ${revenue.reinvestTierName}` },
    { label: 'Agency Slots ($499/mo)', value: `${revenue.agency499Count}`, sub: `${revenue.agency499Count * 15} max client sites` },
  ];

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((card) => (
        <div key={card.label} className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="text-xs font-medium uppercase tracking-wider text-slate-400">{card.label}</div>
          <div className="mt-2 text-2xl font-semibold text-white">{card.value}</div>
          <div className="mt-1 text-xs text-slate-400">{card.sub}</div>
        </div>
      ))}
    </div>
  );
}
