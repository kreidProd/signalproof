import type { ClarityPayload, Ga4Payload } from '../../types/domain';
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
      {connected ? 'Connected' : 'Unavailable'}
    </span>
  );
}

export function ClientAnalyticsCards({
  ga4,
  clarity,
}: {
  ga4: Ga4Payload;
  clarity: ClarityPayload;
}) {
  return (
    <div className="grid gap-4 lg:grid-cols-2" data-testid="client-analytics-cards">
      <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-[13.5px] font-semibold text-[var(--cd-text)]">Google Analytics (GA4)</h3>
            <div className="font-mono text-[11.5px] text-[var(--cd-muted)]">
              Property: {ga4.property_id ?? 'Not configured'}
            </div>
          </div>
          <StatusBadge connected={ga4.connected} />
        </div>
        <div className="text-[12px] text-[var(--cd-muted)]">{ga4.status_note}</div>
        <div className="grid grid-cols-3 gap-2 text-[12px]">
          <div className="rounded-lg border border-[var(--cd-border)] p-2.5">
            <div className="text-[11px] text-[var(--cd-muted)]">Sessions (30d)</div>
            <div className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums">{formatCount(ga4.sessions_30d)}</div>
          </div>
          <div className="rounded-lg border border-[var(--cd-border)] p-2.5">
            <div className="text-[11px] text-[var(--cd-muted)]">Users (30d)</div>
            <div className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums">{formatCount(ga4.users_30d)}</div>
          </div>
          <div className="rounded-lg border border-[var(--cd-border)] p-2.5">
            <div className="text-[11px] text-[var(--cd-muted)]">Conversions</div>
            <div className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums">{formatCount(ga4.conversions_30d)}</div>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-[13.5px] font-semibold text-[var(--cd-text)]">Microsoft Clarity</h3>
            <div className="font-mono text-[11.5px] text-[var(--cd-muted)]">
              Project: {clarity.project_id ?? 'Not configured'}
            </div>
          </div>
          <StatusBadge connected={clarity.connected} />
        </div>
        <div className="text-[12px] text-[var(--cd-muted)]">{clarity.status_note}</div>
        <div className="grid grid-cols-3 gap-2 text-[12px]">
          <div className="rounded-lg border border-[var(--cd-border)] p-2.5">
            <div className="text-[11px] text-[var(--cd-muted)]">Sessions (3d)</div>
            <div className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums">{formatCount(clarity.sessions_3d)}</div>
          </div>
          <div className="rounded-lg border border-[var(--cd-border)] p-2.5">
            <div className="text-[11px] text-[var(--cd-muted)]">Dead Clicks</div>
            <div className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums">{formatPct(clarity.dead_click_pct)}</div>
          </div>
          <div className="rounded-lg border border-[var(--cd-border)] p-2.5">
            <div className="text-[11px] text-[var(--cd-muted)]">Rage Clicks</div>
            <div className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums">{formatPct(clarity.rage_click_pct)}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
