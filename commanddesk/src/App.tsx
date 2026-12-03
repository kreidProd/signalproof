import { Menu, X } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { AgentCommandCenter } from './components/AgentCommandCenter';
import { CloudAuthGate } from './components/CloudAuthGate';
import { LoadingState } from '@/components/ui';
import { CommandPalette } from './components/CommandPalette';
import { GroupedListView } from './components/GroupedListView';
import { IssueDrawer } from './components/IssueDrawer';
import { KanbanBoard } from './components/KanbanBoard';
import { MilestonesTimeline, NewMilestoneModal } from './components/MilestonesTimeline';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { RebootApprovalsView } from './components/reboot/RebootApprovalsView';
import { ComponentSheetView } from './components/reboot/ComponentSheetView';
import { PersistentOpsChat } from './components/reboot/PersistentOpsChat';
import { RebootClientProfile } from './components/reboot/RebootClientProfile';
import { RebootCooDesk } from './components/reboot/RebootCooDesk';
import { RebootCroDesk } from './components/reboot/RebootCroDesk';
import { RebootIntelView } from './components/reboot/RebootIntelView';
import { RebootMlOptimizerView } from './components/reboot/RebootMlOptimizerView';
import { RebootMonteCarloView } from './components/reboot/RebootMonteCarloView';
import { RebootOnboardingView } from './components/reboot/RebootOnboardingView';
import { RebootOverview } from './components/reboot/RebootOverview';
import { RebootSopView } from './components/reboot/RebootSopView';
import { subscribeEvents } from './lib/api';
import { filterIssues, groupIssues } from './lib/filterIssues';
import { resolveShortcut, type ShortcutAction } from './lib/shortcuts';
import { useCommandStore } from './store/useCommandStore';
import type { Issue, RebootTab } from './types/domain';

const MOBILE_REBOOT_TABS: { id: RebootTab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'client_profile', label: 'Profile' },
  { id: 'onboarding_tracking', label: 'Onboarding' },
  { id: 'ads_sop', label: 'Ads SOP' },
  { id: 'seo_sop', label: 'SEO SOP' },
  { id: 'coo', label: 'COO' },
  { id: 'cro', label: 'CRO' },
  { id: 'intel', label: 'Intel' },
  { id: 'moneyball', label: 'Monte Carlo' },
  { id: 'approvals', label: 'Approvals' },
];

function MobileRebootTabBar({
  activeTab,
  onSelect,
}: {
  activeTab: RebootTab;
  onSelect: (tab: RebootTab) => void;
}) {
  return (
    <div
      data-testid="mobile-reboot-tabs"
      className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[var(--cd-border)] bg-[var(--cd-surface)] px-3 py-2 md:hidden"
    >
      {MOBILE_REBOOT_TABS.map((t) => (
        <button
          key={t.id}
          type="button"
          data-testid={`mobile-tab-${t.id}`}
          onClick={() => onSelect(t.id)}
          className={`shrink-0 rounded-lg px-2.5 py-1 text-[12px] font-medium transition-colors ${
            activeTab === t.id
              ? 'bg-[var(--cd-selected)] text-[var(--cd-text)]'
              : 'text-[var(--cd-muted)] hover:bg-[var(--cd-hover)]'
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

const REBOOT_TAB_RENDERERS: Record<RebootTab, () => React.ReactNode> = {
  overview: () => <RebootOverview />,
  client_profile: () => <RebootClientProfile />,
  onboarding_tracking: () => <RebootOnboardingView />,
  ads_sop: () => <RebootSopView sopKind="ads" />,
  seo_sop: () => <RebootSopView sopKind="seo" />,
  coo: () => <RebootCooDesk />,
  cro: () => <RebootCroDesk />,
  intel: () => <RebootIntelView />,
  ml_optimizer: () => <RebootMlOptimizerView mode="optimizer" />,
  moneyball: () => <RebootMonteCarloView />,
  approvals: () => <RebootApprovalsView />,
  component_sheet: () => <ComponentSheetView />,
};

function renderRebootTab(tab: RebootTab) {
  return REBOOT_TAB_RENDERERS[tab]();
}

function stepSelection(issues: Issue[], currentId: string | null, delta: 1 | -1): string | null {
  if (issues.length === 0) return null;
  if (!currentId) return issues[0].id;
  const idx = issues.findIndex((i) => i.id === currentId);
  if (idx < 0) return issues[0].id;
  const nextIdx = Math.max(0, Math.min(issues.length - 1, idx + delta));
  return issues[nextIdx].id;
}

function MobileTopBar({
  isReboot,
  onOpenNav,
  onSwitchWorkspace,
}: {
  isReboot: boolean;
  onOpenNav: () => void;
  onSwitchWorkspace: (slug: 'signalproof' | 'reboot-ops') => void;
}) {
  return (
    <div
      data-testid="mobile-topbar"
      className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--cd-border)] bg-[var(--cd-sidebar)] px-3 md:hidden"
    >
      <button
        type="button"
        data-testid="mobile-menu-btn"
        onClick={onOpenNav}
        className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--cd-border)] bg-[var(--cd-surface)] text-[var(--cd-text)]"
        aria-label="Open menu"
      >
        <Menu className="h-4 w-4" />
      </button>
      <span className="text-[13.5px] font-semibold text-[var(--cd-text)]">
        {isReboot ? 'Reboot Ops' : 'SignalProof'}
      </span>
      <button
        type="button"
        onClick={() => onSwitchWorkspace(isReboot ? 'signalproof' : 'reboot-ops')}
        className="rounded-md border border-[var(--cd-border)] bg-[var(--cd-surface)] px-2 py-1 text-[11px] font-medium text-[var(--cd-text)]"
      >
        {isReboot ? 'SignalProof' : 'Reboot Ops'}
      </button>
    </div>
  );
}

function ResponsiveSidebar({
  mobileNavOpen,
  onClose,
}: {
  mobileNavOpen: boolean;
  onClose: () => void;
}) {
  return (
    <>
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 bg-black/40 md:hidden" onClick={onClose}>
          <button
            type="button"
            onClick={onClose}
            className="fixed right-3 top-3 z-50 flex h-8 w-8 items-center justify-center rounded-full bg-[var(--cd-surface)] text-[var(--cd-text)]"
            aria-label="Close menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      <div
        className={`fixed inset-y-0 left-0 z-50 h-full shrink-0 transition-transform md:static md:translate-x-0 ${
          mobileNavOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'
        }`}
      >
        <Sidebar />
      </div>
    </>
  );
}

export function App() {
  const projects = useCommandStore((s) => s.projects);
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
  const activeWorkspaceSlug = useCommandStore((s) => s.activeWorkspaceSlug);
  const rebootTab = useCommandStore((s) => s.rebootTab);
  const authRequired = useCommandStore((s) => s.authRequired);
  const mobileNavOpen = useCommandStore((s) => s.mobileNavOpen);

  const loadBootstrap = useCommandStore((s) => s.loadBootstrap);
  const loadRebootData = useCommandStore((s) => s.loadRebootData);
  const setAuthRequired = useCommandStore((s) => s.setAuthRequired);
  const setMobileNavOpen = useCommandStore((s) => s.setMobileNavOpen);
  const setWorkspaceSlug = useCommandStore((s) => s.setWorkspaceSlug);
  const setRebootTab = useCommandStore((s) => s.setRebootTab);
  const setSelectedIssueId = useCommandStore((s) => s.setSelectedIssueId);
  const openDrawer = useCommandStore((s) => s.openDrawer);
  const closeDrawer = useCommandStore((s) => s.closeDrawer);
  const setActiveModal = useCommandStore((s) => s.setActiveModal);
  const toggleViewMode = useCommandStore((s) => s.toggleViewMode);
  const showToast = useCommandStore((s) => s.showToast);

  useEffect(() => {
    void loadBootstrap();
    if (activeWorkspaceSlug === 'reboot-ops') {
      void loadRebootData();
    }
    const unsub = subscribeEvents(() => {
      void loadBootstrap(true);
      if (useCommandStore.getState().activeWorkspaceSlug === 'reboot-ops') {
        void loadRebootData();
      }
    });
    return unsub;
  }, [loadBootstrap, loadRebootData, activeWorkspaceSlug]);

  useEffect(() => {
    if (!toastMessage) return undefined;
    const timer = window.setTimeout(() => showToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toastMessage, showToast]);

  const signalProofIssues = useMemo(() => {
    const rebootIds = new Set(projects.filter((p) => p.workspace_id === 'ws-reboot').map((p) => p.id));
    return issues.filter((i) => !rebootIds.has(i.project_id));
  }, [issues, projects]);

  const filteredIssues = useMemo(
    () => filterIssues(signalProofIssues, activeNav, filterQuery, labels),
    [signalProofIssues, activeNav, filterQuery, labels],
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
      return <LoadingState labelKey="workspace" variant="page" size="lg" className="flex-1" />;
    }
    if (errorMessage && issues.length === 0) {
      return (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-[13px] text-[var(--cd-muted)]">
          <span>{errorMessage}</span>
          <button type="button" onClick={() => void loadBootstrap()} className="cd-btn-primary">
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

  if (authRequired) {
    return (
      <CloudAuthGate
        onSignedIn={() => {
          setAuthRequired(false);
          void loadBootstrap();
          if (activeWorkspaceSlug === 'reboot-ops') void loadRebootData();
        }}
      />
    );
  }

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--cd-canvas)] text-[var(--cd-text)] md:flex-row">
      <MobileTopBar
        isReboot={activeWorkspaceSlug === 'reboot-ops'}
        onOpenNav={() => setMobileNavOpen(true)}
        onSwitchWorkspace={setWorkspaceSlug}
      />
      {activeWorkspaceSlug === 'reboot-ops' && (
        <MobileRebootTabBar activeTab={rebootTab} onSelect={setRebootTab} />
      )}
      <ResponsiveSidebar mobileNavOpen={mobileNavOpen} onClose={() => setMobileNavOpen(false)} />
      {activeWorkspaceSlug === 'reboot-ops' ? (
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden pb-14">
          {renderRebootTab(rebootTab)}
        </div>
      ) : (
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <TopBar filteredCount={filteredIssues.length} />
          <div className="flex min-h-0 flex-1 overflow-hidden">
            {renderMainContent()}
            <IssueDrawer />
          </div>
        </div>
      )}

      <CommandPalette />
      <NewMilestoneModal />
      {activeWorkspaceSlug === 'reboot-ops' && <PersistentOpsChat />}

      {toastMessage && (
        <div className="cd-card fixed bottom-18 right-4 z-50 px-3.5 py-2.5 text-[12.5px] font-medium text-[var(--cd-text)] shadow-xl">
          {toastMessage}
        </div>
      )}
    </div>
  );
}

export default App;
