import { SetupStatusRow } from '@/components/arc';
import { t } from '@/config/labels';
import type { BingPayload, ClarityPayload, Ga4Payload } from '../../types/domain';
import { formatCount, formatPct } from './RebootPrimitives';

function StatusBadge({ connected }: { connected: boolean }) {
  return (
    <span
      className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
      style={{
        backgroundColor: connected ? 'var(--cd-emerald-bg)' : 'var(--cd-amber-bg)',
        color: connected ? 'var(--cd-emerald-fg)' : 'var(--cd-amber-fg)',
      }}
    >
      {connected ? t.analytics.connected : t.analytics.unavailable}
    </span>
  );
}

function Ga4Card({
  ga4,
  onConfigure,
}: {
  ga4: Ga4Payload;
  onConfigure?: (field: 'ga4_property_id', val: string) => void;
}) {
  return (
    <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-[13.5px] font-semibold text-[var(--cd-text)]">{t.analytics.ga4}</h3>
          <div className="font-mono text-[11.5px] text-[var(--cd-muted)]">
            Property: {ga4.property_id ?? t.analytics.notConfigured}
          </div>
        </div>
        <StatusBadge connected={ga4.connected} />
      </div>
      <div className="text-[12px] text-[var(--cd-muted)]">{ga4.status_note}</div>
      <div className="grid grid-cols-3 gap-2 text-[12px]">
        <div className="rounded-lg border border-[var(--cd-border)] p-2.5">
          <div className="text-[11px] text-[var(--cd-muted)]">{t.analytics.sessions30d}</div>
          <div className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums">{formatCount(ga4.sessions_30d)}</div>
        </div>
        <div className="rounded-lg border border-[var(--cd-border)] p-2.5">
          <div className="text-[11px] text-[var(--cd-muted)]">{t.analytics.users30d}</div>
          <div className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums">{formatCount(ga4.users_30d)}</div>
        </div>
        <div className="rounded-lg border border-[var(--cd-border)] p-2.5">
          <div className="text-[11px] text-[var(--cd-muted)]">{t.analytics.conversions}</div>
          <div className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums">{formatCount(ga4.conversions_30d)}</div>
        </div>
      </div>
      {onConfigure && (
        <div className="-mx-4 border-t border-[var(--cd-border)] pt-1">
          <SetupStatusRow
            label="GA4 Property ID"
            value={ga4.property_id}
            hint="Configure GA4 property (e.g. G-XXXX or numeric)"
            placeholder="G-XXXXXXXXXX"
            onSave={(v) => onConfigure('ga4_property_id', v)}
          />
        </div>
      )}
    </div>
  );
}

function ClarityCard({
  clarity,
  onConfigure,
}: {
  clarity: ClarityPayload;
  onConfigure?: (field: 'clarity_project_id', val: string) => void;
}) {
  return (
    <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-[13.5px] font-semibold text-[var(--cd-text)]">{t.analytics.clarity}</h3>
          <div className="font-mono text-[11.5px] text-[var(--cd-muted)]">
            Project: {clarity.project_id ?? t.analytics.notConfigured}
          </div>
        </div>
        <StatusBadge connected={clarity.connected} />
      </div>
      <div className="text-[12px] text-[var(--cd-muted)]">{clarity.status_note}</div>
      <div className="grid grid-cols-3 gap-2 text-[12px]">
        <div className="rounded-lg border border-[var(--cd-border)] p-2.5">
          <div className="text-[11px] text-[var(--cd-muted)]">{t.analytics.sessions3d}</div>
          <div className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums">{formatCount(clarity.sessions_3d)}</div>
        </div>
        <div className="rounded-lg border border-[var(--cd-border)] p-2.5">
          <div className="text-[11px] text-[var(--cd-muted)]">{t.analytics.deadClicks}</div>
          <div className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums">{formatPct(clarity.dead_click_pct)}</div>
        </div>
        <div className="rounded-lg border border-[var(--cd-border)] p-2.5">
          <div className="text-[11px] text-[var(--cd-muted)]">{t.analytics.rageClicks}</div>
          <div className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums">{formatPct(clarity.rage_click_pct)}</div>
        </div>
      </div>
      {onConfigure && (
        <div className="-mx-4 border-t border-[var(--cd-border)] pt-1">
          <SetupStatusRow
            label="Clarity Project ID"
            value={clarity.project_id}
            hint="Configure Microsoft Clarity project ID"
            placeholder="e.g. clr-sns-01"
            onSave={(v) => onConfigure('clarity_project_id', v)}
          />
        </div>
      )}
    </div>
  );
}

function BingCard({
  bing,
  onConfigure,
}: {
  bing: BingPayload;
  onConfigure?: (field: 'bing_site_url', val: string) => void;
}) {
  const {
    site_url: siteUrl = null,
    connected = false,
    status_note: statusNote,
    clicks_7d: clicks7d = null,
    impressions_7d: impressions7d = null,
    indexed_pages: indexedPages = null,
  } = bing ?? {};
  return (
    <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-[13.5px] font-semibold text-[var(--cd-text)]">{t.analytics.bing}</h3>
          <div className="font-mono text-[11.5px] text-[var(--cd-muted)] truncate max-w-[200px]">
            Site: {siteUrl ?? t.analytics.notConfigured}
          </div>
        </div>
        <StatusBadge connected={Boolean(connected)} />
      </div>
      <div className="text-[12px] text-[var(--cd-muted)]">{statusNote ?? t.analytics.unavailable}</div>
      <div className="grid grid-cols-3 gap-2 text-[12px]">
        <div className="rounded-lg border border-[var(--cd-border)] p-2.5">
          <div className="text-[11px] text-[var(--cd-muted)]">{t.analytics.clicks7d}</div>
          <div className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums">{formatCount(clicks7d)}</div>
        </div>
        <div className="rounded-lg border border-[var(--cd-border)] p-2.5">
          <div className="text-[11px] text-[var(--cd-muted)]">{t.analytics.impressions}</div>
          <div className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums">{formatCount(impressions7d)}</div>
        </div>
        <div className="rounded-lg border border-[var(--cd-border)] p-2.5">
          <div className="text-[11px] text-[var(--cd-muted)]">{t.analytics.trackedDays}</div>
          <div className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums">{formatCount(indexedPages)}</div>
        </div>
      </div>
      {onConfigure && (
        <div className="-mx-4 border-t border-[var(--cd-border)] pt-1">
          <SetupStatusRow
            label="Bing Site URL"
            value={siteUrl}
            hint="Verify site URL in Bing Webmaster Tools"
            placeholder="https://example.com/"
            onSave={(v) => onConfigure('bing_site_url', v)}
          />
        </div>
      )}
    </div>
  );
}

export function ClientAnalyticsCards({
  ga4,
  clarity,
  bing,
  onConfigure,
}: {
  ga4: Ga4Payload;
  clarity: ClarityPayload;
  bing: BingPayload;
  onConfigure?: (field: 'ga4_property_id' | 'clarity_project_id' | 'bing_site_url', val: string) => void;
}) {
  return (
    <div className="grid gap-4 lg:grid-cols-3" data-testid="client-analytics-cards">
      <Ga4Card ga4={ga4} onConfigure={onConfigure} />
      <ClarityCard clarity={clarity} onConfigure={onConfigure} />
      <BingCard bing={bing} onConfigure={onConfigure} />
    </div>
  );
}
