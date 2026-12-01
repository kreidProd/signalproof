import type { ClientActionItem, ClientOpsLanes } from '../../types/domain';

function LaneCard({
  title,
  accentClass,
  items,
  emptyText,
}: {
  title: string;
  accentClass: string;
  items: ClientActionItem[];
  emptyText: string;
}) {
  return (
    <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className={`text-[13px] font-semibold ${accentClass}`}>{title}</h3>
        <span className="rounded-full bg-[var(--cd-hover)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--cd-text)]">
          {items.length}
        </span>
      </div>
      {items.length === 0 ? (
        <div className="text-[12px] text-[var(--cd-muted)]">{emptyText}</div>
      ) : (
        <div className="divide-y divide-[var(--cd-border)]">
          {items.map((it) => (
            <div key={`${it.lane}-${it.id}`} className="py-2 text-[12px]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-[var(--cd-text)]">{it.title}</span>
                <span className="shrink-0 rounded bg-[var(--cd-hover)] px-1.5 py-0.5 text-[10.5px] text-[var(--cd-muted)]">
                  {it.lane}
                </span>
              </div>
              <div className="mt-0.5 text-[11.5px] text-[var(--cd-muted)]">{it.detail}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ClientOpsLanesPanel({ lanes }: { lanes: ClientOpsLanes }) {
  return (
    <div className="space-y-4" data-testid="client-ops-lanes">
      <div className="grid gap-4 lg:grid-cols-3">
        <LaneCard
          title="Needs Me"
          accentClass="text-amber-600 dark:text-amber-400"
          items={lanes.needs_me}
          emptyText="Nothing waiting on Kendall."
        />
        <LaneCard
          title="Blocked"
          accentClass="text-red-600 dark:text-red-400"
          items={lanes.blocked}
          emptyText="Zero blockers."
        />
        <LaneCard
          title="Doesn't Need Me"
          accentClass="text-emerald-600 dark:text-emerald-400"
          items={lanes.autonomous_no_me}
          emptyText="No autonomous items yet."
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <LaneCard
          title="What COO Is Doing"
          accentClass="text-[var(--cd-text)]"
          items={lanes.coo_doing}
          emptyText="No active COO agent runs."
        />
        <LaneCard
          title="What CRO Is Doing"
          accentClass="text-[var(--cd-text)]"
          items={lanes.cro_doing}
          emptyText="No CRO pipeline data."
        />
      </div>
    </div>
  );
}
