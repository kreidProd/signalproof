import { useState } from 'react';
import { Database, RefreshCw } from 'lucide-react';
import { StatusBadge, SurfaceCard } from '@/components/ui';
import { labels } from '@/config/labels';
import type { BqDiagnosticsPayload } from '../../types/domain';
import { formatUsd } from './RebootPrimitives';

type BqTab = 'is' | 'zip' | 'gap';

function fmtPct(v: number | null): string {
  if (v === null || Number.isNaN(v)) return '—';
  return `${(v * 100).toFixed(1)}%`;
}

function fmtGeo(resource: string): string {
  const parts = resource.split('/');
  return parts[parts.length - 1] || resource || '—';
}

export function BigQueryDiagnosticsCard({
  data,
  onRefresh,
}: {
  data: BqDiagnosticsPayload | null;
  onRefresh: () => void;
}) {
  const [tab, setTab] = useState<BqTab>('is');
  if (!data) return null;

  const tabs: Array<{ id: BqTab; label: string; count: number }> = [
    { id: 'is', label: labels.sections.bqTabImpressionShare, count: data.impression_share.length },
    { id: 'zip', label: labels.sections.bqTabZipEquity, count: data.zip_equity.length },
    { id: 'gap', label: labels.sections.bqTabPaidOrganic, count: data.paid_organic.length },
  ];

  const subtitle = `${labels.sections.bqDiagnosticsSubtitle}${
    data.last_synced_at ? ` · Last synced ${new Date(data.last_synced_at).toLocaleString()}` : ''
  }`;

  return (
    <SurfaceCard
      title={labels.sections.bqDiagnosticsTitle}
      subtitle={subtitle}
      icon={<Database className="h-4 w-4 text-[var(--cd-accent)]" />}
      actions={
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-bg)] px-2.5 text-[11.5px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)]"
        >
          <RefreshCw className="h-3 w-3" />
          {labels.actions.refreshBq}
        </button>
      }
    >
      <div className="mt-3 flex flex-wrap gap-1.5 border-b border-[var(--cd-border)] pb-2.5">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`rounded-lg px-3 py-1 text-[12px] font-medium transition ${
              tab === t.id
                ? 'bg-[var(--cd-text)] text-[var(--cd-bg)]'
                : 'bg-[var(--cd-bg)] text-[var(--cd-muted)] hover:text-[var(--cd-text)]'
            }`}
          >
            {t.label} ({t.count})
          </button>
        ))}
      </div>

      {tab === 'is' ? (
        <div className="mt-3 overflow-x-auto rounded-lg border border-[var(--cd-border)]">
          <table className="w-full text-left text-[12.5px]">
            <thead className="border-b border-[var(--cd-border)] bg-[var(--cd-bg)] text-[11px] font-semibold uppercase text-[var(--cd-muted)]">
              <tr>
                <th className="px-3 py-2">Campaign</th>
                <th className="px-3 py-2">30d Spend</th>
                <th className="px-3 py-2">Search IS</th>
                <th className="px-3 py-2">Lost (Budget)</th>
                <th className="px-3 py-2">Lost (Rank)</th>
                <th className="px-3 py-2">Top IS</th>
                <th className="px-3 py-2">Diagnosis</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--cd-border)]">
              {data.impression_share.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-4 text-center text-[var(--cd-muted)]">
                    {labels.empty.bqImpressionShare}
                  </td>
                </tr>
              ) : (
                data.impression_share.map((r) => (
                  <tr key={`${r.customer_id}-${r.campaign_id}`} className="h-10">
                    <td className="px-3 font-medium text-[var(--cd-text)]">
                      {r.campaign_name || r.campaign_id}
                    </td>
                    <td className="px-3 font-mono tabular-nums">{formatUsd(r.spend_usd)}</td>
                    <td className="px-3 font-mono tabular-nums">{fmtPct(r.avg_search_is)}</td>
                    <td className="px-3 font-mono tabular-nums">{fmtPct(r.avg_lost_is_budget)}</td>
                    <td className="px-3 font-mono tabular-nums">{fmtPct(r.avg_lost_is_rank)}</td>
                    <td className="px-3 font-mono tabular-nums">{fmtPct(r.avg_search_top_is)}</td>
                    <td className="px-3">
                      <StatusBadge code={r.scaling_diagnosis} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : null}

      {tab === 'zip' ? (
        <div className="mt-3 overflow-x-auto rounded-lg border border-[var(--cd-border)]">
          <table className="w-full text-left text-[12.5px]">
            <thead className="border-b border-[var(--cd-border)] bg-[var(--cd-bg)] text-[11px] font-semibold uppercase text-[var(--cd-muted)]">
              <tr>
                <th className="px-3 py-2">Geo Target</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2">Impr</th>
                <th className="px-3 py-2">Clicks</th>
                <th className="px-3 py-2">Spend</th>
                <th className="px-3 py-2">Conv</th>
                <th className="px-3 py-2">Median Home</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--cd-border)]">
              {data.zip_equity.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-4 text-center text-[var(--cd-muted)]">
                    {labels.empty.bqZipEquity}
                  </td>
                </tr>
              ) : (
                data.zip_equity.slice(0, 25).map((r) => (
                  <tr
                    key={`${r.customer_id}-${r.campaign_id}-${r.geo_target_resource}-${r.location_type}`}
                    className="h-10"
                  >
                    <td className="px-3 font-mono text-[12px] text-[var(--cd-text)]">
                      {fmtGeo(r.geo_target_resource)}
                    </td>
                    <td className="px-3 text-[11.5px] text-[var(--cd-muted)]">{r.location_type}</td>
                    <td className="px-3 font-mono tabular-nums">{r.impressions}</td>
                    <td className="px-3 font-mono tabular-nums">{r.clicks}</td>
                    <td className="px-3 font-mono tabular-nums">{formatUsd(r.spend_usd)}</td>
                    <td className="px-3 font-mono tabular-nums">{r.conversions.toFixed(1)}</td>
                    <td className="px-3 font-mono tabular-nums">
                      {r.avg_zip_home_value_usd !== null
                        ? formatUsd(r.avg_zip_home_value_usd)
                        : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : null}

      {tab === 'gap' ? (
        <div className="mt-3 overflow-x-auto rounded-lg border border-[var(--cd-border)]">
          <table className="w-full text-left text-[12.5px]">
            <thead className="border-b border-[var(--cd-border)] bg-[var(--cd-bg)] text-[11px] font-semibold uppercase text-[var(--cd-muted)]">
              <tr>
                <th className="px-3 py-2">Query</th>
                <th className="px-3 py-2">Paid Spend</th>
                <th className="px-3 py-2">Paid Conv</th>
                <th className="px-3 py-2">Org Impr</th>
                <th className="px-3 py-2">Org Clicks</th>
                <th className="px-3 py-2">Avg Pos</th>
                <th className="px-3 py-2">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--cd-border)]">
              {data.paid_organic.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-4 text-center text-[var(--cd-muted)]">
                    {labels.empty.bqPaidOrganic}
                  </td>
                </tr>
              ) : (
                data.paid_organic.map((r) => (
                  <tr key={r.query_norm} className="h-10">
                    <td className="px-3 font-medium text-[var(--cd-text)]">{r.query_norm}</td>
                    <td className="px-3 font-mono tabular-nums">{formatUsd(r.paid_spend_usd)}</td>
                    <td className="px-3 font-mono tabular-nums">{r.paid_conversions.toFixed(1)}</td>
                    <td className="px-3 font-mono tabular-nums">{r.organic_impressions}</td>
                    <td className="px-3 font-mono tabular-nums">{r.organic_clicks}</td>
                    <td className="px-3 font-mono tabular-nums">
                      {r.avg_organic_pos !== null ? r.avg_organic_pos.toFixed(1) : '—'}
                    </td>
                    <td className="px-3">
                      <StatusBadge code={r.cross_channel_action} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : null}
    </SurfaceCard>
  );
}
