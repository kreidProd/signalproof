import { useState } from 'react';
import {
  Activity,
  AlertCircle,
  Briefcase,
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Eye,
  FlaskConical,
  Globe,
  HardHat,
  Inbox,
  Layers,
  LayoutGrid,
  LineChart,
  Megaphone,
  Moon,
  Plus,
  Radar,
  Search,
  SquarePen,
  Sun,
  Users,
} from 'lucide-react';
import type { NavFilter } from '../lib/filterIssues';
import { useCommandStore } from '../store/useCommandStore';
import type { Milestone, Project, RebootTab } from '../types/domain';
import { ProgressRing } from './IssueStatusIcon';

interface SmartNavItem {
  id: NavFilter;
  testId: string;
  label: string;
  icon: typeof Layers;
}

const SMART_VIEWS: SmartNavItem[] = [
  { id: 'all', testId: 'nav-all', label: 'All Issues', icon: Layers },
  { id: 'needs_input', testId: 'nav-needs-input', label: 'Needs Input', icon: Inbox },
  { id: 'blocked', testId: 'nav-blocked', label: 'Blocked', icon: AlertCircle },
  { id: 'in_review', testId: 'nav-in-review', label: 'In Review', icon: Eye },
  { id: 'timeline', testId: 'nav-timeline', label: 'Milestones', icon: CalendarRange },
  { id: 'command_center', testId: 'nav-command-center', label: 'Agent Command', icon: Activity },
];

const REBOOT_GROUPS: { group: string; items: { id: RebootTab; label: string; icon: typeof Layers }[] }[] = [
  {
    group: 'COMMAND',
    items: [
      { id: 'overview', label: 'Overview', icon: LayoutGrid },
      { id: 'seo_sop', label: 'SEO / GEO SOP', icon: Globe },
      { id: 'ads_sop', label: 'Google Ads SOP', icon: Megaphone },
      { id: 'approvals', label: 'Approvals', icon: CheckCircle2 },
    ],
  },
  {
    group: 'CLIENTS',
    items: [
      { id: 'client_profile', label: 'Client Profiles', icon: Users },
      { id: 'onboarding_tracking', label: 'Onboarding & Tracking', icon: Activity },
    ],
  },
  {
    group: 'DESKS & AI',
    items: [
      { id: 'intel', label: 'Intel & Research', icon: Radar },
      { id: 'coo', label: 'COO Desk', icon: Briefcase },
      { id: 'cro', label: 'CRO Desk', icon: FlaskConical },
      { id: 'ml_optimizer', label: 'ML Optimizer', icon: HardHat },
      { id: 'moneyball', label: 'Monte Carlo', icon: LineChart },
      { id: 'component_sheet', label: 'Component Sheet', icon: Layers },
    ],
  },
];

function RebootNavItem({
  item,
  active,
  pendingCount,
  clientCount,
  onSelect,
}: {
  item: { id: RebootTab; label: string; icon: typeof Layers };
  active: boolean;
  pendingCount: number;
  clientCount: number;
  onSelect: (tab: RebootTab) => void;
}) {
  const Icon = item.icon;
  return (
    <button
      type="button"
      data-testid={`reboot-nav-${item.id}`}
      onClick={() => onSelect(item.id)}
      className={`flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-[13px] transition-colors ${
        active
          ? 'border border-[var(--cd-border)] bg-[var(--cd-surface)] font-semibold text-[var(--cd-text)] shadow-xs'
          : 'font-medium text-[var(--cd-muted)] hover:bg-[var(--cd-hover)] hover:text-[var(--cd-text)]'
      }`}
    >
      <Icon
        className={`h-4 w-4 shrink-0 ${active ? 'text-[var(--cd-accent)]' : 'text-[var(--cd-muted)]'}`}
        strokeWidth={1.75}
      />
      <span className="flex-1 truncate text-left">{item.label}</span>
      {item.id === 'client_profile' && clientCount > 0 && (
        <span className="rounded-full bg-[var(--cd-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--cd-muted)]">
          {clientCount}
        </span>
      )}
      {item.id === 'approvals' && pendingCount > 0 && (
        <span
          className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
          style={{ backgroundColor: 'var(--cd-amber-bg)', color: 'var(--cd-amber-fg)' }}
        >
          {pendingCount}
        </span>
      )}
    </button>
  );
}

function RebootNavList({
  activeTab,
  pendingCount,
  clientCount,
  onSelect,
}: {
  activeTab: RebootTab;
  pendingCount: number;
  clientCount: number;
  onSelect: (tab: RebootTab) => void;
}) {
  return (
    <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-3">
      {REBOOT_GROUPS.map((g) => (
        <div key={g.group} className="space-y-0.5">
          <p className="px-2.5 pb-1 text-[11px] font-semibold tracking-wider text-[var(--cd-muted)]">
            {g.group}
          </p>
          {g.items.map((item) => (
            <RebootNavItem
              key={item.id}
              item={item}
              active={activeTab === item.id}
              pendingCount={pendingCount}
              clientCount={clientCount}
              onSelect={onSelect}
            />
          ))}
        </div>
      ))}
    </nav>
  );
}

interface ProjectTreeItemProps {
  project: Project;
  milestones: Milestone[];
  activeNav: NavFilter;
  onSelectNav: (nav: NavFilter) => void;
}

function ProjectTreeItem({ project, milestones, activeNav, onSelectNav }: ProjectTreeItemProps) {
  const [expanded, setExpanded] = useState(true);
  const projectNav: NavFilter = `project:${project.id}`;
  const isProjectActive = activeNav === projectNav;

  return (
    <div className="space-y-0.5">
      <div
        className={`group flex h-8.5 items-center gap-1.5 rounded-lg px-2 text-[13px] transition-colors ${
          isProjectActive
            ? 'bg-[var(--cd-selected)] font-medium text-[var(--cd-text)]'
            : 'text-[var(--cd-muted)] hover:bg-[var(--cd-hover)] hover:text-[var(--cd-text)]'
        }`}
      >
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="flex h-5 w-5 items-center justify-center rounded text-[var(--cd-muted)] hover:text-[var(--cd-text)]"
          aria-label={expanded ? `Collapse ${project.name}` : `Expand ${project.name}`}
        >
          {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={() => onSelectNav(projectNav)}
          className="flex flex-1 items-center gap-2 truncate text-left"
        >
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: project.color || '#5E6AD2' }} />
          <span className="truncate font-medium">{project.name}</span>
        </button>
      </div>

      {expanded && milestones.length > 0 && (
        <div className="ml-4 space-y-0.5 border-l border-[var(--cd-border)] pl-2.5">
          {milestones.map((ms) => {
            const msNav: NavFilter = `milestone:${ms.id}`;
            const active = activeNav === msNav;
            return (
              <button
                key={ms.id}
                type="button"
                onClick={() => onSelectNav(msNav)}
                className={`flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-[12.5px] transition-colors ${
                  active
                    ? 'bg-[var(--cd-selected)] font-medium text-[var(--cd-text)]'
                    : 'text-[var(--cd-muted)] hover:bg-[var(--cd-hover)] hover:text-[var(--cd-text)]'
                }`}
              >
                <ProgressRing pct={ms.completion_pct} size={14} />
                <span className="flex-1 truncate">{ms.name}</span>
                {ms.status === 'active' && (
                  <span
                    className="rounded px-1.5 py-0.5 text-[10px] font-semibold tracking-wide"
                    style={{ backgroundColor: 'var(--cd-emerald-bg)', color: 'var(--cd-emerald-fg)' }}
                  >
                    ACTIVE
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function SignalProofSidebarBody({
  projects,
  milestones,
  activeNav,
  needsInputCount,
  onSelectNav,
  onOpenModal,
}: {
  projects: Project[];
  milestones: Milestone[];
  activeNav: NavFilter;
  needsInputCount: number;
  onSelectNav: (nav: NavFilter) => void;
  onOpenModal: (modal: 'quick_create' | 'palette' | 'new_milestone') => void;
}) {
  return (
    <>
      <div className="flex items-center gap-2 border-b border-[var(--cd-border)] px-3 py-3">
        <button
          type="button"
          onClick={() => onOpenModal('quick_create')}
          className="cd-btn-secondary flex flex-1 items-center justify-between gap-2"
          title="New Issue (C)"
        >
          <span className="flex items-center gap-2">
            <SquarePen className="h-3.5 w-3.5 text-[var(--cd-muted)]" />
            <span>New issue</span>
          </span>
          <kbd className="rounded border border-[var(--cd-border)] bg-[var(--cd-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--cd-muted)]">
            C
          </kbd>
        </button>
        <button
          type="button"
          onClick={() => onOpenModal('palette')}
          className="cd-btn-secondary flex w-9 items-center justify-center !px-0"
          title="Command Palette (Cmd+K)"
          aria-label="Open command palette"
        >
          <Search className="h-4 w-4 text-[var(--cd-muted)]" />
        </button>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-2.5 py-3">
        <div className="space-y-1">
          {SMART_VIEWS.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={item.testId}
                onClick={() => onSelectNav(item.id)}
                className={`flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-[13.5px] transition-colors ${
                  active
                    ? 'bg-[var(--cd-selected)] font-medium text-[var(--cd-text)]'
                    : 'text-[var(--cd-muted)] hover:bg-[var(--cd-hover)] hover:text-[var(--cd-text)]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="flex-1 truncate text-left">{item.label}</span>
                {item.id === 'needs_input' && (
                  <span
                    data-testid="badge-needs-input"
                    className="rounded-full px-2 py-0.5 text-[11.5px] font-semibold"
                    style={
                      needsInputCount > 0
                        ? { backgroundColor: 'var(--cd-amber-bg)', color: 'var(--cd-amber-fg)' }
                        : { backgroundColor: 'var(--cd-subtle)', color: 'var(--cd-muted)' }
                    }
                  >
                    {needsInputCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between px-2">
            <span className="text-[11px] font-semibold tracking-wider text-[var(--cd-muted)] uppercase">Projects</span>
            <button
              type="button"
              data-testid="btn-new-milestone"
              onClick={() => onOpenModal('new_milestone')}
              className="flex h-7 items-center gap-1 rounded-md border border-[var(--cd-border)] bg-[var(--cd-surface)] px-2.5 text-[12px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Sprint</span>
            </button>
          </div>
          <div className="space-y-1">
            {projects.map((proj) => (
              <ProjectTreeItem
                key={proj.id}
                project={proj}
                milestones={milestones.filter((m) => m.project_id === proj.id)}
                activeNav={activeNav}
                onSelectNav={onSelectNav}
              />
            ))}
          </div>
        </div>
      </nav>
    </>
  );
}

function ThemeToggleFooter({
  theme,
  onToggle,
}: {
  theme: 'light' | 'dark';
  onToggle: () => void;
}) {
  return (
    <div className="border-t border-[var(--cd-border)] p-3">
      <button
        type="button"
        data-testid="btn-theme-toggle"
        onClick={onToggle}
        className="cd-btn-secondary flex w-full items-center justify-between"
      >
        <span className="flex items-center gap-2">
          {theme === 'light' ? (
            <Sun className="h-4 w-4 text-[var(--cd-muted)]" />
          ) : (
            <Moon className="h-4 w-4 text-[var(--cd-muted)]" />
          )}
          <span>{theme === 'light' ? 'Attio Light' : 'Linear Dark'}</span>
        </span>
        <span className="rounded bg-[var(--cd-subtle)] px-2 py-0.5 text-[11px] text-[var(--cd-muted)]">
          {theme === 'light' ? 'Dark' : 'Light'}
        </span>
      </button>
    </div>
  );
}

function SidebarHeader({
  isReboot,
  wsLetter,
  wsName,
  onSwitch,
}: {
  isReboot: boolean;
  wsLetter: string;
  wsName: string;
  onSwitch: (slug: 'signalproof' | 'reboot-ops') => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative border-b border-[var(--cd-border)] p-3">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex h-10 w-full items-center justify-between rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] px-2.5 text-[13px] font-semibold text-[var(--cd-text)] shadow-xs hover:bg-[var(--cd-hover)]"
      >
        <span className="flex items-center gap-2 truncate">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[var(--cd-cta-bg)] text-[11px] font-bold text-[var(--cd-cta-fg)]">
            {isReboot ? 'R' : wsLetter}
          </span>
          <span className="truncate">{isReboot ? 'Reboot Ops' : wsName}</span>
        </span>
        <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-[var(--cd-muted)]" strokeWidth={1.75} />
      </button>

      {open && (
        <div className="absolute left-3 right-3 top-14 z-40 rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-1 shadow-lg">
          <button
            type="button"
            data-testid="ws-reboot-ops"
            onClick={() => {
              onSwitch('reboot-ops');
              setOpen(false);
            }}
            className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[12.5px] ${
              isReboot ? 'bg-[var(--cd-subtle)] font-semibold text-[var(--cd-text)]' : 'text-[var(--cd-muted)] hover:bg-[var(--cd-hover)]'
            }`}
          >
            <span>Reboot Ops</span>
            {isReboot && <span className="text-[11px] text-[var(--cd-accent)]">Active</span>}
          </button>
          <button
            type="button"
            data-testid="ws-signalproof"
            onClick={() => {
              onSwitch('signalproof');
              setOpen(false);
            }}
            className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[12.5px] ${
              !isReboot ? 'bg-[var(--cd-subtle)] font-semibold text-[var(--cd-text)]' : 'text-[var(--cd-muted)] hover:bg-[var(--cd-hover)]'
            }`}
          >
            <span>SignalProof</span>
            {!isReboot && <span className="text-[11px] text-[var(--cd-accent)]">Active</span>}
          </button>
        </div>
      )}
    </div>
  );
}

export function Sidebar() {
  const workspace = useCommandStore((s) => s.workspace);
  const projects = useCommandStore((s) => s.projects);
  const milestones = useCommandStore((s) => s.milestones);
  const issues = useCommandStore((s) => s.issues);
  const activeNav = useCommandStore((s) => s.activeNav);
  const theme = useCommandStore((s) => s.theme);
  const activeWorkspaceSlug = useCommandStore((s) => s.activeWorkspaceSlug);
  const rebootTab = useCommandStore((s) => s.rebootTab);
  const rebootOverview = useCommandStore((s) => s.rebootOverview);
  const setWorkspaceSlug = useCommandStore((s) => s.setWorkspaceSlug);
  const setRebootTab = useCommandStore((s) => s.setRebootTab);
  const setActiveNav = useCommandStore((s) => s.setActiveNav);
  const setActiveModal = useCommandStore((s) => s.setActiveModal);
  const toggleTheme = useCommandStore((s) => s.toggleTheme);

  const needsInputCount = issues.reduce((acc, iss) => (iss.needs_user_input ? acc + 1 : acc), 0);
  const isReboot = activeWorkspaceSlug === 'reboot-ops';
  const kpis = rebootOverview?.kpis;
  const pendingApprovals = kpis ? kpis.pending_approvals : 0;
  const clientCount = rebootOverview ? rebootOverview.clients.length : 0;

  return (
    <aside className="flex h-full w-[252px] shrink-0 flex-col border-r border-[var(--cd-border)] bg-[var(--cd-sidebar)] select-none">
      <SidebarHeader
        isReboot={isReboot}
        wsLetter={workspace?.issue_prefix?.[0] ?? 'C'}
        wsName={workspace?.name ?? 'CommandDesk'}
        onSwitch={setWorkspaceSlug}
      />

      {isReboot ? (
        <RebootNavList
          activeTab={rebootTab}
          pendingCount={pendingApprovals}
          clientCount={clientCount}
          onSelect={setRebootTab}
        />
      ) : (
        <SignalProofSidebarBody
          projects={projects.filter((p) => p.workspace_id !== 'ws-reboot')}
          milestones={milestones}
          activeNav={activeNav}
          needsInputCount={needsInputCount}
          onSelectNav={setActiveNav}
          onOpenModal={setActiveModal}
        />
      )}

      <ThemeToggleFooter theme={theme} onToggle={toggleTheme} />
    </aside>
  );
}
