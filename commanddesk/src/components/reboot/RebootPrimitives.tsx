import { Bell, Check, type LucideIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useCommandStore } from '../../store/useCommandStore';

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
      className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
      style={{
        borderColor: isLive ? 'color-mix(in srgb, var(--cd-emerald-fg) 25%, transparent)' : 'color-mix(in srgb, var(--cd-amber-fg) 25%, transparent)',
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
  'At risk': { bg: 'var(--cd-red-bg)', fg: 'var(--cd-red-fg)' },
  Historical: { bg: 'var(--cd-hover)', fg: 'var(--cd-muted)' },
  Unavailable: { bg: 'var(--cd-hover)', fg: 'var(--cd-muted)' },
};

export function HealthPill({ health }: { health: string }) {
  const style = HEALTH_STYLE[health] ?? HEALTH_STYLE.Unavailable;
  return (
    <span
      className="inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
      style={{
        borderColor: `color-mix(in srgb, ${style.fg} 25%, transparent)`,
        backgroundColor: style.bg,
        color: style.fg,
      }}
    >
      {health}
    </span>
  );
}

export function MonteCarloBar({ probPct, band }: { probPct: number; band: string }) {
  const clamped = Math.max(0, Math.min(100, Math.round(probPct)));
  const filled = Math.round(clamped / 10);
  const fill =
    clamped >= 70 ? 'var(--cd-emerald-fg)' : clamped >= 50 ? 'var(--cd-amber-fg)' : 'var(--cd-red-fg)';
  return (
    <div className="flex items-center gap-2">
      <div className="flex items-center gap-0.5" aria-hidden="true">
        {Array.from({ length: 10 }).map((_, i) => (
          <span
            key={i}
            className="h-3 w-1 rounded-[2px]"
            style={{ backgroundColor: i < filled ? fill : 'var(--cd-border)' }}
          />
        ))}
      </div>
      <span className="font-mono text-[12px] font-medium tabular-nums text-[var(--cd-text)]">
        {clamped}%
      </span>
      {band && <span className="text-[11px] text-[var(--cd-muted)]">{band}</span>}
    </div>
  );
}

const BADGE_TONES = {
  success: { bg: 'var(--cd-emerald-bg)', fg: 'var(--cd-emerald-fg)' },
  info: { bg: 'var(--cd-indigo-bg)', fg: 'var(--cd-indigo-fg)' },
  warning: { bg: 'var(--cd-amber-bg)', fg: 'var(--cd-amber-fg)' },
  error: { bg: 'var(--cd-red-bg)', fg: 'var(--cd-red-fg)' },
  neutral: { bg: 'var(--cd-subtle)', fg: 'var(--cd-muted)' },
} as const;

export function KpiCard({
  label,
  value,
  sub,
  icon: Icon,
  iconTone = 'bg-[var(--cd-subtle)] text-[var(--cd-text)]',
  badge,
  badgeTone = 'neutral',
}: {
  label: string;
  value: string;
  sub: string;
  icon?: LucideIcon;
  iconTone?: string;
  badge?: string;
  badgeTone?: keyof typeof BADGE_TONES;
}) {
  const pill = BADGE_TONES[badgeTone];
  return (
    <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4 shadow-[var(--cd-shadow-card)]">
      {(Icon || badge) && (
        <div className="mb-3 flex items-center justify-between gap-2">
          {Icon ? (
            <div className={`flex h-8 w-8 items-center justify-center rounded-full ${iconTone}`}>
              <Icon className="h-4 w-4" strokeWidth={1.75} />
            </div>
          ) : (
            <span />
          )}
          {badge && (
            <span
              className="inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
              style={{
                borderColor: `color-mix(in srgb, ${pill.fg} 25%, transparent)`,
                backgroundColor: pill.bg,
                color: pill.fg,
              }}
            >
              {badge}
            </span>
          )}
        </div>
      )}
      <div className="text-[12px] font-medium text-[var(--cd-muted)]">{label}</div>
      <div className="mt-1 text-[24px] font-medium leading-tight tracking-tight tabular-nums text-[var(--cd-text)]">
        {value}
      </div>
      {sub && <div className="mt-1 text-[11.5px] text-[var(--cd-muted)]">{sub}</div>}
    </div>
  );
}

export function SopGateStepper({
  steps,
}: {
  steps: Array<{ label: string; status: 'done' | 'current' | 'pending' }>;
}) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {steps.map((step, i) => {
        const barColor =
          step.status === 'done'
            ? 'bg-[var(--cd-emerald-fg)]'
            : step.status === 'current'
              ? 'bg-[var(--cd-accent)]'
              : 'bg-[var(--cd-border)]';
        const dotClass =
          step.status === 'done'
            ? 'bg-[var(--cd-emerald-fg)] text-white'
            : step.status === 'current'
              ? 'bg-[var(--cd-accent)] text-white'
              : 'border border-[var(--cd-border)] bg-[var(--cd-subtle)] text-[var(--cd-muted)]';
        return (
          <div key={step.label} className="space-y-1.5">
            <div className={`h-1 w-full rounded-full ${barColor}`} />
            <div className="flex items-center gap-1.5">
              <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-medium ${dotClass}`}>
                {step.status === 'done' ? <Check className="h-2.5 w-2.5" strokeWidth={2.25} /> : i + 1}
              </span>
              <span
                className={`truncate text-[12px] ${
                  step.status === 'pending' ? 'text-[var(--cd-muted)]' : 'font-medium text-[var(--cd-text)]'
                }`}
              >
                {step.label}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function TrackingTickBar({
  label = 'CallRail + GA4 Signal · 90d',
  uptime = '99.4% verified',
  dips = [18, 33],
  inactiveFrom,
}: {
  label?: string;
  uptime?: string;
  dips?: number[];
  inactiveFrom?: number;
}) {
  const total = 48;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-[12px]">
        <span className="font-medium text-[var(--cd-muted)]">{label}</span>
        <span className="font-mono font-medium text-[var(--cd-emerald-fg)]">{uptime}</span>
      </div>
      <div className="flex items-center gap-[3px]" aria-hidden="true">
        {Array.from({ length: total }).map((_, i) => {
          const isInactive = inactiveFrom !== undefined && i >= inactiveFrom;
          const isDip = !isInactive && dips.includes(i);
          const color = isInactive
            ? 'bg-[var(--cd-border)]'
            : isDip
              ? 'bg-[var(--cd-amber-fg)]'
              : 'bg-[var(--cd-emerald-fg)]';
          return <span key={i} className={`h-4 w-[3px] flex-1 rounded-[1px] ${color}`} />;
        })}
      </div>
    </div>
  );
}

export function NeedsKendallBell() {
  const [open, setOpen] = useState(false);
  const approvalsPayload = useCommandStore((s) => s.rebootApprovals);
  const decide = useCommandStore((s) => s.decideRebootApproval);
  const setTab = useCommandStore((s) => s.setRebootTab);
  const pending = (approvalsPayload?.approvals ?? []).filter((a) => a.ui_state === 'Needs Kendall');

  return (
    <div className="relative">
      <button
        type="button"
        aria-label={`Approvals, ${pending.length} waiting`}
        onClick={() => setOpen((v) => !v)}
        className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--cd-border)] bg-[var(--cd-surface)] text-[var(--cd-text)] hover:bg-[var(--cd-hover)]"
      >
        <Bell className="h-4 w-4" strokeWidth={1.75} />
        {pending.length > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[var(--cd-accent)] text-[10px] font-semibold text-white">
            {pending.length}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Needs Kendall approvals"
          className="absolute right-0 top-11 z-40 w-[340px] rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-3 shadow-lg"
        >
          <div className="flex items-center justify-between border-b border-[var(--cd-border)] pb-2.5">
            <span className="text-[13px] font-semibold text-[var(--cd-text)]">Needs Kendall</span>
            <span
              className="rounded-full border px-2 py-0.5 text-[11px] font-medium"
              style={{
                borderColor: 'color-mix(in srgb, var(--cd-amber-fg) 25%, transparent)',
                backgroundColor: 'var(--cd-amber-bg)',
                color: 'var(--cd-amber-fg)',
              }}
            >
              {pending.length} waiting
            </span>
          </div>

          <div className="divide-y divide-[var(--cd-border)]">
            {pending.slice(0, 3).map((apr) => (
              <div key={apr.id} className="space-y-2 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[12.5px] font-semibold text-[var(--cd-text)]">
                    {apr.client_key}
                  </span>
                  <span className="font-mono text-[11px] text-[var(--cd-muted)]">
                    {apr.predicted_impact ?? apr.kind.replace(/_/g, ' ')}
                  </span>
                </div>
                <p className="line-clamp-2 text-[12px] text-[var(--cd-muted)]">{apr.explanation}</p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void decide(apr.id, apr.action_hash, 'approve')}
                    className="inline-flex h-7 items-center rounded-md bg-[var(--cd-cta-bg)] px-2.5 text-[12px] font-medium text-[var(--cd-cta-fg)] hover:opacity-90"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => void decide(apr.id, apr.action_hash, 'decline')}
                    className="inline-flex h-7 items-center rounded-md border border-[var(--cd-border)] bg-[var(--cd-surface)] px-2.5 text-[12px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)]"
                  >
                    Decline
                  </button>
                </div>
              </div>
            ))}
            {pending.length === 0 && (
              <div className="py-5 text-center text-[12px] text-[var(--cd-muted)]">
                All caught up — no approvals waiting.
              </div>
            )}
          </div>

          <div className="border-t border-[var(--cd-border)] pt-2 text-right">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setTab('approvals');
              }}
              className="text-[12px] font-medium text-[var(--cd-accent)] hover:opacity-80"
            >
              View all approvals →
            </button>
          </div>
        </div>
      )}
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
      <div className="flex flex-wrap items-center gap-2">
        {right}
        <NeedsKendallBell />
      </div>
    </div>
  );
}

export function formatClientName(clientId: string, displayName: string): string {
  if (clientId.toLowerCase() === 'paula-hartley-clayton' || displayName.toLowerCase().includes('paula hartley')) {
    return 'The 212';
  }
  return displayName;
}

export function cleanHint(text: string): string {
  return text.replace(/\s*or\s*GHL/gi, '').replace(/\bGHL\b/gi, 'Arc CRM').trim();
}

export function PaginationBar({
  page,
  pageSize,
  total,
  onPageChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (next: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const end = Math.min(total, safePage * pageSize);

  return (
    <div className="flex items-center justify-between border-t border-[var(--cd-border)] px-4 py-2.5 text-[12px] text-[var(--cd-muted)]">
      <span>
        Showing {start}–{end} of {total}
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
          className="inline-flex h-7 items-center rounded-md border border-[var(--cd-border)] bg-[var(--cd-surface)] px-2.5 text-[12px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)] disabled:opacity-40"
        >
          Prev
        </button>
        <span className="px-1.5 font-mono text-[11.5px] tabular-nums">
          {safePage}/{totalPages}
        </span>
        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
          className="inline-flex h-7 items-center rounded-md border border-[var(--cd-border)] bg-[var(--cd-surface)] px-2.5 text-[12px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)] disabled:opacity-40"
        >
          Next
        </button>
      </div>
    </div>
  );
}
