import { RefreshCw } from 'lucide-react';
import type { RevenueLedgerEntry, StripeBreakdown } from '../types';

interface Props {
  stripe: StripeBreakdown;
  ledger: RevenueLedgerEntry[];
  syncing: boolean;
  onSyncStripe: () => void;
}

const STATUS_STYLE: Record<string, string> = {
  paid: 'text-emerald-400',
  trialing: 'text-sky-400',
  refunded: 'text-amber-400',
  failed: 'text-rose-400',
};

export function StripeLedgerPanel({ stripe, ledger, syncing, onSyncStripe }: Props) {
  const metrics = [
    { label: 'Stripe MRR', value: `$${stripe.mrrUsd.toLocaleString()}` },
    { label: '$497 Setups', value: `$${stripe.setup497CashUsd.toLocaleString()}` },
    {
      label: 'Day-31 Trial Pipeline',
      value: `${stripe.trialPipelineCount} ($${stripe.trialPipelineUsd.toLocaleString()})`,
    },
    { label: 'Refunds / Failed', value: `$${stripe.refundsFailedUsd.toLocaleString()}` },
  ];

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">Stripe Revenue Ledger</h2>
          <p className="text-xs text-slate-400">
            {stripe.lastSyncedAt ? `Last synced: ${new Date(stripe.lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Not yet synced'}
          </p>
        </div>
        <button
          type="button"
          onClick={onSyncStripe}
          disabled={syncing}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
          {syncing ? 'Syncing...' : 'Sync Stripe'}
        </button>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {metrics.map((m) => (
          <div key={m.label} className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">{m.label}</div>
            <div className="mt-1 text-lg font-semibold text-white">{m.value}</div>
          </div>
        ))}
      </div>

      <div className="mt-4 overflow-x-auto rounded-lg border border-slate-800">
        <table className="min-w-full text-left text-xs">
          <thead className="bg-slate-950/80 uppercase text-slate-400">
            <tr>
              <th className="px-3 py-2.5">SKU</th>
              <th className="px-3 py-2.5">Status</th>
              <th className="px-3 py-2.5">Amount</th>
              <th className="px-3 py-2.5">Domain / Customer</th>
              <th className="px-3 py-2.5">Event</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800 bg-slate-950/40">
            {ledger.map((row) => (
              <tr key={row.id}>
                <td className="whitespace-nowrap px-3 py-2.5 font-medium text-white">{row.sku}</td>
                <td className={`whitespace-nowrap px-3 py-2.5 capitalize ${STATUS_STYLE[row.status] ?? 'text-slate-300'}`}>
                  {row.status}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-slate-200">${row.amountUsd.toLocaleString()}</td>
                <td className="whitespace-nowrap px-3 py-2.5 text-slate-300">
                  {row.domain ?? row.customerEmail ?? '—'}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 font-mono text-slate-400">{row.stripeEventId}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
