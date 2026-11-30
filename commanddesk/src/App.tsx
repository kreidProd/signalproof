import { useEffect, useMemo } from 'react';
import { AgentCommandCenter } from './components/AgentCommandCenter';
import { CommandPalette } from './components/CommandPalette';
import { GroupedListView } from './components/GroupedListView';
import { IssueDrawer } from './components/IssueDrawer';
import { KanbanBoard } from './components/KanbanBoard';
import { MilestonesTimeline, NewMilestoneModal } from './components/MilestonesTimeline';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { subscribeEvents } from './lib/api';
import { filterIssues, groupIssues } from './lib/filterIssues';
import { resolveShortcut, type ShortcutAction } from './lib/shortcuts';
import { useCommandStore } from './store/useCommandStore';
import type { Issue } from './types/domain';

function stepSelection(issues: Issue[], currentId: string | null, delta: 1 | -1): string | null {
  if (issues.length === 0) return null;
  if (!currentId) return issues[0].id;
  const idx = issues.findIndex((i) => i.id === currentId);
  if (idx < 0) return issues[0].id;
  const nextIdx = Math.max(0, Math.min(issues.length - 1, idx + delta));
  return issues[nextIdx].id;
}

export function App() {
  const issues = useCommandStore((s) => s.issues);
  const labels = useCommandStore((s) => s.labels);
  const milestones = useCommandStore((s) => s.milestones);
  const activeNav = useCommandStore((s) => s.activeNav);
  const viewMode = useCommandStore((s) => s.viewMode);
  const groupBy = useCommandStore((s) => s.groupBy);
  const filterQuery = useCommandStore((s) => s.filterQuery);
  const selectedIssueId = useCommandStore((s) => s.selectedIssueId);
  const drawerIssueId = useCommandStore((s) => s.drawerIssueId);
  const activeModal = useCommandStore((s) => s.activeModal);
  const toastMessage = useCommandStore((s) => s.toastMessage);
  const loading = useCommandStore((s) => s.loading);
  const errorMessage = useCommandStore((s) => s.errorMessage);

  const loadBootstrap = useCommandStore((s) => s.loadBootstrap);
  const setSelectedIssueId = useCommandStore((s) => s.setSelectedIssueId);
  const openDrawer = useCommandStore((s) => s.openDrawer);
  const closeDrawer = useCommandStore((s) => s.closeDrawer);
  const setActiveModal = useCommandStore((s) => s.setActiveModal);
  const toggleViewMode = useCommandStore((s) => s.toggleViewMode);
  const showToast = useCommandStore((s) => s.showToast);

  useEffect(() => {
    void loadBootstrap();
    const unsub = subscribeEvents(() => {
      void loadBootstrap(true);
    });
    return unsub;
  }, [loadBootstrap]);

  useEffect(() => {
    if (!toastMessage) return undefined;
    const timer = window.setTimeout(() => showToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toastMessage, showToast]);

  const filteredIssues = useMemo(
    () => filterIssues(issues, activeNav, filterQuery, labels),
    [issues, activeNav, filterQuery, labels],
  );

  const groupedIssues = useMemo(
    () => groupIssues(filteredIssues, groupBy, milestones),
    [filteredIssues, groupBy, milestones],
  );

  useEffect(() => {
    const handlers: Record<ShortcutAction, () => void> = {
      open_palette: () => setActiveModal(activeModal === 'palette' ? null : 'palette'),
      quick_create: () => setActiveModal('quick_create'),
      open_status_picker: () => setActiveModal('status_picker'),
      open_priority_picker: () => setActiveModal('priority_picker'),
      open_label_picker: () => setActiveModal('label_picker'),
      move_down: () => setSelectedIssueId(stepSelection(filteredIssues, selectedIssueId, 1)),
      move_up: () => setSelectedIssueId(stepSelection(filteredIssues, selectedIssueId, -1)),
      open_selected: () => {
        if (selectedIssueId) void openDrawer(selectedIssueId);
      },
      close_overlay: () => {
        if (activeModal) setActiveModal(null);
        else if (drawerIssueId) closeDrawer();
      },
      toggle_view: () => toggleViewMode(),
      focus_filter: () => {
        document.getElementById('instant-filter-input')?.focus();
      },
    };

    function onKeyDown(e: KeyboardEvent) {
      const action = resolveShortcut(e);
      if (!action) return;
      e.preventDefault();
      handlers[action]();
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeModal, closeDrawer, drawerIssueId, filteredIssues, openDrawer, selectedIssueId, setActiveModal, setSelectedIssueId, toggleViewMode]);

  function renderMainContent() {
    if (loading && issues.length === 0) {
      return (
        <div className="flex flex-1 items-center justify-center text-[13px] text-[#8A8F98]">
          Loading workspace...
        </div>
      );
    }
    if (errorMessage && issues.length === 0) {
      return (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 text-[13px] text-[#8A8F98]">
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={() => void loadBootstrap()}
            className="rounded bg-[#5E6AD2] px-3 py-1.5 text-[12px] text-[#F7F8F8]"
          >
            Retry
          </button>
        </div>
      );
    }
    if (activeNav === 'timeline') return <MilestonesTimeline />;
    if (activeNav === 'command_center') return <AgentCommandCenter />;
    if (viewMode === 'board') return <KanbanBoard issues={filteredIssues} />;
    return <GroupedListView groups={groupedIssues} />;
  }

  return (
    <div className="flex h-full w-full overflow-hidden bg-[#08090A] text-[#F7F8F8]">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopBar filteredCount={filteredIssues.length} />
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {renderMainContent()}
          <IssueDrawer />
        </div>
      </div>

      <CommandPalette />
      <NewMilestoneModal />

      {toastMessage && (
        <div className="fixed bottom-4 right-4 z-50 rounded-md border border-white/[0.08] bg-[#16171A] px-3 py-2 text-[12px] text-[#F7F8F8] shadow-xl">
          {toastMessage}
        </div>
      )}
    </div>
  );
}

export default App;
