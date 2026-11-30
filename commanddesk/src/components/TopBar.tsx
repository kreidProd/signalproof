import { LayoutGrid, List, Search, Sparkles } from 'lucide-react';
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
  const runAutoTriage = useCommandStore((s) => s.runAutoTriage);

  const isSpecialScreen = activeNav === 'timeline' || activeNav === 'command_center';

  return (
    <header className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-white/[0.06] bg-[#08090A] px-4">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <div className="relative flex w-full max-w-[320px] items-center">
          <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[#8A8F98]" />
          <input
            id="instant-filter-input"
            data-testid="instant-filter-input"
            type="text"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder="Filter issues... (/)"
            className="h-7 w-full rounded-md border border-white/[0.06] bg-[#16171A] pl-8 pr-3 text-[13px] text-[#F7F8F8] placeholder-[#8A8F98] outline-none focus:border-[#5E6AD2]"
          />
        </div>
        {!isSpecialScreen && (
          <span className="shrink-0 text-[12px] text-[#8A8F98]">{filteredCount} issues</span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <select
          data-testid="group-by-select"
          value={groupBy}
          onChange={(e) => setGroupBy(e.target.value as GroupByMode)}
          className="h-7 rounded-md border border-white/[0.06] bg-[#16171A] px-2 text-[12px] text-[#F7F8F8] outline-none focus:border-[#5E6AD2]"
        >
          <option value="status">Group: Status</option>
          <option value="milestone">Group: Milestone</option>
          <option value="priority">Group: Priority</option>
        </select>

        <button
          type="button"
          data-testid="btn-auto-triage"
          onClick={() => void runAutoTriage()}
          className="flex h-7 items-center gap-1.5 rounded-md border border-white/[0.06] bg-[#16171A] px-2.5 text-[12px] font-medium text-[#F7F8F8] hover:bg-[#1D1F24]"
        >
          <Sparkles className="h-3.5 w-3.5 text-[#5E6AD2]" />
          <span>Auto-Triage</span>
        </button>

        <div className="flex items-center rounded-md border border-white/[0.06] bg-[#16171A] p-0.5">
          <button
            type="button"
            data-testid="btn-view-list"
            onClick={() => setViewMode('list')}
            className={`flex h-6 items-center gap-1 rounded px-2 text-[12px] ${
              viewMode === 'list' ? 'bg-[#1D1F24] text-[#F7F8F8]' : 'text-[#8A8F98] hover:text-[#F7F8F8]'
            }`}
          >
            <List className="h-3.5 w-3.5" />
            <span>List</span>
          </button>
          <button
            type="button"
            data-testid="btn-view-board"
            onClick={() => setViewMode('board')}
            className={`flex h-6 items-center gap-1 rounded px-2 text-[12px] ${
              viewMode === 'board' ? 'bg-[#1D1F24] text-[#F7F8F8]' : 'text-[#8A8F98] hover:text-[#F7F8F8]'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            <span>Board</span>
          </button>
        </div>
      </div>
    </header>
  );
}
