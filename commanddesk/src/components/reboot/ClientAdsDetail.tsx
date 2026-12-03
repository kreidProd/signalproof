import { useMemo, useState } from 'react';
import {
  CompactPagination,
  GoogleAdPreviewCard,
  SectionCard,
} from '@/components/arc';
import type { AdsDetailPayload, AdsRsaItem } from '../../types/domain';
import { formatUsd } from './RebootPrimitives';

const CAMP_PAGE_SIZE = 5;
const KW_PAGE_SIZE = 6;

interface CampaignSummary {
  name: string;
  rsas: AdsRsaItem[];
  headlines: string[];
  descriptions: string[];
  displayUrl: string;
  strength: string;
  status: string;
}

function groupCampaigns(ads: AdsDetailPayload, query: string): CampaignSummary[] {
  const q = query.trim().toLowerCase();
  const map = new Map<string, CampaignSummary>();
  for (const rsa of ads.rsas) {
    const existing = map.get(rsa.campaign);
    const hlTexts = rsa.headlines.map((h) => h.text);
    const descTexts = rsa.descriptions ?? [];
    if (!existing) {
      map.set(rsa.campaign, {
        name: rsa.campaign,
        rsas: [rsa],
        headlines: [...new Set(hlTexts)],
        descriptions: [...new Set(descTexts)],
        displayUrl: rsa.display_url ?? 'rebootmedia.us',
        strength: rsa.ad_strength,
        status: rsa.status,
      });
    } else {
      existing.rsas.push(rsa);
      for (const h of hlTexts) {
        if (!existing.headlines.includes(h)) existing.headlines.push(h);
      }
      for (const d of descTexts) {
        if (!existing.descriptions.includes(d)) existing.descriptions.push(d);
      }
    }
  }
  return Array.from(map.values()).filter((c) => !q || c.name.toLowerCase().includes(q));
}

function KeywordsTable({ keywords }: { keywords: AdsDetailPayload['keywords'] }) {
  const [kwPage, setKwPage] = useState(1);
  const visible = keywords.slice((kwPage - 1) * KW_PAGE_SIZE, kwPage * KW_PAGE_SIZE);

  return (
    <SectionCard
      title="Keywords"
      description={`${keywords.length} tracked`}
      flush
      footer={
        keywords.length > KW_PAGE_SIZE ? (
          <CompactPagination
            page={kwPage}
            pageSize={KW_PAGE_SIZE}
            total={keywords.length}
            onPageChange={setKwPage}
          />
        ) : undefined
      }
    >
      {visible.length === 0 ? (
        <div className="px-4 py-6 text-center text-[12px] text-[var(--cd-muted)]">
          No keyword metrics loaded.
        </div>
      ) : (
        <div className="divide-y divide-[var(--cd-border)]">
          {visible.map((kw) => (
            <div
              key={`${kw.keyword}-${kw.match_type}`}
              className="flex h-9 items-center justify-between gap-3 px-4 text-[12px]"
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate font-medium text-[var(--cd-text)]">{kw.keyword}</span>
                <span className="shrink-0 rounded border border-[var(--cd-border)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--cd-muted)]">
                  {kw.match_type}
                </span>
              </div>
              <span className="shrink-0 font-mono text-[11.5px] tabular-nums text-[var(--cd-muted)]">
                {kw.clicks} clicks · {formatUsd(kw.cost_usd)} · {kw.conversions} conv
              </span>
            </div>
          ))}
        </div>
      )}
    </SectionCard>
  );
}

function CampaignListCard({
  campaigns,
  visibleCampaigns,
  activeName,
  page,
  onSelect,
  onPageChange,
}: {
  campaigns: CampaignSummary[];
  visibleCampaigns: CampaignSummary[];
  activeName: string | null;
  page: number;
  onSelect: (name: string) => void;
  onPageChange: (p: number) => void;
}) {
  return (
    <SectionCard
      title="Campaigns"
      description={`${campaigns.length} active`}
      flush
      footer={
        campaigns.length > CAMP_PAGE_SIZE ? (
          <CompactPagination
            page={page}
            pageSize={CAMP_PAGE_SIZE}
            total={campaigns.length}
            onPageChange={onPageChange}
          />
        ) : undefined
      }
    >
      <div className="divide-y divide-[var(--cd-border)]">
        {visibleCampaigns.map((c) => {
          const isSel = c.name === activeName;
          return (
            <button
              key={c.name}
              type="button"
              onClick={() => onSelect(c.name)}
              className={`flex h-9 w-full items-center justify-between px-4 text-left text-[12.5px] ${
                isSel
                  ? 'bg-[var(--cd-subtle)] font-semibold text-[var(--cd-text)]'
                  : 'hover:bg-[var(--cd-hover)]'
              }`}
            >
              <span className="truncate pr-2">{c.name}</span>
              <span className="shrink-0 font-mono text-[11px] text-[var(--cd-muted)]">
                {c.headlines.length}H
              </span>
            </button>
          );
        })}
        {visibleCampaigns.length === 0 && (
          <div className="px-4 py-6 text-center text-[12px] text-[var(--cd-muted)]">
            No campaigns match filter.
          </div>
        )}
      </div>
    </SectionCard>
  );
}

function AdPreviewPane({
  activeCamp,
  brandName,
}: {
  activeCamp: CampaignSummary | null;
  brandName: string;
}) {
  const activeRsa = activeCamp?.rsas[0] ?? null;
  if (!activeCamp || !activeRsa) {
    return (
      <SectionCard title="Ad Preview">
        <div className="py-4 text-center text-[12px] text-[var(--cd-muted)]">
          Select a campaign to preview its live Google Search ad.
        </div>
      </SectionCard>
    );
  }
  const descs =
    activeCamp.descriptions.length > 0
      ? activeCamp.descriptions
      : ['Licensed & insured local specialists. Fast written estimates & inspection scheduling.'];
  return (
    <GoogleAdPreviewCard
      brandName={brandName}
      displayUrl={activeCamp.displayUrl}
      headlines={activeCamp.headlines}
      descriptions={descs}
      campaign={activeCamp.name}
      adGroup={activeRsa.ad_group}
      strength={activeCamp.strength}
      status={activeCamp.status}
    />
  );
}

export function ClientAdsDetail({
  ads,
  brandName = 'Client',
}: {
  ads: AdsDetailPayload;
  brandName?: string;
}) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [selectedCampaign, setSelectedCampaign] = useState<string | null>(null);

  const campaigns = useMemo(() => groupCampaigns(ads, query), [ads, query]);
  const activeName =
    selectedCampaign && campaigns.some((c) => c.name === selectedCampaign)
      ? selectedCampaign
      : campaigns[0]?.name ?? null;
  const activeCamp = campaigns.find((c) => c.name === activeName) ?? null;
  const visibleCampaigns = campaigns.slice((page - 1) * CAMP_PAGE_SIZE, page * CAMP_PAGE_SIZE);

  return (
    <div className="flex flex-col gap-3" data-testid="client-ads-detail">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(1);
          }}
          placeholder="Filter campaigns..."
          className="h-8 w-64 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-surface)] px-3 text-[12.5px] text-[var(--cd-text)]"
        />
        <span className="text-[12px] text-[var(--cd-muted)]">
          Google Ads CID:{' '}
          <span className="font-mono text-[var(--cd-text)]">{ads.customer_id ?? 'Unset'}</span> ·{' '}
          {ads.connected ? 'Connected' : 'Unavailable'}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <CampaignListCard
            campaigns={campaigns}
            visibleCampaigns={visibleCampaigns}
            activeName={activeName}
            page={page}
            onSelect={setSelectedCampaign}
            onPageChange={setPage}
          />
        </div>

        <div className="flex flex-col gap-3 lg:col-span-7">
          <AdPreviewPane activeCamp={activeCamp} brandName={brandName} />
          <KeywordsTable keywords={ads.keywords} />
        </div>
      </div>
    </div>
  );
}
