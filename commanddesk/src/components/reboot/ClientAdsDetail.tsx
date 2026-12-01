import type { AdsDetailPayload } from '../../types/domain';
import { formatUsd } from './RebootPrimitives';

export function ClientAdsDetail({ ads }: { ads: AdsDetailPayload }) {
  return (
    <div className="space-y-5" data-testid="client-ads-detail">
      <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[13.5px] font-semibold text-[var(--cd-text)]">
            Google Ads API ({ads.customer_id ?? 'No Customer ID'})
          </div>
          <div className="text-[12px] text-[var(--cd-muted)]">{ads.status_note}</div>
        </div>
        <span
          className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
          style={{
            backgroundColor: ads.connected ? 'var(--cd-emerald-bg)' : 'var(--cd-amber-bg)',
            color: ads.connected ? 'var(--cd-emerald-fg)' : 'var(--cd-amber-fg)',
          }}
        >
          {ads.connected ? 'Connected' : 'Unavailable'}
        </span>
      </div>

      <div className="space-y-3">
        <h3 className="text-[13.5px] font-semibold text-[var(--cd-text)]">
          Active RSAs & Headlines ({ads.rsas.length})
        </h3>
        {ads.rsas.length === 0 ? (
          <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4 text-[12.5px] text-[var(--cd-muted)]">
            No RSA headline data loaded.
          </div>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {ads.rsas.map((rsa) => (
              <div
                key={`${rsa.campaign}-${rsa.ad_group}`}
                className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[13px] font-semibold text-[var(--cd-text)]">{rsa.ad_group}</div>
                    <div className="text-[11px] text-[var(--cd-muted)]">{rsa.campaign}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-[var(--cd-hover)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--cd-text)]">
                      {rsa.ad_strength}
                    </span>
                    <span className="rounded bg-[var(--cd-emerald-bg)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--cd-emerald-fg)]">
                      {rsa.h1_only_compliant ? 'H1-pin OK' : 'Check pins'}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {rsa.headlines.map((h) => (
                    <span
                      key={`${h.text}-${h.pinned ?? 'u'}`}
                      className="rounded-md border border-[var(--cd-border)] bg-[var(--cd-hover)] px-2 py-0.5 text-[11.5px] text-[var(--cd-text)]"
                    >
                      {h.text}
                      {h.pinned ? <span className="ml-1 font-mono text-[10px] text-[var(--cd-muted)]">[H1]</span> : null}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-2.5">
        <h3 className="text-[13.5px] font-semibold text-[var(--cd-text)]">
          Keyword Report ({ads.keywords.length})
        </h3>
        <div className="overflow-x-auto rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)]">
          <table className="w-full border-collapse text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-[var(--cd-border)] text-[11.5px] font-medium text-[var(--cd-muted)]">
                <th className="px-4 py-2.5">Keyword</th>
                <th className="px-3 py-2.5">Match</th>
                <th className="px-3 py-2.5">QS</th>
                <th className="px-3 py-2.5">Impr</th>
                <th className="px-3 py-2.5">Clicks</th>
                <th className="px-3 py-2.5">CTR</th>
                <th className="px-3 py-2.5">Spend</th>
                <th className="px-3 py-2.5">Conv</th>
                <th className="px-4 py-2.5">CPA</th>
              </tr>
            </thead>
            <tbody>
              {ads.keywords.map((kw) => (
                <tr
                  key={`${kw.keyword}-${kw.match_type}`}
                  className="h-10.5 border-b border-[var(--cd-border)] last:border-b-0 hover:bg-[var(--cd-hover)]"
                >
                  <td className="px-4 py-2 font-medium text-[var(--cd-text)]">{kw.keyword}</td>
                  <td className="px-3 py-2 font-mono text-[11.5px] text-[var(--cd-muted)]">{kw.match_type}</td>
                  <td className="px-3 py-2 font-mono tabular-nums">{kw.quality_score ?? '—'}</td>
                  <td className="px-3 py-2 font-mono tabular-nums">{kw.impressions.toLocaleString()}</td>
                  <td className="px-3 py-2 font-mono tabular-nums">{kw.clicks.toLocaleString()}</td>
                  <td className="px-3 py-2 font-mono tabular-nums">{kw.ctr_pct}%</td>
                  <td className="px-3 py-2 font-mono tabular-nums">{formatUsd(kw.cost_usd)}</td>
                  <td className="px-3 py-2 font-mono tabular-nums">{kw.conversions}</td>
                  <td className="px-4 py-2 font-mono tabular-nums">{formatUsd(kw.cpa_usd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
