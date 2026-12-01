import { useMemo, useState } from 'react';
import { useCommandStore } from '../../store/useCommandStore';
import type { RebootApprovalItem } from '../../types/domain';
import { ModePill, SectionHeader } from './RebootPrimitives';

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

function ApprovalCard({
  apr,
  onDecide,
}: {
  apr: RebootApprovalItem;
  onDecide: (verdict: 'approve' | 'decline') => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const isPending = apr.ui_state === 'Needs Kendall';

  return (
    <div
      data-testid={`approval-card-${apr.id}`}
      className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[12.5px] font-semibold text-[var(--cd-text)]">
            {apr.client_key}
          </span>
          <span className="rounded-md bg-[var(--cd-hover)] px-2.5 py-0.5 text-[11.5px] font-medium text-[var(--cd-muted)]">
            {apr.kind.replace(/_/g, ' ')}
          </span>
          <span
            className="rounded-md px-2.5 py-0.5 text-[11.5px] font-semibold"
            style={{
              backgroundColor: isPending ? 'var(--cd-amber-bg)' : 'var(--cd-emerald-bg)',
              color: isPending ? 'var(--cd-amber-fg)' : 'var(--cd-emerald-fg)',
            }}
          >
            {apr.ui_state}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {isPending && (
            <>
              <button
                type="button"
                data-testid={`approve-btn-${apr.id}`}
                onClick={() => onDecide('approve')}
                className="inline-flex h-9 items-center rounded-lg bg-[var(--cd-text)] px-4 text-[13px] font-semibold text-[var(--cd-surface)] hover:opacity-90"
              >
                Approve
              </button>
              <button
                type="button"
                onClick={() => onDecide('decline')}
                className="inline-flex h-9 items-center rounded-lg border border-[var(--cd-border)] bg-[var(--cd-surface)] px-4 text-[13px] font-semibold text-[var(--cd-text)] hover:bg-[var(--cd-hover)]"
              >
                Decline
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex h-9 items-center rounded-lg border border-[var(--cd-border)] px-3 text-[12.5px] font-medium text-[var(--cd-muted)] hover:bg-[var(--cd-hover)] hover:text-[var(--cd-text)]"
          >
            {expanded ? 'Hide details' : 'Details'}
          </button>
        </div>
      </div>

      <div className="text-[13.5px] font-medium text-[var(--cd-text)]">{apr.explanation}</div>
      <div className="flex flex-wrap items-center gap-3 text-[12px] text-[var(--cd-muted)]">
        <span>{formatApprovalPreview(apr.action_preview)}</span>
        {apr.predicted_impact ? <span>· Impact: {apr.predicted_impact}</span> : null}
      </div>

      {expanded && (
        <div className="rounded-lg border border-[var(--cd-border)] bg-[var(--cd-hover)] p-3 text-[12px] text-[var(--cd-muted)] space-y-1">
          <div>Requested by: {apr.requested_by ?? 'agent'}</div>
          {apr.decided_by && <div>Decided by: {apr.decided_by} ({apr.decided_at ?? ''})</div>}
          <div className="font-mono break-all">Raw: {apr.action_preview}</div>
          <div className="font-mono">Hash: {apr.action_hash}</div>
        </div>
      )}
    </div>
  );
}

export function RebootApprovalsView() {
  const data = useCommandStore((s) => s.rebootApprovals);
  const decideRebootApproval = useCommandStore((s) => s.decideRebootApproval);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [clientFilter, setClientFilter] = useState<string>('All');

  const clients = useMemo(() => {
    const keys = new Set((data?.approvals ?? []).map((a) => a.client_key).filter(Boolean));
    return ['All', ...Array.from(keys).sort()];
  }, [data]);

  const filteredApprovals = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.approvals ?? []).filter((apr) => {
      if (statusFilter !== 'All' && apr.ui_state !== statusFilter) return false;
      if (clientFilter !== 'All' && apr.client_key !== clientFilter) return false;
      if (!q) return true;
      return (
        apr.explanation.toLowerCase().includes(q) ||
        apr.kind.toLowerCase().includes(q) ||
        apr.client_key.toLowerCase().includes(q) ||
        apr.action_preview.toLowerCase().includes(q)
      );
    });
  }, [data, query, statusFilter, clientFilter]);

  if (!data) {
    return (
      <div className="flex flex-1 items-center justify-center text-[13px] text-[var(--cd-muted)]">
        Loading approvals & runs...
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 pb-20 md:p-6 space-y-5" data-testid="reboot-approvals-view">
      <SectionHeader
        title="Approvals & Agent Runs"
        subtitle="Filterable queue of proposals awaiting your decision."
        right={<ModePill mode={data.mode} />}
      />

      <div
        data-testid="approvals-filter-bar"
        className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-3"
      >
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search proposals, campaigns, keywords..."
          className="h-9 min-w-[210px] flex-1 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-bg)] px-3 text-[13px] text-[var(--cd-text)] placeholder:text-[var(--cd-muted)]"
        />
        <select
          value={clientFilter}
          onChange={(e) => setClientFilter(e.target.value)}
          className="h-9 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-bg)] px-3 text-[13px] text-[var(--cd-text)]"
        >
          {clients.map((c) => (
            <option key={c} value={c}>
              {c === 'All' ? 'All clients' : c}
            </option>
          ))}
        </select>
        <div className="flex flex-wrap items-center gap-1.5">
          {STATUS_FILTERS.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`h-9 rounded-lg px-3.5 text-[13px] font-medium transition-colors ${
                statusFilter === st
                  ? 'bg-[var(--cd-text)] text-[var(--cd-surface)]'
                  : 'border border-[var(--cd-border)] text-[var(--cd-muted)] hover:bg-[var(--cd-hover)]'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        {filteredApprovals.map((apr) => (
          <ApprovalCard
            key={apr.id}
            apr={apr}
            onDecide={(verdict) =>
              void decideRebootApproval(
                apr.id,
                apr.action_hash,
                verdict,
                verdict === 'decline' ? 'Declined in CommandDesk' : undefined,
              )
            }
          />
        ))}
        {filteredApprovals.length === 0 && (
          <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-6 text-center text-[13px] text-[var(--cd-muted)]">
            No approvals match this filter.
          </div>
        )}
      </div>

      <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4">
        <h2 className="text-[13.5px] font-semibold text-[var(--cd-text)]">Recent Agent Runs</h2>
        <div className="mt-3 divide-y divide-[var(--cd-border)]">
          {data.agent_runs.map((run) => (
            <div key={run.id} className="flex h-11 items-center justify-between gap-3 text-[12.5px]">
              <div className="flex items-center gap-2 truncate">
                <span className="font-mono font-medium text-[var(--cd-text)]">{run.agent_key}</span>
                <span className="text-[var(--cd-muted)]">{run.client_key ?? 'all'}</span>
                <span className="truncate text-[var(--cd-muted)]">{run.summary}</span>
              </div>
              <span className="rounded-md bg-[var(--cd-emerald-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--cd-emerald-fg)]">
                {run.status}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
