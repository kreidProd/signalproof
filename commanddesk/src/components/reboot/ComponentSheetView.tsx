import { Building2, CalendarCheck, CreditCard, TrendingUp } from 'lucide-react';
import { useState } from 'react';
import {
  CompactPagination,
  FilterBar,
  GoogleAdPreviewCard,
  KeyValueList,
  SectionCard,
  SetupStatusRow,
} from '@/components/arc';
import { OttoRecommendationCard } from './otto/OttoRecommendationCard';
import {
  KpiCard,
  MonteCarloBar,
  SectionHeader,
  SopGateStepper,
  TrackingTickBar,
} from './RebootPrimitives';

type SheetTab = 'core' | 'ads_setup' | 'meters';

const TABS: { id: SheetTab; label: string }[] = [
  { id: 'core', label: 'Core Primitives' },
  { id: 'ads_setup', label: 'Google Ad & Setup' },
  { id: 'meters', label: 'Meters & Otto' },
];

function CorePrimitivesTab() {
  const [chips, setChips] = useState<string[]>(['all']);
  const [page, setPage] = useState(1);

  const toggle = (id: string) => {
    setChips((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          icon={Building2}
          iconTone="bg-[var(--cd-emerald-bg)] text-[var(--cd-emerald-fg)]"
          badge="1 On pace"
          badgeTone="success"
          label="Active Clients"
          value="2"
          sub="S&S Roofing · The 121"
        />
        <KpiCard
          icon={CreditCard}
          iconTone="bg-[var(--cd-indigo-bg)] text-[var(--cd-accent)]"
          badge="Cycle MTD"
          badgeTone="info"
          label="Total Spend"
          value="$3,420"
          sub="94% paced"
        />
        <KpiCard
          icon={CalendarCheck}
          iconTone="bg-[var(--cd-indigo-bg)] text-[var(--cd-accent)]"
          badge="70.0%"
          badgeTone="info"
          label="Inspections / Goal"
          value="14 / 20"
          sub="Arc CRM live"
        />
        <KpiCard
          icon={TrendingUp}
          iconTone="bg-[var(--cd-emerald-bg)] text-[var(--cd-emerald-fg)]"
          badge="-$19 vs cap"
          badgeTone="success"
          label="Portfolio Avg CPL"
          value="$122"
          sub="Target <$390"
        />
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <SectionCard
          title="KeyValueList (Content-Hugging)"
          description="Tight 36px hairline rows, right-aligned tabular-nums"
          actions={
            <FilterBar
              chips={[
                { id: 'all', label: 'All', count: 4 },
                { id: 'active', label: 'Active', count: 2 },
              ]}
              activeChips={chips}
              onToggleChip={toggle}
            />
          }
          footer={<CompactPagination page={page} pageSize={4} total={12} onPageChange={setPage} />}
        >
          <KeyValueList
            items={[
              { label: 'Google Ads Spend', value: '$3,420' },
              { label: 'Qualified Leads', value: '28' },
              { label: 'Cost Per Inspection', value: '$244' },
              { label: 'Projected Hit Goal', value: '88%', strong: true },
            ]}
          />
        </SectionCard>

        <SectionCard
          title="CompactPagination Auto-Hide"
          description="Returns null when total <= pageSize (zero dead whitespace)"
        >
          <div className="text-[12.5px] text-[var(--cd-muted)]">
            Short tables (e.g. 2 active clients) automatically hide pagination controls so cards hug their content cleanly.
          </div>
          <CompactPagination page={1} pageSize={8} total={2} onPageChange={() => {}} />
        </SectionCard>
      </div>
    </div>
  );
}

function AdsAndSetupTab() {
  const [bingSite, setBingSite] = useState<string | null>(null);
  const [ga4Id, setGa4Id] = useState<string | null>('G-8X49K2M10P');
  const [clarityId, setClarityId] = useState<string | null>('prj_sns_992a');

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
      <div className="space-y-3 lg:col-span-7">
        <GoogleAdPreviewCard
          brandName="S&S Roofing & Construction"
          displayUrl="https://ssroofingtx.com › texarkana › roof-replacement"
          headlines={[
            'Texarkana Roof Replacement',
            '24/7 Live Storm Dispatch',
            'Licensed & Insured Roofers',
            'Free Roof Inspection Today',
          ]}
          descriptions={[
            'Same-day storm & hail inspections in Texarkana & ArkLaTex.',
            'Written itemized estimates with zero surprises. Call now.',
          ]}
          campaign="Texarkana · Replacement"
          adGroup="Roof Replacement"
          strength="Excellent"
          status="Enabled"
        />
        <GoogleAdPreviewCard
          brandName="S&S Roofing & Construction"
          displayUrl="https://ssroofingtx.com › tyler › hail-damage"
          headlines={[
            'Tyler Hail Damage Roofers',
            'We Stay With You On Claims',
            'Local East Texas Crew',
            'Fast Tarping & Repairs',
          ]}
          descriptions={[
            'Verified 4.9★ local roofer serving Tyler & Longview.',
            'Book your inspection in 60 seconds.',
          ]}
          campaign="Tyler-Longview · Storm"
          adGroup="Hail Damage"
          strength="Good"
          status="Enabled"
        />
      </div>

      <div className="lg:col-span-5">
        <SectionCard
          title="SetupStatusRow (Inline Edit)"
          description="Configured vs Missing — click Configure or Edit"
          flush
        >
          <div className="divide-y divide-[var(--cd-border)]">
            <SetupStatusRow
              label="Google Analytics (GA4)"
              value={ga4Id}
              hint="Connect GA4 property ID"
              onSave={setGa4Id}
            />
            <SetupStatusRow
              label="Microsoft Clarity"
              value={clarityId}
              hint="Connect Clarity project ID"
              onSave={setClarityId}
            />
            <SetupStatusRow
              label="Bing Webmaster Tools"
              value={bingSite}
              hint="Site not configured — add verified URL"
              placeholder="https://ssroofingtx.com"
              onSave={setBingSite}
            />
          </div>
        </SectionCard>
      </div>
    </div>
  );
}

function MetersAndOttoTab() {
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
      <SectionCard title="10-Pip MonteCarloBar & 90-Day TrackingTickBar">
        <div className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[12.5px]">
              <span className="text-[var(--cd-muted)]">S&amp;S Roofing (On pace)</span>
              <MonteCarloBar probPct={88} band="P50 18" />
            </div>
            <div className="flex items-center justify-between text-[12.5px]">
              <span className="text-[var(--cd-muted)]">Tyler Storm (Watch)</span>
              <MonteCarloBar probPct={58} band="P50 11" />
            </div>
            <div className="flex items-center justify-between text-[12.5px]">
              <span className="text-[var(--cd-muted)]">The 121 (Onboarding)</span>
              <MonteCarloBar probPct={22} band="P50 3" />
            </div>
          </div>
          <div className="border-t border-[var(--cd-border)] pt-3">
            <TrackingTickBar label="CallRail + GA4 Signal · 90d" uptime="99.4% verified" />
          </div>
        </div>
      </SectionCard>

      <div className="space-y-3">
        <SectionCard title="SopGateStepper (4-Step)">
          <SopGateStepper
            steps={[
              { label: 'Account & Pixel', status: 'done' },
              { label: 'CallRail Whisper', status: 'done' },
              { label: 'Proof Gate', status: 'current' },
              { label: 'Live Launch', status: 'pending' },
            ]}
          />
        </SectionCard>

        <OttoRecommendationCard
          title="Otto · Proposed Action"
          options={[
            {
              key: 'pause',
              body: 'Pause 4 broad storm terms on S&S Roofing saving $340/wk.',
              short: 'Pause 4 broad storm terms · -$340/wk',
              signal: 3,
              tone: 'var(--cd-emerald-fg)',
              label: 'High confidence',
              cta: 'Accept',
            },
            {
              key: 'hold',
              body: 'Hold bids until Jan 1 budget revert ($115 → $99/day).',
              short: 'Hold bids until Jan 1 revert',
              signal: 1,
              tone: 'var(--cd-amber-fg)',
              label: 'Hold',
              cta: 'Hold',
            },
          ]}
        />
      </div>
    </div>
  );
}

export function ComponentSheetView() {
  const [tab, setTab] = useState<SheetTab>('core');

  return (
    <div className="flex h-full flex-col gap-3 overflow-hidden p-4 md:p-6" data-testid="component-sheet-view">
      <SectionHeader
        title="Component Sheet"
        subtitle="Arc + CommandDesk primitives — tight 36px/12px density, content-hugging cards, zero dead space."
      />

      <div className="flex items-center gap-6 border-b border-[var(--cd-border)]">
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`-mb-px border-b-2 pb-2 text-[13px] transition-colors ${
                active
                  ? 'border-[var(--cd-accent)] font-semibold text-[var(--cd-text)]'
                  : 'border-transparent font-medium text-[var(--cd-muted)] hover:text-[var(--cd-text)]'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'core' && <CorePrimitivesTab />}
      {tab === 'ads_setup' && <AdsAndSetupTab />}
      {tab === 'meters' && <MetersAndOttoTab />}
    </div>
  );
}
