import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { IssueGroup } from '../lib/filterIssues';
import { formatShortDate } from '../lib/milestoneDates';
import { useCommandStore } from '../store/useCommandStore';
import type { Issue, IssueState, Label } from '../types/domain';
import { IssueStatusIcon, PriorityIcon } from './IssueStatusIcon';

const GROUP_WINDOW_SIZE = 80;

interface IssueRowProps {
  issue: Issue;
  selected: boolean;
  labelsById: Map<string, Label>;
  milestoneName: string | null;
  onSelect: (id: string) => void;
}

function IssueRow({ issue, selected, labelsById, milestoneName, onSelect }: IssueRowProps) {
  const visibleLabels = issue.labels.slice(0, 2);
  const extraCount = issue.labels.length - visibleLabels.length;
  const shortDate = issue.updated_at ? formatShortDate(issue.updated_at.slice(0, 10)) : '';

  return (
    <div
      role="button"
      tabIndex={0}
      data-testid={`issue-row-${issue.identifier}`}
      data-selected={selected ? 'true' : 'false'}
      data-state={issue.state}
      data-priority={String(issue.priority)}
      onClick={() => onSelect(issue.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(issue.id);
        }
      }}
      className={`flex h-11 cursor-pointer items-center gap-3 border-b border-[var(--cd-border)] px-5 text-[13px] transition-colors ${
        selected
          ? 'bg-[var(--cd-selected)] text-[var(--cd-text)] shadow-[inset_2px_0_0_var(--cd-cta-bg)]'
          : 'bg-[var(--cd-surface)] text-[var(--cd-text)] hover:bg-[var(--cd-hover)]'
      }`}
    >
      <PriorityIcon priority={issue.priority} />
      <span className="w-[76px] shrink-0 font-mono text-[12px] text-[var(--cd-muted)]">{issue.identifier}</span>
      <IssueStatusIcon state={issue.state} />
      <span className="min-w-0 flex-1 truncate font-medium text-[var(--cd-text)]">{issue.title}</span>

      <div className="flex shrink-0 items-center gap-2">
        {issue.needs_user_input && (
          <span
            className="rounded-md px-2 py-0.5 text-[11.5px] font-medium"
            style={{ backgroundColor: 'var(--cd-amber-bg)', color: 'var(--cd-amber-fg)' }}
          >
            Input
          </span>
        )}

        {visibleLabels.map((lblKey) => {
          const lbl = labelsById.get(lblKey);
          const name = lbl?.name ?? lblKey;
          const color = lbl?.color ?? '#6B7280';
          return (
            <span
              key={lblKey}
              className="flex items-center gap-1.5 rounded-full border border-[var(--cd-border)] bg-[var(--cd-subtle)] px-2.5 py-0.5 text-[11.5px] font-medium text-[var(--cd-text)]"
            >
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: color }} />
              <span>{name}</span>
            </span>
          );
        })}

        {extraCount > 0 && (
          <span className="rounded-full border border-[var(--cd-border)] bg-[var(--cd-subtle)] px-2 py-0.5 text-[11.5px] text-[var(--cd-muted)]">
            +{extraCount}
          </span>
        )}

        {milestoneName && (
          <span className="hidden sm:inline-flex max-w-[128px] truncate rounded-md border border-[var(--cd-border)] bg-[var(--cd-subtle)] px-2 py-0.5 text-[11.5px] text-[var(--cd-muted)]">
            {milestoneName}
          </span>
        )}

        {shortDate && (
          <span className="hidden md:inline-block w-[48px] text-right text-[12px] text-[var(--cd-muted)]">
            {shortDate}
          </span>
        )}
      </div>
    </div>
  );
}

interface GroupedListViewProps {
  groups: IssueGroup[];
}

export function GroupedListView({ groups }: GroupedListViewProps) {
  const labels = useCommandStore((s) => s.labels);
  const milestones = useCommandStore((s) => s.milestones);
  const groupBy = useCommandStore((s) => s.groupBy);
  const selectedIssueId = useCommandStore((s) => s.selectedIssueId);
  const openDrawer = useCommandStore((s) => s.openDrawer);

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [expandedLimits, setExpandedLimits] = useState<Record<string, boolean>>({});

  const labelsById = useMemo(() => {
    const map = new Map<string, Label>();
    for (const lbl of labels) {
      map.set(lbl.id, lbl);
      map.set(lbl.name, lbl);
    }
    return map;
  }, [labels]);

  const milestonesById = useMemo(() => {
    const map = new Map<string, string>();
    for (const ms of milestones) map.set(ms.id, ms.name);
    return map;
  }, [milestones]);

  if (groups.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center bg-[var(--cd-canvas)] text-[13px] text-[var(--cd-muted)]">
        No matching issues.
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto bg-[var(--cd-canvas)]">
      {groups.map((group) => {
        const isCollapsed = Boolean(collapsed[group.key]);
        const showAll = Boolean(expandedLimits[group.key]);
        const visibleIssues = showAll ? group.issues : group.issues.slice(0, GROUP_WINDOW_SIZE);
        const hiddenCount = group.issues.length - visibleIssues.length;

        return (
          <section key={group.key}>
            <button
              type="button"
              onClick={() => setCollapsed((prev) => ({ ...prev, [group.key]: !prev[group.key] }))}
              className="sticky top-0 z-10 flex h-10 w-full items-center gap-2.5 border-b border-[var(--cd-border)] bg-[var(--cd-sidebar)] px-5 text-left text-[13px] font-medium text-[var(--cd-text)]"
            >
              {isCollapsed ? (
                <ChevronRight className="h-4 w-4 text-[var(--cd-muted)]" />
              ) : (
                <ChevronDown className="h-4 w-4 text-[var(--cd-muted)]" />
              )}
              {groupBy === 'status' && <IssueStatusIcon state={group.key as IssueState} />}
              <span>{group.label}</span>
              <span className="rounded-md bg-[var(--cd-subtle)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--cd-muted)]">
                {group.issues.length}
              </span>
            </button>

            {!isCollapsed && (
              <div>
                {visibleIssues.map((issue) => (
                  <IssueRow
                    key={issue.id}
                    issue={issue}
                    selected={selectedIssueId === issue.id}
                    labelsById={labelsById}
                    milestoneName={issue.milestone_id ? milestonesById.get(issue.milestone_id) ?? null : null}
                    onSelect={(id) => void openDrawer(id)}
                  />
                ))}
                {hiddenCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setExpandedLimits((prev) => ({ ...prev, [group.key]: true }))}
                    className="flex h-10 w-full items-center justify-center border-b border-[var(--cd-border)] bg-[var(--cd-sidebar)] text-[13px] font-medium text-[var(--cd-muted)] hover:text-[var(--cd-text)]"
                  >
                    Show all {group.issues.length} issues ({hiddenCount} more)
                  </button>
                )}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
