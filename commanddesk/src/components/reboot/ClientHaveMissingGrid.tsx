import { AlertCircle, CheckCircle2 } from 'lucide-react';
import type { CompletenessItem, HealthAudit } from '../../types/domain';

function AuditPill({ status }: { status: string }) {
  const isHealthy = status === 'Healthy';
  const isRisk = status === 'At Risk';
  return (
    <span
      className="rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold"
      style={{
        backgroundColor: isHealthy
          ? 'var(--cd-emerald-bg)'
          : isRisk
            ? 'rgba(239,68,68,0.12)'
            : 'var(--cd-amber-bg)',
        color: isHealthy
          ? 'var(--cd-emerald-fg)'
          : isRisk
            ? '#EF4444'
            : 'var(--cd-amber-fg)',
      }}
    >
      {status}
    </span>
  );
}

function ItemList({ items, emptyText }: { items: CompletenessItem[]; emptyText: string }) {
  if (items.length === 0) {
    return <div className="py-3 text-[12.5px] text-[var(--cd-muted)]">{emptyText}</div>;
  }
  return (
    <div className="divide-y divide-[var(--cd-border)]">
      {items.map((item) => (
        <div key={item.key} className="flex items-start justify-between gap-3 py-2.5 text-[12.5px]">
          <div className="flex items-start gap-2">
            {item.present ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
            )}
            <div>
              <div className="font-medium text-[var(--cd-text)]">{item.label}</div>
              <div className="text-[11px] text-[var(--cd-muted)]">
                {item.present ? item.value : item.action_hint}
              </div>
            </div>
          </div>
          <span className="shrink-0 rounded bg-[var(--cd-hover)] px-1.5 py-0.5 text-[10.5px] text-[var(--cd-muted)]">
            {item.category}
          </span>
        </div>
      ))}
    </div>
  );
}

export function ClientHaveMissingGrid({
  completeness,
  audit,
}: {
  completeness: CompletenessItem[];
  audit: HealthAudit;
}) {
  const have = completeness.filter((c) => c.present);
  const missing = completeness.filter((c) => !c.present);

  return (
    <div className="space-y-4" data-testid="client-have-missing-grid">
      <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="text-[13.5px] font-semibold text-[var(--cd-text)]">Health Audit</span>
          <AuditPill status={audit.overall_status} />
        </div>
        <div className="flex items-center gap-4 font-mono text-[12px] tabular-nums text-[var(--cd-muted)]">
          <span>Have: {audit.have_count}</span>
          <span>Missing: {audit.missing_count}</span>
          <span>Behind: {audit.behind_targets.length}</span>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4">
          <h3 className="text-[13px] font-semibold text-emerald-600 dark:text-emerald-400">
            What We Have ({have.length})
          </h3>
          <ItemList items={have} emptyText="No verified items yet." />
        </div>
        <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4">
          <h3 className="text-[13px] font-semibold text-amber-600 dark:text-amber-400">
            What We&apos;re Missing ({missing.length})
          </h3>
          <ItemList items={missing} emptyText="Nothing missing — 100% complete." />
        </div>
      </div>
    </div>
  );
}
