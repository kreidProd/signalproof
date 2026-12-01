import { useCommandStore } from '../../store/useCommandStore';
import { ModePill, SectionHeader } from './RebootPrimitives';

export function RebootApprovalsView() {
  const data = useCommandStore((s) => s.rebootApprovals);
  const decideRebootApproval = useCommandStore((s) => s.decideRebootApproval);

  if (!data) {
    return (
      <div className="flex flex-1 items-center justify-center text-[13px] text-[var(--cd-muted)]">
        Loading approvals & runs...
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 pb-8 md:p-6 space-y-6" data-testid="reboot-approvals-view">
      <SectionHeader
        title="Approvals & Agent Runs"
        subtitle="Owner-gated proposals: Approve/Decline writes only to public.approvals with action_hash concurrency guard."
        right={<ModePill mode={data.mode} />}
      />

      <div className="space-y-3">
        {data.approvals.map((apr) => {
          const isPending = apr.ui_state === 'Needs Kendall';
          return (
            <div
              key={apr.id}
              data-testid={`approval-card-${apr.id}`}
              className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[12px] font-semibold text-[var(--cd-text)]">
                    {apr.client_key}
                  </span>
                  <span className="rounded-md bg-[var(--cd-hover)] px-2 py-0.5 text-[11px] font-medium text-[var(--cd-muted)]">
                    {apr.kind}
                  </span>
                  <span
                    className="rounded-md px-2 py-0.5 text-[11px] font-semibold"
                    style={{
                      backgroundColor: isPending ? 'var(--cd-amber-bg)' : 'var(--cd-emerald-bg)',
                      color: isPending ? 'var(--cd-amber-fg)' : 'var(--cd-emerald-fg)',
                    }}
                  >
                    {apr.ui_state}
                  </span>
                </div>

                {isPending && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-testid={`approve-btn-${apr.id}`}
                      onClick={() => void decideRebootApproval(apr.id, apr.action_hash, 'approve')}
                      className="cd-btn-primary text-[12px]"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void decideRebootApproval(apr.id, apr.action_hash, 'decline', 'Declined in CommandDesk')
                      }
                      className="cd-btn-secondary text-[12px]"
                    >
                      Decline
                    </button>
                  </div>
                )}
              </div>

              <div className="text-[13px] text-[var(--cd-text)]">{apr.explanation}</div>
              <div className="flex flex-wrap items-center gap-4 text-[11.5px] text-[var(--cd-muted)]">
                <span>Preview: {apr.action_preview}</span>
                {apr.predicted_impact ? <span>Impact: {apr.predicted_impact}</span> : null}
                <span className="font-mono">hash:{apr.action_hash.slice(0, 14)}</span>
              </div>
            </div>
          );
        })}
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
