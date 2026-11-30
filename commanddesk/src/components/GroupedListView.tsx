import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { IssueGroup } from '../lib/filterIssues';
import { useCommandStore } from '../store/useCommandStore';
import type { Issue, Label } from '../types/domain';
import { IssueStatusIcon, PriorityIcon } from './IssueStatusIcon';

const GROUP_WINDOW_SIZE = 80;

interface IssueRowProps {
  issue: Issue;
  selected: boolean;
  labelsById: Map<string, Label>;
  onSelect: (id: string) => void;
}

function IssueRow({ issue, selected, labelsById, onSelect }: IssueRowProps) {
  const visibleLabels = issue.labels.slice(0, 2);
  const extraCount = issue.labels.length - visibleLabels.length;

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
      className={`flex h-9 cursor-pointer items-center gap-2.5 border-b border-white/[0.06] px-4 text-[13px] transition-colors ${
        selected ? 'bg-[#1D1F24] text-[#F7F8F8]' : 'hover:bg-[#16171A] text-[#F7F8F8]'
      }`}
    >
      <PriorityIcon priority={issue.priority} />
      <span className="w-[74px] shrink-0 font-mono text-[12px] text-[#8A8F98]">{issue.identifier}</span>
      <IssueStatusIcon state={issue.state} />
      <span className="min-w-0 flex-1 truncate font-medium text-[#F7F8F8]">{issue.title}</span>

      {issue.needs_user_input && (
        <span className="shrink-0 rounded bg-[#5E6AD2]/20 px-1.5 py-0.5 text-[11px] font-medium text-[#A3ACEF]">
          Input
        </span>
      )}

      {visibleLabels.length > 0 && (
        <div className="flex shrink-0 items-center gap-1">
          {visibleLabels.map((lblKey) => {
            const lbl = labelsById.get(lblKey);
            const name = lbl?.name ?? lblKey;
            const color = lbl?.color ?? '#8A8F98';
            return (
              <span
                key={lblKey}
                className="flex items-center gap-1 rounded-full border border-white/[0.06] bg-[#16171A] px-2 py-0.5 text-[11px] text-[#8A8F98]"
              >
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: color }} />
                <span>{name}</span>
              </span>
            );
          })}
          {extraCount > 0 && (
            <span className="rounded-full border border-white/[0.06] bg-[#16171A] px-1.5 py-0.5 text-[11px] text-[#8A8F98]">
              +{extraCount}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

interface GroupedListViewProps {
  groups: IssueGroup[];
}

export function GroupedListView({ groups }: GroupedListViewProps) {
  const labels = useCommandStore((s) => s.labels);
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

  if (groups.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center text-[13px] text-[#8A8F98]">
        No matching issues.
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto bg-[#08090A]">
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
              className="sticky top-0 z-10 flex h-8 w-full items-center gap-2 border-b border-white/[0.06] bg-[#101113] px-4 text-left text-[12px] font-medium text-[#F7F8F8]"
            >
              {isCollapsed ? (
                <ChevronRight className="h-3.5 w-3.5 text-[#8A8F98]" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-[#8A8F98]" />
              )}
              <span>{group.label}</span>
              <span className="text-[#8A8F98]">{group.issues.length}</span>
            </button>

            {!isCollapsed && (
              <div>
                {visibleIssues.map((issue) => (
                  <IssueRow
                    key={issue.id}
                    issue={issue}
                    selected={issue.id === selectedIssueId}
                    labelsById={labelsById}
                    onSelect={(id) => void openDrawer(id)}
                  />
                ))}
                {hiddenCount > 0 && (
                  <div className="flex items-center justify-center border-b border-white/[0.06] py-2">
                    <button
                      type="button"
                      onClick={() => setExpandedLimits((prev) => ({ ...prev, [group.key]: true }))}
                      className="rounded border border-white/[0.06] bg-[#16171A] px-3 py-1 text-[12px] text-[#8A8F98] hover:text-[#F7F8F8]"
                    >
                      Show all ({hiddenCount} more)
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
