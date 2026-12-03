import { ArrowRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CompactPagination, FilterBar, SectionCard } from '@/components/arc';
import type { RebootClientRow } from '../../types/domain';
import {
  formatClientName,
  formatCount,
  formatPct,
  formatUsd,
  MonteCarloBar,
  NeedsKendallBell,
} from './RebootPrimitives';

const DIR_PAGE_SIZE = 8;

export function ClientDirectoryView({
  clients,
  onSelectClient,
}: {
  clients: RebootClientRow[];
  onSelectClient: (clientId: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'active' | 'all'>('active');
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clients.filter((c) => {
      if (statusFilter === 'active' && !c.active) return false;
      if (!q) return true;
      const name = formatClientName(c.client_id, c.display_name).toLowerCase();
      return name.includes(q) || (c.market ?? '').toLowerCase().includes(q);
    });
  }, [clients, search, statusFilter]);

  const visible = filtered.slice((page - 1) * DIR_PAGE_SIZE, page * DIR_PAGE_SIZE);
  const activeCount = clients.filter((c) => c.active).length;

  return (
    <div className="flex flex-col gap-3 p-4 md:p-5" data-testid="reboot-client-directory">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-[18px] font-semibold tracking-tight text-[var(--cd-text)]">
            Client Profiles
          </h1>
          <p className="text-[12px] text-[var(--cd-muted)]">
            Select a client to inspect Google Ads, SEO/GEO checkpoints, Analytics, Setup, and Monte Carlo odds.
          </p>
        </div>
        <NeedsKendallBell />
      </div>

      <FilterBar
        chips={[
          { id: 'active', label: 'Active', count: activeCount },
          { id: 'all', label: 'All', count: clients.length },
        ]}
        activeChips={[statusFilter]}
        onToggleChip={(id: string) => {
          setStatusFilter(id as 'active' | 'all');
          setPage(1);
        }}
        trailing={
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Filter clients..."
            className="h-7 w-56 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-surface)] px-2.5 text-[12px] text-[var(--cd-text)]"
          />
        }
      />

      <SectionCard
        title="Clients"
        description={`${filtered.length} shown`}
        flush
        footer={
          filtered.length > DIR_PAGE_SIZE ? (
            <CompactPagination
              page={page}
              pageSize={DIR_PAGE_SIZE}
              total={filtered.length}
              onPageChange={setPage}
            />
          ) : undefined
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12.5px]">
            <thead className="border-b border-[var(--cd-border)] bg-[var(--cd-canvas)] text-[11px] font-semibold uppercase tracking-wider text-[var(--cd-muted)]">
              <tr>
                <th className="px-4 py-2">Client</th>
                <th className="px-3 py-2 text-right">Spend</th>
                <th className="px-3 py-2 text-right">Leads</th>
                <th className="px-3 py-2 text-right">Inspections</th>
                <th className="px-3 py-2 text-right">Pace</th>
                <th className="px-3 py-2">Hit Goal (Proj.)</th>
                <th className="px-4 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--cd-border)]">
              {visible.map((c) => {
                const isVenue = c.client_id.toLowerCase() === 'paula-hartley-clayton';
                return (
                  <tr
                    key={c.client_id}
                    onClick={() => onSelectClient(c.client_id)}
                    className="h-9 cursor-pointer hover:bg-[var(--cd-hover)]"
                  >
                    <td className="px-4 py-2">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-[var(--cd-text)]">
                          {formatClientName(c.client_id, c.display_name)}
                        </span>
                        <span className="rounded-full border border-[var(--cd-border)] bg-[var(--cd-canvas)] px-1.5 py-0.5 text-[10px] text-[var(--cd-muted)]">
                          {isVenue ? 'Venue' : 'Roofing'}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--cd-muted)]">{c.market ?? 'Market unset'}</div>
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{formatUsd(c.spend)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{formatCount(c.leads)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {formatCount(c.inspections)} / {formatCount(c.goal_target)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{formatPct(c.pace_pct)}</td>
                    <td className="px-3 py-2">
                      <MonteCarloBar probPct={c.monte_carlo.hit_goal_prob_pct} band={c.monte_carlo.risk_band} />
                    </td>
                    <td className="px-4 py-2 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectClient(c.client_id);
                        }}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--cd-border)] bg-[var(--cd-surface)] px-2.5 text-[11.5px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)]"
                      >
                        Inspect <ArrowRight className="h-3 w-3" />
                      </button>
                    </td>
                  </tr>
                );
              })}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-[12px] text-[var(--cd-muted)]">
                    No clients match the current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </div>
  );
}
