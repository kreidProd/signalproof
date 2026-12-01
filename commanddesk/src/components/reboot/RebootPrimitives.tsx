import type { ReactNode } from 'react';

export function formatUsd(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return `$${Math.round(val).toLocaleString()}`;
}

export function formatPct(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return `${Math.round(val)}%`;
}

export function formatCount(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return Math.round(val).toLocaleString();
}

export function MissingBadge() {
  return (
    <span className="inline-flex items-center rounded-md border border-[var(--cd-border)] bg-[var(--cd-hover)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--cd-muted)]">
      Unavailable
    </span>
  );
}

export function ModePill({ mode }: { mode: 'live' | 'local_fallback' | string }) {
  const isLive = mode === 'live';
  return (
    <span
      data-testid="reboot-mode-pill"
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
      style={{
        backgroundColor: isLive ? 'var(--cd-emerald-bg)' : 'var(--cd-amber-bg)',
        color: isLive ? 'var(--cd-emerald-fg)' : 'var(--cd-amber-fg)',
      }}
    >
      <span
        className="h-1.5 w-1.5 rounded-full"
        style={{ backgroundColor: isLive ? 'var(--cd-emerald-fg)' : 'var(--cd-amber-fg)' }}
      />
      {isLive ? 'Live Supabase' : 'Local Fallback'}
    </span>
  );
}

const HEALTH_STYLE: Record<string, { bg: string; fg: string }> = {
  'On pace': { bg: 'var(--cd-emerald-bg)', fg: 'var(--cd-emerald-fg)' },
  Behind: { bg: 'var(--cd-amber-bg)', fg: 'var(--cd-amber-fg)' },
  'At risk': { bg: 'var(--cd-red-bg, rgba(239,68,68,0.12))', fg: 'var(--cd-red-fg, #EF4444)' },
  Historical: { bg: 'var(--cd-hover)', fg: 'var(--cd-muted)' },
  Unavailable: { bg: 'var(--cd-hover)', fg: 'var(--cd-muted)' },
};

export function HealthPill({ health }: { health: string }) {
  const style = HEALTH_STYLE[health] ?? HEALTH_STYLE.Unavailable;
  return (
    <span
      className="inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold"
      style={{ backgroundColor: style.bg, color: style.fg }}
    >
      {health}
    </span>
  );
}

export function MonteCarloBar({ probPct, band }: { probPct: number; band: string }) {
  const clamped = Math.max(0, Math.min(100, Math.round(probPct)));
  const fill =
    clamped >= 75 ? '#10B981' : clamped >= 45 ? '#F59E0B' : '#EF4444';
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-[var(--cd-border)]">
        <div
          className="h-full rounded-full transition-all"
          style={{ width: `${clamped}%`, backgroundColor: fill }}
        />
      </div>
      <span className="font-mono text-[11.5px] tabular-nums text-[var(--cd-text)]">
        {clamped}%
      </span>
      <span className="text-[11px] text-[var(--cd-muted)]">{band}</span>
    </div>
  );
}

export function KpiCard({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4">
      <div className="text-[11.5px] font-medium text-[var(--cd-muted)]">{label}</div>
      <div className="mt-1.5 font-mono text-[24px] font-semibold tracking-tight tabular-nums text-[var(--cd-text)]">
        {value}
      </div>
      <div className="mt-1 text-[11.5px] text-[var(--cd-muted)]">{sub}</div>
    </div>
  );
}

export function SectionHeader({
  title,
  subtitle,
  right,
}: {
  title: string;
  subtitle: string;
  right?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cd-border)] pb-4">
      <div>
        <h1 className="text-[18px] font-semibold tracking-tight text-[var(--cd-text)]">{title}</h1>
        <p className="mt-0.5 text-[12.5px] text-[var(--cd-muted)]">{subtitle}</p>
      </div>
      {right ? <div className="flex items-center gap-2">{right}</div> : null}
    </div>
  );
}
