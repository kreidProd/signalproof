import { useEffect, useState, type FormEvent } from 'react';
import {
  DEFAULT_PORTAL_STATE,
  addPortalDomain,
  fetchPortalState,
  triggerPortalRescan,
} from '../api';
import type { PortalDomainRow, PortalState } from '../types';

function PciBadge({ row }: { row: PortalDomainRow }) {
  if (row.pciMerchantManaged) {
    return (
      <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-300">
        Merchant-Managed PCI
      </span>
    );
  }
  return (
    <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs font-medium text-slate-300">
      Shopify-Managed
    </span>
  );
}

export function PortalPage({ initialState }: { initialState?: PortalState }) {
  const [state, setState] = useState<PortalState>(initialState ?? DEFAULT_PORTAL_STATE);
  const [newDomain, setNewDomain] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!initialState) {
      void fetchPortalState().then(setState);
    }
  }, [initialState]);

  const atLimit = state.domains.length >= state.maxDomains;
  const slotPct = Math.min(100, Math.round((state.domains.length / state.maxDomains) * 100));

  async function handleAddDomain(e: FormEvent) {
    e.preventDefault();
    const cleaned = newDomain.trim().toLowerCase();
    if (!cleaned || atLimit) return;
    const created = await addPortalDomain(cleaned);
    setState((prev) => ({ ...prev, domains: [...prev.domains, created] }));
    setNewDomain('');
    setStatusMsg(`Added ${cleaned} to monitored portfolio.`);
  }

  async function handleRescan(row: PortalDomainRow) {
    const ok = await triggerPortalRescan(row.id);
    if (ok) {
      setStatusMsg(`Re-scan queued for ${row.domain}.`);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-white">Agency 15-Site Portal ($499/mo)</h1>
          <p className="text-sm text-slate-400">{state.agencyName} — Observed-behavior monitoring & PCI script inventory.</p>
        </div>
        <div className="w-56 rounded-xl border border-slate-800 bg-slate-900/70 p-3">
          <div className="flex justify-between text-xs text-slate-300">
            <span>Site Slots</span>
            <span className="font-semibold">{state.domains.length} / {state.maxDomains}</span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <div className="h-full bg-emerald-500" style={{ width: `${slotPct}%` }} />
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">Add Client Domain</h2>
        <form onSubmit={handleAddDomain} className="mt-3 flex flex-wrap gap-3">
          <input
            type="text"
            aria-label="Client domain"
            placeholder="client-store.com"
            disabled={atLimit}
            value={newDomain}
            onChange={(e) => setNewDomain(e.target.value)}
            className="min-w-64 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={atLimit}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-700"
          >
            Add Client Domain
          </button>
        </form>
        {atLimit && (
          <p className="mt-2 text-xs text-amber-400">
            15-site limit reached ({state.domains.length} / {state.maxDomains}). Remove a domain or upgrade to add more.
          </p>
        )}
        {statusMsg && <p className="mt-2 text-xs text-emerald-400">{statusMsg}</p>}
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/70">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-950/60 text-xs uppercase text-slate-400">
            <tr>
              <th className="px-4 py-2.5">Domain</th>
              <th className="px-4 py-2.5">Platform & PCI Scope</th>
              <th className="px-4 py-2.5">Grade</th>
              <th className="px-4 py-2.5">Post-Opt-Out Trackers</th>
              <th className="px-4 py-2.5">Artifacts</th>
              <th className="px-4 py-2.5">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {state.domains.map((row) => (
              <tr key={row.id}>
                <td className="px-4 py-3 font-medium text-white">{row.domain}</td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs uppercase text-slate-300">{row.platform}</span>
                    <PciBadge row={row} />
                  </div>
                </td>
                <td className="px-4 py-3 font-semibold text-white">{row.grade}</td>
                <td className="px-4 py-3 text-slate-300">{row.postOptOutTrackerCount}</td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-2 text-xs">
                    {row.fixPackPdfUrl && (
                      <a href={row.fixPackPdfUrl} className="text-sky-400 hover:underline">Fix Pack PDF</a>
                    )}
                    {row.pciCsvUrl && (
                      <a href={row.pciCsvUrl} className="text-sky-400 hover:underline">PCI CSV</a>
                    )}
                    {row.proofOfFixUrl && (
                      <a href={row.proofOfFixUrl} className="text-emerald-400 hover:underline">Proof-of-Fix</a>
                    )}
                  </div>
                </td>
                <td className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => void handleRescan(row)}
                    className="rounded-md border border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-800"
                  >
                    1-Click Re-Scan
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
