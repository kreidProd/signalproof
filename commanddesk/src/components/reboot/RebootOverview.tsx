import {
  BarChart3,
  Building2,
  CalendarCheck,
  CreditCard,
  RefreshCw,
  Search,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import { useState } from 'react';
import { useCommandStore } from '../../store/useCommandStore';
import { LoadingState } from '@/components/ui';
import { ProgressRing } from '../IssueStatusIcon';
import { CompactPagination } from '@/components/arc';
import {
  formatClientName,
  formatCount,
  formatPct,
  formatUsd,
  HealthPill,
  KpiCard,
  MissingBadge,
  ModePill,
  MonteCarloBar,
  SectionHeader,
} from './RebootPrimitives';

type PacingFilter = 'all' | 'behind' | 'on_pace' | 'other';

const HEALTH_RANK: Record<string, number> = {
  'At risk': 0,
  Behind: 1,
  'On pace': 2,
  Unavailable: 3,
  Historical: 4,
};

function filterAndSortClients<T extends { health: string }>(clients: T[], mode: PacingFilter): T[] {
  const filtered = clients.filter((c) => {
    if (mode === 'behind') return c.health === 'Behind' || c.health === 'At risk';
    if (mode === 'on_pace') return c.health === 'On pace';
    if (mode === 'other') return c.health === 'Historical' || c.health === 'Unavailable';
    return true;
  });
  return [...filtered].sort((a, b) => (HEALTH_RANK[a.health] ?? 5) - (HEALTH_RANK[b.health] ?? 5));
}

export function RebootOverview() {
  const overview = useCommandStore((s) => s.rebootOverview);
  const loading = useCommandStore((s) => s.rebootLoading);
  const loadRebootData = useCommandStore((s) => s.loadRebootData);
  const setRebootTab = useCommandStore((s) => s.setRebootTab);
  const selectRebootClient = useCommandStore((s) => s.selectRebootClient);
  const [filterMode, setFilterMode] = useState<PacingFilter>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  if (!overview) {
    return <LoadingState labelKey="rebootOverview" variant="page" size="md" className="flex-1" />;
  }

  const behindCount = overview.clients.filter((c) => c.health === 'Behind' || c.health === 'At risk').length;
  const onPaceCount = overview.clients.filter((c) => c.health === 'On pace').length;
  const otherCount = overview.clients.length - behindCount - onPaceCount;
  const query = search.trim().toLowerCase();
  const visibleClients = filterAndSortClients(overview.clients, filterMode).filter(
    (c) => !query || c.display_name.toLowerCase().includes(query) || (c.market ?? '').toLowerCase().includes(query),
  );
  const k = overview.kpis;

  return (
    <div className="flex h-full flex-col gap-4 overflow-hidden p-4 md:p-6" data-testid="reboot-overview-view">
      <SectionHeader
        title="Reboot Ops — All Clients & Metrics"
        subtitle="Simple portfolio view across Google Ads, CRM funnel, and 10,000-trial Monte Carlo pacing."
        right={
          <>
            <ModePill mode={overview.mode} />
            <button
              type="button"
              onClick={() => void loadRebootData()}
              disabled={loading}
              className="cd-btn-secondary inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <KpiCard
          icon={Building2}
          iconTone="bg-[var(--cd-emerald-bg)] text-[var(--cd-emerald-fg)]"
          badge={`${onPaceCount} On pace`}
          badgeTone="success"
          label="Active Clients"
          value={`${k.active_clients} / ${k.total_clients}`}
          sub="All roofers visible"
        />
        <KpiCard
          icon={CreditCard}
          iconTone="bg-[var(--cd-indigo-bg)] text-[var(--cd-accent)]"
          badge="Cycle MTD"
          badgeTone="info"
          label="Total Spend"
          value={formatUsd(k.total_spend_usd)}
          sub="Cycle to date"
        />
        <KpiCard
          icon={CalendarCheck}
          iconTone="bg-[var(--cd-indigo-bg)] text-[var(--cd-accent)]"
          badge={`${formatCount(k.total_leads)} leads`}
          badgeTone="info"
          label="Inspections"
          value={formatCount(k.total_inspections)}
          sub="Booked inspections"
        />
        <KpiCard
          icon={TrendingUp}
          iconTone="bg-[var(--cd-emerald-bg)] text-[var(--cd-emerald-fg)]"
          badge={`CPI ${formatUsd(k.avg_cpi_usd)}`}
          badgeTone="success"
          label="Signed Jobs"
          value={formatCount(k.total_signed)}
          sub="Closed jobs"
        />
        <KpiCard
          icon={BarChart3}
          iconTone="bg-[var(--cd-indigo-bg)] text-[var(--cd-accent)]"
          badge={`P50 ${formatUsd(k.cro_mrr_p50_usd)}`}
          badgeTone="info"
          label="CRO Book Rate"
          value={formatPct(k.cro_book_rate_pct)}
          sub="Funnel conversion"
        />
        <KpiCard
          icon={ShieldAlert}
          iconTone={k.pending_approvals > 0 ? 'bg-[var(--cd-amber-bg)] text-[var(--cd-amber-fg)]' : 'bg-[var(--cd-subtle)] text-[var(--cd-muted)]'}
          badge={`${k.open_incidents} alerts`}
          badgeTone={k.pending_approvals > 0 ? 'warning' : 'neutral'}
          label="Pending Gates"
          value={String(k.pending_approvals)}
          sub="Needs Kendall"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cd-border)]">
        <div data-testid="overview-pacing-filters" className="flex items-center gap-6">
          {(
            [
              { id: 'all', label: `All (${overview.clients.length})` },
              { id: 'behind', label: `Behind / At Risk (${behindCount})` },
              { id: 'on_pace', label: `On Pace (${onPaceCount})` },
              { id: 'other', label: `Other (${otherCount})` },
            ] as { id: PacingFilter; label: string }[]
          ).map((tab) => {
            const isAct = filterMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`-mb-px border-b-2 pb-2.5 text-[13px] transition-colors ${
                  isAct
                    ? 'border-[var(--cd-accent)] font-semibold text-[var(--cd-text)]'
                    : 'border-transparent font-medium text-[var(--cd-muted)] hover:text-[var(--cd-text)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
        <div className="relative mb-2 w-64">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--cd-muted)]" strokeWidth={1.75} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search clients or markets..."
            className="h-8 w-full rounded-lg border border-[var(--cd-border)] bg-[var(--cd-surface)] pl-8 pr-3 text-[12.5px] text-[var(--cd-text)]"
          />
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] shadow-[var(--cd-shadow-card)]">
        <div className="flex items-center justify-between border-b border-[var(--cd-border)] px-4 py-2.5">
          <span className="text-[13px] font-semibold text-[var(--cd-text)]">
            All Clients ({visibleClients.length})
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setRebootTab('ads_sop')}
              className="inline-flex h-7 items-center rounded-md border border-[var(--cd-border)] bg-[var(--cd-surface)] px-3 text-[12px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)]"
            >
              Google Ads SOP
            </button>
            <button
              type="button"
              onClick={() => setRebootTab('seo_sop')}
              className="inline-flex h-7 items-center rounded-md border border-[var(--cd-border)] bg-[var(--cd-surface)] px-3 text-[12px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)]"
            >
              SEO/GEO SOP
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-[var(--cd-border)] text-[11.5px] font-medium text-[var(--cd-muted)]">
                <th className="px-4 py-2.5">Client</th>
                <th className="px-3 py-2.5">Spend</th>
                <th className="px-3 py-2.5">Leads</th>
                <th className="px-3 py-2.5">Inspections</th>
                <th className="px-3 py-2.5">Signed</th>
                <th className="px-3 py-2.5">CPI</th>
                <th className="px-3 py-2.5">Pace</th>
                <th className="px-3 py-2.5">MC P(Hit Goal)</th>
                <th className="px-3 py-2.5">Health</th>
                <th className="px-4 py-2.5">Next Action</th>
              </tr>
            </thead>
            <tbody>
              {visibleClients.slice((page - 1) * 6, page * 6).map((c) => (
                <tr
                  key={c.client_id}
                  data-testid={`client-row-${c.client_id}`}
                  onClick={() => selectRebootClient(c.client_id, 'client_profile')}
                  className="h-11 cursor-pointer border-b border-[var(--cd-border)] last:border-b-0 hover:bg-[var(--cd-hover)]"
                >
                  <td className="px-4 py-2">
                    <div className="font-medium text-[var(--cd-text)]">
                      {formatClientName(c.client_id, c.display_name)}
                    </div>
                    <div className="text-[11px] text-[var(--cd-muted)]">
                      {c.market ?? 'Market unset'} · Arc CRM
                    </div>
                  </td>
                  <td className="px-3 py-2 font-mono tabular-nums">{formatUsd(c.spend)}</td>
                  <td className="px-3 py-2 font-mono tabular-nums">{formatCount(c.leads)}</td>
                  <td className="px-3 py-2 font-mono tabular-nums">
                    {c.inspections !== null ? `${c.inspections} / ${c.goal_target ?? '—'}` : <MissingBadge />}
                  </td>
                  <td className="px-3 py-2 font-mono tabular-nums">{formatCount(c.signed)}</td>
                  <td className="px-3 py-2 font-mono tabular-nums">{formatUsd(c.cost_per_inspection)}</td>
                  <td className="px-3 py-2">
                    {c.pace_pct !== null ? (
                      <div className="flex items-center gap-1.5 font-mono text-[12px] tabular-nums">
                        <ProgressRing pct={Math.min(100, c.pace_pct)} size={14} />
                        <span>{formatPct(c.pace_pct)}</span>
                      </div>
                    ) : (
                      <MissingBadge />
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <MonteCarloBar
                      probPct={c.monte_carlo.hit_goal_prob_pct}
                      band={`P50 ${Math.round(c.monte_carlo.p50_inspections)}`}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <HealthPill health={c.health} />
                  </td>
                  <td className="px-4 py-2 text-[12px] text-[var(--cd-muted)]">{c.next_action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <CompactPagination page={page} pageSize={6} total={visibleClients.length} onPageChange={setPage} />
      </div>
    </div>
  );
}
