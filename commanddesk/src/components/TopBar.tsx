import { LayoutGrid, List, Plus, Search, Sparkles } from 'lucide-react';
import type { GroupByMode } from '../lib/filterIssues';
import { useCommandStore } from '../store/useCommandStore';

interface TopBarProps {
  filteredCount: number;
}

export function TopBar({ filteredCount }: TopBarProps) {
  const activeNav = useCommandStore((s) => s.activeNav);
  const filterQuery = useCommandStore((s) => s.filterQuery);
  const setFilterQuery = useCommandStore((s) => s.setFilterQuery);
  const groupBy = useCommandStore((s) => s.groupBy);
  const setGroupBy = useCommandStore((s) => s.setGroupBy);
  const viewMode = useCommandStore((s) => s.viewMode);
  const setViewMode = useCommandStore((s) => s.setViewMode);
  const setActiveModal = useCommandStore((s) => s.setActiveModal);
  const runAutoTriage = useCommandStore((s) => s.runAutoTriage);

  const isSpecialScreen = activeNav === 'timeline' || activeNav === 'command_center';

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-white/[0.07] bg-[#0A0B0D] px-5">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div className="relative flex w-full max-w-[340px] items-center">
          <Search className="pointer-events-none absolute left-3 h-4 w-4 text-[#8A8F98]" />
          <input
            id="instant-filter-input"
            data-testid="instant-filter-input"
            type="text"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder="Filter issues..."
            className="h-9 w-full rounded-lg border border-white/[0.09] bg-[#141519] pl-9 pr-9 text-[13px] text-[#F7F8F8] placeholder-[#8A8F98] outline-none transition-colors focus:border-[#5E6AD2]"
          />
          <kbd className="pointer-events-none absolute right-2.5 rounded bg-[#101113] px-1.5 py-0.5 text-[11px] text-[#8A8F98]">
            /
          </kbd>
        </div>
        {!isSpecialScreen && (
          <span className="shrink-0 rounded-md bg-[#141519] px-2.5 py-1 text-[12px] font-medium text-[#8A8F98]">
            {filteredCount} issues
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        <select
          data-testid="group-by-select"
          value={groupBy}
          onChange={(e) => setGroupBy(e.target.value as GroupByMode)}
          className="h-9 rounded-lg border border-white/[0.09] bg-[#16171A] px-3 text-[13px] font-medium text-[#F7F8F8] outline-none focus:border-[#5E6AD2]"
        >
          <option value="status">Group: Status</option>
          <option value="milestone">Group: Milestone</option>
          <option value="priority">Group: Priority</option>
        </select>

        <button
          type="button"
          data-testid="btn-auto-triage"
          onClick={() => void runAutoTriage()}
          className="cd-btn-secondary flex items-center gap-2"
        >
          <Sparkles className="h-4 w-4 text-[#7D87E8]" />
          <span>Auto-Triage</span>
        </button>

        <div className="flex h-9 items-center rounded-lg border border-white/[0.08] bg-[#121317] p-0.5">
          <button
            type="button"
            data-testid="btn-view-list"
            onClick={() => setViewMode('list')}
            className={`flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium transition-colors ${
              viewMode === 'list'
                ? 'bg-[#1E2027] text-[#F7F8F8] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                : 'text-[#8A8F98] hover:text-[#F7F8F8]'
            }`}
          >
            <List className="h-3.5 w-3.5" />
            <span>List</span>
          </button>
          <button
            type="button"
            data-testid="btn-view-board"
            onClick={() => setViewMode('board')}
            className={`flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium transition-colors ${
              viewMode === 'board'
                ? 'bg-[#1E2027] text-[#F7F8F8] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                : 'text-[#8A8F98] hover:text-[#F7F8F8]'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            <span>Board</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setActiveModal('quick_create')}
          className="cd-btn-primary hidden md:flex items-center gap-1.5"
        >
          <Plus className="h-4 w-4" />
          <span>New Issue</span>
        </button>
      </div>
    </header>
  );
}
