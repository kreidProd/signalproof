import { CheckCircle2, Clock, ShieldAlert, XCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { LoadingState } from '@/components/ui';
import { useCommandStore } from '../../store/useCommandStore';
import type { RebootApprovalItem } from '../../types/domain';
import { KpiCard, ModePill, PaginationBar, SectionHeader, formatClientName } from './RebootPrimitives';

const STATUS_FILTERS = ['All', 'Needs Kendall', 'Applied', 'Declined', 'Stale'] as const;

function formatApprovalPreview(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '—') return 'No preview';
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return trimmed;
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    const campaign =
      typeof parsed.campaign === 'string' ? [parsed.campaign.split('/').pop() ?? parsed.campaign] : [];
    const extras = ['term', 'match_type', 'bucket', 'description']
      .map((k) => (typeof parsed[k] === 'string' ? String(parsed[k]) : ''))
      .filter(Boolean);
    const parts = [...campaign, ...extras];
    return parts.length > 0 ? parts.join(' · ') : trimmed.slice(0, 90);
  } catch {
    return trimmed.slice(0, 90);
  }
}

function pillStyleFor(uiState: string): { bg: string; fg: string } {
  if (uiState === 'Needs Kendall') return { bg: 'var(--cd-amber-bg)', fg: 'var(--cd-amber-fg)' };
  if (uiState === 'Declined') return { bg: 'var(--cd-red-bg)', fg: 'var(--cd-red-fg)' };
  return { bg: 'var(--cd-emerald-bg)', fg: 'var(--cd-emerald-fg)' };
}

function ApprovalRow({
  apr,
  onDecide,
}: {
  apr: RebootApprovalItem;
  onDecide: (verdict: 'approve' | 'decline') => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const isPending = apr.ui_state === 'Needs Kendall';
  const pillStyle = pillStyleFor(apr.ui_state);

  return (
    <>
      <tr
        data-testid={`approval-card-${apr.id}`}
        className={`border-b border-[var(--cd-border)] ${isPending ? 'bg-amber-500/10' : ''}`}
      >
        <td className="px-4 py-2.5">
          <span
            className="inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium"
            style={{
              borderColor: `color-mix(in srgb, ${pillStyle.fg} 25%, transparent)`,
              backgroundColor: pillStyle.bg,
              color: pillStyle.fg,
            }}
          >
            {apr.ui_state}
          </span>
        </td>
        <td className="px-4 py-2.5">
          <div className="font-medium text-[var(--cd-text)]">{apr.explanation}</div>
          <div className="text-[11.5px] text-[var(--cd-muted)]">{formatApprovalPreview(apr.action_preview)}</div>
        </td>
        <td className="px-4 py-2.5 font-mono text-[12px] text-[var(--cd-muted)]">{apr.client_key}</td>
        <td className="px-4 py-2.5 font-mono text-[12px] text-[var(--cd-text)]">
          {apr.predicted_impact ?? apr.kind.replace(/_/g, ' ')}
        </td>
        <td className="px-4 py-2.5 text-right">
          <div className="inline-flex items-center gap-1.5">
            {isPending && (
              <>
                <button
                  type="button"
                  data-testid={`approve-btn-${apr.id}`}
                  onClick={() => onDecide('approve')}
                  className="inline-flex h-7 items-center whitespace-nowrap rounded-md bg-[var(--cd-cta-bg)] px-3 text-[12px] font-medium text-[var(--cd-cta-fg)] hover:opacity-90"
                >
                  Approve
                </button>
                <button
                  type="button"
                  onClick={() => onDecide('decline')}
                  className="inline-flex h-7 items-center whitespace-nowrap rounded-md border border-[var(--cd-border)] bg-[var(--cd-surface)] px-3 text-[12px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)]"
                >
                  Decline
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex h-7 items-center whitespace-nowrap rounded-md border border-[var(--cd-border)] bg-[var(--cd-surface)] px-3 text-[12px] font-medium text-[var(--cd-muted)] hover:bg-[var(--cd-hover)] hover:text-[var(--cd-text)]"
            >
              {expanded ? 'Hide' : 'Details'}
            </button>
          </div>
        </td>
      </tr>
      {expanded && (
        <tr className="border-b border-[var(--cd-border)] bg-[var(--cd-canvas)]">
          <td colSpan={5} className="px-4 py-2.5 text-[12px] text-[var(--cd-muted)]">
            Requested by: {apr.requested_by ?? 'agent'}
            {apr.decided_by ? ` · Decided by: ${apr.decided_by} (${apr.decided_at ?? ''})` : ''}
          </td>
        </tr>
      )}
    </>
  );
}

export function RebootApprovalsView() {
  const approvalsPayload = useCommandStore((s) => s.rebootApprovals);
  const approvals = approvalsPayload?.approvals ?? [];
  const overview = useCommandStore((s) => s.rebootOverview);
  const decideApproval = useCommandStore((s) => s.decideRebootApproval);
  const [statusFilter, setStatusFilter] = useState<(typeof STATUS_FILTERS)[number]>('All');
  const [page, setPage] = useState(1);

  const counts = useMemo(() => {
    const out: Record<string, number> = {
      All: approvals.length,
      'Needs Kendall': 0,
      Applied: 0,
      Declined: 0,
      Stale: 0,
    };
    for (const a of approvals) {
      out[a.ui_state] = (out[a.ui_state] ?? 0) + 1;
    }
    return out;
  }, [approvals]);

  const filtered = useMemo(
    () => (statusFilter === 'All' ? approvals : approvals.filter((a) => a.ui_state === statusFilter)),
    [approvals, statusFilter],
  );

  if (!overview && approvals.length === 0) {
    return <LoadingState labelKey="approvals" variant="page" size="md" className="flex-1" />;
  }

  return (
    <div className="flex h-full flex-col gap-4 overflow-hidden p-4 md:p-6" data-testid="reboot-approvals-view">
      <SectionHeader
        title="Approvals"
        subtitle="Owner-gated proposals · 1-tap approval queue for Reboot Ops."
        right={<ModePill mode={overview?.mode ?? 'live'} />}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          icon={CheckCircle2}
          iconTone="bg-[var(--cd-indigo-bg)] text-[var(--cd-accent)]"
          badge="Total"
          badgeTone="info"
          label="Total Requests"
          value={String(counts.All)}
          sub="All tracked proposals"
        />
        <KpiCard
          icon={Clock}
          iconTone="bg-[var(--cd-amber-bg)] text-[var(--cd-amber-fg)]"
          badge="Needs Kendall"
          badgeTone="warning"
          label="Waiting"
          value={String(counts['Needs Kendall'])}
          sub="1-tap owner sign-off"
        />
        <KpiCard
          icon={ShieldAlert}
          iconTone="bg-[var(--cd-emerald-bg)] text-[var(--cd-emerald-fg)]"
          badge="Applied"
          badgeTone="success"
          label="Approved"
          value={String(counts.Applied)}
          sub="Executed in Google Ads"
        />
        <KpiCard
          icon={XCircle}
          iconTone="bg-[var(--cd-red-bg)] text-[var(--cd-red-fg)]"
          badge="Blocked"
          badgeTone="error"
          label="Declined"
          value={String(counts.Declined)}
          sub="Held by owner"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {STATUS_FILTERS.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`h-8 rounded-lg px-3 text-[12px] font-medium transition-colors ${
                statusFilter === st
                  ? 'bg-[var(--cd-cta-bg)] text-[var(--cd-cta-fg)]'
                  : 'border border-[var(--cd-border)] bg-[var(--cd-surface)] text-[var(--cd-muted)] hover:bg-[var(--cd-hover)]'
              }`}
            >
              {st} ({counts[st] ?? 0})
            </button>
          ))}
        </div>
        {counts['Needs Kendall'] > 0 && (
          <button
            type="button"
            onClick={() => setStatusFilter('Needs Kendall')}
            className="inline-flex h-8 items-center rounded-lg bg-[var(--cd-cta-bg)] px-3.5 text-[12px] font-medium text-[var(--cd-cta-fg)] hover:opacity-90"
          >
            Review {counts['Needs Kendall']} Waiting
          </button>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col justify-between overflow-hidden rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] shadow-[var(--cd-shadow-card)]">
        <table className="w-full text-left text-[12.5px]">
          <thead>
            <tr className="border-b border-[var(--cd-border)] bg-[var(--cd-sidebar)] text-[11px] font-semibold uppercase tracking-wider text-[var(--cd-muted)]">
              <th className="px-4 py-2.5">Status</th>
              <th className="px-4 py-2.5">Request</th>
              <th className="px-4 py-2.5">Client</th>
              <th className="px-4 py-2.5">Impact</th>
              <th className="px-4 py-2.5 text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {filtered.slice((page - 1) * 6, page * 6).map((apr) => (
              <ApprovalRow
                key={apr.id}
                apr={{ ...apr, client_key: formatClientName(apr.client_key, apr.client_key) }}
                onDecide={(verdict) => void decideApproval(apr.id, apr.action_hash, verdict)}
              />
            ))}
          </tbody>
        </table>
        {filtered.length === 0 && (
          <div className="p-8 text-center text-[13px] text-[var(--cd-muted)]">
            No approvals in &ldquo;{statusFilter}&rdquo;.
          </div>
        )}
        <PaginationBar page={page} pageSize={6} total={filtered.length} onPageChange={setPage} />
      </div>
    </div>
  );
}
