import { useMemo, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { Calendar } from 'lucide-react';
import { STATE_LABELS, STATE_ORDER } from '../lib/filterIssues';
import { formatShortDate } from '../lib/milestoneDates';
import { useCommandStore } from '../store/useCommandStore';
import type { Issue, IssueState } from '../types/domain';
import { IssueStatusIcon, PriorityIcon, ProgressRing } from './IssueStatusIcon';

const COLUMN_WINDOW_SIZE = 40;

const STATE_PCT: Record<IssueState, number> = {
  backlog: 0,
  todo: 20,
  in_progress: 55,
  in_review: 85,
  blocked: 40,
  done: 100,
  canceled: 100,
};

interface KanbanCardProps {
  issue: Issue;
  onOpen: (id: string) => void;
}

function KanbanCardBody({ issue }: { issue: Issue }) {
  const pct = STATE_PCT[issue.state] ?? 0;
  const shortDate = issue.updated_at ? formatShortDate(issue.updated_at.slice(0, 10)) : 'Nov 30';

  return (
    <div className="space-y-3 rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4 text-[13px] shadow-[var(--cd-shadow-card)] transition-colors hover:border-[var(--cd-border-strong)]">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11.5px] font-medium text-[var(--cd-muted)]">{issue.identifier}</span>
        <PriorityIcon priority={issue.priority} size={14} />
      </div>
      <p className="line-clamp-2 text-[13.5px] font-medium leading-snug text-[var(--cd-text)]">{issue.title}</p>
      <div className="flex items-center justify-between gap-2 pt-1">
        <span className="flex items-center gap-1 text-[11.5px] text-[var(--cd-muted)]">
          <Calendar className="h-3.5 w-3.5" />
          <span>{shortDate}</span>
        </span>
        <div className="flex items-center gap-1.5">
          {issue.needs_user_input && (
            <span
              className="rounded-md px-2 py-0.5 text-[11px] font-semibold"
              style={{ backgroundColor: 'var(--cd-amber-bg)', color: 'var(--cd-amber-fg)' }}
            >
              Needs Input
            </span>
          )}
          <span className="flex items-center gap-1 rounded-md border border-[var(--cd-border)] bg-[var(--cd-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--cd-muted)]">
            <ProgressRing pct={pct} size={12} />
            <span>{pct}%</span>
          </span>
        </div>
      </div>
    </div>
  );
}

function DraggableKanbanCard({ issue, onOpen }: KanbanCardProps) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: issue.id,
    data: { state: issue.state },
  });

  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined;

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      data-testid={`kanban-card-${issue.identifier}`}
      onClick={() => onOpen(issue.id)}
      className={`cursor-grab active:cursor-grabbing ${isDragging ? 'opacity-40' : ''}`}
    >
      <KanbanCardBody issue={issue} />
    </div>
  );
}

interface KanbanColumnProps {
  state: IssueState;
  issues: Issue[];
  showAll: boolean;
  onShowMore: () => void;
  onOpen: (id: string) => void;
}

function KanbanColumn({ state, issues, showAll, onShowMore, onOpen }: KanbanColumnProps) {
  const { setNodeRef, isOver } = useDroppable({ id: state });
  const visible = showAll ? issues : issues.slice(0, COLUMN_WINDOW_SIZE);
  const remaining = issues.length - visible.length;

  return (
    <div
      ref={setNodeRef}
      data-testid={`kanban-column-${state}`}
      className={`flex h-full w-[292px] shrink-0 flex-col rounded-2xl border border-[var(--cd-border)] bg-[var(--cd-subtle)] transition-colors ${
        isOver ? 'border-[var(--cd-border-strong)] bg-[var(--cd-hover)]' : ''
      }`}
    >
      <div className="flex h-11 shrink-0 items-center gap-2 px-3.5">
        <IssueStatusIcon state={state} />
        <span className="text-[13px] font-semibold text-[var(--cd-text)]">{STATE_LABELS[state]}</span>
        <span className="ml-auto rounded-md bg-[var(--cd-surface)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--cd-muted)]">
          {issues.length}
        </span>
      </div>

      <div className="flex-1 space-y-2.5 overflow-y-auto p-2.5">
        {visible.map((issue) => (
          <DraggableKanbanCard key={issue.id} issue={issue} onOpen={onOpen} />
        ))}
        {remaining > 0 && (
          <button type="button" onClick={onShowMore} className="cd-btn-secondary w-full !h-9 text-[12.5px]">
            Show more ({remaining})
          </button>
        )}
      </div>
    </div>
  );
}

interface KanbanBoardProps {
  issues: Issue[];
}

export function KanbanBoard({ issues }: KanbanBoardProps) {
  const openDrawer = useCommandStore((s) => s.openDrawer);
  const updateIssueOptimistic = useCommandStore((s) => s.updateIssueOptimistic);

  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [expandedCols, setExpandedCols] = useState<Record<string, boolean>>({});

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 3 } }),
    useSensor(MouseSensor, { activationConstraint: { distance: 3 } }),
  );

  const byState = useMemo(() => {
    const map = new Map<IssueState, Issue[]>();
    for (const s of STATE_ORDER) map.set(s, []);
    for (const iss of issues) {
      map.get(iss.state)?.push(iss);
    }
    return map;
  }, [issues]);

  const activeIssue = useMemo(
    () => (activeDragId ? issues.find((i) => i.id === activeDragId) ?? null : null),
    [activeDragId, issues],
  );

  function handleDragStart(event: DragStartEvent) {
    setActiveDragId(String(event.active.id));
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveDragId(null);
    const overId = event.over?.id;
    if (!overId) return;
    const issueId = String(event.active.id);
    const nextState = String(overId) as IssueState;
    const current = issues.find((i) => i.id === issueId);
    if (!current || current.state === nextState) return;
    void updateIssueOptimistic(issueId, { state: nextState });
  }

  return (
    <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
      <div className="flex flex-1 min-w-0 gap-4 overflow-x-auto bg-[var(--cd-canvas)] p-5">
        {STATE_ORDER.map((state) => (
          <KanbanColumn
            key={state}
            state={state}
            issues={byState.get(state) ?? []}
            showAll={Boolean(expandedCols[state])}
            onShowMore={() => setExpandedCols((prev) => ({ ...prev, [state]: true }))}
            onOpen={(id) => void openDrawer(id)}
          />
        ))}
      </div>
      <DragOverlay>{activeIssue ? <KanbanCardBody issue={activeIssue} /> : null}</DragOverlay>
    </DndContext>
  );
}
