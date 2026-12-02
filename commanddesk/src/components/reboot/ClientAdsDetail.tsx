import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { AdsDetailPayload } from '../../types/domain';
import { formatUsd, PaginationBar } from './RebootPrimitives';

const PAGE_SIZE = 4;

function groupCampaigns(ads: AdsDetailPayload, query: string) {
  const q = query.trim().toLowerCase();
  const map = new Map<string, { name: string; adGroups: string[]; headlines: string[]; kwCount: number }>();
  for (const rsa of ads.rsas) {
    const entry = map.get(rsa.campaign) ?? { name: rsa.campaign, adGroups: [], headlines: [], kwCount: 0 };
    if (!entry.adGroups.includes(rsa.ad_group)) entry.adGroups.push(rsa.ad_group);
    for (const h of rsa.headlines) {
      if (!entry.headlines.includes(h.text)) entry.headlines.push(h.text);
    }
    entry.kwCount = ads.keywords.length;
    map.set(rsa.campaign, entry);
  }
  return Array.from(map.values()).filter((c) => !q || c.name.toLowerCase().includes(q));
}

function CampaignDetailPane({
  activeCamp,
  keywords,
}: {
  activeCamp: { name: string; adGroups: string[]; headlines: string[]; kwCount: number } | null;
  keywords: AdsDetailPayload['keywords'];
}) {
  if (!activeCamp) {
    return (
      <div className="m-auto text-[12.5px] text-[var(--cd-muted)]">
        Select a campaign to inspect headlines &amp; keywords.
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between border-b border-[var(--cd-border)] pb-2">
        <span className="text-[13.5px] font-semibold text-[var(--cd-text)]">{activeCamp.name}</span>
        <span className="font-mono text-[11.5px] text-[var(--cd-muted)]">
          {activeCamp.headlines.length} headlines · {keywords.length} keywords
        </span>
      </div>
      <div>
        <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--cd-muted)]">
          Example RSA Headlines
        </div>
        <div className="flex flex-wrap gap-1.5">
          {activeCamp.headlines.slice(0, 6).map((h) => (
            <span
              key={h}
              className="rounded-md border border-[var(--cd-border)] bg-[var(--cd-canvas)] px-2 py-1 text-[11.5px] text-[var(--cd-text)]"
            >
              {h}
            </span>
          ))}
        </div>
      </div>
      <div>
        <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--cd-muted)]">
          Top Keywords
        </div>
        <div className="divide-y divide-[var(--cd-border)] text-[12px]">
          {keywords.slice(0, 4).map((kw) => (
            <div key={`${kw.keyword}-${kw.match_type}`} className="flex items-center justify-between py-1.5">
              <span className="truncate font-medium text-[var(--cd-text)]">{kw.keyword}</span>
              <span className="font-mono text-[11.5px] text-[var(--cd-muted)]">
                {kw.clicks} clicks · {formatUsd(kw.cost_usd)}
              </span>
            </div>
          ))}
          {keywords.length === 0 && (
            <div className="py-2 text-[12px] text-[var(--cd-muted)]">No keyword metrics loaded.</div>
          )}
        </div>
      </div>
    </div>
  );
}

export function ClientAdsDetail({ ads }: { ads: AdsDetailPayload }) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [selectedCampaign, setSelectedCampaign] = useState<string | null>(null);

  const campaigns = useMemo(() => groupCampaigns(ads, query), [ads, query]);
  const activeName =
    selectedCampaign && campaigns.some((c) => c.name === selectedCampaign)
      ? selectedCampaign
      : campaigns[0]?.name ?? null;
  const activeCamp = campaigns.find((c) => c.name === activeName) ?? null;
  const visibleCampaigns = campaigns.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3" data-testid="client-ads-detail">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative w-64">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--cd-muted)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Filter campaigns..."
            className="h-8 w-full rounded-lg border border-[var(--cd-border)] bg-[var(--cd-surface)] pl-8 pr-3 text-[12.5px] text-[var(--cd-text)]"
          />
        </div>
        <span className="text-[12px] text-[var(--cd-muted)]">
          Google Ads CID: <span className="font-mono text-[var(--cd-text)]">{ads.customer_id ?? 'Unset'}</span> ·{' '}
          {ads.connected ? 'Connected' : 'Unavailable'}
        </span>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-12 gap-4">
        <div className="col-span-5 flex flex-col justify-between overflow-hidden rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)]">
          <div className="divide-y divide-[var(--cd-border)]">
            {visibleCampaigns.map((c) => {
              const isSel = c.name === activeName;
              return (
                <button
                  key={c.name}
                  type="button"
                  onClick={() => setSelectedCampaign(c.name)}
                  className={`flex w-full items-center justify-between px-3.5 py-2.5 text-left text-[12.5px] ${
                    isSel ? 'bg-[var(--cd-subtle)] font-semibold text-[var(--cd-text)]' : 'hover:bg-[var(--cd-hover)]'
                  }`}
                >
                  <div className="min-w-0 pr-2">
                    <div className="truncate">{c.name}</div>
                    <div className="text-[11px] text-[var(--cd-muted)]">
                      {c.adGroups.length} ad groups · {c.headlines.length} headlines
                    </div>
                  </div>
                  <span className="text-[11px] text-[var(--cd-accent)]">Inspect</span>
                </button>
              );
            })}
            {visibleCampaigns.length === 0 && (
              <div className="p-6 text-center text-[12.5px] text-[var(--cd-muted)]">No campaigns match filter.</div>
            )}
          </div>
          <PaginationBar page={page} pageSize={PAGE_SIZE} total={campaigns.length} onPageChange={setPage} />
        </div>

        <div className="col-span-7 flex flex-col justify-between overflow-hidden rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4">
          <CampaignDetailPane activeCamp={activeCamp} keywords={ads.keywords} />
        </div>
      </div>
    </div>
  );
}
