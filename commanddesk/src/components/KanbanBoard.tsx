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
import { STATE_LABELS, STATE_ORDER } from '../lib/filterIssues';
import { useCommandStore } from '../store/useCommandStore';
import type { Issue, IssueState } from '../types/domain';
import { IssueStatusIcon, PriorityIcon } from './IssueStatusIcon';

const COLUMN_WINDOW_SIZE = 40;

interface KanbanCardProps {
  issue: Issue;
  onOpen: (id: string) => void;
}

function KanbanCardBody({ issue }: { issue: Issue }) {
  return (
    <div className="space-y-2.5 rounded-lg border border-white/[0.08] bg-[#15161B] p-3.5 text-[13px] shadow-[0_1px_2px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.04)] transition-colors hover:border-white/[0.16] hover:bg-[#191B22]">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11.5px] text-[#8A8F98]">{issue.identifier}</span>
        <PriorityIcon priority={issue.priority} size={14} />
      </div>
      <p className="line-clamp-2 text-[13px] font-medium leading-snug text-[#F7F8F8]">{issue.title}</p>
      {issue.needs_user_input && (
        <span className="inline-block rounded-md bg-[#1E223D] px-2 py-0.5 text-[11.5px] font-medium text-[#B8C0FF]">
          Needs Input
        </span>
      )}
    </div>
  );
}

function DraggableKanbanCard({ issue, onOpen }: KanbanCardProps) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: issue.id,
    data: { state: issue.state },
  });

  const style = transform
    ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` }
    : undefined;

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
      className={`flex h-full w-[288px] shrink-0 flex-col rounded-xl border border-white/[0.07] bg-[#0E0F12] transition-colors ${
        isOver ? 'border-[#5E6AD2]/60 bg-[#16171A]/70' : ''
      }`}
    >
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-white/[0.06] px-3.5">
        <IssueStatusIcon state={state} />
        <span className="text-[13px] font-medium text-[#F7F8F8]">{STATE_LABELS[state]}</span>
        <span className="ml-auto rounded-md bg-[#16171A] px-2 py-0.5 text-[11.5px] text-[#8A8F98]">{issues.length}</span>
      </div>

      <div className="flex-1 space-y-2.5 overflow-y-auto p-2.5">
        {visible.map((issue) => (
          <DraggableKanbanCard key={issue.id} issue={issue} onOpen={onOpen} />
        ))}
        {remaining > 0 && (
          <button
            type="button"
            onClick={onShowMore}
            className="cd-btn-secondary w-full !h-9 text-[12.5px]"
          >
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
    const { active, over } = event;
    if (!over) return;
    const targetState = over.id as IssueState;
    const issue = issues.find((i) => i.id === String(active.id));
    if (issue && issue.state !== targetState) {
      void updateIssueOptimistic(issue.id, { state: targetState });
    }
  }

  return (
    <div className="flex flex-1 min-w-0 overflow-x-auto bg-[#08090A] p-3">
      <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
        <div className="flex h-full gap-3">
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
    </div>
  );
}
